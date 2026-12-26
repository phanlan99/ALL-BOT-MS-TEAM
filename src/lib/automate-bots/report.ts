import type { RowDataPacket } from "mysql2/promise";
import { DATABASES } from "../databases";
import { getPool } from "../db-pool";
import { buildFittingCard, type CardDesign, type CardSection } from "./card";
import { BOT_LIMITS, valueMapper } from "./shared";
import {
  isSendTime,
  isTimeType,
  REPORT_KINDS,
  REPORT_LIMITS,
  reportPeriod,
  type Report,
  type ReportKind,
  type ReportSection,
} from "./report-types";
import { filterColumns, loadColumnTypes, quoteId, rowFilter, validateFilters } from "./source";

/** Tính số liệu và dựng tin báo cáo. Chỉ SELECT, không ghi vào bảng nguồn. */

const COUNT = "__report_count";
/** Tự liệt kê: chỉ hiện các giá trị nhiều nhất, phần còn lại gộp thành 1 dòng */
const MAX_AUTO_ROWS = 50;

export const reportName = (r: Report) => r.title || r.tableName;

/** Kiểm tra cấu hình và bảng/cột có thật trong database. Ném lỗi nếu không hợp lệ. */
export async function validateReport(r: Report) {
  if (!DATABASES.some((d) => d.key === r.dbKey)) throw new Error("Database không hợp lệ.");
  if (!r.tableName) throw new Error("Chưa chọn bảng.");
  if (!r.timeColumn) throw new Error("Chưa chọn cột thời gian.");
  if (r.kinds.length === 0) throw new Error("Chọn ít nhất 1 loại: ngày, tuần hoặc tháng.");
  if (!isSendTime(r.sendTime)) throw new Error("Giờ gửi không hợp lệ.");
  if (r.title.length > REPORT_LIMITS.title) throw new Error(`Tên báo cáo tối đa ${REPORT_LIMITS.title} ký tự.`);
  if (r.sections.length === 0) throw new Error("Phải có ít nhất 1 bảng thống kê.");
  if (r.sections.length > REPORT_LIMITS.sections) throw new Error(`Tối đa ${REPORT_LIMITS.sections} bảng thống kê.`);
  r.sections.forEach((s, i) => {
    const fail = (text: string) => {
      throw new Error(`Bảng thống kê ${i + 1}: ${text}`);
    };
    if (s.columns.length === 0) fail("chưa chọn cột.");
    if (s.columns.length > REPORT_LIMITS.columns) fail(`tối đa ${REPORT_LIMITS.columns} cột.`);
    if (s.cases.length > REPORT_LIMITS.cases) fail(`tối đa ${REPORT_LIMITS.cases} trường hợp.`);
    if (s.title.length > BOT_LIMITS.title) fail(`tiêu đề tối đa ${BOT_LIMITS.title} ký tự.`);
    if (s.cases.flat().some((v) => v.length > REPORT_LIMITS.value)) fail(`giá trị dài tối đa ${REPORT_LIMITS.value} ký tự.`);
  });
  validateFilters(r);

  const types = await loadColumnTypes(r.dbKey, r.tableName);
  if (types.size === 0) throw new Error(`Không tìm thấy bảng "${r.tableName}".`);
  const missing = [...new Set([r.timeColumn, ...r.sections.flatMap((s) => s.columns), ...filterColumns(r)])].filter((c) => !types.has(c));
  if (missing.length) throw new Error(`Bảng "${r.tableName}" không có cột: ${missing.join(", ")}.`);
  if (!isTimeType(types.get(r.timeColumn)!)) throw new Error("Cột thời gian phải là kiểu ngày hoặc ngày giờ.");
}

type CountRow = { values: (string | null)[]; count: number };

const textOf = (column: string) => `TRIM(CAST(${quoteId(column)} AS CHAR))`;

/** Đếm theo các trường hợp người dùng nhập. total = số dòng khớp ít nhất 1 trường hợp (không đếm trùng) */
async function countCases(r: Report, s: ReportSection, where: string, whereParams: unknown[]) {
  const conditions = s.cases.map((values) => {
    const used = s.columns.map((c, i) => ({ c, v: values[i] })).filter(({ v }) => v);
    return { sql: `(${used.map(({ c }) => `${textOf(c)} = ?`).join(" AND ")})`, params: used.map(({ v }) => v) };
  });
  const selects = conditions.map((c, i) => `COUNT(CASE WHEN ${c.sql} THEN 1 END) AS n${i}`);
  selects.push(`COUNT(CASE WHEN ${conditions.map((c) => c.sql).join(" OR ")} THEN 1 END) AS total`);
  const params = conditions.flatMap((c) => c.params);

  const [[found]] = await getPool(r.dbKey).query<RowDataPacket[]>(
    `SELECT ${selects.join(", ")} FROM ${quoteId(r.tableName)} WHERE ${where}`,
    [...params, ...params, ...whereParams]
  );
  const mapped = valueMapper(r.valueMaps);
  const rows: CountRow[] = s.cases.map((values, i) => ({
    values: values.map((v, k) => (v ? mapped(s.columns[k], v) : "Tất cả")),
    count: Number(found[`n${i}`]),
  }));
  return { rows, total: Number(found.total) };
}

/** Đổi nội dung theo valueMaps; các giá trị đổi thành cùng một tên thì cộng dồn vào 1 dòng */
function mergeMapped(r: Report, s: ReportSection, rows: CountRow[]): CountRow[] {
  const mapped = valueMapper(r.valueMaps);
  const merged = new Map<string, CountRow>();
  for (const row of rows) {
    const values = row.values.map((v, i) => (v == null ? v : mapped(s.columns[i], v)));
    const key = JSON.stringify(values);
    const same = merged.get(key);
    if (same) same.count += row.count;
    else merged.set(key, { values, count: row.count });
  }
  return [...merged.values()].sort((a, b) => b.count - a.count);
}

/** Tự liệt kê mọi giá trị đang có, nhiều nhất xếp trước */
async function countAll(r: Report, s: ReportSection, where: string, whereParams: unknown[]) {
  const from = `FROM ${quoteId(r.tableName)} WHERE ${where}`;
  const aliases = s.columns.map((_, i) => `__report_c${i}`);
  const [[sum]] = await getPool(r.dbKey).query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total ${from}`,
    whereParams
  );
  const [found] = await getPool(r.dbKey).query<RowDataPacket[]>(
    `SELECT ${s.columns.map((c, i) => `${textOf(c)} AS ${aliases[i]}`).join(", ")}, COUNT(*) AS ${COUNT} ${from}
      GROUP BY ${aliases.join(", ")} ORDER BY ${[`${COUNT} DESC`, ...aliases].join(", ")} LIMIT ${MAX_AUTO_ROWS}`,
    whereParams
  );
  const rows = mergeMapped(
    r,
    s,
    found.map((f) => ({ values: aliases.map((a) => f[a]), count: Number(f[COUNT]) }))
  );
  const total = Number(sum.total);
  const rest = total - rows.reduce((n, row) => n + row.count, 0);
  if (found.length === MAX_AUTO_ROWS && rest > 0) {
    rows.push({ values: s.columns.map((_, i) => (i === 0 ? "Các giá trị khác" : null)), count: rest });
  }
  return { rows, total };
}

async function countSection(r: Report, s: ReportSection, from: string, to: string): Promise<CardSection> {
  const time = quoteId(r.timeColumn);
  const filter = rowFilter(r);
  const where = `${time} >= ? AND ${time} < ?${filter.sql}`;
  const { rows, total } = await (s.cases.length ? countCases : countAll)(r, s, where, [from, to, ...filter.params]);
  const all: CountRow[] = [...rows, { values: s.columns.map((_, i) => (i === 0 ? "Tổng cộng" : null)), count: total }];
  return {
    source: {
      title: s.title,
      headerColor: s.headerColor,
      dbKey: r.dbKey,
      tableName: r.tableName,
      columns: [...s.columns, COUNT],
      columnLabels: { ...s.columnLabels, [COUNT]: "Số lượng" },
      valueMaps: [], // đã đổi khi đếm, để không đổi nhầm chữ "Tất cả", "Tổng cộng"
    },
    rows: all.map((row) => ({
      cursor: "",
      values: {
        ...Object.fromEntries(s.columns.map((c, i) => [c, row.values[i]])),
        [COUNT]: row.count.toLocaleString("vi-VN"),
      },
    })),
  };
}

/** Các card của 1 báo cáo gửi lúc `at` (thường là 1, nhiều hơn nếu vượt dung lượng của Teams) */
export async function buildReportCards(design: CardDesign, r: Report, kind: ReportKind, at: number, isTest = false) {
  await validateReport(r);
  const period = reportPeriod(kind, r.range, at);
  let rest: CardSection[] = [];
  for (const s of r.sections) rest.push(await countSection(r, s, period.from, period.to));

  const kindName = `Báo cáo ${REPORT_KINDS.find((k) => k.key === kind)!.label.toLowerCase()}`;
  const reportDesign: CardDesign = {
    name: `${kindName} · ${r.title || design.name}`,
    cardStyle: {
      ...design.cardStyle,
      subtitle: [period.label, design.cardStyle.subtitle].filter(Boolean).join(" · "),
      showCount: false, // số dòng của bảng thống kê không có ý nghĩa
    },
  };
  const about = { source: `${kindName} · ${reportName(r)}`, cursor: period.label };

  const cards: (ReturnType<typeof buildFittingCard> & { about: typeof about })[] = [];
  while (rest.length > 0) {
    const built = buildFittingCard(reportDesign, rest, isTest);
    cards.push({ ...built, about });
    // built.sections là phần đầu của rest, mỗi bảng có thể mới lấy được một phần số dòng
    rest = rest
      .map((s, i) => ({ ...s, rows: s.rows.slice(built.sections[i]?.rows.length ?? 0) }))
      .filter((s) => s.rows.length > 0);
  }
  return cards;
}
