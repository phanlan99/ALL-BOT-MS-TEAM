"use client";

import { useState } from "react";
import {
  isSendTime,
  isTimeType,
  nextDueAt,
  REPORT_KINDS,
  REPORT_LIMITS,
  reportPeriod,
  WEEKDAYS,
  type Report,
  type ReportKind,
} from "@/lib/automate-bots/report-types";
import type { DbKey, DbTable } from "@/lib/db";
import styles from "../cau-hinh/teams-bot-config.module.css";
import own from "./automate-bots.module.css";
import FilterFields, { emptyFilters, missingInFilters } from "./filter-fields";
import ReportSectionEditor, { emptySection } from "./report-section-editor";
import TablePicker, { type SchemaState } from "./table-picker";

/** Báo cáo đang nhập trên form */
export type ReportDraft = Omit<Report, "dbKey"> & { dbKey: DbKey | null };

export const emptyReport = (dbKey: DbKey | null): ReportDraft => ({
  // Không dùng crypto.randomUUID vì trang chạy http trong mạng nội bộ không có hàm này
  id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
  title: "",
  dbKey,
  tableName: "",
  timeColumn: "",
  kinds: ["day"],
  range: "previous",
  sendTime: "08:00",
  weekday: 1,
  monthDay: 1,
  sections: [emptySection()],
  ...emptyFilters(),
});

/** Các mục còn thiếu, rỗng = đã đủ */
export function missingInReport(r: ReportDraft): string[] {
  return [
    !r.dbKey && "database",
    !r.tableName && "bảng",
    !r.timeColumn && "cột thời gian",
    r.kinds.length === 0 && "loại báo cáo",
    !isSendTime(r.sendTime) && "giờ gửi",
    r.sections.some((s) => s.columns.length === 0) && "cột cần thống kê",
    r.sections.some((s) => s.cases.some((c) => !c.some((v) => v.trim()))) && "giá trị của trường hợp",
    ...missingInFilters(r),
  ].filter((x) => x !== false);
}

export const kindsText = (kinds: ReportKind[]) =>
  "Báo cáo " + REPORT_KINDS.filter((k) => kinds.includes(k.key)).map((k) => k.label.toLowerCase()).join(", ");

type Props = {
  index: number;
  report: ReportDraft;
  defaultOpen: boolean;
  schema?: SchemaState;
  onChange: (patch: Partial<ReportDraft>) => void;
  onRemove: () => void;
  onReloadSchema: () => void;
};

export default function ReportEditor({ index, report, defaultOpen, schema, onChange, onRemove, onReloadSchema }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const { kinds, sections, sendTime } = report;
  const table = schema?.tables?.find((t) => t.name === report.tableName);
  const timeColumns = table?.columns.filter((c) => isTimeType(c.type)) ?? [];
  const timeInfo = timeColumns.find((c) => c.name === report.timeColumn);
  const missing = missingInReport(report);

  function chooseTable(tableName: string, next?: DbTable) {
    onChange({
      tableName,
      timeColumn: next?.columns.find((c) => isTimeType(c.type))?.name ?? "",
      // Giữ tiêu đề, bỏ các cột của bảng cũ
      sections: sections.map((s) => ({ ...emptySection(), title: s.title, headerColor: s.headerColor })),
      ...emptyFilters(),
    });
  }

  const toggleKind = (kind: ReportKind) =>
    onChange({ kinds: kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind] });

  return (
    <div className={own.source}>
      <div className={own.sourceHead}>
        <button type="button" className={own.sourceToggle} onClick={() => setOpen(!open)} aria-expanded={open}>
          <span aria-hidden>{open ? "▾" : "▸"}</span>
          <span>
            <b>
              Báo cáo {index + 1}
              {(report.title || report.tableName) && `: ${report.title || report.tableName}`}
            </b>
            <span className={missing.length ? own.missing : own.summary}>
              {missing.length
                ? `Còn thiếu: ${missing.join(", ")}`
                : `${kindsText(kinds)} · Gửi lúc ${sendTime} · ${sections.length} bảng thống kê`}
            </span>
          </span>
        </button>
        <button type="button" className={styles.linkBtn} onClick={onRemove} aria-label={`Bỏ báo cáo ${index + 1}`}>
          Bỏ
        </button>
      </div>

      {open && (
        <div className={own.sourceBody}>
          <label className={styles.field}>
            <span className={styles.label}>Tên báo cáo (bỏ trống = dùng tên bot)</span>
            <input
              className={styles.input}
              value={report.title}
              maxLength={REPORT_LIMITS.title}
              placeholder="VD: Sản lượng khắc laser"
              onChange={(e) => onChange({ title: e.target.value })}
            />
          </label>

          <TablePicker
            dbKey={report.dbKey}
            tableName={report.tableName}
            schema={schema}
            onDbChange={(dbKey) => {
              onChange({ dbKey });
              chooseTable("");
            }}
            onTableChange={chooseTable}
            onReloadSchema={onReloadSchema}
          />

          {table && (
            <>
              <label className={styles.field}>
                <span className={styles.label}>Cột thời gian</span>
                <select
                  className={styles.input}
                  value={report.timeColumn}
                  onChange={(e) => onChange({ timeColumn: e.target.value })}
                >
                  <option value="">-- Chọn cột --</option>
                  {timeColumns.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name} ({c.type})
                    </option>
                  ))}
                </select>
              </label>
              {timeColumns.length === 0 && (
                <div className={own.warn}>Bảng này không có cột kiểu ngày giờ nên chưa làm báo cáo được.</div>
              )}
              {timeInfo && !timeInfo.key && (
                <div className={own.warn}>Cột này chưa có index: nếu bảng lớn, tính báo cáo sẽ chậm.</div>
              )}

              <div className={styles.field}>
                <span className={styles.label}>Gửi báo cáo theo</span>
                <div className={styles.checks}>
                  {REPORT_KINDS.map((k) => (
                    <label key={k.key}>
                      <input type="checkbox" checked={kinds.includes(k.key)} onChange={() => toggleKind(k.key)} />
                      {k.label}
                    </label>
                  ))}
                </div>
              </div>

              <div className={styles.row}>
                <label className={styles.field}>
                  <span className={styles.label}>Giờ gửi</span>
                  <input
                    className={styles.input}
                    type="time"
                    value={sendTime}
                    onChange={(e) => onChange({ sendTime: e.target.value })}
                  />
                </label>
                {kinds.includes("week") && (
                  <label className={styles.field}>
                    <span className={styles.label}>Báo cáo tuần gửi vào</span>
                    <select
                      className={styles.input}
                      value={report.weekday}
                      onChange={(e) => onChange({ weekday: Number(e.target.value) })}
                    >
                      {WEEKDAYS.map((d, i) => (
                        <option key={d} value={i + 1}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {kinds.includes("month") && (
                  <label className={styles.field}>
                    <span className={styles.label}>Báo cáo tháng gửi vào</span>
                    <select
                      className={styles.input}
                      value={report.monthDay}
                      onChange={(e) => onChange({ monthDay: Number(e.target.value) })}
                    >
                      {Array.from({ length: 31 }, (_, i) => (
                        <option key={i} value={i + 1}>
                          {i === 30 ? "Ngày cuối tháng" : `Ngày ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className={styles.field}>
                  <span className={styles.label}>Tính dữ liệu của</span>
                  <select
                    className={styles.input}
                    value={report.range}
                    onChange={(e) => onChange({ range: e.target.value as Report["range"] })}
                  >
                    <option value="previous">Kỳ trước, trọn vẹn (hôm qua, tuần trước...)</option>
                    <option value="current">Kỳ này, đến giờ gửi (hôm nay, tuần này...)</option>
                  </select>
                </label>
              </div>

              {isSendTime(sendTime) &&
                REPORT_KINDS.filter((k) => kinds.includes(k.key)).map((k) => {
                  const at = nextDueAt(k.key, report, Date.now());
                  return (
                    <div key={k.key} className={styles.sub}>
                      Báo cáo {k.label.toLowerCase()} kế tiếp:{" "}
                      {new Date(at).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}, dữ liệu{" "}
                      {reportPeriod(k.key, report.range, at).label}
                    </div>
                  );
                })}

              {sections.map((s, i) => (
                <ReportSectionEditor
                  key={i}
                  index={i}
                  section={s}
                  columns={table.columns.map((c) => c.name)}
                  canRemove={sections.length > 1}
                  onChange={(next) => onChange({ sections: sections.map((o, k) => (k === i ? next : o)) })}
                  onRemove={() => onChange({ sections: sections.filter((_, k) => k !== i) })}
                />
              ))}
              {sections.length < REPORT_LIMITS.sections && (
                <button
                  type="button"
                  className={own.addSource}
                  style={{ marginTop: 12 }}
                  onClick={() => onChange({ sections: [...sections, emptySection()] })}
                >
                  ＋ Thêm bảng thống kê
                </button>
              )}

              <FilterFields
                value={report}
                columns={table.columns.map((c) => c.name)}
                shownColumns={[...new Set(sections.flatMap((s) => s.columns))]}
                verb="tính"
                onChange={onChange}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}
