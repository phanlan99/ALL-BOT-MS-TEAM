import { maskWebhookUrl } from "../teams-bot/config";
import { postToWebhook } from "../teams-bot/teams";
import { buildRowCard } from "./card";
import type { AutomateBot, BotLog, BotSource, BotStatus, PublicBot } from "./shared";
import { fetchLatestRow, fetchNewRows } from "./source";
import { getBot, listBots, moveCursor } from "./store";

/**
 * Chạy nền cho các bot của trang /automate-msteam (độc lập với bot alarm ở /cau-hinh).
 * Mỗi TICK_MS kiểm tra bot nào đến giờ thì quét: đọc bản ghi có cột mốc > last_cursor,
 * gửi từng bản ghi, gửi xong mới dời mốc. Gửi lỗi => dừng, lượt sau gửi lại.
 * Trạng thái giữ trong globalThis để không chạy trùng khi dev hot-reload.
 */
const TICK_MS = 5000;
const FETCH_LIMIT = 200;
const MAX_LOG = 20;

type BotRuntime = BotStatus & {
  running: boolean;
  /** Số bản ghi đã gửi trong nhóm cùng mốc bị gửi dở, để lượt sau không gửi trùng */
  partial?: { cursor: string; sent: number };
};

type Manager = { started: boolean; bots: Map<number, BotRuntime> };

const g = globalThis as unknown as { _automateBots?: Manager };

function getManager(): Manager {
  return (g._automateBots ??= { started: false, bots: new Map() });
}

function getRuntime(id: number): BotRuntime {
  const { bots } = getManager();
  let rt = bots.get(id);
  if (!rt) {
    rt = { running: false, sentCount: 0, failCount: 0, logs: [] };
    bots.set(id, rt);
  }
  return rt;
}

/** Xóa trạng thái trong bộ nhớ khi bot bị xóa */
export function forgetBot(id: number) {
  getManager().bots.delete(id);
}

/** Bot vừa được sửa / đặt lại mốc: bỏ lỗi cũ và phần gửi dở */
export function clearBotError(id: number) {
  const rt = getRuntime(id);
  rt.lastError = undefined;
  rt.partial = undefined;
}

export function toPublicBot(bot: AutomateBot): PublicBot {
  const { webhookUrl, ...rest } = bot;
  const { lastRunAt, lastSuccessAt, lastError, sentCount, failCount, logs } = getRuntime(bot.id);
  return {
    ...rest,
    hasWebhook: webhookUrl.length > 0,
    webhookMasked: maskWebhookUrl(webhookUrl),
    status: { lastRunAt, lastSuccessAt, lastError, sentCount, failCount, logs },
  };
}

function pushLog(rt: BotRuntime, log: BotLog) {
  rt.logs.unshift(log);
  if (rt.logs.length > MAX_LOG) rt.logs.length = MAX_LOG;
}

export type RunResult = { sent: number; failed: boolean; message?: string };

/** Quét 1 lượt cho 1 bot. Không ném lỗi: lỗi được ghi vào trạng thái của bot. */
export async function runBot(id: number): Promise<RunResult> {
  const rt = getRuntime(id);
  if (rt.running) return { sent: 0, failed: false, message: "Bot đang quét, thử lại sau ít giây." };
  rt.running = true;
  rt.lastRunAt = new Date().toISOString();
  let sent = 0;

  try {
    const bot = await getBot(id);
    if (!bot) return { sent, failed: true, message: "Bot không còn tồn tại." };
    if (!bot.enabled || bot.lastCursor == null) return { sent, failed: false, message: "Bot đang tắt." };

    const rows = await fetchNewRows(bot, bot.lastCursor, FETCH_LIMIT);
    let saved = bot.lastCursor;
    let i = 0;

    // Cột ngày giờ có thể trùng giá trị, nên xử lý theo nhóm cùng mốc và chỉ dời mốc khi gửi xong cả nhóm
    while (i < rows.length && sent < bot.maxPerCycle) {
      const cursor = rows[i].cursor;
      let end = i;
      while (end < rows.length && rows[end].cursor === cursor) end++;
      // Nhóm cuối có thể bị LIMIT cắt ngang: để lượt sau đọc đủ
      if (rows.length === FETCH_LIMIT && end === rows.length && i > 0) break;

      const done = rt.partial?.cursor === cursor ? rt.partial.sent : 0;
      for (let k = i + done; k < end; k++) {
        const res = await postToWebhook(bot.webhookUrl, buildRowCard(bot.name, bot, rows[k]));
        pushLog(rt, { at: new Date().toISOString(), cursor, ok: res.ok, ms: res.ms, error: res.error });
        if (!res.ok) {
          rt.failCount++;
          rt.partial = { cursor, sent: k - i };
          rt.lastError = `Gửi bản ghi ${bot.cursorColumn} = ${cursor} lỗi: ${res.error ?? "không rõ"}`;
          return { sent, failed: true, message: rt.lastError };
        }
        sent++;
        rt.sentCount++;
        rt.lastSuccessAt = new Date().toISOString();
      }
      rt.partial = undefined;

      if (!(await moveCursor(id, saved, cursor))) {
        return { sent, failed: false, message: "Bot vừa được thay đổi, dừng lượt quét này." };
      }
      saved = cursor;
      i = end;
    }

    rt.lastError = undefined;
    return { sent, failed: false };
  } catch (e) {
    rt.lastError = `Lỗi lượt quét: ${(e as Error).message}`;
    return { sent, failed: true, message: rt.lastError };
  } finally {
    rt.running = false;
  }
}

async function tick() {
  try {
    const now = Date.now();
    for (const bot of await listBots()) {
      if (!bot.enabled) continue;
      const { lastRunAt } = getRuntime(bot.id);
      const elapsed = lastRunAt ? now - Date.parse(lastRunAt) : Infinity;
      // Trừ hao 1 giây vì timer không chạy đúng tuyệt đối. Không await để bot chậm không chặn bot khác.
      if (elapsed >= bot.intervalSec * 1000 - 1000) void runBot(bot.id);
    }
  } catch (e) {
    console.error("[automate-bots] Không đọc được danh sách bot:", (e as Error).message);
  }
  setTimeout(tick, TICK_MS);
}

/** Gọi khi server khởi động (instrumentation) – chỉ chạy 1 lần / process */
export function startAutomateBots() {
  const manager = getManager();
  if (manager.started) return;
  manager.started = true;
  setTimeout(tick, 3000);
  console.log("[automate-bots] scheduler started");
}

/** Gửi thử bản ghi mới nhất, không thay đổi mốc */
export async function sendTest(webhookUrl: string, name: string, source: BotSource, botId?: number): Promise<BotLog> {
  const row = await fetchLatestRow(source);
  const res = await postToWebhook(webhookUrl, buildRowCard(name, source, row, true));
  const log: BotLog = {
    at: new Date().toISOString(),
    cursor: row?.cursor ?? null,
    ok: res.ok,
    ms: res.ms,
    error: res.error,
    test: true,
  };
  if (botId != null) pushLog(getRuntime(botId), log);
  return log;
}
