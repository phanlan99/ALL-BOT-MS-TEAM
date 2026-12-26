"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BOT_LIMITS,
  CARD_LAYOUTS,
  DEFAULT_CARD_STYLE,
  type CardStyle,
  isHexColor,
  type TableColor,
  type PublicBot,
} from "@/lib/automate-bots/shared";
import { REPORT_LIMITS } from "@/lib/automate-bots/report-types";
import type { DbKey, DbTable } from "@/lib/db";
import styles from "../cau-hinh/teams-bot-config.module.css";
import own from "./automate-bots.module.css";
import CardPreview from "./card-preview";
import ColorPicker from "./color-picker";
import { emptyFilters } from "./filter-fields";
import ReportEditor, { emptyReport, missingInReport, type ReportDraft } from "./report-editor";
import SourceEditor, { missingInSource, type SourceDraft } from "./source-editor";
import type { SchemaState } from "./table-picker";

type Props = {
  /** null = tạo mới */
  bot: PublicBot | null;
  onSaved: (message: string) => void;
  onCancel: () => void;
};

const STEPS = ["Kênh Teams", "Dữ liệu", "Báo cáo", "Hiển thị & lưu"];

const emptySource = (key: number, dbKey: DbKey | null, periodMin = 0): SourceDraft => ({
  key,
  title: "",
  headerColor: "",
  dbKey,
  tableName: "",
  columns: [],
  columnLabels: {},
  cursorColumn: "",
  periodMin,
  ...emptyFilters(),
});

/** Dữ liệu 1 bảng gửi lên API (bỏ khóa tạm của React) */
function toPayload({ key: _key, ...source }: SourceDraft) {
  return source;
}

export default function BotForm({ bot, onSaved, onCancel }: Props) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState(bot?.name ?? "");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [sources, setSources] = useState<SourceDraft[]>(() =>
    bot
      ? // Bỏ mốc đang chạy, form không sửa phần này
        bot.sources.map(({ lastCursor: _cursor, lastPeriodAt: _period, ...source }, key) => ({ ...source, key }))
      : [emptySource(0, null)]
  );
  const nextKey = useRef(sources.length);
  const [reports, setReports] = useState<ReportDraft[]>(bot?.reports ?? []);
  // Báo cáo đã lưu thì thu gọn sẵn, mới thêm thì mở
  const savedReports = useRef(new Set(bot?.reports.map((r) => r.id)));
  const [intervalSec, setIntervalSec] = useState(bot?.intervalSec ?? BOT_LIMITS.intervalSec.default);
  const [maxPerCycle, setMaxPerCycle] = useState(bot?.maxPerCycle ?? BOT_LIMITS.maxPerCycle.default);
  const [mergeCards, setMergeCards] = useState(bot?.mergeCards ?? true);
  const [cardStyle, setCardStyle] = useState<CardStyle>(bot?.cardStyle ?? DEFAULT_CARD_STYLE);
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
    for (const { dbKey } of [...sources, ...reports]) {
      if (dbKey && !requested.current.has(dbKey)) loadSchema(dbKey);
    }
  }, [sources, reports, loadSchema]);

  function updateSource(key: number, patch: Partial<SourceDraft>) {
    setSources((prev) => prev.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  }

  function addSource() {
    // Chọn sẵn database và thời điểm gửi của bảng cuối vì các bảng trong 1 bot thường giống nhau
    const last = sources[sources.length - 1];
    setSources([...sources, emptySource(nextKey.current++, last?.dbKey ?? null, last?.periodMin)]);
  }

  const updateReport = (id: string, patch: Partial<ReportDraft>) =>
    setReports((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  function addReport() {
    const near = reports[reports.length - 1] ?? sources[sources.length - 1];
    setReports([...reports, emptyReport(near?.dbKey ?? null)]);
  }

  const updateStyle = (patch: Partial<CardStyle>) => setCardStyle((prev) => ({ ...prev, ...patch }));

  // Các bảng sẽ hiện trên Teams, gồm cả bảng thống kê của báo cáo, để chọn màu riêng
  const colorTables = [
    ...sources
      .filter((s) => s.tableName)
      .map((s) => ({
        key: `s${s.key}`,
        name: s.title.trim() || s.tableName,
        hasTitle: !!s.title.trim(),
        color: s.headerColor,
        setColor: (headerColor: TableColor) => updateSource(s.key, { headerColor }),
      })),
    ...reports.flatMap((r, i) =>
      r.sections.map((section, k) => ({
        key: `${r.id}/${k}`,
        name: `${r.title.trim() || `Báo cáo ${i + 1}`} › ${section.title.trim() || `Bảng thống kê ${k + 1}`}`,
        hasTitle: !!section.title.trim(),
        color: section.headerColor,
        setColor: (headerColor: TableColor) =>
          updateReport(r.id, { sections: r.sections.map((o, n) => (n === k ? { ...o, headerColor } : o)) }),
      }))
    ),
  ];

  // Chỉ xem trước các bảng đã nhập đủ
  const readySources = sources.filter((s) => missingInSource(s).length === 0);
  const readyReports = reports.filter((r) => missingInReport(r).length === 0);
  const previewRequest =
    readySources.length + readyReports.length > 0
      ? JSON.stringify({
          action: "preview",
          name,
          sources: readySources.map(toPayload),
          reports: readyReports,
          mergeCards,
          cardStyle,
        })
      : null;

  // Mục còn thiếu của từng bước, cùng thứ tự với STEPS
  const stepMissing = [
    [!name.trim() && "tên bot", !webhookUrl.trim() && !bot?.hasWebhook && "URL webhook"].filter(Boolean),
    sources.flatMap((s, i) => {
      const items = missingInSource(s);
      return items.length ? [`${items.join(", ")} (bảng ${i + 1})`] : [];
    }),
    [
      ...(sources.length + reports.length === 0 ? ["ít nhất 1 bảng dữ liệu hoặc 1 báo cáo"] : []),
      ...reports.flatMap((r, i) => {
        const items = missingInReport(r);
        return items.length ? [`${items.join(", ")} (báo cáo ${i + 1})`] : [];
      }),
    ],
    [],
  ];
  const missing = stepMissing.flat();
  const blocked = !!busy || missing.length > 0;
  const isLast = step === STEPS.length - 1;
  // Bot mới: chỉ nhắc phần của bước đang mở. Sửa bot / bước cuối: nhắc hết vì nút lưu đang bị khóa
  const shownMissing = isLast || bot ? missing : stepMissing[step];

  function goTo(next: number) {
    setMsg(null);
    setStep(next);
  }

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
          reports,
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

      <nav className={own.steps} aria-label="Các bước thiết lập bot">
        {STEPS.map((label, i) => {
          const done = stepMissing[i].length === 0 && (!!bot || i < step);
          return (
            <button
              key={label}
              type="button"
              className={own.step}
              aria-current={i === step ? "step" : undefined}
              onClick={() => goTo(i)}
            >
              <span className={`${own.stepNo} ${done ? own.stepDone : ""}`}>{done ? "✓" : i + 1}</span>
              {label}
            </button>
          );
        })}
      </nav>

      {step === 0 && (
        <>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="bot-name">
              Tên bot (hiện làm tiêu đề tin nhắn)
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
              URL Webhook của kênh Teams (Power Automate)
            </label>
            <input
              id="bot-webhook"
              className={styles.input}
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={webhookUrl}
              placeholder={bot?.hasWebhook ? "Bỏ trống = giữ URL hiện tại" : "https://..."}
              onChange={(e) => setWebhookUrl(e.target.value)}
            />
            {bot?.hasWebhook && (
              <div className={styles.current}>
                Đang lưu: <code>{bot.webhookMasked}</code>
              </div>
            )}
          </div>
        </>
      )}

      {/* Chỉ ẩn chứ không gỡ, để giữ trạng thái mở / thu gọn và ô lọc của từng bảng */}
      <div hidden={step !== 1}>
        <div className={styles.sub}>
          {sources.length > 0
            ? "Gửi từng dòng dữ liệu mới của các bảng dưới đây. Nếu chỉ cần báo cáo tổng hợp, bấm Bỏ rồi sang bước Báo cáo."
            : "Bot này không gửi từng dòng dữ liệu, chỉ gửi báo cáo ở bước sau."}
        </div>
        {sources.map((s, i) => (
          <SourceEditor
            key={s.key}
            index={i}
            source={s}
            defaultOpen={s.id === undefined || sources.length === 1}
            schema={s.dbKey ? schemas[s.dbKey] : undefined}
            usedTables={sources.filter((o) => o.key !== s.key && o.dbKey === s.dbKey).map((o) => o.tableName)}
            canRemove
            onChange={(patch) => updateSource(s.key, patch)}
            onRemove={() => setSources(sources.filter((o) => o.key !== s.key))}
            onReloadSchema={() => s.dbKey && loadSchema(s.dbKey)}
          />
        ))}
        {sources.length < BOT_LIMITS.sources && (
          <button type="button" className={own.addSource} style={{ marginTop: 12 }} onClick={addSource}>
            {sources.length > 0 ? "＋ Thêm bảng khác" : "＋ Thêm bảng dữ liệu"}
          </button>
        )}

        {sources.length > 1 && (
          <div className={styles.field} role="radiogroup" aria-label="Cách gửi khi có nhiều bảng">
            <span className={styles.label}>Khi nhiều bảng cùng có dữ liệu mới</span>
            <div className={styles.checks}>
              <label>
                <input type="radio" name="merge-cards" checked={mergeCards} onChange={() => setMergeCards(true)} />
                Gộp vào 1 tin nhắn
              </label>
              <label>
                <input type="radio" name="merge-cards" checked={!mergeCards} onChange={() => setMergeCards(false)} />
                Mỗi bảng 1 tin nhắn
              </label>
            </div>
          </div>
        )}
      </div>

      <div hidden={step !== 2}>
        <div className={styles.sub}>
          Không bắt buộc. Báo cáo đếm số dữ liệu theo ngày, tuần, tháng rồi gửi 1 bảng tổng hợp vào giờ hẹn.
        </div>
        {reports.map((r, i) => (
          <ReportEditor
            key={r.id}
            index={i}
            report={r}
            defaultOpen={!savedReports.current.has(r.id) || reports.length === 1}
            schema={r.dbKey ? schemas[r.dbKey] : undefined}
            onChange={(patch) => updateReport(r.id, patch)}
            onRemove={() => setReports(reports.filter((o) => o.id !== r.id))}
            onReloadSchema={() => r.dbKey && loadSchema(r.dbKey)}
          />
        ))}
        {reports.length < REPORT_LIMITS.reports && (
          <button type="button" className={own.addSource} style={{ marginTop: 12 }} onClick={addReport}>
            ＋ Thêm báo cáo
          </button>
        )}
      </div>

      {step === 3 && (
        <>
          <div className={styles.field}>
            <span className={styles.label}>Kiểu hiển thị</span>
            <div className={styles.chips} style={{ marginTop: 0 }}>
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
            <div className={styles.sub} style={{ marginTop: 0 }}>
              {CARD_LAYOUTS.find((l) => l.key === cardStyle.layout)?.hint}
            </div>
            {cardStyle.layout === "scroll" && (
              <details className={own.advanced} style={{ marginTop: 0 }}>
                <summary>Xem cách chỉnh flow</summary>
                <div className={styles.sub}>
                  Trong Power Automate, thay bước đăng card của flow bằng <b>Post message in a chat or channel</b>, ô Message
                  nhập biểu thức <code>{"triggerBody()?['html']"}</code>. Chưa chỉnh flow thì Teams vẫn nhận card tự động. Flow
                  đã chỉnh luôn đăng bảng kéo ngang, dù chọn kiểu nào ở trên.
                </div>
              </details>
            )}
          </div>

          <div className={styles.field}>
            <span className={styles.label}>Màu chung (đầu tin nhắn và các bảng)</span>
            <ColorPicker
              label="Màu chung"
              value={cardStyle.headerColor}
              onChange={(headerColor) => updateStyle({ headerColor })}
            />
          </div>

          {colorTables.length > 0 && (
            <div className={styles.field}>
              <span className={styles.label}>Màu riêng từng bảng</span>
              {colorTables.map((t) => (
                <div key={t.key} className={own.colorRow}>
                  <span>{t.name}</span>
                  <ColorPicker<TableColor> label={`Màu của ${t.name}`} inherit value={t.color} onChange={t.setColor} />
                </div>
              ))}
              {cardStyle.layout === "list" && colorTables.some((t) => t.color && !t.hasTitle) && (
                <div className={own.warn}>
                  Kiểu Danh sách chỉ hiện màu ở tiêu đề bảng. Hãy đặt tiêu đề cho bảng có màu riêng để thấy màu.
                </div>
              )}
            </div>
          )}

          {[cardStyle.headerColor, ...colorTables.map((t) => t.color)].some(isHexColor) && (
            <div className={cardStyle.layout === "scroll" ? styles.sub : own.warn}>
              {cardStyle.layout === "scroll"
                ? "Màu hiện đúng như đã chọn khi flow đã chỉnh để đăng Bảng kéo ngang. Flow chưa chỉnh thì Teams dùng màu gần nhất trong 5 màu có sẵn."
                : "Kiểu hiển thị này chỉ có 5 màu đầu tiên, màu khác được đổi sang màu gần nhất. Muốn đúng màu, hãy chọn kiểu Bảng kéo ngang."}
            </div>
          )}

          <details className={own.advanced}>
            <summary>Tùy chọn thêm (không bắt buộc)</summary>
            <div className={styles.row}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="card-subtitle">
                  Dòng phụ dưới tên bot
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
                  Ghi chú cuối tin nhắn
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
            {/* 2 giới hạn này chỉ áp dụng cho bảng gửi ngay */}
            {sources.some((s) => s.periodMin === 0) && (
              <div className={styles.row}>
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="bot-interval">
                    Kiểm tra dữ liệu mới mỗi (giây)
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
                    Số dòng tối đa mỗi lần kiểm tra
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
            )}
          </details>

          <div className={styles.field}>
            <span className={styles.label}>Xem trước</span>
            <CardPreview request={previewRequest} scroll={cardStyle.layout === "scroll"} />
          </div>

          <label className={styles.switchRow}>
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            <span>Bật bot ngay sau khi lưu</span>
          </label>
        </>
      )}

      {msg && (
        <div className={msg.ok ? styles.okMsg : styles.error} role="status">
          {msg.text}
        </div>
      )}
      {shownMissing.length > 0 && <div className={styles.sub}>Còn thiếu: {shownMissing.join(", ")}.</div>}

      <div className={own.footer}>
        <button type="button" className={own.ghost} disabled={!!busy} onClick={onCancel}>
          Hủy
        </button>
        <span className={own.footerSpace} />
        {step > 0 && (
          <button type="button" className={own.ghost} disabled={!!busy} onClick={() => goTo(step - 1)}>
            Quay lại
          </button>
        )}
        {isLast ? (
          <button type="button" className={styles.buttonAlt} disabled={blocked} onClick={() => submit("test")}>
            {busy === "test" ? "Đang gửi..." : "Gửi thử lên Teams"}
          </button>
        ) : (
          <button
            type="button"
            className={bot ? styles.buttonAlt : styles.button}
            disabled={!!busy || stepMissing[step].length > 0}
            onClick={() => goTo(step + 1)}
          >
            Tiếp tục
          </button>
        )}
        {/* Sửa bot thì lưu được ở bất kỳ bước nào */}
        {(isLast || bot) && (
          <button type="button" className={styles.button} disabled={blocked} onClick={() => submit("save")}>
            {busy === "save" ? "Đang lưu..." : bot ? "Lưu thay đổi" : "Tạo bot"}
          </button>
        )}
      </div>
    </div>
  );
}
