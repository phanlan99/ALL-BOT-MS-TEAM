"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BOT_LIMITS,
  CARD_LAYOUTS,
  DEFAULT_CARD_STYLE,
  HEADER_COLORS,
  type CardStyle,
  type HeaderColor,
  type PublicBot,
} from "@/lib/automate-bots/shared";
import type { DbKey, DbTable } from "@/lib/db";
import styles from "../cau-hinh/teams-bot-config.module.css";
import own from "./automate-bots.module.css";
import CardPreview from "./card-preview";
import SourceEditor, { missingInSource, type SchemaState, type SourceDraft } from "./source-editor";

type Props = {
  /** null = tạo mới */
  bot: PublicBot | null;
  onSaved: (message: string) => void;
  onCancel: () => void;
};

/** Màu mẫu trên nút chọn, gần với màu Teams hiển thị */
const SWATCH: Record<HeaderColor, string> = {
  emphasis: "#d1d1d1",
  accent: "#5b9bd5",
  good: "#6bb700",
  warning: "#f8d22a",
  attention: "#d13438",
};

const emptySource = (key: number, dbKey: DbKey | null): SourceDraft => ({
  key,
  title: "",
  dbKey,
  tableName: "",
  columns: [],
  columnLabels: {},
  cursorColumn: "",
});

/** Dữ liệu 1 bảng gửi lên API (bỏ khóa tạm của React) */
function toPayload({ id, title, dbKey, tableName, columns, columnLabels, cursorColumn }: SourceDraft) {
  return { id, title, dbKey, tableName, columns, columnLabels, cursorColumn };
}

export default function BotForm({ bot, onSaved, onCancel }: Props) {
  const [name, setName] = useState(bot?.name ?? "");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [sources, setSources] = useState<SourceDraft[]>(() =>
    bot
      ? bot.sources.map(({ id, title, dbKey, tableName, columns, columnLabels, cursorColumn }, key) => ({
          key,
          id,
          title,
          dbKey,
          tableName,
          columns,
          columnLabels,
          cursorColumn,
        }))
      : [emptySource(0, null)]
  );
  const nextKey = useRef(sources.length);
  const [intervalSec, setIntervalSec] = useState(bot?.intervalSec ?? BOT_LIMITS.intervalSec.default);
  const [maxPerCycle, setMaxPerCycle] = useState(bot?.maxPerCycle ?? BOT_LIMITS.maxPerCycle.default);
  const [mergeCards, setMergeCards] = useState(bot?.mergeCards ?? true);
  const [cardStyle, setCardStyle] = useState<CardStyle>(bot?.cardStyle ?? DEFAULT_CARD_STYLE);
  const [showPreview, setShowPreview] = useState(false);
  const [enabled, setEnabled] = useState(bot?.enabled ?? true);

  // Danh sách bảng theo từng database, tải 1 lần rồi dùng chung cho mọi mục
  const [schemas, setSchemas] = useState<Partial<Record<DbKey, SchemaState>>>({});
  const requested = useRef(new Set<DbKey>());
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadSchema = useCallback(async (dbKey: DbKey) => {
    requested.current.add(dbKey);
    setSchemas((prev) => ({ ...prev, [dbKey]: undefined }));
    let state: SchemaState;
    try {
      const res = await fetch(`/api/db/schema?db=${dbKey}`, { cache: "no-store" });
      const data: { tables?: DbTable[]; error?: { message: string } } = await res.json();
      state = data.tables ? { tables: data.tables } : { error: data.error?.message ?? "Không đọc được danh sách bảng." };
    } catch (e) {
      state = { error: "Không gọi được API: " + (e as Error).message };
    }
    setSchemas((prev) => ({ ...prev, [dbKey]: state }));
  }, []);

  useEffect(() => {
    for (const { dbKey } of sources) {
      if (dbKey && !requested.current.has(dbKey)) loadSchema(dbKey);
    }
  }, [sources, loadSchema]);

  function updateSource(key: number, patch: Partial<SourceDraft>) {
    setSources((prev) => prev.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  }

  function addSource() {
    // Chọn sẵn database của bảng cuối vì thường thêm nhiều bảng cùng database
    const lastDb = sources[sources.length - 1]?.dbKey ?? null;
    setSources([...sources, emptySource(nextKey.current++, lastDb)]);
  }

  const updateStyle = (patch: Partial<CardStyle>) => setCardStyle((prev) => ({ ...prev, ...patch }));

  // Chỉ xem trước các bảng đã nhập đủ
  const readySources = sources.filter((s) => missingInSource(s).length === 0);
  const previewRequest = readySources.length
    ? JSON.stringify({ action: "preview", name, sources: readySources.map(toPayload), mergeCards, cardStyle })
    : null;

  const missing = [
    !name.trim() && "tên bot",
    !webhookUrl.trim() && !bot?.hasWebhook && "URL webhook",
    ...sources.map((s, i) => missingInSource(s).length > 0 && `thông tin bảng ${i + 1}`),
  ].filter(Boolean);
  const blocked = !!busy || missing.length > 0;

  async function submit(kind: "save" | "test") {
    setBusy(kind);
    setMsg(null);
    try {
      const res = await fetch(kind === "test" ? "/api/automate-bots/action" : "/api/automate-bots", {
        method: kind === "save" && bot ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: kind === "test" ? "test" : undefined,
          id: bot?.id,
          name,
          webhookUrl: webhookUrl.trim() || undefined,
          sources: sources.map(toPayload),
          cardStyle,
          intervalSec,
          maxPerCycle,
          mergeCards,
          enabled,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      if (kind === "save") onSaved(bot ? `Đã lưu bot "${name}".` : `Đã tạo bot "${name}".`);
      else setMsg({ ok: true, text: data.message });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={styles.card}>
      <div className={styles.title}>{bot ? `Sửa bot: ${bot.name}` : "Tạo bot mới"}</div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="bot-name">
          1. Tên bot (hiện làm tiêu đề tin nhắn)
        </label>
        <input
          id="bot-name"
          className={styles.input}
          value={name}
          maxLength={BOT_LIMITS.name}
          placeholder="VD: Thông báo khắc laser"
          onChange={(e) => setName(e.target.value)}
        />
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="bot-webhook">
          2. URL Webhook (Power Automate / Teams)
        </label>
        {bot?.hasWebhook && (
          <div className={styles.current}>
            Đang lưu: <code>{bot.webhookMasked}</code>
          </div>
        )}
        <input
          id="bot-webhook"
          className={styles.input}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={webhookUrl}
          placeholder={bot?.hasWebhook ? "Bỏ trống = giữ URL hiện tại. Dán URL mới để thay." : "https://..."}
          onChange={(e) => setWebhookUrl(e.target.value)}
        />
      </div>

      <div className={styles.field}>
        <span className={styles.label}>
          3. Các bảng cần theo dõi ({sources.length}/{BOT_LIMITS.sources})
        </span>
        {sources.map((s, i) => (
          <SourceEditor
            key={s.key}
            index={i}
            source={s}
            schema={s.dbKey ? schemas[s.dbKey] : undefined}
            usedTables={sources.filter((o) => o.key !== s.key && o.dbKey === s.dbKey).map((o) => o.tableName)}
            canRemove={sources.length > 1}
            onChange={(patch) => updateSource(s.key, patch)}
            onRemove={() => setSources(sources.filter((o) => o.key !== s.key))}
            onReloadSchema={() => s.dbKey && loadSchema(s.dbKey)}
          />
        ))}
        <button
          type="button"
          className={own.addSource}
          disabled={sources.length >= BOT_LIMITS.sources}
          onClick={addSource}
        >
          ＋ Thêm bảng
        </button>
      </div>

      {sources.length > 1 && (
        <div className={styles.field} role="radiogroup" aria-label="Cách gửi khi có nhiều bảng">
          <span className={styles.label}>4. Cách gửi khi có nhiều bảng</span>
          <div className={styles.checks}>
            <label>
              <input type="radio" name="merge-cards" checked={mergeCards} onChange={() => setMergeCards(true)} />
              Gộp: các bảng nằm chung 1 card
            </label>
            <label>
              <input type="radio" name="merge-cards" checked={!mergeCards} onChange={() => setMergeCards(false)} />
              Tách: mỗi bảng 1 card
            </label>
          </div>
          {mergeCards && (
            <div className={styles.sub}>
              Card gồm các bảng có dữ liệu mới trong cùng một lượt quét. Muốn ít card hơn, hãy tăng chu kỳ quét ở phần Tùy chọn
              thêm (VD: 300 giây = tối đa khoảng 1 card mỗi 5 phút).
            </div>
          )}
        </div>
      )}

      <div className={styles.field}>
        <span className={styles.label}>{sources.length > 1 ? 5 : 4}. Thiết kế card</span>
        <div className={own.source} style={{ marginTop: 0 }}>
          <span className={styles.label}>Kiểu hiển thị dữ liệu</span>
          <div className={styles.chips} style={{ marginBottom: 14 }}>
            {CARD_LAYOUTS.map((l) => (
              <button
                key={l.key}
                type="button"
                className={`${styles.chip} ${cardStyle.layout === l.key ? styles.chipOn : ""}`}
                aria-pressed={cardStyle.layout === l.key}
                onClick={() => updateStyle({ layout: l.key })}
              >
                {l.label}
              </button>
            ))}
          </div>
          {cardStyle.layout === "scroll" && (
            <div className={styles.sub} style={{ marginBottom: 14 }}>
              Trong Power Automate, thay bước đăng card của flow bằng <b>Post message in a chat or channel</b>, ô Message nhập
              biểu thức <code>{"triggerBody()?['html']"}</code>. Chưa chỉnh flow thì Teams vẫn nhận card tự động. Flow đã chỉnh
              luôn đăng bảng kéo ngang, dù chọn kiểu nào ở trên.
            </div>
          )}

          <span className={styles.label}>Màu đầu card và hàng tiêu đề</span>
          <div className={styles.chips}>
            {HEADER_COLORS.map((c) => (
              <button
                key={c.key}
                type="button"
                className={`${styles.chip} ${cardStyle.headerColor === c.key ? styles.chipOn : ""}`}
                aria-pressed={cardStyle.headerColor === c.key}
                onClick={() => updateStyle({ headerColor: c.key })}
              >
                <span className={own.swatch} style={{ background: SWATCH[c.key] }} aria-hidden />
                {c.label}
              </button>
            ))}
          </div>

          <div className={styles.row}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="card-subtitle">
                Dòng phụ dưới tên bot (bỏ trống = không hiện)
              </label>
              <input
                id="card-subtitle"
                className={styles.input}
                value={cardStyle.subtitle}
                maxLength={BOT_LIMITS.cardText}
                placeholder="VD: Chuyền Laser 1"
                onChange={(e) => updateStyle({ subtitle: e.target.value })}
              />
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="card-footer">
                Ghi chú cuối card (bỏ trống = không hiện)
              </label>
              <input
                id="card-footer"
                className={styles.input}
                value={cardStyle.footer}
                maxLength={BOT_LIMITS.cardText}
                placeholder="VD: Có lỗi vui lòng báo bộ phận PE"
                onChange={(e) => updateStyle({ footer: e.target.value })}
              />
            </div>
          </div>

          <div className={styles.checks} style={{ marginTop: 14 }}>
            <label>
              <input
                type="checkbox"
                checked={cardStyle.showCount}
                onChange={(e) => updateStyle({ showCount: e.target.checked })}
              />
              Hiện số bảng, số dòng
            </label>
            <label>
              <input
                type="checkbox"
                checked={cardStyle.showTime}
                onChange={(e) => updateStyle({ showTime: e.target.checked })}
              />
              Hiện giờ gửi
            </label>
            <label>
              <input
                type="checkbox"
                checked={cardStyle.gridLines}
                onChange={(e) => updateStyle({ gridLines: e.target.checked })}
              />
              Kẻ ô trong bảng
            </label>
          </div>

          <div style={{ marginTop: 14 }}>
            <button
              type="button"
              className={own.addSource}
              aria-expanded={showPreview}
              onClick={() => setShowPreview(!showPreview)}
            >
              {showPreview ? "Ẩn xem trước" : "Xem trước card"}
            </button>
            {showPreview && <CardPreview request={previewRequest} scroll={cardStyle.layout === "scroll"} />}
          </div>
        </div>
      </div>

      <details className={own.advanced}>
        <summary>Tùy chọn thêm (có sẵn mặc định)</summary>
        <div className={styles.row}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="bot-interval">
              Chu kỳ quét (giây)
            </label>
            <input
              id="bot-interval"
              className={styles.input}
              type="number"
              min={BOT_LIMITS.intervalSec.min}
              max={BOT_LIMITS.intervalSec.max}
              value={intervalSec}
              onChange={(e) => setIntervalSec(Number(e.target.value))}
            />
          </div>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="bot-max">
              Số dòng tối đa / lượt quét (mỗi bảng)
            </label>
            <input
              id="bot-max"
              className={styles.input}
              type="number"
              min={BOT_LIMITS.maxPerCycle.min}
              max={BOT_LIMITS.maxPerCycle.max}
              value={maxPerCycle}
              onChange={(e) => setMaxPerCycle(Number(e.target.value))}
            />
          </div>
        </div>
      </details>

      <label className={styles.switchRow}>
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        <span>Bật bot ngay sau khi lưu</span>
      </label>

      {msg && <div className={msg.ok ? styles.okMsg : styles.error}>{msg.text}</div>}
      {missing.length > 0 && <div className={styles.sub}>Còn thiếu: {missing.join(", ")}.</div>}

      <div className={styles.actions}>
        <button type="button" className={styles.button} disabled={blocked} onClick={() => submit("save")}>
          {busy === "save" ? "Đang lưu..." : bot ? "Lưu thay đổi" : "Tạo bot"}
        </button>
        <button type="button" className={styles.buttonAlt} disabled={blocked} onClick={() => submit("test")}>
          {busy === "test" ? "Đang gửi..." : `Gửi thử bản ghi mới nhất (${mergeCards ? 1 : sources.length} card)`}
        </button>
        <button type="button" className={styles.buttonAlt} disabled={!!busy} onClick={onCancel}>
          Hủy
        </button>
      </div>
    </div>
  );
}
