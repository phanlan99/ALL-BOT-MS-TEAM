"use client";

import { useState } from "react";
import { BOT_LIMITS, type SkipRule } from "@/lib/automate-bots/shared";
import styles from "../cau-hinh/teams-bot-config.module.css";
import own from "./automate-bots.module.css";

type Props = {
  /** Mọi cột của bảng, kể cả cột không gửi */
  columns: string[];
  rules: SkipRule[];
  onChange: (rules: SkipRule[]) => void;
};

/** Các điều kiện bỏ qua của 1 bảng: dòng khớp bất kỳ điều kiện nào thì không gửi lên Teams */
export default function SkipRules({ columns, rules, onChange }: Props) {
  const update = (index: number, patch: Partial<SkipRule>) =>
    onChange(rules.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  return (
    <div className={styles.field}>
      <span className={styles.label}>Bỏ qua, không gửi (không bắt buộc)</span>
      {rules.map((rule, i) => {
        // Mỗi cột chỉ cần 1 điều kiện vì 1 điều kiện nhập được nhiều giá trị
        const options = columns.filter((c) => c === rule.column || !rules.some((r) => r.column === c));
        return (
          <div key={i} className={own.rule}>
            <span>Nếu cột</span>
            <select
              className={styles.input}
              aria-label={`Cột của điều kiện ${i + 1}`}
              value={rule.column}
              onChange={(e) => update(i, { column: e.target.value })}
            >
              <option value="">-- Chọn cột --</option>
              {rule.column && !columns.includes(rule.column) && (
                <option value={rule.column}>{rule.column} (không tìm thấy)</option>
              )}
              {options.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <span>là</span>
            <ValueInput
              label={`Giá trị bỏ qua của điều kiện ${i + 1}`}
              values={rule.values}
              onChange={(values) => update(i, { values })}
            />
            <button
              type="button"
              className={styles.linkBtn}
              aria-label={`Xóa điều kiện ${i + 1}`}
              onClick={() => onChange(rules.filter((_, k) => k !== i))}
            >
              Xóa
            </button>
          </div>
        );
      })}
      {rules.length > 0 && (
        <div className={styles.sub} style={{ marginTop: 0 }}>
          Nhập giá trị rồi bấm Enter. Nhập được nhiều giá trị, cách nhau bằng dấu phẩy hoặc dán cả cột từ Excel. Dòng trùng
          một trong các giá trị sẽ không được gửi.
        </div>
      )}
      {rules.length < BOT_LIMITS.skipRules && (
        <button
          type="button"
          className={own.addSource}
          onClick={() => onChange([...rules, { column: "", values: [] }])}
        >
          ＋ Thêm điều kiện bỏ qua
        </button>
      )}
    </div>
  );
}

type ValueInputProps = { label: string; values: string[]; onChange: (values: string[]) => void };

function ValueInput({ label, values, onChange }: ValueInputProps) {
  const [text, setText] = useState("");

  function add(input: string) {
    const added = input
      .split(/[,;\t\r\n]+/)
      .map((v) => v.trim())
      .filter(Boolean);
    if (added.length) onChange([...new Set([...values, ...added])]);
    setText("");
  }

  return (
    <div className={own.values}>
      {values.map((v) => (
        <span key={v} className={own.value}>
          {v}
          <button type="button" aria-label={`Bỏ giá trị ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}>
            ✕
          </button>
        </span>
      ))}
      <input
        value={text}
        aria-label={label}
        maxLength={BOT_LIMITS.skipValue}
        placeholder={values.length ? "Thêm giá trị..." : "VD: 23006"}
        onChange={(e) => (/[,;]/.test(e.target.value) ? add(e.target.value) : setText(e.target.value))}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          add(text);
        }}
        onPaste={(e) => {
          // Ô nhập 1 dòng tự bỏ dấu xuống dòng, nên phải tự tách khi dán nhiều giá trị
          const pasted = e.clipboardData.getData("text");
          if (!/[,;\t\r\n]/.test(pasted)) return;
          e.preventDefault();
          add(`${text}\n${pasted}`);
        }}
        // Quên bấm Enter thì giá trị đang gõ vẫn được nhận
        onBlur={() => add(text)}
      />
    </div>
  );
}
