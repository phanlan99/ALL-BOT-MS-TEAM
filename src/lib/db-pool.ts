import mysql, { type Pool } from "mysql2/promise";

/**
 * Cấu hình DB + pool dùng chung.
 * File này KHÔNG import "server-only" để có thể dùng trong src/instrumentation.ts
 * (bot Teams chạy nền). Chỉ import file này từ code phía server.
 */
export type DbKey = "dnc" | "laser" | "press";

export function isDbKey(value: string): value is DbKey {
  return value === "dnc" || value === "laser" || value === "press";
}

/**
 * - "dnc"   : DncControl, đọc biến DB_*
 * - "laser" : NewLaserMarking, đọc biến LASER_DB_*
 * - "press" : PressAMRFY26, đọc biến PRESS_DB_*
 * Với "laser" và "press", biến nào không khai báo (hoặc để trống) thì dùng
 * chung giá trị của DncControl.
 */
export function getDbConfig(key: DbKey = "dnc") {
  const dnc = {
    host: process.env.DB_HOST ?? "192.168.122.10",
    port: Number(process.env.DB_PORT ?? 3307),
    database: process.env.DB_NAME ?? "DncControl",
    user: process.env.DB_USER ?? "root",
    password: process.env.DB_PASSWORD ?? "",
  };
  if (key === "dnc") return dnc;

  if (key === "press") {
    return {
      host: process.env.PRESS_DB_HOST || dnc.host,
      port: Number(process.env.PRESS_DB_PORT || dnc.port),
      database: process.env.PRESS_DB_NAME || "PressAMRFY26",
      user: process.env.PRESS_DB_USER || dnc.user,
      password: process.env.PRESS_DB_PASSWORD || dnc.password,
    };
  }

  return {
    host: process.env.LASER_DB_HOST || dnc.host,
    port: Number(process.env.LASER_DB_PORT || dnc.port),
    database: process.env.LASER_DB_NAME || "NewLaserMarking",
    user: process.env.LASER_DB_USER || dnc.user,
    password: process.env.LASER_DB_PASSWORD || dnc.password,
  };
}

const globalForDb = globalThis as unknown as { _mysqlPools?: Partial<Record<DbKey, Pool>> };

/** Không truyền tham số = DncControl. NewLaserMarking: getPool("laser"), PressAMRFY26: getPool("press") */
export function getPool(key: DbKey = "dnc"): Pool {
  const pools = (globalForDb._mysqlPools ??= {});
  return (pools[key] ??= mysql.createPool({
    ...getDbConfig(key),
    waitForConnections: true,
    connectionLimit: 10,
    connectTimeout: 5000,
    enableKeepAlive: true,
    dateStrings: true,
  }));
}
