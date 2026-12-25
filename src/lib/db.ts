import "server-only";
import mysql, { type RowDataPacket } from "mysql2/promise";
import { getDbConfig, getPool, isDbKey, type DbKey } from "./db-pool";

/** Cấu hình DB đọc từ biến môi trường (.env.local) – xem db-pool.ts */
export { getDbConfig, getPool, isDbKey };
export type { DbKey };

/** Thông tin an toàn để hiển thị (không có mật khẩu) */
export function getPublicDbInfo(key: DbKey = "dnc") {
  const { host, port, database, user, password } = getDbConfig(key);
  return { host, port, database, user, hasPassword: password.length > 0 };
}

/* ---------- Cấu trúc bảng ---------- */
export type DbColumn = {
  name: string;
  type: string;
  nullable: boolean;
  /** PRI | UNI | MUL | "" */
  key: string;
  defaultValue: string | null;
  extra: string;
  comment: string;
};

export type DbTable = {
  name: string;
  isView: boolean;
  comment: string;
  columns: DbColumn[];
};

/** Đọc tên bảng + cột từ information_schema (không đọc dữ liệu trong bảng) */
export async function getSchema(key: DbKey): Promise<DbTable[]> {
  const pool = getPool(key);
  const [[tableRows], [columnRows]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT TABLE_NAME AS name, TABLE_TYPE AS type, TABLE_COMMENT AS comment
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE()
       ORDER BY TABLE_NAME`
    ),
    pool.query<RowDataPacket[]>(
      `SELECT TABLE_NAME AS tableName, COLUMN_NAME AS name, COLUMN_TYPE AS type,
              IS_NULLABLE AS nullable, COLUMN_KEY AS columnKey, COLUMN_DEFAULT AS defaultValue,
              EXTRA AS extra, COLUMN_COMMENT AS comment
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
       ORDER BY TABLE_NAME, ORDINAL_POSITION`
    ),
  ]);

  const columnsByTable = new Map<string, DbColumn[]>();
  for (const c of columnRows) {
    const columns = columnsByTable.get(c.tableName) ?? [];
    columns.push({
      name: c.name,
      type: c.type,
      nullable: c.nullable === "YES",
      key: c.columnKey ?? "",
      defaultValue: c.defaultValue,
      extra: c.extra ?? "",
      comment: c.comment ?? "",
    });
    columnsByTable.set(c.tableName, columns);
  }

  return tableRows.map((t) => {
    const isView = t.type !== "BASE TABLE";
    return {
      name: t.name,
      isView,
      // MySQL tự ghi chữ "VIEW" vào comment của view, không có ý nghĩa
      comment: isView ? "" : (t.comment ?? ""),
      columns: columnsByTable.get(t.name) ?? [],
    };
  });
}

/* ---------- Kiểm tra kết nối ---------- */
export type DbTestResult = {
  ok: boolean;
  info: ReturnType<typeof getPublicDbInfo>;
  connectMs?: number;
  version?: string;
  currentDb?: string;
  serverTime?: string;
  tableCount?: number;
  pings?: { attempt: number; ok: boolean; ms: number; error?: string }[];
  stats?: { success: number; total: number; avg: number; min: number; max: number };
  error?: { code?: string; message: string };
  testedAt: string;
};

/**
 * Mở 1 kết nối mới (không dùng pool) để đo chính xác,
 * sau đó ping `pingCount` lần để đánh giá độ ổn định.
 */
export async function testConnection(pingCount = 5, key: DbKey = "dnc"): Promise<DbTestResult> {
  const info = getPublicDbInfo(key);
  const testedAt = new Date().toISOString();
  let conn: mysql.Connection | undefined;

  try {
    const t0 = performance.now();
    conn = await mysql.createConnection({ ...getDbConfig(key), connectTimeout: 5000, dateStrings: true });
    const connectMs = Math.round(performance.now() - t0);

    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT VERSION() AS version, DATABASE() AS db, NOW() AS serverTime"
    );
    const [tables] = await conn.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM information_schema.tables WHERE table_schema = DATABASE()"
    );

    const pings: NonNullable<DbTestResult["pings"]> = [];
    for (let i = 1; i <= pingCount; i++) {
      const s = performance.now();
      try {
        await conn.query("SELECT 1");
        pings.push({ attempt: i, ok: true, ms: Math.round((performance.now() - s) * 10) / 10 });
      } catch (e) {
        pings.push({
          attempt: i,
          ok: false,
          ms: Math.round(performance.now() - s),
          error: (e as Error).message,
        });
      }
      await new Promise((r) => setTimeout(r, 200));
    }

    const okMs = pings.filter((p) => p.ok).map((p) => p.ms);
    const stats = {
      success: okMs.length,
      total: pings.length,
      avg: okMs.length ? Math.round((okMs.reduce((a, b) => a + b, 0) / okMs.length) * 10) / 10 : 0,
      min: okMs.length ? Math.min(...okMs) : 0,
      max: okMs.length ? Math.max(...okMs) : 0,
    };

    return {
      ok: stats.success === stats.total,
      info,
      connectMs,
      version: rows[0]?.version,
      currentDb: rows[0]?.db,
      serverTime: rows[0]?.serverTime,
      tableCount: Number(tables[0]?.cnt ?? 0),
      pings,
      stats,
      testedAt,
    };
  } catch (e) {
    const err = e as { code?: string; message?: string };
    return {
      ok: false,
      info,
      error: { code: err.code, message: err.message ?? "Lỗi không xác định" },
      testedAt,
    };
  } finally {
    await conn?.end().catch(() => {});
  }
}
