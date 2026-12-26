import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getPool, isDbKey } from "../db-pool";
import { validateWebhookUrl } from "../teams-bot/config";
import { reportName, validateReport } from "./report";
import { planReportRuns, REPORT_LIMITS, toReports, type Report, type ReportRuns } from "./report-types";
import {
  BOT_LIMITS,
  DEFAULT_CARD_STYLE,
  toCardStyle,
  toColumnLabels,
  toRowRules,
  toTableColor,
  toValueMaps,
  type AutomateBot,
  type BotInput,
  type SavedSource,
  type SourceInput,
} from "./shared";
import { getLatestCursor, validateSource } from "./source";

/**
 * Danh sách bot của trang /automate-msteam, lưu trong database DncControl:
 *  - dnc_automate_bots        : thông tin chung (tên, webhook, chu kỳ...)
 *  - dnc_automate_bot_sources : các bảng mà bot theo dõi (1 bot nhiều bảng)
 * Webhook URL chỉ đọc/ghi phía server, KHÔNG trả nguyên văn về trình duyệt.
 */
const BOTS = "dnc_automate_bots";
const SOURCES = "dnc_automate_bot_sources";
// Đổi số phiên bản trong tên khi createTables() thay đổi, để dev hot-reload chạy lại bước cập nhật bảng
const g = globalThis as unknown as { _automateBotsSchemaV10?: Promise<void> };

async function inTransaction<T>(work: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (e) {
    await conn.rollback().catch(() => {});
    throw e;
  } finally {
    conn.release();
  }
}

async function addColumnIfMissing(table: string, column: string, definition: string) {
  const [found] = await getPool().query<RowDataPacket[]>(
    `SELECT 1 FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  if (found.length === 0) await getPool().query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

async function createTables() {
  // Các cột db_key, table_name, columns_json, cursor_column, last_cursor là của phiên bản
  // 1 bot 1 bảng; giữ lại để không phải sửa bảng đã tạo, bot mới để trống.
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS ${BOTS} (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      enabled TINYINT(1) NOT NULL DEFAULT 0,
      webhook_url VARCHAR(2000) NOT NULL DEFAULT '',
      db_key VARCHAR(20) NOT NULL,
      table_name VARCHAR(64) NOT NULL,
      columns_json TEXT NOT NULL,
      cursor_column VARCHAR(64) NOT NULL,
      interval_sec INT NOT NULL,
      max_per_cycle INT NOT NULL,
      last_cursor VARCHAR(64) NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB CHARACTER SET utf8mb4 COMMENT 'Bot trang AutoMate MSTeam'
  `);
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS ${SOURCES} (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      bot_id INT NOT NULL,
      sort_order INT NOT NULL DEFAULT 0,
      db_key VARCHAR(20) NOT NULL,
      table_name VARCHAR(64) NOT NULL,
      columns_json TEXT NOT NULL,
      cursor_column VARCHAR(64) NOT NULL,
      last_cursor VARCHAR(64) NULL,
      KEY idx_bot (bot_id)
    ) ENGINE=InnoDB CHARACTER SET utf8mb4 COMMENT 'Các bảng mà bot AutoMate MSTeam theo dõi'
  `);

  // Cột thêm ở các phiên bản sau. merge_cards mặc định 0 = giữ cách gửi cũ của bot đã có.
  await addColumnIfMissing(BOTS, "merge_cards", "TINYINT(1) NOT NULL DEFAULT 0 AFTER max_per_cycle");
  await addColumnIfMissing(SOURCES, "title", "VARCHAR(100) NOT NULL DEFAULT '' AFTER sort_order");
  await addColumnIfMissing(BOTS, "card_style", "TEXT NULL AFTER merge_cards");
  await addColumnIfMissing(SOURCES, "column_labels", "TEXT NULL AFTER columns_json");
  // period_min mặc định 0 = bảng đã có vẫn gửi ngay như cũ
  await addColumnIfMissing(SOURCES, "period_min", "INT NOT NULL DEFAULT 0");
  await addColumnIfMissing(SOURCES, "last_period_at", "BIGINT NULL");
  await addColumnIfMissing(SOURCES, "skip_rules", "MEDIUMTEXT NULL");
  await addColumnIfMissing(SOURCES, "only_rules", "MEDIUMTEXT NULL");
  await addColumnIfMissing(SOURCES, "value_maps", "MEDIUMTEXT NULL");
  await addColumnIfMissing(BOTS, "reports", "MEDIUMTEXT NULL");
  await addColumnIfMissing(BOTS, "report_runs", "TEXT NULL");
  await addColumnIfMissing(SOURCES, "header_color", "VARCHAR(20) NOT NULL DEFAULT ''");

  // Chuyển bot phiên bản cũ sang bảng mới, giữ nguyên mốc đang chạy.
  // Xóa last_cursor cũ để tiến trình còn chạy mã cũ (nếu có) ngừng gửi, tránh gửi trùng.
  await inTransaction(async (conn) => {
    const [old] = await conn.query<RowDataPacket[]>(
      `SELECT * FROM ${BOTS} b
        WHERE b.db_key <> '' AND NOT EXISTS (SELECT 1 FROM ${SOURCES} s WHERE s.bot_id = b.id)
        FOR UPDATE`
    );
    for (const b of old) {
      await conn.query(`INSERT INTO ${SOURCES} SET ?`, [
        {
          bot_id: b.id,
          db_key: b.db_key,
          table_name: b.table_name,
          columns_json: b.columns_json,
          cursor_column: b.cursor_column,
          last_cursor: b.last_cursor,
        },
      ]);
      await conn.query(`UPDATE ${BOTS} SET last_cursor = NULL WHERE id = ?`, [b.id]);
    }
  });
}

/** Chỉ chạy 1 lần / process; lỗi thì lần gọi sau thử lại */
function ensureTables(): Promise<void> {
  return (g._automateBotsSchemaV10 ??= createTables().catch((e) => {
    g._automateBotsSchemaV10 = undefined;
    throw e;
  }));
}

/** null / JSON hỏng → null */
function parseJson(json: unknown): unknown {
  try {
    return JSON.parse(String(json));
  } catch {
    return null;
  }
}

function parseRuns(json: unknown): ReportRuns {
  const value = parseJson(json);
  return value && typeof value === "object" ? (value as ReportRuns) : {};
}

function parseColumns(json: unknown): string[] {
  const value = parseJson(json);
  return Array.isArray(value) ? value.map(String) : [];
}

function toSource(r: RowDataPacket): SavedSource {
  const dbKey = String(r.db_key);
  if (!isDbKey(dbKey)) throw new Error(`Bảng "${r.table_name}" dùng database không còn hỗ trợ: ${dbKey}`);
  const columns = parseColumns(r.columns_json);
  return {
    id: Number(r.id),
    title: String(r.title ?? ""),
    headerColor: toTableColor(r.header_color),
    dbKey,
    tableName: String(r.table_name),
    columns,
    columnLabels: toColumnLabels(parseJson(r.column_labels), columns),
    cursorColumn: String(r.cursor_column),
    lastCursor: r.last_cursor ?? null,
    periodMin: Number(r.period_min),
    lastPeriodAt: r.last_period_at == null ? null : Number(r.last_period_at),
    onlyRules: toRowRules(parseJson(r.only_rules)),
    skipRules: toRowRules(parseJson(r.skip_rules)),
    valueMaps: toValueMaps(parseJson(r.value_maps), columns),
  };
}

function toBot(r: RowDataPacket, sourceRows: RowDataPacket[]): AutomateBot {
  return {
    id: Number(r.id),
    name: String(r.name),
    enabled: Number(r.enabled) === 1,
    webhookUrl: String(r.webhook_url),
    intervalSec: Number(r.interval_sec),
    maxPerCycle: Number(r.max_per_cycle),
    mergeCards: Number(r.merge_cards) === 1,
    cardStyle: toCardStyle(parseJson(r.card_style)),
    sources: sourceRows.filter((s) => s.bot_id === r.id).map(toSource),
    reports: toReports(parseJson(r.reports)),
    reportRuns: parseRuns(r.report_runs),
  };
}

export async function listBots(): Promise<AutomateBot[]> {
  await ensureTables();
  const [bots] = await getPool().query<RowDataPacket[]>(`SELECT * FROM ${BOTS} ORDER BY id`);
  const [sources] = await getPool().query<RowDataPacket[]>(`SELECT * FROM ${SOURCES} ORDER BY sort_order, id`);
  return bots.map((b) => toBot(b, sources));
}

export async function getBot(id: number): Promise<AutomateBot | null> {
  await ensureTables();
  const [bots] = await getPool().query<RowDataPacket[]>(`SELECT * FROM ${BOTS} WHERE id = ?`, [id]);
  if (!bots[0]) return null;
  const [sources] = await getPool().query<RowDataPacket[]>(
    `SELECT * FROM ${SOURCES} WHERE bot_id = ? ORDER BY sort_order, id`,
    [id]
  );
  return toBot(bots[0], sources);
}

const clamp = (n: number, { min, max }: { min: number; max: number }) => Math.min(Math.max(Math.round(n), min), max);

function checkSourceList(sources: SourceInput[]) {
  if (sources.length > BOT_LIMITS.sources) throw new Error(`Mỗi bot theo dõi tối đa ${BOT_LIMITS.sources} bảng.`);
  const seen = new Set<string>();
  for (const s of sources) {
    const key = `${s.dbKey}/${s.tableName}`;
    if (seen.has(key)) throw new Error(`Bảng "${s.tableName}" bị chọn 2 lần trong cùng database.`);
    seen.add(key);
  }
}

async function checkReports(reports: Report[]) {
  if (reports.length > REPORT_LIMITS.reports) throw new Error(`Mỗi bot có tối đa ${REPORT_LIMITS.reports} báo cáo.`);
  for (const [i, r] of reports.entries()) {
    try {
      await validateReport(r);
    } catch (e) {
      throw new Error(`Báo cáo ${i + 1} "${reportName(r)}": ${(e as Error).message}`);
    }
  }
}

type PlannedSource = SourceInput & {
  /** id dòng đang lưu được giữ lại; undefined = thêm mới */
  keepId?: number;
  /** undefined = giữ mốc đang chạy */
  lastCursor?: string | null;
  /** undefined = giữ chu kỳ đang chạy */
  lastPeriodAt?: number | null;
};

/** Xác định mốc cho từng bảng trước khi ghi */
async function planSource(
  source: SourceInput,
  cur: AutomateBot | null,
  enabled: boolean,
  validate: boolean
): Promise<PlannedSource> {
  // Đổi database / bảng / cột mốc thì coi như bảng mới
  const kept = cur?.sources.find(
    (s) =>
      s.id === source.id &&
      s.dbKey === source.dbKey &&
      s.tableName === source.tableName &&
      s.cursorColumn === source.cursorColumn
  );
  const planned: PlannedSource = { ...source, columns: [...new Set(source.columns)], keepId: kept?.id };

  try {
    if (validate) await validateSource(planned);
    // Bảng mới, bot vừa bật lại hoặc vừa đổi chu kỳ: chờ tới giờ gửi kế tiếp
    if (!kept || !cur?.enabled || kept.periodMin !== source.periodMin) planned.lastPeriodAt = Date.now();
    if (!enabled) planned.lastCursor = null;
    // Bảng mới thêm hoặc bot vừa bật lại: bắt đầu từ dữ liệu mới nhất, không gửi dồn dữ liệu cũ
    else if (!kept || !cur?.enabled || kept.lastCursor == null) planned.lastCursor = await getLatestCursor(planned);
  } catch (e) {
    throw new Error(`Bảng "${source.tableName || "(chưa chọn)"}": ${(e as Error).message}`);
  }
  return planned;
}

/** Tạo mới (id = null) hoặc cập nhật bot. Trường không truyền = giữ nguyên. Trả về id. */
export async function saveBot(id: number | null, input: BotInput): Promise<number> {
  await ensureTables();
  const cur = id == null ? null : await getBot(id);
  if (id != null && !cur) throw new Error("Bot không còn tồn tại.");

  const name = (input.name ?? cur?.name ?? "").trim();
  if (!name) throw new Error("Chưa nhập tên bot.");
  if (name.length > BOT_LIMITS.name) throw new Error(`Tên bot tối đa ${BOT_LIMITS.name} ký tự.`);

  // Bỏ trống URL = giữ URL đã lưu
  const newUrl = input.webhookUrl?.trim();
  if (newUrl) {
    const err = validateWebhookUrl(newUrl);
    if (err) throw new Error(err);
  }
  const webhookUrl = newUrl || cur?.webhookUrl || "";
  if (!webhookUrl) throw new Error("Chưa có URL webhook.");

  const enabled = input.enabled ?? cur?.enabled ?? false;
  const sources: SourceInput[] = input.sources ?? cur?.sources ?? [];
  const reports = input.reports ?? cur?.reports ?? [];
  if (sources.length + reports.length === 0) throw new Error("Phải có ít nhất 1 bảng hoặc 1 báo cáo.");
  checkSourceList(sources);
  if (input.reports !== undefined) await checkReports(reports);

  // Chỉ bật/tắt thì không cần kiểm tra lại bảng (vẫn tắt được khi database nguồn đang lỗi)
  const validate = input.sources !== undefined;
  const planned = await Promise.all(sources.map((s) => planSource(s, cur, enabled, validate)));

  const botRow = {
    name,
    enabled: enabled ? 1 : 0,
    webhook_url: webhookUrl,
    interval_sec: clamp(input.intervalSec ?? cur?.intervalSec ?? BOT_LIMITS.intervalSec.default, BOT_LIMITS.intervalSec),
    max_per_cycle: clamp(input.maxPerCycle ?? cur?.maxPerCycle ?? BOT_LIMITS.maxPerCycle.default, BOT_LIMITS.maxPerCycle),
    merge_cards: (input.mergeCards ?? cur?.mergeCards ?? true) ? 1 : 0,
    card_style: JSON.stringify(input.cardStyle ?? cur?.cardStyle ?? DEFAULT_CARD_STYLE),
    reports: JSON.stringify(reports),
  };

  return inTransaction(async (conn) => {
    let botId = id;
    // Đọc mốc báo cáo trong transaction để không ghi đè lần gửi vừa xong
    const [locked] = await conn.query<RowDataPacket[]>(
      `SELECT enabled, reports, report_runs FROM ${BOTS} WHERE id = ? FOR UPDATE`,
      [id ?? 0]
    );
    const old = locked[0];
    const previous =
      old && Number(old.enabled) === 1
        ? { reports: toReports(parseJson(old.reports)), runs: parseRuns(old.report_runs) }
        : null;
    const fullBotRow = { ...botRow, report_runs: JSON.stringify(planReportRuns(reports, previous, Date.now())) };
    if (botId == null) {
      const legacy = { db_key: "", table_name: "", columns_json: "[]", cursor_column: "" };
      const [res] = await conn.query<ResultSetHeader>(`INSERT INTO ${BOTS} SET ?`, [{ ...fullBotRow, ...legacy }]);
      botId = res.insertId;
    } else {
      await conn.query(`UPDATE ${BOTS} SET ? WHERE id = ?`, [fullBotRow, botId]);
      const keepIds = planned.flatMap((p) => p.keepId ?? []);
      // id 0 không tồn tại: dùng để danh sách IN (...) không bao giờ rỗng
      await conn.query(`DELETE FROM ${SOURCES} WHERE bot_id = ? AND id NOT IN (?)`, [botId, [0, ...keepIds]]);
    }

    for (const [order, p] of planned.entries()) {
      const row: Record<string, string | number | null> = {
        bot_id: botId,
        sort_order: order,
        title: p.title,
        header_color: p.headerColor,
        db_key: p.dbKey,
        table_name: p.tableName,
        columns_json: JSON.stringify(p.columns),
        column_labels: JSON.stringify(p.columnLabels),
        cursor_column: p.cursorColumn,
        period_min: p.periodMin,
        only_rules: JSON.stringify(p.onlyRules),
        skip_rules: JSON.stringify(p.skipRules),
        value_maps: JSON.stringify(p.valueMaps),
      };
      if (p.lastPeriodAt !== undefined) row.last_period_at = p.lastPeriodAt;
      if (p.lastCursor !== undefined) row.last_cursor = p.lastCursor;
      if (p.keepId == null) await conn.query(`INSERT INTO ${SOURCES} SET ?`, [row]);
      else await conn.query(`UPDATE ${SOURCES} SET ? WHERE id = ?`, [row, p.keepId]);
    }
    return botId;
  });
}

export async function deleteBot(id: number) {
  await ensureTables();
  await inTransaction(async (conn) => {
    await conn.query(`DELETE FROM ${SOURCES} WHERE bot_id = ?`, [id]);
    await conn.query(`DELETE FROM ${BOTS} WHERE id = ?`, [id]);
  });
}

/**
 * Dời mốc của 1 bảng từ `from` sang `to`. Trả về false nếu mốc đã bị thay đổi trong lúc đang gửi
 * (người dùng vừa sửa / tắt / xóa bot) – khi đó lượt quét phải dừng, không ghi đè.
 */
export async function moveCursor(sourceId: number, from: string, to: string): Promise<boolean> {
  const [res] = await getPool().query<ResultSetHeader>(
    `UPDATE ${SOURCES} SET last_cursor = ? WHERE id = ? AND last_cursor = ?`,
    [to, sourceId, from]
  );
  return res.affectedRows > 0;
}

/** Ghi nhận bảng gửi theo chu kỳ đã xong lượt lúc `at`; không ghi lùi nếu người dùng vừa lưu lại bot */
export async function markPeriodDone(sourceId: number, at: number) {
  await getPool().query(
    `UPDATE ${SOURCES} SET last_period_at = ? WHERE id = ? AND (last_period_at IS NULL OR last_period_at < ?)`,
    [at, sourceId, at]
  );
}

/** Ghi nhận báo cáo hẹn lúc `at` đã gửi xong; bỏ qua nếu báo cáo vừa bị xóa */
export async function markReportSent(botId: number, key: string, at: number) {
  await inTransaction(async (conn) => {
    const [rows] = await conn.query<RowDataPacket[]>(`SELECT report_runs FROM ${BOTS} WHERE id = ? FOR UPDATE`, [botId]);
    const runs = parseRuns(rows[0]?.report_runs);
    if (runs[key] === undefined || runs[key] >= at) return;
    await conn.query(`UPDATE ${BOTS} SET report_runs = ? WHERE id = ?`, [JSON.stringify({ ...runs, [key]: at }), botId]);
  });
}

/** Bỏ qua dữ liệu đang chờ: đặt mốc của mọi bảng về bản ghi mới nhất */
export async function resetCursors(id: number) {
  const bot = await getBot(id);
  if (!bot) throw new Error("Bot không còn tồn tại.");
  if (!bot.enabled) throw new Error("Bot đang tắt. Khi bật lại, bot tự bắt đầu từ dữ liệu mới nhất.");
  const latest = await Promise.all(bot.sources.map((s) => getLatestCursor(s)));
  for (const [i, s] of bot.sources.entries()) {
    // last_cursor IS NOT NULL: không ghi đè nếu bot vừa bị tắt
    await getPool().query(`UPDATE ${SOURCES} SET last_cursor = ? WHERE id = ? AND last_cursor IS NOT NULL`, [
      latest[i],
      s.id,
    ]);
  }
}
