import { getDbName } from "../databases";
import { maskWebhookUrl } from "../teams-bot/config";
import { postToWebhook } from "../teams-bot/teams";
import { buildFittingCard, type CardDesign, type CardSection } from "./card";
import { buildReportCards, reportName } from "./report";
import { lastDueAt, runKey, type Report } from "./report-types";
import {
  nextPeriodAt,
  type AutomateBot,
  type BotLog,
  type BotSource,
  type BotStatus,
  type PublicBot,
  type SavedSource,
} from "./shared";
import { fetchLatestRow, fetchNewestCursor, fetchNewRows, type SourceRow } from "./source";
import { getBot, listBots, markPeriodDone, markReportSent, moveCursor } from "./store";

/**
 * Chạy nền cho các bot của trang /automate-msteam (độc lập với bot alarm ở /cau-hinh).
 * Mỗi TICK_MS kiểm tra bot nào đến giờ thì quét: đọc bản ghi có cột mốc > last_cursor ở từng bảng,
 * gửi gộp 1 card hoặc tách mỗi bảng 1 card (bot.mergeCards), gửi xong mới dời mốc.
 * Bảng có periodMin > 0 thì chỉ đọc khi đến giờ và gửi hết dữ liệu mới gom được.
 * Dòng bị loại bởi điều kiện (onlyRules, skipRules) không được gửi nhưng mốc vẫn dời qua, để không bao giờ gửi lại.
 * Gửi lỗi thì lượt sau gửi lại.
 * Báo cáo ngày / tuần / tháng (bot.reports) gửi khi đến giờ hẹn; server tắt lúc đó thì gửi bù khi chạy lại.
 * Trạng thái giữ trong globalThis để không chạy trùng khi dev hot-reload.
 */
const TICK_MS = 5000;
const FETCH_LIMIT = 200;
const MAX_LOG = 30;
/** Bảng gửi theo chu kỳ đã đến giờ thì không chờ bot có chu kỳ quét dài hơn mức này */
const PERIOD_MAX_WAIT_MS = 60_000;
/** Báo cáo gửi lỗi thì chờ chừng này mới thử lại, vì mỗi lần phải tính lại số liệu */
const REPORT_RETRY_MS = 60_000;

type BotRuntime = BotStatus & {
  running: boolean;
  /** Theo id bảng: số bản ghi đã gửi trong nhóm cùng mốc bị gửi dở, để lượt sau không gửi trùng */
  partials: Map<number, { cursor: string; sent: number }>;
  /** Báo cáo nhiều card bị gửi dở: số card đã gửi của lần hẹn `at`, để không gửi trùng */
  reportParts: Map<string, { at: number; sent: number }>;
  reportRetryAt: number;
};

type Manager = {
  started: boolean;
  bots: Map<number, BotRuntime>;
  /** Hàm quét của bản code mới nhất; vòng lặp luôn gọi qua đây để dev hot-reload không chạy mãi code cũ */
  scan?: () => Promise<void>;
};

const g = globalThis as unknown as { _automateBotManager?: Manager };

function getManager(): Manager {
  return (g._automateBotManager ??= { started: false, bots: new Map() });
}

function getRuntime(id: number): BotRuntime {
  const { bots } = getManager();
  let rt = bots.get(id);
  if (!rt) {
    rt = {
      running: false,
      partials: new Map(),
      reportParts: new Map(),
      reportRetryAt: 0,
      sourceErrors: {},
      reportErrors: [],
      sentCount: 0,
      failCount: 0,
      logs: [],
    };
    bots.set(id, rt);
  }
  // Trạng thái tạo bởi bản code cũ (dev hot-reload) chưa có phần báo cáo
  rt.reportParts ??= new Map();
  rt.reportRetryAt ??= 0;
  rt.reportErrors ??= [];
  return rt;
}

/** Xóa trạng thái trong bộ nhớ khi bot bị xóa */
export function forgetBot(id: number) {
  getManager().bots.delete(id);
}

/** Bot vừa được sửa / đặt lại mốc: bỏ lỗi cũ */
export function clearBotErrors(id: number) {
  const rt = getRuntime(id);
  rt.lastError = undefined;
  rt.sourceErrors = {};
  rt.reportErrors = [];
  rt.reportRetryAt = 0;
}

export function toPublicBot(bot: AutomateBot): PublicBot {
  const { webhookUrl, ...rest } = bot;
  const { lastRunAt, lastSuccessAt, lastError, sourceErrors, reportErrors, sentCount, failCount, logs } =
    getRuntime(bot.id);
  return {
    ...rest,
    hasWebhook: webhookUrl.length > 0,
    webhookMasked: maskWebhookUrl(webhookUrl),
    status: { lastRunAt, lastSuccessAt, lastError, sourceErrors, reportErrors, sentCount, failCount, logs },
  };
}

function pushLog(rt: BotRuntime, log: BotLog) {
  rt.logs.unshift(log);
  if (rt.logs.length > MAX_LOG) rt.logs.length = MAX_LOG;
}

const sourceLabel = (s: Pick<BotSource, "dbKey" | "tableName">) => `${getDbName(s.dbKey)} · ${s.tableName}`;

/** Gửi 1 card và tạo dòng nhật ký tương ứng */
async function postCard(webhookUrl: string, card: unknown, sections: CardSection[], test?: boolean): Promise<BotLog> {
  const res = await postToWebhook(webhookUrl, card);
  const ranges = sections.map(({ rows }) => {
    if (rows.length === 0) return "-";
    const first = rows[0].cursor;
    const last = rows[rows.length - 1].cursor;
    return first === last ? first : `${first} → ${last}`;
  });
  return {
    at: new Date().toISOString(),
    source: sections.map((s) => sourceLabel(s.source)).join(" + "),
    cursor: ranges.join(" + "),
    rows: sections.reduce((sum, s) => sum + s.rows.length, 0),
    ok: res.ok,
    ms: res.ms,
    error: res.error,
    test,
  };
}

/* ---------- Dữ liệu chờ gửi của 1 bảng ---------- */

/** Các dòng rows[next..stop) đang chờ gửi; saved = mốc đang lưu trong DB; more = bảng có thể còn dữ liệu chưa đọc */
type Pending = {
  source: SavedSource;
  rows: SourceRow[];
  next: number;
  stop: number;
  saved: string;
  more: boolean;
  /** Mốc của dòng mới nhất, kể cả dòng bị bỏ qua; chỉ có khi bảng có điều kiện lọc */
  upTo?: string;
};

const isPeriodic = (s: SavedSource) => s.periodMin > 0;
const isPeriodDue = (s: SavedSource, now: number) =>
  isPeriodic(s) && (s.lastPeriodAt == null || now >= nextPeriodAt(s.periodMin, s.lastPeriodAt));

// Cột ngày giờ có thể trùng giá trị, nên các bản ghi cùng mốc được coi là 1 nhóm:
// chỉ dời mốc khi đã gửi xong cả nhóm.
const groupStart = (rows: SourceRow[], index: number) => rows.findIndex((r) => r.cursor === rows[index].cursor);
function groupEnd(rows: SourceRow[], index: number) {
  let end = index;
  while (end < rows.length && rows[end].cursor === rows[index].cursor) end++;
  return end;
}

async function loadPending(bot: AutomateBot, source: SavedSource, rt: BotRuntime): Promise<Pending | null> {
  if (source.lastCursor == null) return null;

  // Chốt mốc cuối trước khi đọc, để dòng ghi thêm trong lúc quét không bị dời mốc qua nhầm
  let upTo: string | undefined;
  if (source.onlyRules.length > 0 || source.skipRules.length > 0) {
    const newest = await fetchNewestCursor(source, source.lastCursor);
    if (newest == null) return null;
    upTo = newest;
  }
  const rows = await fetchNewRows(source, source.lastCursor, FETCH_LIMIT, upTo);

  // Mọi dòng mới đều bị bỏ qua
  if (rows.length === 0 && upTo != null) {
    await moveCursor(source.id, source.lastCursor, upTo);
    return null;
  }

  const more = rows.length === FETCH_LIMIT;

  // Nhóm cuối có thể bị LIMIT cắt ngang: để lượt sau đọc đủ
  if (more) {
    const lastGroup = groupStart(rows, rows.length - 1);
    if (lastGroup > 0) rows.length = lastGroup;
  }

  // Bỏ qua các bản ghi của nhóm đầu đã gửi ở lượt trước
  const partial = rt.partials.get(source.id);
  let next = 0;
  if (rows.length > 0 && partial?.cursor === rows[0].cursor) next = Math.min(partial.sent, groupEnd(rows, 0));

  // Gửi ngay: lấy tối đa maxPerCycle bản ghi, kéo dài tới hết nhóm cuối. Theo chu kỳ: gửi hết.
  let stop = isPeriodic(source) ? rows.length : Math.min(next + bot.maxPerCycle, rows.length);
  if (stop > next) stop = groupEnd(rows, stop - 1);

  return stop > next ? { source, rows, next, stop, saved: source.lastCursor, more, upTo } : null;
}

/** Ghi nhận `count` dòng vừa gửi thành công và dời mốc tới nhóm cuối cùng đã gửi trọn vẹn */
async function markSent(p: Pending, count: number, rt: BotRuntime) {
  p.next += count;
  const lastIndex = p.next - 1;
  const start = groupStart(p.rows, lastIndex);
  const groupDone = p.next === groupEnd(p.rows, lastIndex);
  if (groupDone) rt.partials.delete(p.source.id);
  else rt.partials.set(p.source.id, { cursor: p.rows[lastIndex].cursor, sent: p.next - start });

  const cursor = groupDone ? p.rows[lastIndex].cursor : start > 0 ? p.rows[start - 1].cursor : p.saved;
  if (cursor === p.saved) return;
  if (await moveCursor(p.source.id, p.saved, cursor)) p.saved = cursor;
  // Mốc bị đổi trong lúc gửi = người dùng vừa sửa / tắt / xóa: dừng bảng này
  else p.stop = p.next;
}

/** Đã gửi hết dữ liệu mới: dời mốc qua các dòng bị bỏ qua nằm sau dòng cuối cùng đã gửi */
async function passSkipped(p: Pending) {
  if (p.upTo == null || p.more || p.next < p.rows.length || p.upTo === p.saved) return;
  if (await moveCursor(p.source.id, p.saved, p.upTo)) p.saved = p.upTo;
}

/** Gửi hết dữ liệu chờ của các bảng trong `group` chung card (tách nhiều card nếu quá lớn). Ném lỗi nếu gửi thất bại. */
async function sendGroup(bot: AutomateBot, group: Pending[], rt: BotRuntime): Promise<number> {
  let sent = 0;
  for (;;) {
    const active = group.filter((p) => p.next < p.stop);
    if (active.length === 0) return sent;

    const { card, sections } = buildFittingCard(
      bot,
      active.map((p) => ({ source: p.source, rows: p.rows.slice(p.next, p.stop) }))
    );
    const log = await postCard(bot.webhookUrl, card, sections);
    pushLog(rt, log);
    if (!log.ok) throw new Error(`Gửi card lỗi: ${log.error ?? "không rõ"}`);

    sent += log.rows;
    rt.sentCount += log.rows;
    rt.lastSuccessAt = log.at;
    // sections là phần đầu của active, cùng thứ tự
    for (const [i, s] of sections.entries()) await markSent(active[i], s.rows.length, rt);
  }
}

/* ---------- Báo cáo ngày / tuần / tháng ---------- */

/** Các báo cáo đã đến giờ hẹn mà chưa gửi */
const dueReports = (bot: AutomateBot, now: number) =>
  bot.reports.flatMap((report) =>
    report.kinds.flatMap((kind) => {
      const key = runKey(report, kind);
      const at = lastDueAt(kind, report, now);
      const last = bot.reportRuns[key];
      return last !== undefined && at > last ? [{ report, kind, key, at }] : [];
    })
  );

/** Gửi các báo cáo đến giờ. Một báo cáo lỗi không chặn báo cáo khác. Trả về danh sách lỗi. */
async function sendDueReports(bot: AutomateBot, rt: BotRuntime): Promise<string[]> {
  const now = Date.now();
  if (now < rt.reportRetryAt) return [];
  const errors: string[] = [];
  for (const { report, kind, key, at } of dueReports(bot, now)) {
    try {
      const cards = await buildReportCards(bot, report, kind, at);
      const part = rt.reportParts.get(key);
      for (let i = part?.at === at ? part.sent : 0; i < cards.length; i++) {
        const { card, sections, about } = cards[i];
        const log = { ...(await postCard(bot.webhookUrl, card, sections)), ...about };
        pushLog(rt, log);
        if (!log.ok) throw new Error(`Gửi card lỗi: ${log.error ?? "không rõ"}`);
        rt.lastSuccessAt = log.at;
        rt.reportParts.set(key, { at, sent: i + 1 });
      }
      await markReportSent(bot.id, key, at);
      rt.reportParts.delete(key);
    } catch (e) {
      rt.failCount++;
      errors.push(`Báo cáo "${reportName(report)}": ${(e as Error).message}`);
    }
  }
  rt.reportErrors = errors;
  rt.reportRetryAt = errors.length ? now + REPORT_RETRY_MS : 0;
  return errors;
}

export type RunResult = { sent: number; failed: boolean; message?: string };

/**
 * Quét 1 lượt cho 1 bot. Không ném lỗi: lỗi được ghi vào trạng thái của bot.
 * force = quét cả các bảng gửi theo chu kỳ chưa đến giờ (nút "Quét ngay").
 */
export async function runBot(id: number, force = false): Promise<RunResult> {
  const rt = getRuntime(id);
  if (rt.running) return { sent: 0, failed: false, message: "Bot đang quét, thử lại sau ít giây." };
  rt.running = true;
  const startedAt = Date.now();
  rt.lastRunAt = new Date(startedAt).toISOString();
  let sent = 0;

  try {
    const bot = await getBot(id);
    if (!bot) return { sent, failed: true, message: "Bot không còn tồn tại." };
    if (!bot.enabled) return { sent, failed: false, message: "Bot đang tắt." };

    const errors: Record<number, string> = {};
    const messages: string[] = [];
    const addError = (sources: SavedSource[], e: unknown) => {
      const text = (e as Error).message;
      rt.failCount++;
      for (const s of sources) errors[s.id] = text;
      messages.push(`${sources.map(sourceLabel).join(" + ")}: ${text}`);
    };

    // Bảng đọc lỗi thì bỏ qua, các bảng còn lại vẫn gửi
    const pendings: Pending[] = [];
    const scanned = bot.sources.filter((s) => force || !isPeriodic(s) || isPeriodDue(s, startedAt));
    for (const source of scanned) {
      try {
        const pending = await loadPending(bot, source, rt);
        if (pending) pendings.push(pending);
      } catch (e) {
        addError([source], e);
      }
    }

    const groups = bot.mergeCards ? [pendings] : pendings.map((p) => [p]);
    for (const group of groups) {
      try {
        sent += await sendGroup(bot, group, rt);
        for (const p of group) await passSkipped(p);
      } catch (e) {
        addError(
          group.filter((p) => p.next < p.stop).map((p) => p.source),
          e
        );
      }
    }

    // Lỗi hoặc còn dữ liệu chưa đọc hết thì chưa tính là xong chu kỳ, lượt quét sau làm tiếp
    for (const s of scanned) {
      const more = pendings.some((p) => p.source === s && p.more);
      if (isPeriodic(s) && !errors[s.id] && !more) await markPeriodDone(s.id, startedAt);
    }

    messages.push(...(await sendDueReports(bot, rt)));

    rt.sourceErrors = errors;
    rt.lastError = undefined;
    return messages.length ? { sent, failed: true, message: messages.join(" | ") } : { sent, failed: false };
  } catch (e) {
    rt.lastError = `Lỗi lượt quét: ${(e as Error).message}`;
    return { sent, failed: true, message: rt.lastError };
  } finally {
    rt.running = false;
  }
}

async function scanBots() {
  try {
    const now = Date.now();
    for (const bot of await listBots()) {
      if (!bot.enabled) continue;
      const { lastRunAt, reportRetryAt } = getRuntime(bot.id);
      const elapsed = lastRunAt ? now - Date.parse(lastRunAt) : Infinity;
      // Trừ hao 1 giây vì timer không chạy đúng tuyệt đối
      const intervalMs = bot.intervalSec * 1000 - 1000;
      const instantDue = elapsed >= intervalMs && !bot.sources.every(isPeriodic);
      const periodDue =
        elapsed >= Math.min(intervalMs, PERIOD_MAX_WAIT_MS) && bot.sources.some((s) => isPeriodDue(s, now));
      // Không await để bot chậm không chặn bot khác
      const reportDue = now >= reportRetryAt && dueReports(bot, now).length > 0;
      if (instantDue || periodDue || reportDue) void runBot(bot.id);
    }
  } catch (e) {
    console.error("[automate-bots] Không đọc được danh sách bot:", (e as Error).message);
  }
}

async function tick() {
  await getManager().scan?.();
  setTimeout(tick, TICK_MS);
}

/**
 * Gọi khi server khởi động (instrumentation) và mỗi lần trang tải danh sách bot.
 * Vòng lặp chỉ tạo 1 lần / process; các lần gọi sau chỉ cập nhật hàm quét.
 */
export function startAutomateBots() {
  const manager = getManager();
  manager.scan = scanBots;
  if (manager.started) return;
  manager.started = true;
  setTimeout(tick, 3000);
  console.log("[automate-bots] scheduler started");
}

type SampleInput = { design: CardDesign; sources: BotSource[]; mergeCards: boolean; reports: Report[] };

/** Dựng card từ bản ghi mới nhất của từng bảng, theo đúng chế độ gộp / tách, và các báo cáo tính tại thời điểm này */
async function buildSampleCards({ design, sources, mergeCards, reports }: SampleInput, isTest: boolean) {
  const errors: string[] = [];
  const ready: CardSection[] = [];
  for (const source of sources) {
    try {
      const row = await fetchLatestRow(source);
      ready.push({ source, rows: row ? [row] : [] });
    } catch (e) {
      errors.push(`${source.tableName}: ${(e as Error).message}`);
    }
  }

  const cards: (ReturnType<typeof buildFittingCard> & { about?: { source: string; cursor: string } })[] = [];
  for (const group of mergeCards ? [ready] : ready.map((s) => [s])) {
    let rest = group;
    while (rest.length > 0) {
      const built = buildFittingCard(design, rest, isTest);
      cards.push(built);
      rest = rest.slice(built.sections.length); // mỗi bảng chỉ có tối đa 1 dòng nên không bị cắt giữa chừng
    }
  }

  for (const report of reports) {
    for (const kind of report.kinds) {
      try {
        cards.push(...(await buildReportCards(design, report, kind, Date.now(), isTest)));
      } catch (e) {
        errors.push(`Báo cáo "${reportName(report)}": ${(e as Error).message}`);
        break; // các loại còn lại của báo cáo này cũng sẽ lỗi giống vậy
      }
    }
  }
  return { cards, errors };
}

/** Gửi thử lên Teams, không thay đổi mốc */
export async function sendTest(webhookUrl: string, input: SampleInput, botId?: number) {
  const { cards, errors } = await buildSampleCards(input, true);
  let sent = 0;
  for (const { card, sections, about } of cards) {
    const log = { ...(await postCard(webhookUrl, card, sections, true)), ...about };
    if (botId != null) pushLog(getRuntime(botId), log);
    if (log.ok) sent++;
    else errors.push(`${log.source}: ${log.error ?? "không rõ"}`);
  }
  return { sent, errors };
}

/** Nội dung card để xem trước trên web, không gửi gì ra ngoài */
export async function buildPreview(input: SampleInput) {
  const { cards, errors } = await buildSampleCards(input, false);
  return { cards: cards.map(({ card }) => ({ body: card.attachments[0].content.body, html: card.html })), errors };
}
