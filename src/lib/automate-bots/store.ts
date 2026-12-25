import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getPool, isDbKey } from "../db-pool";
import { validateWebhookUrl } from "../teams-bot/config";
import { BOT_LIMITS, type AutomateBot, type BotInput } from "./shared";
import { getLatestCursor, validateSource } from "./source";

/**
 * Danh sách bot của trang /automate-msteam – lưu trong bảng `dnc_automate_bots` (database DncControl).
 * Webhook URL chỉ đọc/ghi phía server, KHÔNG trả nguyên văn về trình duyệt.
 */
const TABLE = "dnc_automate_bots";
const g = globalThis as unknown as { _automateBotsTableReady?: boolean };

async function ensureTable() {
  if (g._automateBotsTableReady) return;
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS ${TABLE} (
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
  g._automateBotsTableReady = true;
}

function parseColumns(json: unknown): string[] {
  try {
    const value: unknown = JSON.parse(String(json));
    return Array.isArray(value) ? value.map(String) : [];
  } catch {
    return [];
  }
}

function toBot(r: RowDataPacket): AutomateBot {
  const dbKey = String(r.db_key);
  if (!isDbKey(dbKey)) throw new Error(`Bot "${r.name}" dùng database không còn hỗ trợ: ${dbKey}`);
  return {
    id: Number(r.id),
    name: String(r.name),
    enabled: Number(r.enabled) === 1,
    webhookUrl: String(r.webhook_url),
    dbKey,
    tableName: String(r.table_name),
    columns: parseColumns(r.columns_json),
    cursorColumn: String(r.cursor_column),
    intervalSec: Number(r.interval_sec),
    maxPerCycle: Number(r.max_per_cycle),
    lastCursor: r.last_cursor ?? null,
  };
}

export async function listBots(): Promise<AutomateBot[]> {
  await ensureTable();
  const [rows] = await getPool().query<RowDataPacket[]>(`SELECT * FROM ${TABLE} ORDER BY id`);
  return rows.map(toBot);
}

export async function getBot(id: number): Promise<AutomateBot | null> {
  await ensureTable();
  const [rows] = await getPool().query<RowDataPacket[]>(`SELECT * FROM ${TABLE} WHERE id = ?`, [id]);
  return rows[0] ? toBot(rows[0]) : null;
}

const clamp = (n: number, { min, max }: { min: number; max: number }) => Math.min(Math.max(Math.round(n), min), max);

/** Tạo mới (id = null) hoặc cập nhật bot. Trường không truyền = giữ nguyên. Trả về id. */
export async function saveBot(id: number | null, input: BotInput): Promise<number> {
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

  const source = {
    dbKey: input.dbKey ?? cur?.dbKey ?? "dnc",
    tableName: input.tableName ?? cur?.tableName ?? "",
    columns: [...new Set(input.columns ?? cur?.columns ?? [])],
    cursorColumn: input.cursorColumn ?? cur?.cursorColumn ?? "",
  };
  const enabled = input.enabled ?? cur?.enabled ?? false;

  const cursorChanged =
    !cur ||
    cur.dbKey !== source.dbKey ||
    cur.tableName !== source.tableName ||
    cur.cursorColumn !== source.cursorColumn;

  // Vừa bật lại hoặc đổi nguồn: lấy mốc mới nhất để không gửi dồn dữ liệu cũ.
  // Đang tắt: xóa mốc. Còn lại: undefined = giữ mốc đang chạy.
  let lastCursor: string | null | undefined;
  if (!enabled) lastCursor = null;
  else if (cursorChanged || !cur.enabled || cur.lastCursor == null) lastCursor = await getLatestCursor(source);

  // Chỉ tắt bot thì không cần kiểm tra nguồn (vẫn tắt được khi database nguồn đang lỗi)
  const onlyToggleOff = !enabled && !cursorChanged && input.columns === undefined;
  if (!onlyToggleOff) await validateSource(source);

  const row: Record<string, string | number | null> = {
    name,
    enabled: enabled ? 1 : 0,
    webhook_url: webhookUrl,
    db_key: source.dbKey,
    table_name: source.tableName,
    columns_json: JSON.stringify(source.columns),
    cursor_column: source.cursorColumn,
    interval_sec: clamp(input.intervalSec ?? cur?.intervalSec ?? BOT_LIMITS.intervalSec.default, BOT_LIMITS.intervalSec),
    max_per_cycle: clamp(input.maxPerCycle ?? cur?.maxPerCycle ?? BOT_LIMITS.maxPerCycle.default, BOT_LIMITS.maxPerCycle),
  };
  if (lastCursor !== undefined) row.last_cursor = lastCursor;

  if (id == null) {
    const [res] = await getPool().query<ResultSetHeader>(`INSERT INTO ${TABLE} SET ?`, [row]);
    return res.insertId;
  }
  await getPool().query(`UPDATE ${TABLE} SET ? WHERE id = ?`, [row, id]);
  return id;
}

export async function deleteBot(id: number) {
  await ensureTable();
  await getPool().query(`DELETE FROM ${TABLE} WHERE id = ?`, [id]);
}

/**
 * Dời mốc từ `from` sang `to`. Trả về false nếu mốc đã bị thay đổi trong lúc đang gửi
 * (người dùng vừa sửa / tắt / xóa bot) – khi đó lượt quét phải dừng, không ghi đè.
 */
export async function moveCursor(id: number, from: string, to: string): Promise<boolean> {
  const [res] = await getPool().query<ResultSetHeader>(
    `UPDATE ${TABLE} SET last_cursor = ? WHERE id = ? AND last_cursor = ?`,
    [to, id, from]
  );
  return res.affectedRows > 0;
}

/** Bỏ qua dữ liệu đang chờ: đặt mốc về bản ghi mới nhất */
export async function resetCursor(id: number): Promise<string> {
  const bot = await getBot(id);
  if (!bot) throw new Error("Bot không còn tồn tại.");
  if (!bot.enabled) throw new Error("Bot đang tắt. Khi bật lại, bot tự bắt đầu từ dữ liệu mới nhất.");
  const latest = await getLatestCursor(bot);
  await getPool().query(`UPDATE ${TABLE} SET last_cursor = ? WHERE id = ? AND enabled = 1`, [latest, id]);
  return latest;
}
