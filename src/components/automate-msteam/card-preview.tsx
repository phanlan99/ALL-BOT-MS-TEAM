"use client";

import { useEffect, useState } from "react";
import type { CardElement, CardTable, FactSet, TextBlock } from "@/lib/automate-bots/card";
import styles from "../cau-hinh/teams-bot-config.module.css";
import own from "./card-preview.module.css";

type PreviewData = { cards: { body: CardElement[]; html: string }[]; errors: string[] };

/**
 * Xem trước card với dữ liệu mới nhất trong database. Không gửi gì lên Teams.
 * request: body JSON của action "preview"; null = chưa chọn đủ thông tin bảng nào.
 * scroll: xem bản tin nhắn HTML có bảng kéo ngang thay vì card.
 */
export default function CardPreview({ request, scroll }: { request: string | null; scroll: boolean }) {
  const [data, setData] = useState<PreviewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [phone, setPhone] = useState(false);

  useEffect(() => {
    if (!request) {
      setData(null);
      setError(null);
      return;
    }
    const controller = new AbortController();
    // Chờ người dùng ngừng gõ rồi mới đọc database
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch("/api/automate-bots/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: request,
          signal: controller.signal,
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
        setData(json);
        setError(null);
      } catch (e) {
        if (!controller.signal.aborted) setError((e as Error).message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 700);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [request]);

  if (!request) return <div className={styles.sub}>Chọn đủ thông tin cho ít nhất 1 bảng hoặc 1 báo cáo để xem trước.</div>;

  return (
    <div>
      <div className={styles.sub} role="status">
        {loading ? "Đang cập nhật..." : "Dữ liệu là bản ghi mới nhất, báo cáo tính tại thời điểm này. Teams có thể hiển thị hơi khác về cỡ chữ và độ rộng."}
      </div>
      <div className={styles.chips}>
        {[false, true].map((isPhone) => (
          <button
            key={String(isPhone)}
            type="button"
            className={`${styles.chip} ${phone === isPhone ? styles.chipOn : ""}`}
            aria-pressed={phone === isPhone}
            onClick={() => setPhone(isPhone)}
          >
            {isPhone ? "Điện thoại" : "Máy tính"}
          </button>
        ))}
      </div>
      {error && <div className={styles.error}>{error}</div>}
      {data?.errors.map((e) => (
        <div key={e} className={styles.error}>
          {e}
        </div>
      ))}
      {data?.cards.map(({ body, html }, i) => (
        <div key={i} className={`${own.card} ${phone ? own.phone : ""}`}>
          {scroll ? (
            // HTML do server tạo ở lib/automate-bots/html.ts, mọi dữ liệu đã được escape
            <div className={own.html} dangerouslySetInnerHTML={{ __html: html }} />
          ) : (
            body.map((element, k) => <Element key={k} element={element} phone={phone} />)
          )}
        </div>
      ))}
    </div>
  );
}

function Element({ element, phone }: { element: CardElement; phone: boolean }) {
  if ("targetWidth" in element) {
    if (phone !== (element.targetWidth === "atMost:narrow")) return null;
    return (
      <div className={element.spacing === "Large" ? own.spaceLarge : own.spaceSmall}>
        {element.items.map((item, i) => (
          <Element key={i} element={item} phone={phone} />
        ))}
      </div>
    );
  }
  if (element.type === "FactSet") return <Facts block={element} />;
  if (element.type === "Container") {
    return (
      <div className={`${own.header} ${own[element.style] ?? ""} ${element.spacing ? own.spaceLarge : ""}`}>
        {element.items.map((item, i) => (
          <Text key={i} block={item} />
        ))}
      </div>
    );
  }
  if (element.type === "Table") return <Table table={element} />;
  return <Text block={element} />;
}

function Text({ block }: { block: TextBlock }) {
  const classes = [
    own.text,
    block.weight && own.bold,
    block.size === "Small" && own.small,
    block.size === "Medium" && own.medium,
    block.isSubtle && own.subtle,
    block.spacing === "Large" && own.spaceLarge,
    block.separator && own.separator,
    !block.wrap && own.noWrap,
  ];
  return <div className={classes.filter(Boolean).join(" ")}>{block.text}</div>;
}

function Facts({ block }: { block: FactSet }) {
  const spacing = block.spacing === "Large" ? own.spaceLarge : own.spaceSmall;
  return (
    <dl className={`${own.facts} ${spacing} ${block.separator ? own.separator : ""}`}>
      {block.facts.map((fact, i) => (
        <div key={i}>
          <dt>{fact.title}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Table({ table }: { table: CardTable }) {
  const total = table.columns.reduce((sum, c) => sum + c.width, 0);
  const [header, ...rows] = table.rows;
  const spacing = table.spacing === "Large" ? own.spaceLarge : own.spaceSmall;
  return (
    <table className={`${own.table} ${spacing} ${table.showGridLines ? own.grid : ""}`}>
      <colgroup>
        {table.columns.map((c, i) => (
          <col key={i} style={{ width: `${(c.width / total) * 100}%` }} />
        ))}
      </colgroup>
      <thead>
        <tr className={own[header.style ?? ""] ?? ""}>
          {header.cells.map((cell, i) => (
            <th key={i} title={cell.items[0].text}>
              <Text block={cell.items[0]} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <tr key={r}>
            {row.cells.map((cell, i) => (
              <td key={i}>
                <Text block={cell.items[0]} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
