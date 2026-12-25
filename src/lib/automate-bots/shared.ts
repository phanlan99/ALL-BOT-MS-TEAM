import type { DbKey } from "../db-pool";

/** Kiểu dữ liệu + hằng số dùng chung cho cả server và giao diện (không chứa code DB). */

export const BOT_LIMITS = {
  intervalSec: { min: 5, max: 3600, default: 10 },
  maxPerCycle: { min: 1, max: 50, default: 10 },
  columns: 30,
  /** Nhiều cột hơn mức này thì bảng trên Teams bị chật, khó đọc */
  readableColumns: 8,
  name: 100,
};

/** Cột làm mốc phải là số nguyên hoặc ngày giờ (giá trị tăng dần theo dữ liệu mới) */
export function isCursorType(columnType: string) {
  return /^(tinyint|smallint|mediumint|int|bigint|datetime|timestamp)\b/i.test(columnType);
}

export function isDateType(columnType: string) {
  return /^(datetime|timestamp)\b/i.test(columnType);
}

export type BotSource = {
  dbKey: DbKey;
  tableName: string;
  columns: string[];
  cursorColumn: string;
};

export type AutomateBot = BotSource & {
  id: number;
  name: string;
  enabled: boolean;
  webhookUrl: string;
  intervalSec: number;
  maxPerCycle: number;
  /** Giá trị cột mốc của bản ghi cuối cùng đã gửi (null = chưa khởi tạo) */
  lastCursor: string | null;
};

export type BotInput = Partial<Omit<AutomateBot, "id" | "lastCursor">>;

export type BotLog = {
  at: string;
  /** Mốc của bản ghi, hoặc khoảng "đầu → cuối" khi tin có nhiều bản ghi */
  cursor: string | null;
  /** Số bản ghi trong tin */
  rows?: number;
  ok: boolean;
  ms: number;
  error?: string;
  test?: boolean;
};

export type BotStatus = {
  lastRunAt?: string;
  lastSuccessAt?: string;
  lastError?: string;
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
