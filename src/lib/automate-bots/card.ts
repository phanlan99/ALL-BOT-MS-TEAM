import { DATABASES } from "../databases";
import type { BotSource } from "./shared";
import type { SourceRow } from "./source";

const MAX_VALUE_LENGTH = 200;
/** Dữ liệu dài hơn mức này được phép xuống dòng, để một cột không chiếm hết bảng */
const MAX_COLUMN_CHARS = 30;
/** Teams giới hạn khoảng 28 KB mỗi tin; chừa lại một phần cho an toàn */
const MAX_CARD_BYTES = 24 * 1024;

function formatValue(value: unknown): string {
  if (value == null || value === "") return "-";
  if (Buffer.isBuffer(value)) {
    // BIT(1) được mysql2 trả về dạng Buffer 1 byte
    return value.length === 1 ? String(value[0]) : "[dữ liệu nhị phân]";
  }
  const raw = typeof value === "object" ? JSON.stringify(value) : String(value);
  // Ngày giờ: bỏ phần lẻ của giây cho gọn (2026-12-25 08:10:02.000000 → 2026-12-25 08:10:02)
  const text = raw.replace(/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\.\d+$/, "$1");
  if (text.length > MAX_VALUE_LENGTH) return text.slice(0, MAX_VALUE_LENGTH) + "…";
  // Giá trị ngắn: dùng khoảng trắng không ngắt dòng để nằm trọn trên 1 hàng
  return text.length <= MAX_COLUMN_CHARS ? text.replace(/ /g, "\u00a0") : text;
}

/**
 * Tiêu đề luôn 1 hàng (wrap: false). Dữ liệu vẫn để wrap: true vì nếu cột quá chật,
 * Teams sẽ xuống dòng thay vì cắt mất nội dung.
 */
function tableRow(values: string[], isHeader = false) {
  return {
    type: "TableRow",
    ...(isHeader && { style: "accent" }),
    cells: values.map((text) => ({
      type: "TableCell",
      items: [{ type: "TextBlock", text, size: "Small", wrap: !isHeader, ...(isHeader && { weight: "Bolder" }) }],
    })),
  };
}

/** Tỉ lệ độ rộng: đủ chỗ cho tiêu đề (chữ đậm nên rộng hơn) và dữ liệu, cộng thêm lề của ô */
function columnWidth(name: string, values: string[]) {
  const longestValue = Math.min(Math.max(0, ...values.map((v) => v.length)), MAX_COLUMN_CHARS);
  return Math.ceil(Math.max(name.length * 1.2, longestValue)) + 3;
}

/** Bảng: hàng đầu là tên cột, mỗi bản ghi 1 hàng */
function buildTable(columns: string[], rows: SourceRow[]) {
  const data = rows.map((r) => columns.map((c) => formatValue(r.values[c])));
  return {
    type: "Table",
    firstRowAsHeaders: true,
    showGridLines: true,
    columns: columns.map((name, i) => ({ width: columnWidth(name, data.map((d) => d[i])) })),
    rows: [tableRow(columns, true), ...data.map((d) => tableRow(d))],
  };
}

/** Adaptive Card: tên bot làm tiêu đề, bên dưới là bảng các bản ghi */
export function buildTableCard(name: string, source: BotSource, rows: SourceRow[], isTest = false) {
  const dbName = DATABASES.find((d) => d.key === source.dbKey)?.name ?? source.dbKey;

  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.5", // Table cần từ 1.5 trở lên
          msteams: { width: "Full" },
          body: [
            {
              type: "Container",
              style: "emphasis",
              bleed: true,
              items: [
                {
                  type: "TextBlock",
                  text: `${isTest ? "[GỬI THỬ] " : ""}${name}`,
                  weight: "Bolder",
                  size: "Medium",
                  wrap: true,
                },
                {
                  type: "TextBlock",
                  text: `${dbName} · ${source.tableName} · ${rows.length} dòng`,
                  size: "Small",
                  isSubtle: true,
                  spacing: "None",
                  wrap: true,
                },
              ],
            },
            rows.length > 0
              ? buildTable(source.columns, rows)
              : { type: "TextBlock", text: "Bảng chưa có dữ liệu. Kết nối webhook hoạt động bình thường.", wrap: true },
          ],
        },
      },
    ],
  };
}

/** Lấy nhiều bản ghi nhất có thể (từ đầu danh sách) mà tin vẫn trong giới hạn dung lượng */
export function buildFittingCard(name: string, source: BotSource, rows: SourceRow[]) {
  let count = rows.length;
  let card = buildTableCard(name, source, rows);
  while (count > 1 && Buffer.byteLength(JSON.stringify(card)) > MAX_CARD_BYTES) {
    count = Math.floor(count / 2);
    card = buildTableCard(name, source, rows.slice(0, count));
  }
  return { card, count };
}
