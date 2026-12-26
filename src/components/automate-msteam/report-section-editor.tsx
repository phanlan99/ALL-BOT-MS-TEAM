"use client";

import type { ClipboardEvent } from "react";
import { REPORT_LIMITS, type ReportSection } from "@/lib/automate-bots/report-types";
import { BOT_LIMITS } from "@/lib/automate-bots/shared";
import styles from "../cau-hinh/teams-bot-config.module.css";
import own from "./automate-bots.module.css";

export const emptySection = (): ReportSection => ({ title: "", headerColor: "", columns: [], columnLabels: {}, cases: [] });

type Props = {
  index: number;
  section: ReportSection;
  /** Mọi cột của bảng dữ liệu */
  columns: string[];
  canRemove: boolean;
  onChange: (section: ReportSection) => void;
  onRemove: () => void;
};

/** 1 bảng thống kê: tiêu đề, các cột và các trường hợp cần đếm */
export default function ReportSectionEditor({ index, section, columns, canRemove, onChange, onRemove }: Props) {
  const { columns: chosen, cases } = section;
  const name = `Bảng thống kê ${index + 1}`;
  const update = (patch: Partial<ReportSection>) => onChange({ ...section, ...patch });
  const blankCase = () => chosen.map(() => "");

  function addColumn(column: string) {
    if (column) update({ columns: [...chosen, column], cases: cases.map((c) => [...c, ""]) });
  }

  function removeColumn(at: number) {
    const keep = (_: string, i: number) => i !== at;
    const left = chosen.filter(keep);
    update({ columns: left, cases: left.length ? cases.map((c) => c.filter(keep)) : [] });
  }

  const setCell = (row: number, col: number, value: string) =>
    update({ cases: cases.map((c, r) => (r === row ? c.map((v, k) => (k === col ? value : v)) : c)) });

  /** Dán nhiều ô từ Excel, bắt đầu từ ô đang chọn; thiếu dòng thì tự thêm */
  function paste(e: ClipboardEvent, row: number, col: number) {
    const lines = e.clipboardData.getData("text").replace(/\r?\n$/, "").split(/\r?\n/);
    if (lines.length === 1 && !lines[0].includes("\t")) return;
    e.preventDefault();
    const next = cases.map((c) => [...c]);
    lines.forEach((line, r) => {
      if (row + r >= REPORT_LIMITS.cases) return;
      const target = (next[row + r] ??= blankCase());
      line.split("\t").forEach((value, k) => {
        if (col + k < chosen.length) target[col + k] = value.trim();
      });
    });
    update({ cases: next });
  }

  return (
    <div className={own.reportSection}>
      <div className={own.sourceHead}>
        <b>{name}</b>
        {canRemove && (
          <button type="button" className={styles.linkBtn} aria-label={`Bỏ ${name}`} onClick={onRemove}>
            Bỏ
          </button>
        )}
      </div>

      <div className={styles.row}>
        <label className={styles.field}>
          <span className={styles.label}>Tiêu đề phía trên bảng</span>
          <input
            className={styles.input}
            value={section.title}
            maxLength={BOT_LIMITS.title}
            placeholder="VD: Sản lượng theo nhân viên"
            onChange={(e) => update({ title: e.target.value })}
          />
        </label>
        {chosen.length < REPORT_LIMITS.columns && (
          <label className={styles.field}>
            <span className={styles.label}>Thêm cột cần thống kê</span>
            <select className={styles.input} value="" onChange={(e) => addColumn(e.target.value)}>
              <option value="">-- Chọn cột, VD: code, name --</option>
              {columns
                .filter((c) => !chosen.includes(c))
                .map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
            </select>
          </label>
        )}
      </div>

      {chosen.length > 0 && (
        <>
          <div className={`${styles.checks} ${own.mode}`} role="radiogroup" aria-label={`Cách liệt kê của ${name}`}>
            <label>
              <input type="radio" checked={cases.length === 0} onChange={() => update({ cases: [] })} />
              Tự liệt kê mọi giá trị đang có
            </label>
            <label>
              <input
                type="radio"
                checked={cases.length > 0}
                onChange={() => cases.length === 0 && update({ cases: [blankCase()] })}
              />
              Chỉ các trường hợp tôi nhập
            </label>
          </div>

          <div className={own.caseWrap}>
            <table className={own.caseTable}>
              <thead>
                <tr>
                  {chosen.map((c, i) => (
                    <th key={c}>
                      <span className={own.caseHead}>
                        {c}
                        {!columns.includes(c) && " (không tìm thấy)"}
                        <button type="button" aria-label={`Bỏ cột ${c}`} onClick={() => removeColumn(i)}>
                          ✕
                        </button>
                      </span>
                      <input
                        className={styles.input}
                        value={section.columnLabels[c] ?? ""}
                        maxLength={BOT_LIMITS.columnLabel}
                        placeholder="Tên hiển thị (nếu cần)"
                        aria-label={`Tên hiển thị của cột ${c}`}
                        onChange={(e) => update({ columnLabels: { ...section.columnLabels, [c]: e.target.value } })}
                      />
                    </th>
                  ))}
                  <th>Số lượng</th>
                  <th aria-label="Thao tác" />
                </tr>
              </thead>
              <tbody>
                {cases.map((values, r) => (
                  <tr key={r}>
                    {chosen.map((c, k) => (
                      <td key={c}>
                        <input
                          className={styles.input}
                          value={values[k] ?? ""}
                          maxLength={REPORT_LIMITS.value}
                          placeholder={k === 0 ? "VD: 23006" : "Trống = tất cả"}
                          aria-label={`Trường hợp ${r + 1}, cột ${c}`}
                          onChange={(e) => setCell(r, k, e.target.value)}
                          onPaste={(e) => paste(e, r, k)}
                        />
                      </td>
                    ))}
                    <td className={own.auto}>tự đếm</td>
                    <td>
                      {cases.length > 1 && (
                        <button
                          type="button"
                          className={styles.linkBtn}
                          aria-label={`Xóa trường hợp ${r + 1}`}
                          onClick={() => update({ cases: cases.filter((_, i) => i !== r) })}
                        >
                          Xóa
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {cases.length > 0 && cases.length < REPORT_LIMITS.cases && (
            <button type="button" className={own.addSource} onClick={() => update({ cases: [...cases, blankCase()] })}>
              ＋ Thêm trường hợp
            </button>
          )}
          <div className={styles.sub}>
            {cases.length > 0
              ? "Mỗi dòng đếm số dữ liệu khớp tất cả các ô đã nhập. Có thể dán nhiều ô từ Excel."
              : "Báo cáo tự gom theo giá trị của các cột trên, nhiều nhất xếp trước (tối đa 50 dòng)."}
          </div>
        </>
      )}
    </div>
  );
}
