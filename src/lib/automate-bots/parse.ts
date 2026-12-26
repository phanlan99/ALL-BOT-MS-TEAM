import { isDbKey } from "../db-pool";
import { toReports } from "./report-types";
import { BOT_LIMITS, MAX_PERIOD_MIN, toCardStyle, toColumnLabels, toRowRules, toTableColor, toValueMaps, type BotInput, type SourceInput } from "./shared";

const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined);

export function parseBotId(value: unknown): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function parseSource(value: unknown): SourceInput {
  const v = (value ?? {}) as Record<string, unknown>;
  const dbKey = str(v.dbKey) ?? "";
  if (!isDbKey(dbKey)) throw new Error("Database không hợp lệ.");
  const columns = Array.isArray(v.columns) ? v.columns.map(String) : [];
  return {
    id: parseBotId(v.id) ?? undefined,
    title: (str(v.title) ?? "").trim().slice(0, BOT_LIMITS.title),
    headerColor: toTableColor(v.headerColor),
    dbKey,
    tableName: str(v.tableName) ?? "",
    columns,
    columnLabels: toColumnLabels(v.columnLabels, columns),
    cursorColumn: str(v.cursorColumn) ?? "",
    periodMin: Math.min(Math.max(Math.round(num(v.periodMin) ?? 0), 0), MAX_PERIOD_MIN),
    onlyRules: toRowRules(v.onlyRules),
    skipRules: toRowRules(v.skipRules),
    valueMaps: toValueMaps(v.valueMaps, columns),
  };
}

/** Chỉ lấy các trường hợp lệ từ body JSON; sai kiểu thì coi như không truyền */
export function parseBotInput(body: Record<string, unknown>): BotInput {
  return {
    name: str(body.name),
    enabled: bool(body.enabled),
    webhookUrl: str(body.webhookUrl),
    intervalSec: num(body.intervalSec),
    maxPerCycle: num(body.maxPerCycle),
    mergeCards: bool(body.mergeCards),
    cardStyle: body.cardStyle === undefined ? undefined : toCardStyle(body.cardStyle),
    sources: Array.isArray(body.sources) ? body.sources.map(parseSource) : undefined,
    reports: Array.isArray(body.reports) ? toReports(body.reports) : undefined,
  };
}
