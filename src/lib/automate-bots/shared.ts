import type { DbKey } from "../db-pool";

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
};

/** Cột làm mốc phải là số nguyên hoặc ngày giờ (giá trị tăng dần theo dữ liệu mới) */
export function isCursorType(columnType: string) {
  return /^(tinyint|smallint|mediumint|int|bigint|datetime|timestamp)\b/i.test(columnType);
}

export function isDateType(columnType: string) {
  return /^(datetime|timestamp)\b/i.test(columnType);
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

export const CARD_LAYOUTS = [
  { key: "scroll", label: "Bảng kéo ngang (cần chỉnh flow 1 lần)" },
  { key: "auto", label: "Card tự động (máy tính: bảng, điện thoại: danh sách)" },
  { key: "table", label: "Card luôn là bảng" },
  { key: "list", label: "Card luôn là danh sách" },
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

/** 1 bảng mà bot theo dõi */
export type BotSource = {
  /** Tên hiển thị thay cho tên cột trong database; không có = dùng tên cột */
  columnLabels: Record<string, string>;
  /** Tiêu đề hiện phía trên bảng trong card; rỗng = không hiện */
  title: string;
  dbKey: DbKey;
  tableName: string;
  columns: string[];
  cursorColumn: string;
};

export type SavedSource = BotSource & {
  id: number;
  /** Giá trị cột mốc của bản ghi cuối cùng đã gửi (null = bot đang tắt) */
  lastCursor: string | null;
};

export type AutomateBot = {
  id: number;
  name: string;
  enabled: boolean;
  webhookUrl: string;
  intervalSec: number;
  /** Số dòng tối đa mỗi lượt quét, tính riêng cho từng bảng */
  maxPerCycle: number;
  /** true = gộp dữ liệu mới của các bảng vào 1 card; false = mỗi bảng 1 card */
  mergeCards: boolean;
  cardStyle: CardStyle;
  sources: SavedSource[];
};

/** id có giá trị = bảng đã lưu trước đó (để giữ mốc đang chạy) */
export type SourceInput = BotSource & { id?: number };

export type BotInput = Partial<Omit<AutomateBot, "id" | "sources">> & { sources?: SourceInput[] };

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
