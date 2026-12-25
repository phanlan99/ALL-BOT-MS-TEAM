"use client";

import { useCallback, useEffect, useState } from "react";
import type { PublicBot } from "@/lib/automate-bots/shared";
import { getDbName } from "@/lib/databases";
import styles from "../cau-hinh/teams-bot-config.module.css";
import own from "./automate-bots.module.css";
import BotForm from "./bot-form";

const REFRESH_MS = 5000;
const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString("vi-VN") : "-");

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

  return (
    <div className={styles.wrap}>
      <div>
        <button
          type="button"
          className={styles.button}
          onClick={() => {
            setMsg(null);
            setEditing("new");
          }}
        >
          ＋ Tạo bot mới
        </button>
        {msg && <div className={msg.ok ? styles.okMsg : styles.error}>{msg.text}</div>}
        {loadError && <div className={styles.error}>{loadError}</div>}
      </div>

      {!bots && !loadError && <div className={styles.sub}>Đang tải danh sách bot...</div>}
      {bots?.length === 0 && (
        <div className={styles.card}>Chưa có bot nào. Bấm &quot;Tạo bot mới&quot; để bắt đầu gửi dữ liệu lên MS Teams.</div>
      )}

      {bots?.map((bot) => (
        <BotCard
          key={bot.id}
          bot={bot}
          busy={busy}
          onToggle={() => toggle(bot)}
          onEdit={() => {
            setMsg(null);
            setEditing(bot);
          }}
          onRun={() => action(bot, "run-now")}
          onSkip={() => skipPending(bot)}
          onDelete={() => remove(bot)}
        />
      ))}
    </div>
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
  const { status } = bot;
  const hasError = !!status.lastError || bot.sources.some((s) => status.sourceErrors[s.id]);
  const state = !bot.enabled ? "idle" : hasError ? "fail" : "ok";

  return (
    <div className={styles.card}>
      <div className={styles.header}>
        <div>
          <div className={styles.title}>{bot.name}</div>
          <div className={styles.sub}>Webhook: {bot.webhookMasked}</div>
          {bot.sources.length > 1 && (
            <div className={styles.sub}>
              Cách gửi: {bot.mergeCards ? `Gộp ${bot.sources.length} bảng vào 1 card` : "Tách mỗi bảng 1 card"}
            </div>
          )}
        </div>
        <span className={`${styles.status} ${styles[state]}`}>
          {state === "ok" && "● Đang hoạt động"}
          {state === "fail" && "● Có lỗi"}
          {state === "idle" && "● Đang tắt"}
        </span>
      </div>

      {bot.enabled && status.lastError && <div className={styles.error}>{status.lastError}</div>}

      {bot.sources.map((s) => (
        <div key={s.id} className={own.source}>
          <b>
            {getDbName(s.dbKey)} · {s.tableName}
          </b>
          {s.title && <div className={styles.sub}>Tiêu đề: {s.title}</div>}
          <div className={styles.sub}>
            {s.columns.length} cột: {s.columns.join(", ")}
          </div>
          {bot.enabled && (
            <div className={styles.sub}>
              Đã gửi đến {s.cursorColumn} = {s.lastCursor ?? "-"}
            </div>
          )}
          {bot.enabled && status.sourceErrors[s.id] && <div className={styles.error}>{status.sourceErrors[s.id]}</div>}
        </div>
      ))}

      <div className={styles.grid}>
        <Stat label={`Lần quét gần nhất (mỗi ${bot.intervalSec} giây)`} value={fmt(status.lastRunAt)} />
        <Stat label="Lần gửi thành công" value={fmt(status.lastSuccessAt)} />
        <Stat label="Số dòng đã gửi / Lần lỗi (từ lúc khởi động)" value={`${status.sentCount} / ${status.failCount}`} />
      </div>

      <div className={styles.actions}>
        <button type="button" className={bot.enabled ? styles.buttonAlt : styles.button} disabled={busy} onClick={onToggle}>
          {bot.enabled ? "Tắt bot" : "Bật bot"}
        </button>
        <button type="button" className={styles.buttonAlt} disabled={busy} onClick={onEdit}>
          Sửa
        </button>
        {bot.enabled && (
          <>
            <button type="button" className={styles.buttonAlt} disabled={busy} onClick={onRun}>
              Quét ngay
            </button>
            <button type="button" className={styles.buttonAlt} disabled={busy} onClick={onSkip}>
              Bỏ qua dữ liệu chờ
            </button>
          </>
        )}
        <button type="button" className={own.danger} disabled={busy} onClick={onDelete}>
          Xóa
        </button>
      </div>

      {status.logs.length > 0 && (
        <details className={own.advanced}>
          <summary>Nhật ký gửi gần đây ({status.logs.length})</summary>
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
                    <td>{fmt(log.at)}</td>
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
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.stat}>
      <div className={styles.statLabel}>{label}</div>
      <div className={styles.statValue}>{value}</div>
    </div>
  );
}
