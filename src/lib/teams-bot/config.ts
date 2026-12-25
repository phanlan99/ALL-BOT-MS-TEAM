import type { RowDataPacket } from "mysql2/promise";
import { getPool } from "../db-pool";
import { DEFAULT_CARD_FIELDS, isCardField, isFactField, type CardField, type FactField } from "./teams";

/**
 * Cấu hình bot Teams – lưu trong bảng MySQL `dnc_teams_bot_config` (1 dòng, id = 1).
 * Webhook URL chỉ đọc/ghi phía server, KHÔNG bao giờ trả nguyên văn về trình duyệt.
 */

export const EVENT_TYPES = ["RAISED", "RESOLVED"] as const;

export type BotConfig = {
  enabled: boolean;
  webhookUrl: string;
  intervalSec: number;
  eventTypes: string[]; // RAISED / RESOLVED
  levels: string[]; // rỗng = tất cả
  projectCodes: string[]; // rỗng = tất cả
  maxPerCycle: number; // số tin tối đa gửi mỗi lần quét
  cardFields: CardField[]; // các cột gửi kèm trên card (message_vi, message_en, solution, note, duration_sec...)
  hiddenFacts: FactField[]; // các mục thông tin cơ bản bị ẩn (Máy, Mã lỗi, Điều kiện, Giá trị kích hoạt, ID)
  lastSentId: number | null; // id cuối cùng đã xử lý (null = chưa khởi tạo)
  updatedAt: string | null;
};

/** Phiên bản an toàn để trả về client */
export type PublicBotConfig = Omit<BotConfig, "webhookUrl"> & {
  hasWebhook: boolean;
  webhookMasked: string;
};

export const LIMITS = {
  intervalSec: { min: 5, max: 3600 },
  maxPerCycle: { min: 1, max: 50 },
};

const TABLE = "dnc_teams_bot_config";
const g = globalThis as unknown as { _teamsBotTableReady?: boolean };

export async function ensureConfigTable() {
  if (g._teamsBotTableReady) return;
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ${TABLE} (
      id TINYINT NOT NULL PRIMARY KEY,
      enabled TINYINT(1) NOT NULL DEFAULT 0,
      webhook_url VARCHAR(2000) NOT NULL DEFAULT '',
      interval_sec INT NOT NULL DEFAULT 10,
      event_types VARCHAR(50) NOT NULL DEFAULT 'RAISED',
      levels VARCHAR(200) NOT NULL DEFAULT '',
      project_codes VARCHAR(500) NOT NULL DEFAULT '',
      max_per_cycle INT NOT NULL DEFAULT 10,
      card_fields VARCHAR(200) NOT NULL DEFAULT '${DEFAULT_CARD_FIELDS.join(",")}',
      hidden_facts VARCHAR(200) NOT NULL DEFAULT '',
      last_sent_id BIGINT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB CHARACTER SET utf8mb4 COMMENT 'Cấu hình bot gửi alarm qua MS Teams'
  `);

  // Nâng cấp bảng đã tạo từ phiên bản trước (thêm cột còn thiếu)
  const [cols] = await pool.query<RowDataPacket[]>(
    `SELECT column_name AS name FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = ?`,
    [TABLE]
  );
  const have = new Set(cols.map((c) => String(c.name ?? c.NAME ?? c.COLUMN_NAME).toLowerCase()));
  if (!have.has("card_fields")) {
    await pool.query(
      `ALTER TABLE ${TABLE} ADD COLUMN card_fields VARCHAR(200) NOT NULL DEFAULT '${DEFAULT_CARD_FIELDS.join(",")}' AFTER max_per_cycle`
    );
  }
  if (!have.has("hidden_facts")) {
    await pool.query(
      `ALTER TABLE ${TABLE} ADD COLUMN hidden_facts VARCHAR(200) NOT NULL DEFAULT '' AFTER card_fields`
    );
  }

  await pool.query(`INSERT IGNORE INTO ${TABLE} (id) VALUES (1)`);
  g._teamsBotTableReady = true;
}

const splitList = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

export async function loadConfig(): Promise<BotConfig> {
  await ensureConfigTable();
  const [rows] = await getPool().query<RowDataPacket[]>(`SELECT * FROM ${TABLE} WHERE id = 1`);
  const r = rows[0] ?? {};
  return {
    enabled: Number(r.enabled) === 1,
    webhookUrl: String(r.webhook_url ?? ""),
    intervalSec: Number(r.interval_sec ?? 10),
    eventTypes: splitList(String(r.event_types ?? "RAISED")).map((x) => x.toUpperCase()),
    levels: splitList(String(r.levels ?? "")),
    projectCodes: splitList(String(r.project_codes ?? "")),
    maxPerCycle: Number(r.max_per_cycle ?? 10),
    cardFields:
      r.card_fields == null ? [...DEFAULT_CARD_FIELDS] : splitList(String(r.card_fields)).filter(isCardField),
    hiddenFacts: splitList(String(r.hidden_facts ?? "")).filter(isFactField),
    lastSentId: r.last_sent_id == null ? null : Number(r.last_sent_id),
    updatedAt: r.updated_at ?? null,
  };
}

export type ConfigInput = {
  enabled?: boolean;
  webhookUrl?: string; // bỏ trống = giữ nguyên
  clearWebhook?: boolean;
  intervalSec?: number;
  eventTypes?: string[];
  levels?: string[];
  projectCodes?: string[];
  maxPerCycle?: number;
  cardFields?: string[];
  hiddenFacts?: string[];
};

const clamp = (n: number, min: number, max: number) => Math.min(Math.max(Math.round(n), min), max);

/** Kiểm tra URL webhook. Trả về thông báo lỗi hoặc null nếu hợp lệ. */
export function validateWebhookUrl(url: string): string | null {
  if (url.length > 2000) return "URL webhook quá dài (tối đa 2000 ký tự).";
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return "URL webhook phải bắt đầu bằng https://";
    return null;
  } catch {
    return "URL webhook không hợp lệ.";
  }
}

export async function saveConfig(input: ConfigInput): Promise<BotConfig> {
  const cur = await loadConfig();

  let webhookUrl = cur.webhookUrl;
  if (input.clearWebhook) webhookUrl = "";
  else if (input.webhookUrl && input.webhookUrl.trim()) {
    const url = input.webhookUrl.trim();
    const err = validateWebhookUrl(url);
    if (err) throw new Error(err);
    webhookUrl = url;
  }

  const eventTypes = (input.eventTypes ?? cur.eventTypes)
    .map((x) => x.trim().toUpperCase())
    .filter((x) => (EVENT_TYPES as readonly string[]).includes(x));
  if (eventTypes.length === 0) throw new Error("Phải chọn ít nhất 1 loại sự kiện (RAISED / RESOLVED).");

  const next = {
    enabled: input.enabled ?? cur.enabled,
    webhookUrl,
    intervalSec: clamp(input.intervalSec ?? cur.intervalSec, LIMITS.intervalSec.min, LIMITS.intervalSec.max),
    eventTypes,
    levels: (input.levels ?? cur.levels).map((x) => x.trim()).filter(Boolean),
    projectCodes: [
      ...new Set((input.projectCodes ?? cur.projectCodes).map((x) => x.trim().toUpperCase()).filter(Boolean)),
    ],
    maxPerCycle: clamp(input.maxPerCycle ?? cur.maxPerCycle, LIMITS.maxPerCycle.min, LIMITS.maxPerCycle.max),
    cardFields: [...new Set((input.cardFields ?? cur.cardFields).map((x) => x.trim()).filter(isCardField))],
    hiddenFacts: [...new Set((input.hiddenFacts ?? cur.hiddenFacts).map((x) => x.trim()).filter(isFactField))],
  };

  if (next.enabled && !next.webhookUrl) throw new Error("Chưa có URL webhook – không thể bật bot.");

  await getPool().query(
    `UPDATE ${TABLE}
        SET enabled = ?, webhook_url = ?, interval_sec = ?, event_types = ?,
            levels = ?, project_codes = ?, max_per_cycle = ?, card_fields = ?, hidden_facts = ?
      WHERE id = 1`,
    [
      next.enabled ? 1 : 0,
      next.webhookUrl,
      next.intervalSec,
      next.eventTypes.join(","),
      next.levels.join(","),
      next.projectCodes.join(","),
      next.maxPerCycle,
      next.cardFields.join(","),
      next.hiddenFacts.join(","),
    ]
  );
  return loadConfig();
}

export async function setLastSentId(id: number | null) {
  await ensureConfigTable();
  await getPool().query(`UPDATE ${TABLE} SET last_sent_id = ? WHERE id = 1`, [id]);
}

/** Che URL: chỉ giữ host + đoạn cuối path, ẩn toàn bộ query (chứa sig) */
export function maskWebhookUrl(url: string): string {
  if (!url) return "";
  try {
    const u = new URL(url);
    const last = u.pathname.split("/").filter(Boolean).pop() ?? "";
    return `${u.protocol}//${u.host}/…/${last}${u.search ? "?…sig=****" : ""}`;
  } catch {
    return "****";
  }
}

export function toPublicConfig(c: BotConfig): PublicBotConfig {
  const { webhookUrl, ...rest } = c;
  return { ...rest, hasWebhook: webhookUrl.length > 0, webhookMasked: maskWebhookUrl(webhookUrl) };
}
