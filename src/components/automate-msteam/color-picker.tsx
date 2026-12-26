"use client";

import { HEADER_COLORS, type HeaderColor, type TableColor } from "@/lib/automate-bots/shared";
import styles from "../cau-hinh/teams-bot-config.module.css";
import own from "./automate-bots.module.css";

/** Màu mẫu trên nút chọn, gần với màu Teams hiển thị */
const SWATCH: Record<HeaderColor, string> = {
  emphasis: "#d1d1d1",
  accent: "#5b9bd5",
  good: "#6bb700",
  warning: "#f8d22a",
  attention: "#d13438",
};

type Props<T extends TableColor> = {
  /** Tên của phần đang chọn màu, cho trình đọc màn hình */
  label: string;
  value: T;
  /** Có thêm lựa chọn "" = dùng màu chung */
  inherit?: "" extends T ? true : never;
  onChange: (color: T) => void;
};

export default function ColorPicker<T extends TableColor>({ label, value, inherit, onChange }: Props<T>) {
  const options: { key: TableColor; label: string }[] = [
    ...(inherit ? [{ key: "" as const, label: "Theo màu chung" }] : []),
    ...HEADER_COLORS,
  ];
  return (
    <div className={styles.chips} style={{ marginTop: 0 }} role="group" aria-label={label}>
      {options.map((c) => (
        <button
          key={c.key}
          type="button"
          className={`${styles.chip} ${value === c.key ? styles.chipOn : ""}`}
          aria-pressed={value === c.key}
          onClick={() => onChange(c.key as T)}
        >
          {c.key && <span className={own.swatch} style={{ background: SWATCH[c.key] }} aria-hidden />}
          {c.label}
        </button>
      ))}
    </div>
  );
}
