import type { DbKey } from "../db-pool";
import type { Report, ReportRuns } from "./report-types";

/** Kiểu dữ liệu + hằng số dùng chung cho cả server và giao diện (không chứa code DB). */

export const BOT_LIMITS = {
  intervalSec: { min: 5, max: 3600, default: 10 },
  maxPerCycle: { min: 1, max: 50, default: 10 },
  /** Số bảng tối đa của 1 bot */
  sources: 10,
  /** Số cột tối đa của 1 bảng */
  columns: 30,
  /** Nhiều cột hơn mức này thì bảng trên Teams bị chật, khó đọc */
  readableColumns: 8,
  name: 100,
  title: 100,
  columnLabel: 50,
  /** Dòng phụ và ghi chú cuối card */
  cardText: 200,
  /** Số điều kiện mỗi loại (chỉ gửi khi / bỏ qua) của 1 bảng */
  rules: 10,
  /** Số giá trị của 1 điều kiện */
  ruleValues: 200,
  /** Độ dài 1 giá trị */
  ruleValue: 100,
  /** Số giá trị cần đổi nội dung của 1 bảng */
  valueMaps: 200,
};

/** Cột làm mốc phải là số nguyên hoặc ngày giờ (giá trị tăng dần theo dữ liệu mới) */
export function isCursorType(columnType: string) {
  return /^(tinyint|smallint|mediumint|int|bigint|datetime|timestamp)\b/i.test(columnType);
}

export function isDateType(columnType: string) {
  return /^(datetime|timestamp)\b/i.test(columnType);
}

/* ---------- Gửi theo chu kỳ ---------- */

/** Các chu kỳ có sẵn trên giao diện (phút); người dùng cũng có thể tự nhập */
export const PERIOD_OPTIONS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 240, 480, 720, 1440];
export const DEFAULT_PERIOD_MIN = 30;
export const MAX_PERIOD_MIN = 1440;

/** Chu kỳ gửi hợp lệ: số phút nguyên, từ 1 phút đến 1 ngày */
export const isValidPeriod = (min: number) => Number.isInteger(min) && min >= 1 && min <= MAX_PERIOD_MIN;

export const formatPeriod = (min: number) => (min % 60 === 0 ? `${min / 60} giờ` : `${min} phút`);

const MINUTE_MS = 60_000;
/** Giờ Việt Nam (UTC+7), để chu kỳ tính từ 0 giờ theo giờ địa phương */
const TIMEZONE_MS = 7 * 60 * MINUTE_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;

/**
 * Giờ gửi kế tiếp sau thời điểm `after`, canh theo đồng hồ (30 phút → :00 và :30).
 * Mỗi ngày tính lại từ 0:00, nên chu kỳ không chia hết 24 giờ (VD 50 phút) vẫn có giờ gửi giống nhau mọi ngày.
 * Nhờ vậy các bảng cùng chu kỳ luôn đến giờ cùng lúc và gộp được vào 1 tin.
 */
export function nextPeriodAt(periodMin: number, after: number): number {
  const period = periodMin * MINUTE_MS;
  const local = after + TIMEZONE_MS;
  const dayStart = Math.floor(local / DAY_MS) * DAY_MS;
  const next = (Math.floor((local - dayStart) / period) + 1) * period;
  return dayStart + Math.min(next, DAY_MS) - TIMEZONE_MS;
}

/* ---------- Thiết kế card ---------- */

/** Màu phần đầu card = "style" có sẵn của Adaptive Card (Teams không cho đặt mã màu tùy ý) */
export const HEADER_COLORS = [
  { key: "emphasis", label: "Xám" },
  { key: "accent", label: "Xanh dương" },
  { key: "good", label: "Xanh lá" },
  { key: "warning", label: "Vàng" },
  { key: "attention", label: "Đỏ" },
] as const;

export type HeaderColor = (typeof HEADER_COLORS)[number]["key"];

/** Màu riêng của 1 bảng; rỗng = theo màu chung của card */
export type TableColor = HeaderColor | "";
export const toTableColor = (value: unknown): TableColor => HEADER_COLORS.find((c) => c.key === value)?.key ?? "";

export const CARD_LAYOUTS = [
  { key: "scroll", label: "Bảng kéo ngang", hint: "Hợp với bảng nhiều cột. Cần chỉnh flow Power Automate 1 lần." },
  { key: "auto", label: "Tự động", hint: "Máy tính hiện dạng bảng, điện thoại hiện dạng danh sách." },
  { key: "table", label: "Bảng", hint: "Luôn hiện dạng bảng trên mọi thiết bị." },
  { key: "list", label: "Danh sách", hint: "Luôn hiện dạng danh sách trên mọi thiết bị." },
] as const;

export type CardLayout = (typeof CARD_LAYOUTS)[number]["key"];

export type CardStyle = {
  layout: CardLayout;
  headerColor: HeaderColor;
  /** Dòng phụ dưới tên bot; rỗng = không hiện */
  subtitle: string;
  /** Hiện "2 bảng · 5 dòng" */
  showCount: boolean;
  /** Hiện giờ gửi */
  showTime: boolean;
  /** Hiện đường kẻ giữa các ô */
  gridLines: boolean;
  /** Ghi chú cuối card; rỗng = không hiện */
  footer: string;
};

export const DEFAULT_CARD_STYLE: CardStyle = {
  layout: "scroll",
  headerColor: "emphasis",
  subtitle: "",
  showCount: true,
  showTime: false,
  gridLines: true,
  footer: "",
};

/** Đọc thiết kế từ JSON (API hoặc DB); trường thiếu / sai kiểu thì dùng mặc định */
export function toCardStyle(value: unknown): CardStyle {
  const v = (value ?? {}) as Record<string, unknown>;
  const d = DEFAULT_CARD_STYLE;
  const text = (x: unknown) => (typeof x === "string" ? x.trim().slice(0, BOT_LIMITS.cardText) : "");
  const bool = (x: unknown, fallback: boolean) => (typeof x === "boolean" ? x : fallback);
  return {
    layout: CARD_LAYOUTS.find((l) => l.key === v.layout)?.key ?? d.layout,
    headerColor: HEADER_COLORS.find((c) => c.key === v.headerColor)?.key ?? d.headerColor,
    subtitle: text(v.subtitle),
    showCount: bool(v.showCount, d.showCount),
    showTime: bool(v.showTime, d.showTime),
    gridLines: bool(v.gridLines, d.gridLines),
    footer: text(v.footer),
  };
}

/** Tên hiển thị của cột: chỉ giữ cột đang chọn và có nhập tên */
export function toColumnLabels(value: unknown, columns: string[]): Record<string, string> {
  const v = (value ?? {}) as Record<string, unknown>;
  return Object.fromEntries(
    columns.flatMap((c) => {
      const label = v[c];
      return typeof label === "string" && label.trim() ? [[c, label.trim().slice(0, BOT_LIMITS.columnLabel)]] : [];
    })
  );
}

/** Điều kiện lọc dòng: khớp khi cột `column` bằng một trong `values` */
export type RowRule = { column: string; values: string[] };

/** Đọc điều kiện từ JSON (API hoặc DB): gộp điều kiện trùng cột, bỏ giá trị rỗng / trùng và điều kiện chưa nhập đủ */
export function toRowRules(value: unknown): RowRule[] {
  const byColumn = new Map<string, Set<string>>();
  for (const item of Array.isArray(value) ? value : []) {
    const { column, values } = (item ?? {}) as Record<string, unknown>;
    if (typeof column !== "string" || !column || !Array.isArray(values)) continue;
    const set = byColumn.get(column) ?? new Set<string>();
    for (const v of values) if (String(v).trim()) set.add(String(v).trim());
    if (set.size) byColumn.set(column, set);
  }
  return [...byColumn].map(([column, set]) => ({ column, values: [...set] }));
}

/** Đổi nội dung hiển thị: ô của cột `column` có giá trị `from` thì gửi lên Teams là `to` */
export type ValueMap = { column: string; from: string; to: string };

/** Đọc từ JSON (API hoặc DB): bỏ dòng chưa nhập đủ và cột không gửi */
export function toValueMaps(value: unknown, columns: string[]): ValueMap[] {
  return (Array.isArray(value) ? value : []).flatMap((item) => {
    const v = (item ?? {}) as Record<string, unknown>;
    const [column, from, to] = [v.column, v.from, v.to].map((x) => (typeof x === "string" ? x : ""));
    return columns.includes(column) && from.trim() && to.trim() ? [{ column, from: from.trim(), to: to.trim() }] : [];
  });
}

/** Khóa so sánh giá trị gốc: không phân biệt hoa thường, khoảng trắng 2 đầu và cách gõ dấu tiếng Việt */
export const valueMapKey = (column: string, value: string) =>
  JSON.stringify([column, value.trim().normalize("NFC").toLowerCase()]);

/** Hàm đổi nội dung 1 ô theo danh sách; không có trong danh sách thì giữ nguyên */
export function valueMapper(maps: ValueMap[]) {
  const byKey = new Map(maps.map((m) => [valueMapKey(m.column, m.from), m.to]));
  return (column: string, text: string) => byKey.get(valueMapKey(column, text)) ?? text;
}

/** Lọc dòng và đổi nội dung, dùng chung cho bảng dữ liệu và báo cáo */
export type RowFilters = {
  /** Chỉ gửi dòng khớp tất cả điều kiện; rỗng = gửi mọi dòng */
  onlyRules: RowRule[];
  /** Dòng khớp bất kỳ điều kiện nào thì không gửi (ưu tiên hơn onlyRules) */
  skipRules: RowRule[];
  /** Đổi nội dung hiển thị trên Teams; không ảnh hưởng onlyRules, skipRules */
  valueMaps: ValueMap[];
};

/** 1 bảng mà bot theo dõi */
export type BotSource = RowFilters & {
  /** Tên hiển thị thay cho tên cột trong database; không có = dùng tên cột */
  columnLabels: Record<string, string>;
  /** Tiêu đề hiện phía trên bảng trong card; rỗng = không hiện */
  title: string;
  headerColor: TableColor;
  dbKey: DbKey;
  tableName: string;
  columns: string[];
  cursorColumn: string;
  /** 0 = gửi ngay khi có dữ liệu mới; > 0 = gom dữ liệu mới, gửi mỗi N phút */
  periodMin: number;
};

export type SavedSource = BotSource & {
  id: number;
  /** Giá trị cột mốc của bản ghi cuối cùng đã gửi (null = bot đang tắt) */
  lastCursor: string | null;
  /** Lần gần nhất hoàn tất 1 chu kỳ (ms); chỉ dùng khi periodMin > 0 */
  lastPeriodAt: number | null;
};

export type AutomateBot = {
  id: number;
  name: string;
  enabled: boolean;
  webhookUrl: string;
  intervalSec: number;
  /** Số dòng tối đa mỗi lượt quét của từng bảng gửi ngay (bảng gửi theo chu kỳ thì gửi hết) */
  maxPerCycle: number;
  /** true = gộp dữ liệu mới của các bảng vào 1 card; false = mỗi bảng 1 card */
  mergeCards: boolean;
  cardStyle: CardStyle;
  /** Có thể rỗng nếu bot chỉ gửi báo cáo */
  sources: SavedSource[];
  /** Báo cáo ngày / tuần / tháng */
  reports: Report[];
  reportRuns: ReportRuns;
};

/** id có giá trị = bảng đã lưu trước đó (để giữ mốc đang chạy) */
export type SourceInput = BotSource & { id?: number };

export type BotInput = Partial<Omit<AutomateBot, "id" | "sources" | "reportRuns">> & { sources?: SourceInput[] };

export type BotLog = {
  at: string;
  /** "Database · Bảng", card gộp thì nối bằng " + " */
  source: string;
  /** Mốc của bản ghi, hoặc khoảng "đầu → cuối" khi có nhiều bản ghi; card gộp thì nối bằng " + " */
  cursor: string | null;
  /** Số bản ghi trong tin */
  rows: number;
  ok: boolean;
  ms: number;
  error?: string;
  test?: boolean;
};

export type BotStatus = {
  lastRunAt?: string;
  lastSuccessAt?: string;
  /** Lỗi chung của cả bot */
  lastError?: string;
  /** Lỗi của từng bảng, theo id bảng */
  sourceErrors: Record<number, string>;
  /** Lỗi của các báo cáo đến giờ mà chưa gửi được */
  reportErrors: string[];
  sentCount: number;
  failCount: number;
  logs: BotLog[];
};

/** Bản an toàn trả về trình duyệt: không có URL webhook nguyên văn */
export type PublicBot = Omit<AutomateBot, "webhookUrl"> & {
  hasWebhook: boolean;
  webhookMasked: string;
  status: BotStatus;
};
