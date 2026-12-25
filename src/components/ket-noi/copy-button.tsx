"use client";

import { useEffect, useState } from "react";
import styles from "./db-schema-viewer.module.css";

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // navigator.clipboard không có khi mở trang qua http://<IP> (không phải localhost/https)
    const active = document.activeElement as HTMLElement | null;
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      area.remove();
      active?.focus();
    }
  }
}

type Props = {
  text: string;
  /** Mô tả nội dung sẽ sao chép (tooltip + trình đọc màn hình) */
  title: string;
  /** Chữ trên nút; bỏ trống = nút nhỏ chỉ có biểu tượng */
  label?: string;
};

export default function CopyButton({ text, title, label }: Props) {
  const [status, setStatus] = useState<"idle" | "ok" | "fail">("idle");

  useEffect(() => {
    if (status === "idle") return;
    const timer = setTimeout(() => setStatus("idle"), 1500);
    return () => clearTimeout(timer);
  }, [status]);

  const icon = status === "ok" ? "✓" : status === "fail" ? "✕" : "⧉";
  const message = status === "ok" ? "Đã chép" : status === "fail" ? "Không chép được" : label;

  return (
    <button
      type="button"
      className={`${styles.copy} ${status === "ok" ? styles.copyOk : ""} ${status === "fail" ? styles.copyFail : ""}`}
      onClick={async () => setStatus((await copyText(text)) ? "ok" : "fail")}
      title={title}
      aria-label={status === "idle" ? title : message}
    >
      {icon}
      {label && ` ${message}`}
    </button>
  );
}
