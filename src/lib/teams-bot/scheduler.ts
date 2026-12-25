import type { RowDataPacket } from "mysql2/promise";
import { getPool } from "../db-pool";
import { loadConfig, setLastSentId, type BotConfig } from "./config";
import { buildAlarmCard, buildPlainTestCard, postToWebhook, type AlarmRow, type CardField, type FactField } from "./teams";
import { loadAliases, resolveDeviceAlias, type DeviceAlias } from "./devices";

/**
 * Vòng quét nền:
 *  - Mỗi `intervalSec` giây đọc các bản ghi có id > last_sent_id
 *  - Lọc theo event_type / level / project_code, gửi từng bản ghi qua Teams
 *  - Cập nhật last_sent_id sau mỗi bản ghi đã xử lý (gửi lỗi => dừng, lần sau gửi lại)
 * Trạng thái giữ trong globalThis để không bị chạy trùng khi dev hot-reload.
 */

const HISTORY_TABLE = "dnc_plc_alarm_history";
const FETCH_LIMIT = 200;
const IDLE_CHECK_SEC = 15; // khi bot tắt / lỗi DB: bao lâu kiểm tra lại cấu hình
const MAX_LOG = 30;

export type SendLog = {
  at: string;
  alarmId: number | null;
  alarmCode: string;
  eventType: string;
  ok: boolean;
  ms: number;
  error?: string;
  test?: boolean;
};

export type BotRuntime = {
  started: boolean;
  running: boolean;
  timer?: ReturnType<typeof setTimeout>;
  lastRunAt?: string;
  lastSuccessAt?: string;
  lastError?: string;
  sentCount: number;
  failCount: number;
  logs: SendLog[];
};

const g = globalThis as unknown as { _teamsBot?: BotRuntime };

export function getRuntime(): BotRuntime {
  if (!g._teamsBot) g._teamsBot = { started: false, running: false, sentCount: 0, failCount: 0, logs: [] };
  return g._teamsBot;
}

function pushLog(log: SendLog) {
  const rt = getRuntime();
  rt.logs.unshift(log);
  if (rt.logs.length > MAX_LOG) rt.logs.length = MAX_LOG;
}

export async function getMaxAlarmId(): Promise<number> {
  const [rows] = await getPool().query<RowDataPacket[]>(`SELECT COALESCE(MAX(id), 0) AS maxId FROM ${HISTORY_TABLE}`);
  return Number(rows[0]?.maxId ?? 0);
}

function matches(row: AlarmRow, cfg: BotConfig) {
  if (!cfg.eventTypes.includes(String(row.event_type).toUpperCase())) return false;
  if (cfg.levels.length && !cfg.levels.some((l) => l.toUpperCase() === String(row.level).toUpperCase())) return false;
  // Chỉ gửi khi project_code nằm trong danh sách (không phân biệt hoa thường, bỏ khoảng trắng)
  if (cfg.projectCodes.length) {
    const pc = String(row.project_code ?? "").trim().toUpperCase();
    if (!cfg.projectCodes.some((p) => p.trim().toUpperCase() === pc)) return false;
  }
  return true;
}

export type CycleResult = { sent: number; skipped: number; failed: boolean; cursor: number | null; message?: string };

/** Chạy 1 lần quét. Trả về số tin đã gửi. */
export async function runCycle(): Promise<CycleResult> {
  const rt = getRuntime();
  if (rt.running) return { sent: 0, skipped: 0, failed: false, cursor: null, message: "Đang có lượt quét khác chạy." };
  rt.running = true;
  rt.lastRunAt = new Date().toISOString();

  try {
    const cfg = await loadConfig();
    if (!cfg.enabled) return { sent: 0, skipped: 0, failed: false, cursor: cfg.lastSentId, message: "Bot đang tắt." };
    if (!cfg.webhookUrl) return { sent: 0, skipped: 0, failed: false, cursor: cfg.lastSentId, message: "Chưa có webhook." };

    // Lần đầu bật: đặt mốc = id lớn nhất hiện tại, KHÔNG gửi lại lịch sử cũ
    if (cfg.lastSentId == null) {
      const maxId = await getMaxAlarmId();
      await setLastSentId(maxId);
      rt.lastError = undefined;
      return { sent: 0, skipped: 0, failed: false, cursor: maxId, message: `Khởi tạo mốc id = ${maxId}.` };
    }

    const [rows] = await getPool().query<RowDataPacket[]>(
      `SELECT * FROM ${HISTORY_TABLE} WHERE id > ? ORDER BY id ASC LIMIT ?`,
      [cfg.lastSentId, FETCH_LIMIT]
    );

    // Tên hiển thị thiết bị – chỉ đọc khi có bản ghi mới
    const aliases: DeviceAlias[] = rows.length ? await loadAliases() : [];

    let cursor = cfg.lastSentId;
    let sent = 0;
    let skipped = 0;
    let failed = false;

    for (const raw of rows) {
      const row = raw as unknown as AlarmRow;
      const id = Number(row.id);
      if (!matches(row, cfg)) {
        cursor = id;
        skipped++;
        continue;
      }
      if (sent >= cfg.maxPerCycle) break; // phần còn lại để lượt sau

      const res = await postToWebhook(
        cfg.webhookUrl,
        buildAlarmCard(row, {
          fields: cfg.cardFields,
          hiddenFacts: cfg.hiddenFacts,
          deviceAlias: resolveDeviceAlias(aliases, row.project_code, row.device_code),
        })
      );
      pushLog({
        at: new Date().toISOString(),
        alarmId: id,
        alarmCode: row.alarm_code,
        eventType: row.event_type,
        ok: res.ok,
        ms: res.ms,
        error: res.error,
      });

      if (!res.ok) {
        failed = true;
        rt.failCount++;
        rt.lastError = `Gửi alarm id ${id} lỗi: ${res.error ?? "không rõ"}`;
        break; // giữ cursor => lượt sau gửi lại
      }
      cursor = id;
      sent++;
      rt.sentCount++;
      rt.lastSuccessAt = new Date().toISOString();
    }

    if (cursor !== cfg.lastSentId) await setLastSentId(cursor);
    if (!failed) rt.lastError = undefined;
    return { sent, skipped, failed, cursor };
  } catch (e) {
    rt.lastError = `Lỗi lượt quét: ${(e as Error).message}`;
    return { sent: 0, skipped: 0, failed: true, cursor: null, message: rt.lastError };
  } finally {
    rt.running = false;
  }
}

async function tick() {
  const rt = getRuntime();
  let delaySec = IDLE_CHECK_SEC;
  try {
    await runCycle();
    const cfg = await loadConfig();
    if (cfg.enabled && cfg.webhookUrl) delaySec = cfg.intervalSec;
  } catch (e) {
    rt.lastError = `Không đọc được cấu hình: ${(e as Error).message}`;
  }
  rt.timer = setTimeout(tick, delaySec * 1000);
}

/** Gọi khi server khởi động (instrumentation) – chỉ chạy 1 lần / process */
export function startTeamsBot() {
  const rt = getRuntime();
  if (rt.started) return;
  rt.started = true;
  rt.timer = setTimeout(tick, 3000); // chờ server sẵn sàng
  console.log("[teams-bot] scheduler started");
}

/** Chạy lại vòng quét ngay (sau khi lưu cấu hình) */
export function restartTeamsBot() {
  const rt = getRuntime();
  if (rt.timer) clearTimeout(rt.timer);
  rt.started = true;
  rt.timer = setTimeout(tick, 200);
}

/** Gửi thử bản ghi mới nhất (không thay đổi last_sent_id) */
export async function sendTest(
  webhookUrl: string,
  fields?: readonly CardField[],
  projectCodes?: readonly string[],
  hiddenFacts?: readonly FactField[]
): Promise<SendLog> {
  const needCfg = !fields || !projectCodes || !hiddenFacts;
  const cfg = needCfg ? await loadConfig() : null;
  const cardFields = fields ?? cfg!.cardFields;
  const hidden = hiddenFacts ?? cfg!.hiddenFacts;
  const projects = (projectCodes ?? cfg!.projectCodes).map((p) => p.trim().toUpperCase()).filter(Boolean);

  // Lấy bản ghi mới nhất (thuộc các project đang chọn, nếu có)
  const where = projects.length ? `WHERE UPPER(TRIM(project_code)) IN (${projects.map(() => "?").join(",")})` : "";
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT * FROM ${HISTORY_TABLE} ${where} ORDER BY id DESC LIMIT 1`,
    projects
  );
  const row = rows[0] as unknown as AlarmRow | undefined;
  const aliases = row ? await loadAliases() : [];
  const payload = row
    ? buildAlarmCard(row, {
        isTest: true,
        fields: cardFields,
        hiddenFacts: hidden,
        deviceAlias: resolveDeviceAlias(aliases, row.project_code, row.device_code),
      })
    : buildPlainTestCard(
        projects.length
          ? `Chưa có alarm nào của project: ${projects.join(", ")}. Kết nối webhook hoạt động bình thường.`
          : "Bảng dnc_plc_alarm_history chưa có dữ liệu. Kết nối webhook hoạt động bình thường."
      );

  const res = await postToWebhook(webhookUrl, payload);
  const log: SendLog = {
    at: new Date().toISOString(),
    alarmId: row ? Number(row.id) : null,
    alarmCode: row?.alarm_code ?? "-",
    eventType: row?.event_type ?? "TEST",
    ok: res.ok,
    ms: res.ms,
    error: res.error,
    test: true,
  };
  pushLog(log);
  return log;
}
