/**
 * Dựng Adaptive Card cho 1 bản ghi dnc_plc_alarm_history và gửi qua webhook
 * Power Automate (trigger "When a Teams webhook request is received").
 */

export type AlarmRow = {
  id: number;
  project_code: string;
  device_code: string;
  device_name: string;
  alarm_code: string;
  level: string;
  event_type: string; // RAISED | RESOLVED
  address: string;
  condition_text: string;
  trigger_value: string;
  message_vi: string;
  message_en: string;
  solution: string;
  note: string;
  attached_values: string | null;
  duration_sec: number | null;
  machine_code: string;
  occurred_at: string;
};

export function formatDuration(sec: number | null): string {
  if (sec == null || !Number.isFinite(sec)) return "";
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return [h ? `${h}h` : "", m ? `${m}m` : "", `${r}s`].filter(Boolean).join(" ");
}

const cut = (s: string | null | undefined, n: number) => {
  const v = (s ?? "").trim();
  return v.length > n ? v.slice(0, n) + "…" : v;
};

/** Các cột tùy chọn gửi kèm trên card (chọn ở page Cấu hình) */
export const CARD_FIELDS = [
  { key: "message_vi", label: "Nội dung tiếng Việt", column: "message_vi" },
  { key: "message_en", label: "Nội dung tiếng Anh", column: "message_en" },
  { key: "solution", label: "Cách giải quyết", column: "solution" },
  { key: "note", label: "Ghi chú", column: "note" },
  { key: "duration_sec", label: "Thời gian xử lý (chỉ với RESOLVED)", column: "duration_sec" },
  { key: "attached_values", label: "Giá trị đính kèm", column: "attached_values" },
] as const;

export type CardField = (typeof CARD_FIELDS)[number]["key"];
export const DEFAULT_CARD_FIELDS: CardField[] = CARD_FIELDS.map((f) => f.key);
export const isCardField = (k: string): k is CardField => CARD_FIELDS.some((f) => f.key === k);

/** Các mục thông tin cơ bản có thể ẩn (mặc định hiện tất cả) */
export const FACT_FIELDS = [
  { key: "machine_code", label: "Máy", column: "machine_code" },
  { key: "alarm_code", label: "Mã lỗi", column: "alarm_code" },
  { key: "level", label: "Mức độ", column: "level" },
  { key: "event_type", label: "Sự kiện", column: "event_type" },
  { key: "condition_text", label: "Điều kiện", column: "condition_text" },
  { key: "trigger_value", label: "Giá trị kích hoạt", column: "trigger_value" },
  { key: "id", label: "ID", column: "id" },
] as const;

export type FactField = (typeof FACT_FIELDS)[number]["key"];
export const isFactField = (k: string): k is FactField => FACT_FIELDS.some((f) => f.key === k);

type Block = Record<string, unknown>;

export function buildAlarmCard(
  row: AlarmRow,
  opts: {
    isTest?: boolean;
    fields?: readonly CardField[];
    hiddenFacts?: readonly FactField[];
    deviceAlias?: string;
  } = {}
) {
  const show = new Set<CardField>(opts.fields ?? DEFAULT_CARD_FIELDS);
  const hidden = new Set<FactField>(opts.hiddenFacts ?? []);
  const fact = (key: FactField, value: unknown) => (hidden.has(key) ? "" : value);
  const raised = row.event_type?.toUpperCase() !== "RESOLVED";
  // Tên hiển thị thiết bị: dùng tên đã đặt ở page Cấu hình (VD: PLC1 → "Máy 1"), nếu không có thì dùng device_code
  // Không gửi device_name – chỉ hiển thị tên đã đặt hoặc device_code
  const device = opts.deviceAlias?.trim() || row.device_code;
  const header = `${opts.isTest ? "[GỬI THỬ] " : ""}${raised ? "🔴 ALARM PHÁT SINH" : "✅ ALARM ĐÃ XỬ LÝ"}`;

  // Gộp "Dự án / Máy": VD "UPDATELINE10 - PMG" (bỏ phần trống)
  const projectDevice = [row.project_code?.trim(), device?.trim()].filter(Boolean).join(" - ");

  const facts = [
    ["Máy", fact("machine_code", row.machine_code)],
    ["Mã lỗi", fact("alarm_code", row.alarm_code)],
    ["Mức độ", fact("level", row.level)],
    ["Sự kiện", fact("event_type", row.event_type)],
    ["Điều kiện", fact("condition_text", row.condition_text)],
    ["Giá trị kích hoạt", fact("trigger_value", row.trigger_value)],
    ["ID", fact("id", String(row.id))],
  ]
    .filter(([, v]) => v != null && String(v).trim() !== "")
    .map(([title, value]) => ({ title, value: cut(String(value), 300) }));

  const body: Block[] = [
    {
      type: "Container",
      style: raised ? "attention" : "good",
      bleed: true,
      items: [
        { type: "TextBlock", text: header, weight: "Bolder", size: "Medium", wrap: true },
      ],
    },
  ];

  // Dòng "Dự án - Máy" in đậm ngay dưới tiêu đề (không ghi nhãn), VD: UPDATELINE10 - PMG
  if (projectDevice) {
    (body[0].items as Block[]).push({
      type: "TextBlock",
      text: projectDevice,
      weight: "Bolder",
      spacing: "Small",
      wrap: true,
    });
  }

  // Dòng phụ: chỉ "Mã lỗi" (bỏ nếu mã lỗi bị ẩn)
  const subLine = hidden.has("alarm_code") ? "" : (row.alarm_code ?? "").trim();
  if (subLine) {
    (body[0].items as Block[]).push({ type: "TextBlock", text: subLine, spacing: "None", wrap: true });
  }

  // Dòng tóm tắt trên header: "Địa chỉ · Thời gian" – không ghi nhãn, chỉ ghi nội dung
  // Thời gian bỏ phần mili-giây cho gọn (VD: 2026-12-17 10:15:30)
  const time = String(row.occurred_at ?? "").replace(/\.\d+$/, "");
  const metaLine = [row.address?.trim(), time.trim()].filter(Boolean).join(" · ");
  if (metaLine) {
    (body[0].items as Block[]).push({
      type: "TextBlock",
      text: metaLine,
      size: "Small",
      isSubtle: true,
      spacing: "None",
      wrap: true,
    });
  }

  // Thời gian xử lý – chỉ có ý nghĩa với sự kiện RESOLVED
  if (!raised && show.has("duration_sec")) {
    const d = formatDuration(row.duration_sec);
    body.push({
      type: "TextBlock",
      text: `⏱️ Thời gian xử lý: **${d || "không có dữ liệu"}**`,
      color: "Good",
      spacing: "Medium",
      wrap: true,
    });
  }

  /** Thêm 1 mục (tiêu đề + nội dung). Trả về true nếu có dữ liệu để hiển thị. */
  const section = (title: string, text: string | null | undefined, max: number, separator = false) => {
    const v = cut(text, max);
    if (!v) return false;
    body.push(
      { type: "TextBlock", text: title, weight: "Bolder", spacing: "Medium", separator, wrap: true },
      { type: "TextBlock", text: v, spacing: "Small", wrap: true }
    );
    return true;
  };

  // 1) Bảng thông tin: Dự án, Máy, Mã lỗi, Mức độ, ... (lên trên cùng)
  body.push({ type: "FactSet", facts, spacing: "Medium" });

  if (show.has("note")) section("📝 Ghi chú", row.note, 500);
  if (show.has("attached_values")) section("📎 Giá trị đính kèm", row.attached_values, 1000);

  // 2) Nội dung + Cách giải quyết (xuống dưới cùng)
  // Gộp nội dung: "Tiếng Việt / Tiếng Anh" (chỉ ghép phần được bật và có dữ liệu)
  const message = [
    show.has("message_vi") ? cut(row.message_vi, 500) : "",
    show.has("message_en") ? cut(row.message_en, 500) : "",
  ]
    .filter(Boolean)
    .join(" / ");
  // Kẻ vạch ngăn phía trên mục đầu tiên của phần dưới cùng
  /** Mục 1 hàng: "**Tiêu đề:** nội dung" (dài quá thì tự xuống dòng) */
  const inlineSection = (title: string, text: string | null | undefined, max: number, separator = false) => {
    const v = cut(text, max);
    if (!v) return false;
    body.push({ type: "TextBlock", text: `**${title}:** ${v}`, spacing: "Medium", separator, wrap: true });
    return true;
  };

  const hasMessage = inlineSection("Nội dung", message, 1100, true);
  if (show.has("solution")) inlineSection("Cách giải quyết", row.solution, 1000, !hasMessage);

  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          msteams: { width: "Full" },
          body,
        },
      },
    ],
  };
}

/** Thẻ gửi thử khi bảng chưa có dữ liệu */
export function buildPlainTestCard(text: string) {
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          body: [
            { type: "TextBlock", text: "[GỬI THỬ] Bot Alarm DNC", weight: "Bolder", size: "Medium" },
            { type: "TextBlock", text, wrap: true },
          ],
        },
      },
    ],
  };
}

export type SendResult = { ok: boolean; status?: number; error?: string; ms: number };

const NETWORK_ERRORS: Record<string, string> = {
  ENOTFOUND: "không tìm thấy máy chủ (sai URL, hoặc lỗi DNS / mạng)",
  EAI_AGAIN: "DNS không phản hồi, kiểm tra mạng của máy chạy server",
  ECONNREFUSED: "máy chủ từ chối kết nối",
  ECONNRESET: "kết nối bị ngắt giữa chừng (mạng / proxy / tường lửa)",
  ETIMEDOUT: "quá thời gian kết nối (mạng / proxy / tường lửa)",
  UND_ERR_CONNECT_TIMEOUT: "quá thời gian kết nối (mạng / proxy / tường lửa)",
  UND_ERR_SOCKET: "kết nối bị ngắt giữa chừng (mạng / proxy / tường lửa)",
  SELF_SIGNED_CERT_IN_CHAIN: "chứng chỉ HTTPS không được tin cậy (thường do proxy công ty)",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "chứng chỉ HTTPS không được tin cậy (thường do proxy công ty)",
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: "chứng chỉ HTTPS không được tin cậy (thường do proxy công ty)",
};

/** fetch chỉ báo "fetch failed", lý do thật nằm ở cause. Chỉ ghi tên máy chủ, không ghi cả URL vì URL là bí mật. */
function describeFetchError(e: unknown, url: string): string {
  const { name, message, cause } = e as Error & { cause?: { code?: string; message?: string } };
  const host = URL.canParse(url) ? new URL(url).host : "URL không hợp lệ";
  if (name === "TimeoutError") return `Quá 15 giây không có phản hồi [${host}]`;
  const code = cause?.code;
  const reason = (code && NETWORK_ERRORS[code]) || cause?.message || message;
  return `Không kết nối được: ${reason}${code ? ` (${code})` : ""} [${host}]`;
}

export async function postToWebhook(url: string, payload: unknown): Promise<SendResult> {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
    const ms = Date.now() - t0;
    if (res.ok) return { ok: true, status: res.status, ms };
    // Chỉ lấy 300 ký tự đầu của body lỗi để log
    const text = (await res.text().catch(() => "")).slice(0, 300);
    return { ok: false, status: res.status, error: `HTTP ${res.status} ${text}`.trim(), ms };
  } catch (e) {
    return { ok: false, error: describeFetchError(e, url), ms: Date.now() - t0 };
  }
}
