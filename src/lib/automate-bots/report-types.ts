import type { DbKey } from "../db-pool";
import { toColumnLabels, toRowRules, toTableColor, toValueMaps, type RowFilters, type TableColor } from "./shared";

/** Báo cáo ngày / tuần / tháng: kiểu dữ liệu và cách tính lịch, dùng chung cho server và giao diện. */

export const REPORT_LIMITS = {
  /** Số báo cáo của 1 bot */
  reports: 10,
  /** Số bảng thống kê trong 1 báo cáo */
  sections: 10,
  /** Số cột của 1 bảng thống kê */
  columns: 5,
  /** Số trường hợp của 1 bảng thống kê */
  cases: 50,
  title: 100,
  value: 100,
};

export const REPORT_KINDS = [
  { key: "day", label: "Ngày" },
  { key: "week", label: "Tuần" },
  { key: "month", label: "Tháng" },
] as const;

export type ReportKind = (typeof REPORT_KINDS)[number]["key"];

export const WEEKDAYS = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"];

/** 1 bảng thống kê trong tin báo cáo: đếm số dòng theo giá trị của các cột */
export type ReportSection = {
  /** Tiêu đề phía trên bảng; rỗng = không hiện */
  title: string;
  headerColor: TableColor;
  columns: string[];
  columnLabels: Record<string, string>;
  /**
   * Mỗi trường hợp là danh sách giá trị cùng thứ tự với columns; giá trị rỗng = không xét cột đó.
   * Không có trường hợp nào = tự liệt kê mọi giá trị đang có.
   */
  cases: string[][];
};

/** onlyRules, skipRules lọc dòng trước khi đếm; valueMaps đổi chữ trong mọi bảng thống kê */
export type Report = RowFilters & {
  /** Không đổi khi sửa, dùng để nhớ lần gửi gần nhất */
  id: string;
  title: string;
  dbKey: DbKey;
  tableName: string;
  /** Cột ngày giờ để biết dòng thuộc ngày / tuần / tháng nào */
  timeColumn: string;
  kinds: ReportKind[];
  /** previous = trọn ngày / tuần / tháng trước; current = từ đầu kỳ này đến giờ gửi */
  range: "previous" | "current";
  /** "HH:MM" giờ Việt Nam */
  sendTime: string;
  /** 1 = thứ 2 ... 7 = chủ nhật */
  weekday: number;
  /** Tháng ngắn hơn thì gửi vào ngày cuối tháng */
  monthDay: number;
  sections: ReportSection[];
};

export const isTimeType = (columnType: string) => /^(date|datetime|timestamp)\b/i.test(columnType);
export const isSendTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

/** Đọc báo cáo từ JSON (API hoặc DB); trường sai kiểu thì dùng mặc định, validateReport() kiểm tra phần còn lại */
export function toReports(value: unknown): Report[] {
  const text = (x: unknown) => (typeof x === "string" ? x.trim() : "");
  const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
  const int = (x: unknown, min: number, max: number) => Math.min(Math.max(Math.round(Number(x)) || min, min), max);

  return list(value).map((item, i) => {
    const v = (item ?? {}) as Record<string, unknown>;
    const kinds = list(v.kinds);
    const sections = list(v.sections).map((sectionItem) => {
      const s = (sectionItem ?? {}) as Record<string, unknown>;
      const columns = [...new Set(list(s.columns).map(String))];
      return {
        title: text(s.title),
        headerColor: toTableColor(s.headerColor),
        columns,
        columnLabels: toColumnLabels(s.columnLabels, columns),
        cases: list(s.cases)
          .map((c) => columns.map((_, k) => text(list(c)[k]).normalize("NFC")))
          .filter((c) => c.some(Boolean)),
      };
    });
    return {
      id: text(v.id) || `r${i}`,
      title: text(v.title),
      dbKey: text(v.dbKey) as DbKey,
      tableName: typeof v.tableName === "string" ? v.tableName : "",
      timeColumn: typeof v.timeColumn === "string" ? v.timeColumn : "",
      kinds: REPORT_KINDS.map((k) => k.key).filter((k) => kinds.includes(k)),
      range: v.range === "current" ? "current" : "previous",
      sendTime: text(v.sendTime),
      weekday: int(v.weekday, 1, 7),
      monthDay: int(v.monthDay, 1, 31),
      sections,
      onlyRules: toRowRules(v.onlyRules),
      skipRules: toRowRules(v.skipRules),
      valueMaps: toValueMaps(v.valueMaps, sections.flatMap((s) => s.columns)),
    };
  });
}

/* ---------- Lịch gửi và khoảng thời gian (giờ Việt Nam, UTC+7) ---------- */

const DAY_MS = 86_400_000;
const TIMEZONE_MS = 7 * 3_600_000;

type Schedule = Pick<Report, "sendTime" | "weekday" | "monthDay">;

/** Các hàm dưới tính trên "giờ địa phương": ms đã cộng múi giờ, đọc bằng các hàm getUTC... */
const dayStart = (local: number) => Math.floor(local / DAY_MS) * DAY_MS;
/** Tuần bắt đầu từ thứ 2 */
const weekStart = (local: number) => dayStart(local) - ((new Date(local).getUTCDay() + 6) % 7) * DAY_MS;
function monthStart(local: number, offset = 0) {
  const d = new Date(local);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1);
}

/** Giờ hẹn gửi gần nhất không muộn hơn `now` */
export function lastDueAt(kind: ReportKind, { sendTime, weekday, monthDay }: Schedule, now: number): number {
  const local = now + TIMEZONE_MS;
  const [hour, minute] = sendTime.split(":").map(Number);
  const time = (hour * 60 + minute) * 60_000;
  const inMonth = (offset: number) => {
    const start = monthStart(local, offset);
    const days = (monthStart(local, offset + 1) - start) / DAY_MS;
    return start + (Math.min(monthDay, days) - 1) * DAY_MS + time;
  };

  let due: number;
  if (kind === "day") {
    due = dayStart(local) + time;
    if (due > local) due -= DAY_MS;
  } else if (kind === "week") {
    due = weekStart(local) + (weekday - 1) * DAY_MS + time;
    if (due > local) due -= 7 * DAY_MS;
  } else {
    due = inMonth(0);
    if (due > local) due = inMonth(-1);
  }
  return due - TIMEZONE_MS;
}

/** Giờ hẹn gửi kế tiếp sau `now` */
export function nextDueAt(kind: ReportKind, schedule: Schedule, now: number): number {
  // Hai lần gửi cách nhau tối đa 31 ngày
  for (let day = 1; day <= 31; day++) {
    const due = lastDueAt(kind, schedule, now + day * DAY_MS);
    if (due > now) return due;
  }
  return lastDueAt(kind, schedule, now + 32 * DAY_MS);
}

/** Khoảng dữ liệu [from, to) của báo cáo gửi lúc `at`, dạng chữ để so sánh trong SQL, kèm chữ hiển thị */
export function reportPeriod(kind: ReportKind, range: Report["range"], at: number) {
  const local = at + TIMEZONE_MS;
  const startOf = { day: dayStart, week: weekStart, month: (x: number) => monthStart(x) }[kind];
  const current = startOf(local);
  const from = range === "current" ? current : startOf(current - 1);
  const to = range === "current" ? local : current;

  const sql = (x: number) => new Date(x).toISOString().slice(0, 19).replace("T", " ");
  const date = (x: number) => sql(x).slice(0, 10).split("-").reverse().join("/");
  const label = {
    day: `Ngày ${date(from)}`,
    week: `Tuần ${date(from)} – ${date(from + 6 * DAY_MS)}`,
    month: `Tháng ${date(from).slice(3)}`,
  }[kind];
  return {
    from: sql(from),
    to: sql(to),
    label: range === "current" ? `${label} (tính đến ${sql(to).slice(11, 16)} ${date(to)})` : label,
  };
}

/** Lần gửi gần nhất theo "id báo cáo/loại" (ms) */
export type ReportRuns = Record<string, number>;
export const runKey = (report: Pick<Report, "id">, kind: ReportKind) => `${report.id}/${kind}`;

/**
 * Mốc gửi sau khi lưu bot. Báo cáo mới, đổi lịch hoặc bot vừa bật lại thì tính từ bây giờ (không gửi bù);
 * còn lại giữ mốc cũ. previous = null khi bot trước đó đang tắt / chưa có.
 */
export function planReportRuns(
  reports: Report[],
  previous: { reports: Report[]; runs: ReportRuns } | null,
  now: number
): ReportRuns {
  const runs: ReportRuns = {};
  for (const r of reports) {
    const old = previous?.reports.find((o) => o.id === r.id);
    const sameSchedule =
      !!old && old.sendTime === r.sendTime && old.weekday === r.weekday && old.monthDay === r.monthDay;
    for (const kind of r.kinds) {
      const key = runKey(r, kind);
      runs[key] = (sameSchedule ? previous?.runs[key] : undefined) ?? now;
    }
  }
  return runs;
}
