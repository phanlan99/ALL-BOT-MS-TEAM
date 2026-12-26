import { buildHtml } from "./html";
import { toCardColor, valueMapper, type BotSource, type CardStyle, type TableColor } from "./shared";
import type { SourceRow } from "./source";

/**
 * Mẫu card gửi lên Teams. Muốn đổi bố cục card thì sửa file này (bản HTML có bảng kéo ngang: html.ts).
 * Phần xem trước trên web (components/automate-msteam/card-preview.tsx) vẽ lại đúng kết quả của file này;
 * nếu dùng thêm loại phần tử ngoài Container / TextBlock / Table / FactSet thì cần bổ sung ở đó.
 */

const MAX_VALUE_LENGTH = 200;
/** Dữ liệu dài hơn mức này được phép xuống dòng, để một cột không chiếm hết bảng */
const MAX_COLUMN_CHARS = 30;
/** Ước lượng: card trên Teams rộng khoảng 95 ký tự cỡ nhỏ, lề trái + phải mỗi ô khoảng 3 ký tự */
const CARD_WIDTH_CHARS = 95;
/** Bề ngang card trên điện thoại cầm dọc; bảng rộng hơn mức này thì điện thoại hiện dạng danh sách */
const PHONE_WIDTH_CHARS = 36;
const CELL_PADDING_CHARS = 3;
/** Teams giới hạn khoảng 28 KB mỗi tin; chừa lại một phần cho an toàn */
const MAX_CARD_BYTES = 24 * 1024;

export type TextBlock = {
  type: "TextBlock";
  text: string;
  wrap: boolean;
  weight?: "Bolder";
  size?: "Small" | "Medium";
  isSubtle?: boolean;
  spacing?: "None" | "Small" | "Large";
  separator?: boolean;
};

export type CardTable = {
  type: "Table";
  firstRowAsHeaders: boolean;
  showGridLines: boolean;
  columns: { width: number }[];
  rows: { type: "TableRow"; style?: string; cells: { type: "TableCell"; items: TextBlock[] }[] }[];
  spacing?: "Small" | "Large";
};

/** Danh sách "tên cột – nội dung" của 1 bản ghi */
export type FactSet = {
  type: "FactSet";
  facts: { title: string; value: string }[];
  spacing?: "Small" | "Large";
  separator?: boolean;
};

/** Dải màu có chữ: đầu card, hoặc tiêu đề của bảng có màu riêng */
export type CardHeader = {
  type: "Container";
  style: string;
  bleed: boolean;
  items: TextBlock[];
  spacing?: "Large";
};

/** Khung chỉ hiện ở bề ngang phù hợp: narrow = điện thoại cầm dọc, standard trở lên = máy tính */
export type ResponsiveGroup = {
  type: "Container";
  targetWidth: "atLeast:standard" | "atMost:narrow";
  items: (CardTable | FactSet)[];
  spacing?: "Small" | "Large";
};

export type CardElement = CardHeader | ResponsiveGroup | TextBlock | CardTable | FactSet;

/** Dữ liệu của 1 bảng nằm trên card */
export type CardSection = {
  source: Pick<BotSource, "title" | "headerColor" | "dbKey" | "tableName" | "columns" | "columnLabels" | "valueMaps">;
  rows: SourceRow[];
};

export type CardDesign = { name: string; cardStyle: CardStyle };

function formatValue(value: unknown): string {
  // Không dùng dấu "-": Teams hiểu là gạch đầu dòng và hiện thành "○"
  if (value == null || (typeof value === "string" && value.trim() === "")) return "—";
  if (Buffer.isBuffer(value)) {
    // BIT(1) được mysql2 trả về dạng Buffer 1 byte
    return value.length === 1 ? String(value[0]) : "[dữ liệu nhị phân]";
  }
  const raw = typeof value === "object" ? JSON.stringify(value) : String(value);
  // Ngày giờ: bỏ phần lẻ của giây cho gọn (2026-12-25 08:10:02.000000 → 2026-12-25 08:10:02)
  const text = raw.replace(/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\.\d+$/, "$1");
  return text.length > MAX_VALUE_LENGTH ? text.slice(0, MAX_VALUE_LENGTH) + "…" : text;
}

/**
 * Tiêu đề luôn 1 hàng (wrap: false). Dữ liệu vẫn để wrap: true vì nếu cột quá chật,
 * Teams sẽ xuống dòng thay vì cắt mất nội dung.
 */
function tableRow(values: string[], headerStyle?: string): CardTable["rows"][number] {
  const isHeader = headerStyle !== undefined;
  return {
    type: "TableRow",
    ...(isHeader && { style: headerStyle }),
    cells: values.map((text) => ({
      type: "TableCell",
      items: [{ type: "TextBlock", text, size: "Small", wrap: !isHeader, ...(isHeader && { weight: "Bolder" }) }],
    })),
  };
}

/**
 * Độ rộng cần cho từng cột (đơn vị: số ký tự).
 *  - min : vừa tiêu đề (chữ đậm nên nhân 1.2) và từ dài nhất, để không cắt tiêu đề / ngắt giữa từ
 *  - full: vừa cả giá trị dài nhất trên 1 hàng
 */
function columnSizes(headers: string[], data: string[][]) {
  const longest = (texts: string[]) => Math.min(Math.max(0, ...texts.map((t) => t.length)), MAX_COLUMN_CHARS);
  return headers.map((header, i) => {
    const values = data.map((d) => d[i]);
    const min = Math.max(header.length * 1.2, longest(values.flatMap((v) => v.split(/\s+/)))) + CELL_PADDING_CHARS;
    return { min, full: Math.max(min, longest(values) + CELL_PADDING_CHARS) };
  });
}

/** Mỗi cột được phần min trước, chỗ còn lại mới chia cho các cột có nội dung dài */
function columnWidths(headers: string[], data: string[][]) {
  const sizes = columnSizes(headers, data);
  const sumMin = sizes.reduce((sum, s) => sum + s.min, 0);
  const extra = sizes.reduce((sum, s) => sum + s.full - s.min, 0);
  const share = extra > 0 ? Math.min(Math.max((CARD_WIDTH_CHARS - sumMin) / extra, 0), 1) : 0;
  return sizes.map((s) => ({ width: Math.round(s.min + (s.full - s.min) * share) }));
}

/** Bảng: hàng đầu là tên cột (hoặc tên hiển thị đã đặt), mỗi bản ghi 1 hàng */
function buildTable(headers: string[], data: string[][], style: CardStyle, color: TableColor): CardTable {
  // Không chọn màu riêng: cùng màu với đầu card; đầu card màu xám thì dùng xanh dương cho nổi
  const shared = toCardColor(style.headerColor);
  const headerStyle = color ? toCardColor(color) : shared === "emphasis" ? "accent" : shared;
  return {
    type: "Table",
    firstRowAsHeaders: true,
    showGridLines: style.gridLines,
    columns: columnWidths(headers, data),
    rows: [tableRow(headers, headerStyle), ...data.map((d) => tableRow(d))],
  };
}

/** Danh sách: mỗi bản ghi 1 khối, cách nhau bằng đường kẻ */
function buildList(headers: string[], data: string[][]): FactSet[] {
  return data.map((values, i) => ({
    type: "FactSet",
    facts: headers.map((title, k) => ({ title, value: values[k] })),
    ...(i > 0 && { separator: true, spacing: "Large" as const }),
  }));
}

/** Tên cột hiển thị + nội dung từng ô dạng chữ, đã đổi theo valueMaps */
function toCells({ source, rows }: CardSection) {
  const mapped = valueMapper(source.valueMaps);
  return {
    headers: source.columns.map((c) => source.columnLabels[c] ?? c),
    data: rows.map((r) => source.columns.map((c) => mapped(c, formatValue(r.values[c])))),
  };
}

/** Dữ liệu của 1 bảng theo kiểu hiển thị đã chọn ("scroll" thì card dự phòng dùng kiểu tự động) */
function buildContent(section: CardSection, style: CardStyle): CardElement[] {
  if (section.rows.length === 0) return [{ type: "TextBlock", text: "Bảng chưa có dữ liệu.", wrap: true }];

  const { headers, data } = toCells(section);
  if (style.layout === "list") return buildList(headers, data);

  const table = buildTable(headers, data, style, section.source.headerColor);
  // Bảng ít cột vừa màn hình điện thoại thì dùng chung cho mọi thiết bị
  const fitsPhone = columnSizes(headers, data).reduce((sum, s) => sum + s.min, 0) <= PHONE_WIDTH_CHARS;
  if (style.layout === "table" || fitsPhone) return [table];

  // Đặt targetWidth ở khung bao ngoài, không đặt trên Table: có báo cáo Teams điện thoại bỏ qua khi đặt trên Table
  return [
    { type: "Container", targetWidth: "atLeast:standard", items: [table] },
    { type: "Container", targetWidth: "atMost:narrow", items: buildList(headers, data) },
  ];
}

/** Tiêu đề người dùng đặt (bỏ trống = không hiện) + dữ liệu */
function buildSection(section: CardSection, style: CardStyle): CardElement[] {
  const title = section.source.title.trim();
  const spacing = title ? "Small" : "Large";
  const content = buildContent(section, style).map((element, i) =>
    // Bản ghi thứ 2 trở đi của danh sách đã có khoảng cách riêng
    i > 0 && element.type === "FactSet" ? element : { ...element, spacing }
  ) as CardElement[];
  if (!title) return content;
  const text: TextBlock = { type: "TextBlock", text: title, weight: "Bolder", wrap: true };
  // Tiêu đề nằm trên dải màu riêng, để dạng danh sách (không có hàng tiêu đề) vẫn phân biệt được
  const color = section.source.headerColor;
  if (color) return [{ type: "Container", style: toCardColor(color), bleed: true, spacing: "Large", items: [text] }, ...content];
  return [{ ...text, spacing: "Large" }, ...content];
}

/** Chữ ở phần đầu tin: tên bot, dòng phụ, số lượng và giờ gửi */
function headerTexts({ name, cardStyle }: CardDesign, sections: CardSection[], isTest: boolean) {
  const totalRows = sections.reduce((sum, s) => sum + s.rows.length, 0);
  const count = sections.length > 1 ? `${sections.length} bảng · ${totalRows} dòng` : `${totalRows} dòng`;
  const time = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  const info = [cardStyle.showCount && count, cardStyle.showTime && time].filter(Boolean).join(" · ");
  return { name: `${isTest ? "[GỬI THỬ] " : ""}${name}`, subtitle: cardStyle.subtitle, info };
}

type HeaderTexts = ReturnType<typeof headerTexts>;

function buildHeader({ name, subtitle, info }: HeaderTexts, style: CardStyle): CardHeader {
  const items: TextBlock[] = [{ type: "TextBlock", text: name, weight: "Bolder", size: "Medium", wrap: true }];
  if (subtitle) items.push({ type: "TextBlock", text: subtitle, spacing: "None", wrap: true });
  if (info) items.push({ type: "TextBlock", text: info, size: "Small", isSubtle: true, spacing: "None", wrap: true });

  return { type: "Container", style: toCardColor(style.headerColor), bleed: true, items };
}

function buildCard(design: CardDesign, sections: CardSection[], isTest: boolean) {
  const { cardStyle } = design;
  const header = headerTexts(design, sections, isTest);
  const body: CardElement[] = [
    buildHeader(header, cardStyle),
    ...sections.flatMap((s) => buildSection(s, cardStyle)),
  ];
  if (cardStyle.footer) {
    body.push({
      type: "TextBlock",
      text: cardStyle.footer,
      size: "Small",
      isSubtle: true,
      spacing: "Large",
      separator: true,
      wrap: true,
    });
  }

  return {
    type: "message",
    // Luôn gửi kèm cả 2 dạng, flow Power Automate quyết định đăng dạng nào:
    //  - flow mẫu của Teams chỉ đọc attachments → đăng card
    //  - flow đã chỉnh đăng triggerBody()?['html'] → tin nhắn có bảng kéo ngang được
    html: buildHtml({
      name: header.name,
      lines: [header.subtitle, header.info].filter(Boolean),
      sections: sections.map((s) => ({ title: s.source.title.trim(), headerColor: s.source.headerColor || cardStyle.headerColor, ...toCells(s) })),
      footer: cardStyle.footer,
      gridLines: cardStyle.gridLines,
    }),
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.5", // Table cần từ 1.5 trở lên
          msteams: { width: "Full" },
          body,
        },
      },
    ],
  };
}

/** Mỗi tin trên Teams chỉ chứa 1 trong 2 dạng nên tính dung lượng riêng */
function isTooLarge({ html, attachments }: ReturnType<typeof buildCard>) {
  return Math.max(Buffer.byteLength(html), Buffer.byteLength(JSON.stringify(attachments))) > MAX_CARD_BYTES;
}

/**
 * Dựng card vừa giới hạn dung lượng của Teams. Quá lớn thì giảm dần số dòng của bảng nhiều dòng nhất,
 * khi mỗi bảng chỉ còn 1 dòng thì để bớt bảng cuối sang card sau.
 * sections trả về là phần thực sự nằm trên card, luôn lấy từ đầu danh sách của từng bảng.
 */
export function buildFittingCard(design: CardDesign, all: CardSection[], isTest = false) {
  let sections = all;
  let card = buildCard(design, sections, isTest);

  while (isTooLarge(card)) {
    const mostRows = Math.max(...sections.map((s) => s.rows.length));
    if (mostRows > 1) {
      const target = sections.findIndex((s) => s.rows.length === mostRows);
      sections = sections.map((s, i) => (i === target ? { ...s, rows: s.rows.slice(0, Math.floor(mostRows / 2)) } : s));
    } else if (sections.length > 1) {
      sections = sections.slice(0, -1);
    } else break; // 1 bảng 1 dòng: không chia nhỏ hơn được
    card = buildCard(design, sections, isTest);
  }
  return { card, sections };
}
