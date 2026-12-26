"use client";

import { useId, useState } from "react";
import {
  DEFAULT_PERIOD_MIN,
  formatPeriod,
  isValidPeriod,
  MAX_PERIOD_MIN,
  nextPeriodAt,
  PERIOD_OPTIONS,
} from "@/lib/automate-bots/shared";
import styles from "../cau-hinh/teams-bot-config.module.css";
import own from "./automate-bots.module.css";

type Props = {
  /** 0 = gửi ngay; > 0 = mỗi N phút; NaN = đang nhập dở / không hợp lệ */
  value: number;
  onChange: (periodMin: number) => void;
};

/** Các giờ gửi sắp tới, để người dùng kiểm tra chu kỳ vừa chọn */
function upcoming(periodMin: number, count: number): string {
  const times: string[] = [];
  let at = Date.now();
  for (let i = 0; i < count; i++) {
    at = nextPeriodAt(periodMin, at);
    times.push(new Date(at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }));
  }
  return times.join(", ");
}

/** Ô "Khi nào gửi?": gửi ngay, chọn chu kỳ có sẵn hoặc tự nhập */
export default function PeriodField({ value, onChange }: Props) {
  const uid = useId();
  const [custom, setCustom] = useState(value !== 0 && !PERIOD_OPTIONS.includes(value));

  function choose(next: string) {
    const isCustom = next === "custom";
    setCustom(isCustom);
    // Chuyển sang tự nhập thì bắt đầu từ chu kỳ đang chọn
    onChange(isCustom ? value || DEFAULT_PERIOD_MIN : Number(next));
  }

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={uid}>
        Khi nào gửi?
      </label>
      <select id={uid} className={styles.input} value={custom ? "custom" : value} onChange={(e) => choose(e.target.value)}>
        <option value={0}>Ngay khi có dữ liệu mới</option>
        {PERIOD_OPTIONS.map((min) => (
          <option key={min} value={min}>
            Mỗi {formatPeriod(min)}
          </option>
        ))}
        <option value="custom">Tùy chỉnh...</option>
      </select>

      {custom && <CustomPeriod value={value} onChange={onChange} />}

      {isValidPeriod(value) && (
        <div className={styles.sub} style={{ marginTop: 0 }}>
          Lần gửi sắp tới: {upcoming(value, 3)}... Giờ gửi tính từ 0:00 mỗi ngày. Không có dữ liệu mới thì không gửi.
        </div>
      )}
    </div>
  );
}

function CustomPeriod({ value, onChange }: Props) {
  // Giữ riêng chữ đang gõ để xóa trống / nhập "1.5" được
  const [unit, setUnit] = useState(value > 0 && value % 60 === 0 ? 60 : 1);
  const [text, setText] = useState(value > 0 ? String(value / unit) : "");

  function update(nextText: string, nextUnit: number) {
    setText(nextText);
    setUnit(nextUnit);
    // Khử sai số số thực, VD 1.1 * 60 = 66.00000000000001
    const minutes = Number((Number(nextText) * nextUnit).toFixed(6));
    onChange(isValidPeriod(minutes) ? minutes : NaN);
  }

  return (
    <>
      <div className={own.period}>
        <span>Mỗi</span>
        <input
          className={styles.input}
          type="number"
          min={unit === 60 ? 0.5 : 1}
          max={MAX_PERIOD_MIN / unit}
          step={unit === 60 ? 0.5 : 1}
          value={text}
          aria-label="Độ dài chu kỳ"
          aria-invalid={!isValidPeriod(value)}
          onChange={(e) => update(e.target.value, unit)}
        />
        <select
          className={styles.input}
          value={unit}
          aria-label="Đơn vị chu kỳ"
          onChange={(e) => update(text, Number(e.target.value))}
        >
          <option value={1}>phút</option>
          <option value={60}>giờ</option>
        </select>
      </div>
      {!isValidPeriod(value) && (
        <div className={own.warn}>Nhập chu kỳ từ 1 phút đến {MAX_PERIOD_MIN / 60} giờ, tròn đến phút.</div>
      )}
    </>
  );
}
