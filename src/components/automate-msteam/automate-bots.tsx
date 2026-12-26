"use client";

import { useCallback, useEffect, useState } from "react";
import { formatPeriod, nextPeriodAt, type PublicBot, type RowFilters } from "@/lib/automate-bots/shared";
import { isSendTime, nextDueAt } from "@/lib/automate-bots/report-types";
import { getDbName } from "@/lib/databases";
import styles from "../cau-hinh/teams-bot-config.module.css";
import own from "./automate-bots.module.css";
import BotForm from "./bot-form";
import { kindsText } from "./report-editor";

const REFRESH_MS = 5000;

/** Hôm nay chỉ hiện giờ, ngày khác hiện thêm ngày */
function fmt(time?: string | number) {
  if (time == null) return "-";
  const date = new Date(time);
  const clock = date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  return date.toDateString() === new Date().toDateString()
    ? clock
    : `${clock} ${date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" })}`;
}

const periodText = (periodMin: number) => (periodMin > 0 ? `Mỗi ${formatPeriod(periodMin)}` : "Gửi ngay");

export default function AutomateBots() {
  const [bots, setBots] = useState<PublicBot[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<PublicBot | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/automate-bots", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setBots(data.bots);
      setLoadError(null);
    } catch (e) {
      setLoadError("Không tải được danh sách bot: " + (e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  async function call(url: string, method: string, body?: unknown, okText?: string) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setMsg({ ok: true, text: okText ?? data.message });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      await load();
      setBusy(false);
    }
  }

  const toggle = (bot: PublicBot) =>
    call(
      "/api/automate-bots",
      "PUT",
      { id: bot.id, enabled: !bot.enabled },
      bot.enabled ? `Đã tắt "${bot.name}".` : `Đã bật "${bot.name}". Bot chỉ gửi dữ liệu mới từ bây giờ.`
    );

  const action = (bot: PublicBot, name: "run-now" | "reset-cursor") =>
    call("/api/automate-bots/action", "POST", { action: name, id: bot.id });

  function skipPending(bot: PublicBot) {
    if (confirm(`Bỏ qua toàn bộ dữ liệu chưa gửi của "${bot.name}"?`)) action(bot, "reset-cursor");
  }

  function remove(bot: PublicBot) {
    if (confirm(`Xóa bot "${bot.name}"? Không thể hoàn tác.`)) {
      call(`/api/automate-bots?id=${bot.id}`, "DELETE", undefined, `Đã xóa "${bot.name}".`);
    }
  }

  function edit(target: PublicBot | "new") {
    setMsg(null);
    setEditing(target);
  }

  if (editing) {
    return (
      <div className={styles.wrap}>
        <BotForm
          bot={editing === "new" ? null : editing}
          onCancel={() => setEditing(null)}
          onSaved={(text) => {
            setEditing(null);
            setMsg({ ok: true, text });
            load();
          }}
        />
      </div>
    );
  }

  const createButton = (
    <button type="button" className={styles.button} onClick={() => edit("new")}>
      ＋ Tạo bot mới
    </button>
  );

  return (
    <div className={styles.wrap}>
      {!!bots?.length && (
        <div className={own.listHead}>
          <span>
            {bots.length} bot · {bots.filter((b) => b.enabled).length} đang bật
          </span>
          {createButton}
        </div>
      )}

      {msg && (
        <div className={`${msg.ok ? styles.okMsg : styles.error} ${own.notice}`} role="status">
          <span>{msg.text}</span>
          <button type="button" aria-label="Đóng thông báo" onClick={() => setMsg(null)}>
            ✕
          </button>
        </div>
      )}
      {loadError && <div className={styles.error}>{loadError}</div>}

      {!bots && !loadError && <div className={styles.sub}>Đang tải danh sách bot...</div>}
      {bots?.length === 0 && (
        <div className={`${styles.card} ${own.empty}`}>
          <div className={styles.title}>Chưa có bot nào</div>
          <p>Bot tự động gửi dữ liệu mới trong database lên kênh MS Teams.</p>
          {createButton}
        </div>
      )}

      {bots?.map((bot) => (
        <BotCard
          key={bot.id}
          bot={bot}
          busy={busy}
          onToggle={() => toggle(bot)}
          onEdit={() => edit(bot)}
          onRun={() => action(bot, "run-now")}
          onSkip={() => skipPending(bot)}
          onDelete={() => remove(bot)}
        />
      ))}
    </div>
  );
}

/** Các điều kiện lọc và nội dung đổi đang áp dụng */
function FilterSummary({ filters }: { filters: RowFilters }) {
  return (
    <>
      {filters.onlyRules.map((r) => (
        <div key={r.column} className={styles.sub}>
          Chỉ gửi khi {r.column} là: {r.values.join(", ")}
        </div>
      ))}
      {filters.valueMaps.length > 0 && (
        <div className={styles.sub}>
          Đổi nội dung: {filters.valueMaps.map((m) => `${m.column} "${m.from}" → "${m.to}"`).join(", ")}
        </div>
      )}
      {filters.skipRules.map((r) => (
        <div key={r.column} className={styles.sub}>
          Bỏ qua khi {r.column} là: {r.values.join(", ")}
        </div>
      ))}
    </>
  );
}

type BotCardProps = {
  bot: PublicBot;
  busy: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onRun: () => void;
  onSkip: () => void;
  onDelete: () => void;
};

function BotCard({ bot, busy, onToggle, onEdit, onRun, onSkip, onDelete }: BotCardProps) {
  const [open, setOpen] = useState(false);
  const { status } = bot;

  // Lỗi luôn hiện ra ngoài, không cần mở chi tiết
  const errors = bot.enabled
    ? [
        status.lastError,
        ...bot.sources.map((s) => status.sourceErrors[s.id] && `${s.title || s.tableName}: ${status.sourceErrors[s.id]}`),
        ...status.reportErrors,
      ].filter(Boolean)
    : [];
  const state = !bot.enabled ? "idle" : errors.length ? "fail" : "ok";
  const summary = [
    bot.sources.length > 0 && `${bot.sources.length} bảng`,
    bot.sources.length > 0 && [...new Set(bot.sources.map((s) => periodText(s.periodMin)))].join(", "),
    bot.reports.length > 0 && `${bot.reports.length} báo cáo`,
    status.lastSuccessAt && `Gửi gần nhất ${fmt(status.lastSuccessAt)}`,
  ];

  return (
    <div className={`${styles.card} ${own.bot}`}>
      <div className={own.botRow}>
        <div className={own.botInfo}>
          <div className={own.botName}>
            {bot.name}
            <span className={`${styles.status} ${styles[state]} ${own.badge}`}>
              {state === "ok" && "Đang chạy"}
              {state === "fail" && "Có lỗi"}
              {state === "idle" && "Đang tắt"}
            </span>
          </div>
          <div className={styles.sub}>{summary.filter(Boolean).join(" · ")}</div>
        </div>

        <div className={own.botActions}>
          <button type="button" className={own.ghost} aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Thu gọn" : "Chi tiết"}
          </button>
          <button type="button" className={styles.buttonAlt} disabled={busy} onClick={onEdit}>
            Sửa
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={bot.enabled}
            aria-label={`Bật bot ${bot.name}`}
            title={bot.enabled ? "Bấm để tắt bot" : "Bấm để bật bot"}
            className={own.switch}
            disabled={busy}
            onClick={onToggle}
          />
        </div>
      </div>

      {errors.map((e, i) => (
        <div key={i} className={styles.error}>
          {e}
        </div>
      ))}

      {open && (
        <div className={own.details}>
          {bot.sources.map((s) => (
            <div key={s.id} className={own.source}>
              <b>{s.title || s.tableName}</b>
              <div className={styles.sub}>
                {getDbName(s.dbKey)} · {s.tableName} · <span title={s.columns.join(", ")}>{s.columns.length} cột</span>
              </div>
              <div className={styles.sub}>
                {periodText(s.periodMin)}
                {bot.enabled &&
                  s.periodMin > 0 &&
                  s.lastPeriodAt != null &&
                  ` · Lần kế tiếp ${fmt(nextPeriodAt(s.periodMin, s.lastPeriodAt))}`}
                {bot.enabled && ` · Đã xử lý đến ${s.cursorColumn} = ${s.lastCursor ?? "-"}`}
              </div>
              <FilterSummary filters={s} />
            </div>
          ))}

          {bot.reports.map((r) => (
            <div key={r.id} className={own.source}>
              <b>{r.title || r.tableName}</b>
              <div className={styles.sub}>
                {kindsText(r.kinds)} · {getDbName(r.dbKey)} · {r.tableName} · {r.sections.length} bảng thống kê
              </div>
              <FilterSummary filters={r} />
              {bot.enabled && isSendTime(r.sendTime) && r.kinds.length > 0 && (
                <div className={styles.sub}>
                  Lần kế tiếp {fmt(Math.min(...r.kinds.map((k) => nextDueAt(k, r, Date.now()))))}
                </div>
              )}
            </div>
          ))}

          <div className={styles.sub}>
            Quét gần nhất {fmt(status.lastRunAt)} · Đã gửi {status.sentCount} dòng, lỗi {status.failCount} lần từ lúc khởi động
          </div>
          <div className={styles.sub}>Webhook: {bot.webhookMasked}</div>

          {status.logs.length > 0 && (
            <details className={own.advanced}>
              <summary>Nhật ký gửi ({status.logs.length})</summary>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Thời gian</th>
                      <th>Bảng</th>
                      <th>Mốc</th>
                      <th>Kết quả</th>
                    </tr>
                  </thead>
                  <tbody>
                    {status.logs.map((log, i) => (
                      <tr key={i}>
                        <td>{new Date(log.at).toLocaleString("vi-VN")}</td>
                        <td>{log.source}</td>
                        <td>
                          {log.cursor ?? "-"}
                          {log.rows > 1 && ` (${log.rows} dòng)`}
                          {log.test && <span className={styles.tag}>THỬ</span>}
                        </td>
                        <td className={log.ok ? styles.cellOk : styles.cellFail} title={log.error}>
                          {log.ok ? `Flow đã nhận (${log.ms} ms)` : `Lỗi: ${log.error ?? ""}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}

          <div className={styles.actions}>
            {bot.enabled && (
              <>
                <button type="button" className={own.ghost} disabled={busy} onClick={onRun}>
                  Quét ngay
                </button>
                <button type="button" className={own.ghost} disabled={busy} onClick={onSkip}>
                  Bỏ qua dữ liệu chờ
                </button>
              </>
            )}
            <button type="button" className={own.danger} disabled={busy} onClick={onDelete}>
              Xóa bot
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
