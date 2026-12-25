import type { HeaderColor } from "./shared";

/**
 * Bản HTML của tin nhắn, dùng cho flow Power Automate đăng bằng "Post message in a chat or channel".
 * Khác với Adaptive Card, bảng HTML rộng hơn màn hình thì Teams trên điện thoại cho kéo ngang.
 */

/** Giá trị ngắn hơn mức này luôn nằm trên 1 hàng */
const NO_WRAP_CHARS = 40;

const HEADER_BACKGROUND: Record<HeaderColor, string> = {
  emphasis: "#d9d9d9",
  accent: "#cfe4fa",
  good: "#d5ebc0",
  warning: "#ffe9a3",
  attention: "#f9d0d3",
};

export type HtmlMessage = {
  name: string;
  /** Các dòng dưới tên bot */
  lines: string[];
  sections: { title: string; headers: string[]; data: string[][] }[];
  footer: string;
  headerColor: HeaderColor;
  gridLines: boolean;
};

/** Mọi chữ lấy từ database / người dùng phải đi qua hàm này trước khi ghép vào HTML */
function escapeHtml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/\r?\n/g, "<br>");
}

function cellText(text: string) {
  const html = escapeHtml(text);
  return text.length <= NO_WRAP_CHARS ? html.replace(/ /g, "&nbsp;") : html;
}

function buildTable(headers: string[], data: string[][], message: HtmlMessage) {
  // Đặt cả màu nền lẫn màu chữ để Teams giao diện tối vẫn đọc được
  const headerStyle = `background-color:${HEADER_BACKGROUND[message.headerColor]};color:#242424`;
  const head = headers.map((h) => `<th style="${headerStyle}">${cellText(h)}</th>`).join("");
  const body = data.map((row) => `<tr>${row.map((v) => `<td>${cellText(v)}</td>`).join("")}</tr>`).join("");
  return `<table border="${message.gridLines ? 1 : 0}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

export function buildHtml(message: HtmlMessage): string {
  const parts = [`<strong>${escapeHtml(message.name)}</strong>`];
  for (const line of message.lines) parts.push(`<br>${escapeHtml(line)}`);
  for (const { title, headers, data } of message.sections) {
    parts.push(title ? `<br><br><strong>${escapeHtml(title)}</strong>` : "<br>");
    parts.push(data.length > 0 ? buildTable(headers, data, message) : "<br>Bảng chưa có dữ liệu.");
  }
  if (message.footer) parts.push(`<br><em>${escapeHtml(message.footer)}</em>`);
  return `<div>${parts.join("")}</div>`;
}
