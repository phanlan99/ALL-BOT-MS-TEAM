"use client";

import type { ClipboardEvent } from "react";
import { BOT_LIMITS, type ValueMap } from "@/lib/automate-bots/shared";
import styles from "../cau-hinh/teams-bot-config.module.css";
import own from "./automate-bots.module.css";

type Props = {
  /** Các cột đang chọn gửi */
  columns: string[];
  maps: ValueMap[];
  onChange: (maps: ValueMap[]) => void;
};

/** Đổi nội dung hiển thị trên Teams, VD cột name: "Máy 1" → "PMG" */
export default function ValueMaps({ columns, maps, onChange }: Props) {
  const update = (index: number, patch: Partial<ValueMap>) =>
    onChange(maps.map((m, i) => (i === index ? { ...m, ...patch } : m)));

  function add() {
    // Thường đổi nhiều giá trị của cùng 1 cột nên chọn sẵn cột của dòng cuối
    const column = maps[maps.length - 1]?.column ?? (columns.length === 1 ? columns[0] : "");
    onChange([...maps, { column, from: "", to: "" }]);
  }

  /** Dán 2 cột từ Excel (giá trị gốc, giá trị mới): mỗi hàng thành 1 dòng */
  function paste(e: ClipboardEvent, index: number) {
    const pairs = e.clipboardData
      .getData("text")
      .split(/\r?\n/)
      .map((line) => line.split("\t").map((v) => v.trim()))
      .filter((cells) => cells[0]);
    if (!pairs.some((cells) => cells.length > 1)) return;
    e.preventDefault();
    const { column } = maps[index];
    const added = pairs.map(([from, to = ""]) => ({ column, from, to }));
    onChange([...maps.slice(0, index), ...added, ...maps.slice(index + 1)]);
  }

  return (
    <div className={styles.field}>
      <span className={styles.label}>Đổi nội dung khi gửi (không bắt buộc)</span>
      {maps.map((m, i) => (
        <div key={i} className={own.rule}>
          <span>Cột</span>
          <select
            className={styles.input}
            aria-label={`Cột cần đổi ở dòng ${i + 1}`}
            value={m.column}
            onChange={(e) => update(i, { column: e.target.value })}
          >
            <option value="">-- Chọn cột --</option>
            {m.column && !columns.includes(m.column) && <option value={m.column}>{m.column} (không gửi)</option>}
            {columns.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            className={`${styles.input} ${own.mapValue}`}
            value={m.from}
            maxLength={BOT_LIMITS.ruleValue}
            placeholder="Giá trị gốc, VD: Máy 1"
            aria-label={`Giá trị gốc ở dòng ${i + 1}`}
            onChange={(e) => update(i, { from: e.target.value })}
            onPaste={(e) => paste(e, i)}
          />
          <span>đổi thành</span>
          <input
            className={`${styles.input} ${own.mapValue}`}
            value={m.to}
            maxLength={BOT_LIMITS.ruleValue}
            placeholder="VD: PMG"
            aria-label={`Giá trị mới ở dòng ${i + 1}`}
            onChange={(e) => update(i, { to: e.target.value })}
          />
          <button
            type="button"
            className={styles.linkBtn}
            aria-label={`Xóa dòng đổi nội dung ${i + 1}`}
            onClick={() => onChange(maps.filter((_, k) => k !== i))}
          >
            Xóa
          </button>
        </div>
      ))}
      {maps.length > 0 && (
        <div className={styles.sub} style={{ marginTop: 0 }}>
          Chỉ đổi chữ hiện trên Teams, không sửa database. Điều kiện gửi / bỏ qua vẫn dùng giá trị gốc. Có thể dán 2 cột từ
          Excel vào ô giá trị gốc.
        </div>
      )}
      {maps.length < BOT_LIMITS.valueMaps && (
        <button type="button" className={own.addSource} onClick={add}>
          ＋ Thêm nội dung cần đổi
        </button>
      )}
    </div>
  );
}
