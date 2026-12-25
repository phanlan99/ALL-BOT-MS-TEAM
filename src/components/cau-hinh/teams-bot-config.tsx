"use client";

import { useCallback, useEffect, useState } from "react";
import type { PublicBotConfig } from "@/lib/teams-bot/config";
import type { SendLog } from "@/lib/teams-bot/scheduler";
import { CARD_FIELDS, FACT_FIELDS, type CardField, type FactField } from "@/lib/teams-bot/teams";
import styles from "./teams-bot-config.module.css";

type RuntimeInfo = {
  started: boolean;
  running: boolean;
  lastRunAt?: string;
  lastSuccessAt?: string;
  lastError?: string;
  sentCount: number;
  failCount: number;
  logs: SendLog[];
};

type ApiData = { config?: PublicBotConfig; runtime?: RuntimeInfo; error?: string };

type Form = {
  enabled: boolean;
  webhookUrl: string;
  intervalSec: number;
  raised: boolean;
  resolved: boolean;
  levels: string;
  projectMode: "all" | "selected";
  projectCodes: string[];
  projectInput: string;
  maxPerCycle: number;
  cardFields: CardField[];
  hiddenFacts: FactField[];
};

type ProjectInfo = { code: string; count: number; lastAt: string | null };

const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("vi-VN") : "-");
const toList = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

export default function TeamsBotConfig() {
  const [cfg, setCfg] = useState<PublicBotConfig | null>(null);
  const [rt, setRt] = useState<RuntimeInfo | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectInfo[]>([]);

  const loadProjects = useCallback(async () => {
    try {
      const res = await fetch("/api/teams-bot/projects", { cache: "no-store" });
      const data = (await res.json()) as { projects?: ProjectInfo[] };
      setProjects(data.projects ?? []);
    } catch {
      setProjects([]);
    }
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const applyConfig = (c: PublicBotConfig) => {
    setCfg(c);
    setForm({
      enabled: c.enabled,
      webhookUrl: "",
      intervalSec: c.intervalSec,
      raised: c.eventTypes.includes("RAISED"),
      resolved: c.eventTypes.includes("RESOLVED"),
      levels: c.levels.join(", "),
      projectMode: c.projectCodes.length ? "selected" : "all",
      projectCodes: c.projectCodes,
      projectInput: "",
      maxPerCycle: c.maxPerCycle,
      cardFields: c.cardFields,
      hiddenFacts: c.hiddenFacts ?? [],
    });
  };

  const load = useCallback(async (resetForm: boolean) => {
    try {
      const res = await fetch("/api/teams-bot/config", { cache: "no-store" });
      const data = (await res.json()) as ApiData;
      if (data.runtime) setRt(data.runtime);
      if (data.error) setLoadError(data.error);
      else setLoadError(null);
      if (data.config) {
        if (resetForm) applyConfig(data.config);
        else setCfg(data.config);
      }
    } catch (e) {
      setLoadError("Không gọi được API: " + (e as Error).message);
    }
  }, []);

  useEffect(() => {
    load(true);
    const t = setInterval(() => load(false), 5000);
    return () => clearInterval(t);
  }, [load]);

  const update = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  const toggleField = (key: CardField, on: boolean) =>
    setForm((f) => {
      if (!f) return f;
      const set = new Set(f.cardFields);
      if (on) set.add(key);
      else set.delete(key);
      // giữ đúng thứ tự hiển thị trên card
      return { ...f, cardFields: CARD_FIELDS.map((x) => x.key).filter((k) => set.has(k)) };
    });

  // checked = hiện trên card; bỏ tick = thêm vào danh sách ẩn
  const toggleFact = (key: FactField, show: boolean) =>
    setForm((f) => {
      if (!f) return f;
      const hidden = new Set(f.hiddenFacts);
      if (show) hidden.delete(key);
      else hidden.add(key);
      return { ...f, hiddenFacts: FACT_FIELDS.map((x) => x.key).filter((k) => hidden.has(k)) };
    });

  const toggleProject = (code: string) =>
    setForm((f) => {
      if (!f) return f;
      const c = code.trim().toUpperCase();
      if (!c) return f;
      const has = f.projectCodes.includes(c);
      return { ...f, projectCodes: has ? f.projectCodes.filter((x) => x !== c) : [...f.projectCodes, c] };
    });

  const addProjectsFromInput = () =>
    setForm((f) => {
      if (!f) return f;
      const add = toList(f.projectInput.toUpperCase()).filter((c) => !f.projectCodes.includes(c));
      return { ...f, projectCodes: [...f.projectCodes, ...add], projectInput: "" };
    });

  async function save(extra: Record<string, unknown> = {}) {
    if (!form) return;
    if (form.projectMode === "selected" && form.projectCodes.length === 0 && !extra.clearWebhook) {
      setMsg({ type: "err", text: "Đang chọn \"Chỉ các project được chọn\" nhưng chưa chọn project_code nào." });
      return;
    }
    setBusy("save");
    setMsg(null);
    try {
      const res = await fetch("/api/teams-bot/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: form.enabled,
          webhookUrl: form.webhookUrl.trim() || undefined,
          intervalSec: form.intervalSec,
          eventTypes: [form.raised && "RAISED", form.resolved && "RESOLVED"].filter(Boolean),
          levels: toList(form.levels),
          projectCodes: form.projectMode === "all" ? [] : form.projectCodes,
          maxPerCycle: form.maxPerCycle,
          cardFields: form.cardFields,
          hiddenFacts: form.hiddenFacts,
          ...extra,
        }),
      });
      const data = (await res.json()) as ApiData;
      if (!res.ok || data.error) throw new Error(data.error ?? `HTTP ${res.status}`);
      if (data.config) applyConfig(data.config);
      if (data.runtime) setRt(data.runtime);
      setMsg({ type: "ok", text: "Đã lưu cấu hình." });
    } catch (e) {
      setMsg({ type: "err", text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function action(name: "test" | "run-now" | "reset-cursor") {
    if (name === "reset-cursor" && !confirm("Bỏ qua toàn bộ alarm chưa gửi và đặt mốc về bản ghi mới nhất?")) return;
    setBusy(name);
    setMsg(null);
    try {
      const res = await fetch("/api/teams-bot/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: name,
          webhookUrl: name === "test" ? form?.webhookUrl.trim() || undefined : undefined,
          cardFields: name === "test" ? form?.cardFields : undefined,
          hiddenFacts: name === "test" ? form?.hiddenFacts : undefined,
          projectCodes:
            name === "test" && form ? (form.projectMode === "all" ? [] : form.projectCodes) : undefined,
        }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      if (name === "test") {
        if (!data.ok) throw new Error(data.log?.error ?? "Gửi thử thất bại.");
        setMsg({ type: "ok", text: `Đã gửi thử (${data.log.ms} ms). Kiểm tra kênh Teams.` });
      } else if (name === "run-now") {
        const r = data.result;
        setMsg({
          type: r.failed ? "err" : "ok",
          text: r.message ?? `Đã gửi ${r.sent} tin, bỏ qua ${r.skipped} (không khớp bộ lọc).`,
        });
      } else {
        setMsg({ type: "ok", text: `Đã đặt mốc id = ${data.lastSentId}.` });
      }
      await load(false);
    } catch (e) {
      setMsg({ type: "err", text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  if (!form || !cfg) {
    return (
      <div className={styles.wrap}>
        <div className={styles.card}>{loadError ? <div className={styles.error}>{loadError}</div> : "Đang tải cấu hình..."}</div>
      </div>
    );
  }

  const status = rt?.lastError ? "fail" : cfg.enabled && cfg.hasWebhook ? "ok" : "idle";

  return (
    <div className={styles.wrap}>
      {/* ---------- Trạng thái ---------- */}
      <div className={styles.card}>
        <div className={styles.header}>
          <div>
            <div className={styles.title}>Bot gửi Alarm qua MS Teams</div>
            <div className={styles.sub}>Nguồn: bảng dnc_plc_alarm_history → Webhook Power Automate</div>
          </div>
          <span className={`${styles.status} ${styles[status]}`}>
            {status === "ok" && "● Đang hoạt động"}
            {status === "fail" && "● Có lỗi"}
            {status === "idle" && "● Đang tắt"}
          </span>
        </div>

        {loadError && <div className={styles.error}>{loadError}</div>}
        {rt?.lastError && <div className={styles.error}>{rt.lastError}</div>}

        <div className={styles.grid}>
          <Stat label="Mốc id đã xử lý" value={cfg.lastSentId == null ? "Chưa khởi tạo" : String(cfg.lastSentId)} />
          <Stat label="Lần quét gần nhất" value={fmt(rt?.lastRunAt)} />
          <Stat label="Lần gửi thành công" value={fmt(rt?.lastSuccessAt)} />
          <Stat label="Đã gửi / Lỗi (từ lúc khởi động)" value={`${rt?.sentCount ?? 0} / ${rt?.failCount ?? 0}`} />
          <Stat
            label="Project được gửi"
            value={cfg.projectCodes.length ? cfg.projectCodes.join(", ") : "Tất cả project"}
          />
        </div>
      </div>

      {/* ---------- Cấu hình ---------- */}
      <div className={styles.card}>
        <div className={styles.title}>Cấu hình</div>

        <label className={styles.switchRow}>
          <input type="checkbox" checked={form.enabled} onChange={(e) => update("enabled", e.target.checked)} />
          <span>Bật bot (tự động gửi khi có alarm mới)</span>
        </label>

        <div className={styles.field}>
          <label className={styles.label}>URL Webhook (Power Automate / Teams)</label>
          <div className={styles.current}>
            Đang lưu: {cfg.hasWebhook ? <code>{cfg.webhookMasked}</code> : <i>chưa có</i>}
          </div>
          <input
            className={styles.input}
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={cfg.hasWebhook ? "Bỏ trống = giữ URL hiện tại. Dán URL mới để thay." : "https://...powerplatform.com/.../invoke?...&sig=..."}
            value={form.webhookUrl}
            onChange={(e) => update("webhookUrl", e.target.value)}
          />
          {cfg.hasWebhook && (
            <button className={styles.linkBtn} type="button" disabled={!!busy} onClick={() => save({ clearWebhook: true, enabled: false })}>
              Xóa URL đã lưu
            </button>
          )}
        </div>

        <div className={styles.row}>
          <div className={styles.field}>
            <label className={styles.label}>Chu kỳ quét (giây)</label>
            <input
              className={styles.input}
              type="number"
              min={5}
              max={3600}
              value={form.intervalSec}
              onChange={(e) => update("intervalSec", Number(e.target.value))}
            />
          </div>
          <div className={styles.field}>
            <label className={styles.label}>Số tin tối đa / lượt quét</label>
            <input
              className={styles.input}
              type="number"
              min={1}
              max={50}
              value={form.maxPerCycle}
              onChange={(e) => update("maxPerCycle", Number(e.target.value))}
            />
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.label}>Loại sự kiện gửi</label>
          <div className={styles.checks}>
            <label>
              <input type="checkbox" checked={form.raised} onChange={(e) => update("raised", e.target.checked)} /> RAISED (phát sinh)
            </label>
            <label>
              <input type="checkbox" checked={form.resolved} onChange={(e) => update("resolved", e.target.checked)} /> RESOLVED (đã xử lý)
            </label>
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.label}>Thông tin gửi kèm trên tin nhắn Teams</label>
          <div className={styles.fieldGrid}>
            {CARD_FIELDS.map((f) => (
              <label key={f.key} className={styles.fieldOption}>
                <input
                  type="checkbox"
                  checked={form.cardFields.includes(f.key)}
                  onChange={(e) => toggleField(f.key, e.target.checked)}
                />
                <span>
                  {f.label}
                  <code className={styles.colName}>{f.column}</code>
                </span>
              </label>
            ))}
          </div>

          <div className={styles.sub} style={{ marginTop: 12 }}>
            Thông tin cơ bản (bỏ tick để không gửi):
          </div>
          <div className={styles.fieldGrid} style={{ marginTop: 6 }}>
            {FACT_FIELDS.map((f) => (
              <label key={f.key} className={styles.fieldOption}>
                <input
                  type="checkbox"
                  checked={!form.hiddenFacts.includes(f.key)}
                  onChange={(e) => toggleFact(f.key, e.target.checked)}
                />
                <span>
                  {f.label}
                  <code className={styles.colName}>{f.column}</code>
                </span>
              </label>
            ))}
          </div>
          <div className={styles.sub}>
            Luôn gửi (hiển thị gọn ngay dưới tiêu đề): Dự án - Máy (in đậm), địa chỉ và thời gian. Cột nào trống trong DB sẽ tự ẩn trên card.
          </div>
        </div>

        {/* ---------- Lọc theo project_code ---------- */}
        <div className={styles.field}>
          <label className={styles.label}>Chỉ gửi alarm của project_code</label>
          <div className={styles.checks}>
            <label>
              <input
                type="radio"
                name="projectMode"
                checked={form.projectMode === "all"}
                onChange={() => update("projectMode", "all")}
              />{" "}
              Tất cả project
            </label>
            <label>
              <input
                type="radio"
                name="projectMode"
                checked={form.projectMode === "selected"}
                onChange={() => update("projectMode", "selected")}
              />{" "}
              Chỉ các project được chọn
            </label>
          </div>

          {form.projectMode === "selected" && (
            <div className={styles.projectBox}>
              <div className={styles.sub} style={{ marginTop: 0 }}>
                Đã chọn ({form.projectCodes.length}):
              </div>
              <div className={styles.chips}>
                {form.projectCodes.length === 0 && <i className={styles.sub}>chưa chọn project nào</i>}
                {form.projectCodes.map((c) => (
                  <button key={c} type="button" className={`${styles.chip} ${styles.chipOn}`} onClick={() => toggleProject(c)}>
                    {c} ✕
                  </button>
                ))}
              </div>

              <div className={styles.addRow}>
                <input
                  className={styles.input}
                  value={form.projectInput}
                  placeholder="Nhập project_code, VD: UPDATELINE10 (nhiều mã cách nhau dấu phẩy)"
                  onChange={(e) => update("projectInput", e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addProjectsFromInput();
                    }
                  }}
                />
                <button type="button" className={styles.buttonAlt} onClick={addProjectsFromInput}>
                  Thêm
                </button>
              </div>

              <div className={styles.sub}>
                Project có trong dữ liệu alarm (bấm để chọn / bỏ chọn):{" "}
                <button type="button" className={styles.linkBtnInline} onClick={loadProjects}>
                  ↻ tải lại
                </button>
              </div>
              <div className={styles.chips}>
                {projects.length === 0 && <i className={styles.sub}>không có dữ liệu</i>}
                {projects.map((p) => {
                  const on = form.projectCodes.includes(p.code.trim().toUpperCase());
                  return (
                    <button
                      key={p.code}
                      type="button"
                      className={`${styles.chip} ${on ? styles.chipOn : ""}`}
                      title={`${p.count} bản ghi · gần nhất: ${fmt(p.lastAt)}`}
                      onClick={() => toggleProject(p.code)}
                    >
                      {on ? "✓ " : ""}
                      {p.code || "(trống)"} <span className={styles.chipCount}>{p.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className={styles.field}>
          <label className={styles.label}>Lọc level (cách nhau dấu phẩy, bỏ trống = tất cả)</label>
          <input className={styles.input} value={form.levels} placeholder="VD: ERROR, WARN" onChange={(e) => update("levels", e.target.value)} />
        </div>

        {msg && <div className={msg.type === "ok" ? styles.okMsg : styles.error}>{msg.text}</div>}

        <div className={styles.actions}>
          <button className={styles.button} disabled={!!busy} onClick={() => save()}>
            {busy === "save" ? "Đang lưu..." : "Lưu cấu hình"}
          </button>
          <button className={styles.buttonAlt} disabled={!!busy} onClick={() => action("test")}>
            {busy === "test" ? "Đang gửi..." : "Gửi thử bản ghi mới nhất (theo project đang chọn)"}
          </button>
          <button className={styles.buttonAlt} disabled={!!busy} onClick={() => action("run-now")}>
            {busy === "run-now" ? "Đang quét..." : "Quét ngay"}
          </button>
          <button className={styles.buttonAlt} disabled={!!busy} onClick={() => action("reset-cursor")}>
            Đặt lại mốc
          </button>
        </div>
        <div className={styles.sub}>
          Lần bật đầu tiên, bot lấy id lớn nhất hiện tại làm mốc nên sẽ không gửi lại alarm cũ. &quot;Gửi thử&quot; dùng URL đang nhập (nếu có), nếu không
          thì dùng URL đã lưu.
        </div>
      </div>

      {/* ---------- Nhật ký ---------- */}
      <div className={styles.card}>
        <div className={styles.title}>Nhật ký gửi gần đây</div>
        {rt?.logs.length ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>ID</th>
                  <th>Mã lỗi</th>
                  <th>Sự kiện</th>
                  <th>Kết quả</th>
                </tr>
              </thead>
              <tbody>
                {rt.logs.map((l, i) => (
                  <tr key={i}>
                    <td>{fmt(l.at)}</td>
                    <td>{l.alarmId ?? "-"}</td>
                    <td>{l.alarmCode}</td>
                    <td>
                      {l.eventType}
                      {l.test && <span className={styles.tag}>THỬ</span>}
                    </td>
                    <td className={l.ok ? styles.cellOk : styles.cellFail} title={l.error}>
                      {l.ok ? `OK (${l.ms} ms)` : `Lỗi: ${l.error ?? ""}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className={styles.sub}>Chưa có lượt gửi nào kể từ khi server khởi động.</div>
        )}
      </div>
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
