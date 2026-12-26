"use client";

import { EXTRA_COLORS, HEADER_COLORS, isHexColor, type BaseColor, type TableColor } from "@/lib/automate-bots/shared";
import styles from "../cau-hinh/teams-bot-config.module.css";
import own from "./automate-bots.module.css";

/** Màu mẫu trên nút chọn, gần với màu Teams hiển thị */
const SWATCH: Record<BaseColor, string> = {
  emphasis: "#d1d1d1",
  accent: "#5b9bd5",
  good: "#6bb700",
  warning: "#f8d22a",
  attention: "#d13438",
};

const PRESETS = [
  ...HEADER_COLORS.map((c) => ({ ...c, css: SWATCH[c.key] })),
  ...EXTRA_COLORS.map((c) => ({ ...c, css: c.key })),
];

type Props<T extends TableColor> = {
  /** Tên của phần đang chọn màu, cho trình đọc màn hình */
  label: string;
  value: T;
  /** Có thêm lựa chọn "" = dùng màu chung */
  inherit?: "" extends T ? true : never;
  onChange: (color: T) => void;
};

/** Chọn màu có sẵn hoặc tự chọn màu bất kỳ */
export default function ColorPicker<T extends TableColor>({ label, value, inherit, onChange }: Props<T>) {
  const isCustom = isHexColor(value) && !PRESETS.some((c) => c.key === value);
  return (
    <div className={own.colors} role="group" aria-label={label}>
      {inherit && (
        <button
          type="button"
          className={`${styles.chip} ${value === "" ? styles.chipOn : ""}`}
          aria-pressed={value === ""}
          onClick={() => onChange("" as T)}
        >
          Theo màu chung
        </button>
      )}
      {PRESETS.map((c) => (
        <button
          key={c.key}
          type="button"
          className={own.color}
          style={{ background: c.css }}
          title={c.label}
          aria-label={c.label}
          aria-pressed={value === c.key}
          onClick={() => onChange(c.key as T)}
        />
      ))}
      <label className={`${styles.chip} ${own.customColor} ${isCustom ? styles.chipOn : ""}`}>
        <input
          type="color"
          value={isCustom ? value : "#5b9bd5"}
          aria-label={`${label}: tự chọn màu`}
          onChange={(e) => onChange(e.target.value as T)}
        />
        {isCustom ? value : "Tự chọn"}
      </label>
    </div>
  );
}
