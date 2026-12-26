import type { RowDataPacket } from "mysql2/promise";
import { getPool, type DbKey } from "../db-pool";
import { BOT_LIMITS, isCursorType, isDateType, valueMapKey, type BotSource, type RowFilters } from "./shared";

/** Đọc dữ liệu từ bảng nguồn mà bot theo dõi. Chỉ SELECT, không ghi vào bảng nguồn. */

export type SourceRow = { cursor: string; values: Record<string, unknown> };

const CURSOR_ALIAS = "__bot_cursor";

/** Tên bảng/cột không truyền được bằng tham số "?" nên phải tự bọc và escape */
export function quoteId(name: string) {
  if (name.includes("?")) throw new Error(`Không hỗ trợ tên có dấu "?": ${name}`);
  return "`" + name.replace(/`/g, "``") + "`";
}

export async function loadColumnTypes(dbKey: DbKey, tableName: string): Promise<Map<string, string>> {
  const [rows] = await getPool(dbKey).query<RowDataPacket[]>(
    `SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [tableName]
  );
  return new Map(rows.map((r) => [String(r.name), String(r.type)]));
}

/** Các cột dùng trong điều kiện, có thể không nằm trong các cột gửi đi */
export const filterColumns = ({ onlyRules, skipRules }: RowFilters) => [...onlyRules, ...skipRules].map((r) => r.column);

/** Kiểm tra giới hạn của điều kiện lọc và nội dung cần đổi. Ném lỗi nếu không hợp lệ. */
export function validateFilters({ onlyRules, skipRules, valueMaps }: RowFilters) {
  const rules = [...onlyRules, ...skipRules];
  if (Math.max(onlyRules.length, skipRules.length) > BOT_LIMITS.rules) {
    throw new Error(`Mỗi bảng có tối đa ${BOT_LIMITS.rules} điều kiện mỗi loại.`);
  }
  for (const { column, values } of rules) {
    if (values.length > BOT_LIMITS.ruleValues) {
      throw new Error(`Cột "${column}" có tối đa ${BOT_LIMITS.ruleValues} giá trị trong 1 điều kiện.`);
    }
    if (values.some((v) => v.length > BOT_LIMITS.ruleValue)) {
      throw new Error(`Giá trị điều kiện của cột "${column}" dài tối đa ${BOT_LIMITS.ruleValue} ký tự.`);
    }
  }

  if (valueMaps.length > BOT_LIMITS.valueMaps) {
    throw new Error(`Mỗi bảng đổi nội dung tối đa ${BOT_LIMITS.valueMaps} giá trị.`);
  }
  const mapped = new Set<string>();
  for (const { column, from, to } of valueMaps) {
    if (Math.max(from.length, to.length) > BOT_LIMITS.ruleValue) {
      throw new Error(`Nội dung cần đổi của cột "${column}" dài tối đa ${BOT_LIMITS.ruleValue} ký tự.`);
    }
    const key = valueMapKey(column, from);
    if (mapped.has(key)) throw new Error(`Cột "${column}": giá trị "${from}" được đổi 2 lần, hãy xóa bớt 1 dòng.`);
    mapped.add(key);
  }
}

/** Kiểm tra bảng/cột có thật trong database. Ném lỗi nếu không hợp lệ. */
export async function validateSource(source: BotSource) {
  if (!source.tableName) throw new Error("Chưa chọn bảng.");
  if (source.columns.length === 0) throw new Error("Phải chọn ít nhất 1 cột để gửi.");
  if (source.columns.length > BOT_LIMITS.columns) throw new Error(`Chỉ gửi được tối đa ${BOT_LIMITS.columns} cột.`);
  if (!source.cursorColumn) throw new Error("Chưa chọn cột nhận biết dữ liệu mới.");

  validateFilters(source);

  const types = await loadColumnTypes(source.dbKey, source.tableName);
  if (types.size === 0) throw new Error(`Không tìm thấy bảng "${source.tableName}".`);

  const used = new Set([...source.columns, source.cursorColumn, ...filterColumns(source)]);
  const missing = [...used].filter((c) => !types.has(c));
  if (missing.length) throw new Error(`Bảng "${source.tableName}" không có cột: ${missing.join(", ")}.`);
  if (!isCursorType(types.get(source.cursorColumn)!)) {
    throw new Error("Cột nhận biết dữ liệu mới phải là kiểu số nguyên hoặc ngày giờ.");
  }
  return { cursorIsDate: isDateType(types.get(source.cursorColumn)!) };
}

/** Mốc hiện tại = giá trị lớn nhất của cột mốc. Bảng trống thì trả về mốc nhỏ nhất. */
export async function getLatestCursor(source: BotSource): Promise<string> {
  const { cursorIsDate } = await validateSource(source);
  const [rows] = await getPool(source.dbKey).query<RowDataPacket[]>(
    `SELECT CAST(MAX(${quoteId(source.cursorColumn)}) AS CHAR) AS latest FROM ${quoteId(source.tableName)}`
  );
  return rows[0]?.latest ?? (cursorIsDate ? "1970-01-02 00:00:00" : "0");
}

function selectList(source: BotSource) {
  return [
    ...source.columns.map(quoteId),
    `CAST(${quoteId(source.cursorColumn)} AS CHAR) AS ${quoteId(CURSOR_ALIAS)}`,
  ].join(", ");
}

/**
 * Điều kiện SQL chỉ giữ các dòng cần gửi, nối sau WHERE. So sánh dạng chữ để dùng được cho mọi kiểu cột.
 * Ô NULL không khớp giá trị nào: bị loại bởi onlyRules, không bị loại bởi skipRules.
 */
export function rowFilter({ onlyRules, skipRules }: RowFilters) {
  const text = (column: string) => `TRIM(CAST(${quoteId(column)} AS CHAR))`;
  return {
    sql: [
      ...onlyRules.map((r) => ` AND ${text(r.column)} IN (?)`),
      ...skipRules.map((r) => ` AND COALESCE(${text(r.column)} NOT IN (?), TRUE)`),
    ].join(""),
    params: [...onlyRules, ...skipRules].map((r) => r.values),
  };
}

const toSourceRow = (row: RowDataPacket): SourceRow => ({ cursor: String(row[CURSOR_ALIAS]), values: row });

/** Mốc lớn nhất sau `after`, tính cả dòng bị bỏ qua; null = không có dữ liệu mới */
export async function fetchNewestCursor(source: BotSource, after: string): Promise<string | null> {
  const cursor = quoteId(source.cursorColumn);
  const [rows] = await getPool(source.dbKey).query<RowDataPacket[]>(
    `SELECT CAST(MAX(${cursor}) AS CHAR) AS latest FROM ${quoteId(source.tableName)} WHERE ${cursor} > ?`,
    [after]
  );
  return rows[0]?.latest ?? null;
}

/** Các dòng mới cần gửi (đã lọc theo điều kiện). upTo = chỉ đọc đến mốc này */
export async function fetchNewRows(source: BotSource, after: string, limit: number, upTo?: string): Promise<SourceRow[]> {
  const cursor = quoteId(source.cursorColumn);
  const filter = rowFilter(source);
  const [rows] = await getPool(source.dbKey).query<RowDataPacket[]>(
    `SELECT ${selectList(source)} FROM ${quoteId(source.tableName)}
      WHERE ${cursor} > ?${upTo == null ? "" : ` AND ${cursor} <= ?`}${filter.sql} ORDER BY ${cursor} ASC LIMIT ?`,
    [after, ...(upTo == null ? [] : [upTo]), ...filter.params, limit]
  );
  return rows.map(toSourceRow);
}

/** Dòng mới nhất thỏa điều kiện gửi, dùng để xem trước / gửi thử */
export async function fetchLatestRow(source: BotSource): Promise<SourceRow | null> {
  await validateSource(source);
  const filter = rowFilter(source);
  const cursor = quoteId(source.cursorColumn);
  const [rows] = await getPool(source.dbKey).query<RowDataPacket[]>(
    `SELECT ${selectList(source)} FROM ${quoteId(source.tableName)}
      WHERE ${cursor} IS NOT NULL${filter.sql} ORDER BY ${cursor} DESC LIMIT 1`,
    filter.params
  );
  return rows[0] ? toSourceRow(rows[0]) : null;
}
