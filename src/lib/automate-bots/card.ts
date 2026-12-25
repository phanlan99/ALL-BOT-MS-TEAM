import { DATABASES } from "../databases";
import type { BotSource } from "./shared";
import type { SourceRow } from "./source";

const MAX_VALUE_LENGTH = 300;

function formatValue(value: unknown): string {
  if (value == null || value === "") return "-";
  if (Buffer.isBuffer(value)) {
    // BIT(1) được mysql2 trả về dạng Buffer 1 byte
    return value.length === 1 ? String(value[0]) : "[dữ liệu nhị phân]";
  }
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return text.length > MAX_VALUE_LENGTH ? text.slice(0, MAX_VALUE_LENGTH) + "…" : text;
}

/** Adaptive Card: tên bot làm tiêu đề, bên dưới là các cột đã chọn */
export function buildRowCard(name: string, source: BotSource, row: SourceRow | null, isTest = false) {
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
          version: "1.4",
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
                  text: `${dbName} · ${source.tableName}`,
                  size: "Small",
                  isSubtle: true,
                  spacing: "None",
                  wrap: true,
                },
              ],
            },
            row
              ? {
                  type: "FactSet",
                  facts: source.columns.map((c) => ({ title: c, value: formatValue(row.values[c]) })),
                }
              : { type: "TextBlock", text: "Bảng chưa có dữ liệu. Kết nối webhook hoạt động bình thường.", wrap: true },
          ],
        },
      },
    ],
  };
}
