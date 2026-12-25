import { isDbKey } from "../db-pool";
import type { BotInput } from "./shared";

/** Chỉ lấy các trường hợp lệ từ body JSON; sai kiểu thì coi như không truyền */
export function parseBotInput(body: Record<string, unknown>): BotInput {
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const dbKey = str(body.dbKey);
  if (dbKey !== undefined && !isDbKey(dbKey)) throw new Error("Database không hợp lệ.");

  return {
    name: str(body.name),
    enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
    webhookUrl: str(body.webhookUrl),
    dbKey,
    tableName: str(body.tableName),
    columns: Array.isArray(body.columns) ? body.columns.map(String) : undefined,
    cursorColumn: str(body.cursorColumn),
    intervalSec: num(body.intervalSec),
    maxPerCycle: num(body.maxPerCycle),
  };
}

export function parseBotId(value: unknown): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}
