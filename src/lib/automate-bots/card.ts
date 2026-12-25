import { DATABASES } from "../databases";
import type { BotSource } from "./shared";
import type { SourceRow } from "./source";

const MAX_VALUE_LENGTH = 200;
/** Teams giới hạn khoảng 28 KB mỗi tin; chừa lại một phần cho an toàn */
const MAX_CARD_BYTES = 24 * 1024;

function formatValue(value: unknown): string {
  if (value == null || value === "") return "-";
  if (Buffer.isBuffer(value)) {
    // BIT(1) được mysql2 trả về dạng Buffer 1 byte
    return value.length === 1 ? String(value[0]) : "[dữ liệu nhị phân]";
  }
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return text.length > MAX_VALUE_LENGTH ? text.slice(0, MAX_VALUE_LENGTH) + "…" : text;
}

function tableRow(values: string[], isHeader = false) {
  return {
    type: "TableRow",
    ...(isHeader && { style: "accent" }),
    cells: values.map((text) => ({
      type: "TableCell",
      items: [{ type: "TextBlock", text, wrap: true, ...(isHeader && { weight: "Bolder" }) }],
    })),
  };
}

/** Bảng: hàng đầu là tên cột, mỗi bản ghi 1 hàng */
function buildTable(columns: string[], rows: SourceRow[]) {
  const data = rows.map((r) => columns.map((c) => formatValue(r.values[c])));
  return {
    type: "Table",
    firstRowAsHeaders: true,
    showGridLines: true,
    // Độ rộng theo tỉ lệ nội dung dài nhất, giới hạn để cột dài không chiếm hết chỗ
    columns: columns.map((name, i) => ({
      width: Math.min(Math.max(name.length, ...data.map((d) => d[i].length), 4), 24),
    })),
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
