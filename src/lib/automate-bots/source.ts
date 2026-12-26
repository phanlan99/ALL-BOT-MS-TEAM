import type { RowDataPacket } from "mysql2/promise";
import { getPool, type DbKey } from "../db-pool";
import { BOT_LIMITS, isCursorType, isDateType, type BotSource } from "./shared";

/** Đọc dữ liệu từ bảng nguồn mà bot theo dõi. Chỉ SELECT, không ghi vào bảng nguồn. */

export type SourceRow = { cursor: string; values: Record<string, unknown> };

const CURSOR_ALIAS = "__bot_cursor";

/** Tên bảng/cột không truyền được bằng tham số "?" nên phải tự bọc và escape */
function quoteId(name: string) {
  if (name.includes("?")) throw new Error(`Không hỗ trợ tên có dấu "?": ${name}`);
  return "`" + name.replace(/`/g, "``") + "`";
}

async function loadColumnTypes(dbKey: DbKey, tableName: string): Promise<Map<string, string>> {
  const [rows] = await getPool(dbKey).query<RowDataPacket[]>(
    `SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [tableName]
  );
  return new Map(rows.map((r) => [String(r.name), String(r.type)]));
}

/** Kiểm tra bảng/cột có thật trong database. Ném lỗi nếu không hợp lệ. */
export async function validateSource(source: BotSource) {
  if (!source.tableName) throw new Error("Chưa chọn bảng.");
  if (source.columns.length === 0) throw new Error("Phải chọn ít nhất 1 cột để gửi.");
  if (source.columns.length > BOT_LIMITS.columns) throw new Error(`Chỉ gửi được tối đa ${BOT_LIMITS.columns} cột.`);
  if (!source.cursorColumn) throw new Error("Chưa chọn cột nhận biết dữ liệu mới.");

  if (source.skipRules.length > BOT_LIMITS.skipRules) {
    throw new Error(`Mỗi bảng có tối đa ${BOT_LIMITS.skipRules} điều kiện bỏ qua.`);
  }
  for (const { column, values } of source.skipRules) {
    if (values.length > BOT_LIMITS.skipValues) {
      throw new Error(`Cột "${column}" có tối đa ${BOT_LIMITS.skipValues} giá trị bỏ qua.`);
    }
    if (values.some((v) => v.length > BOT_LIMITS.skipValue)) {
      throw new Error(`Giá trị bỏ qua của cột "${column}" dài tối đa ${BOT_LIMITS.skipValue} ký tự.`);
    }
  }

  const types = await loadColumnTypes(source.dbKey, source.tableName);
  if (types.size === 0) throw new Error(`Không tìm thấy bảng "${source.tableName}".`);

  const used = new Set([...source.columns, source.cursorColumn, ...source.skipRules.map((r) => r.column)]);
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
 * Điều kiện SQL loại các dòng cần bỏ qua, nối sau WHERE. So sánh dạng chữ để dùng được cho mọi kiểu cột;
 * ô NULL không khớp giá trị nào nên vẫn được gửi.
 */
function skipFilter({ skipRules }: BotSource) {
  return {
    sql: skipRules
      .map(({ column }) => ` AND COALESCE(TRIM(CAST(${quoteId(column)} AS CHAR)) NOT IN (?), TRUE)`)
      .join(""),
    params: skipRules.map((r) => r.values),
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

/** Các dòng mới cần gửi (đã loại dòng bỏ qua). upTo = chỉ đọc đến mốc này */
export async function fetchNewRows(source: BotSource, after: string, limit: number, upTo?: string): Promise<SourceRow[]> {
  const cursor = quoteId(source.cursorColumn);
  const skip = skipFilter(source);
  const [rows] = await getPool(source.dbKey).query<RowDataPacket[]>(
    `SELECT ${selectList(source)} FROM ${quoteId(source.tableName)}
      WHERE ${cursor} > ?${upTo == null ? "" : ` AND ${cursor} <= ?`}${skip.sql} ORDER BY ${cursor} ASC LIMIT ?`,
    [after, ...(upTo == null ? [] : [upTo]), ...skip.params, limit]
  );
  return rows.map(toSourceRow);
}

/** Dòng mới nhất không bị bỏ qua, dùng để xem trước / gửi thử */
export async function fetchLatestRow(source: BotSource): Promise<SourceRow | null> {
  await validateSource(source);
  const skip = skipFilter(source);
  const cursor = quoteId(source.cursorColumn);
  const [rows] = await getPool(source.dbKey).query<RowDataPacket[]>(
    `SELECT ${selectList(source)} FROM ${quoteId(source.tableName)}
      WHERE ${cursor} IS NOT NULL${skip.sql} ORDER BY ${cursor} DESC LIMIT 1`,
    skip.params
  );
  return rows[0] ? toSourceRow(rows[0]) : null;
}
