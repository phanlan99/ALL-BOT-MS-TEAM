"use client";

import { useEffect, useState } from "react";
import { BOT_LIMITS, isCursorType, isDateType, type PublicBot } from "@/lib/automate-bots/shared";
import { DATABASES } from "@/lib/databases";
import type { DbKey, DbTable } from "@/lib/db";
import styles from "../cau-hinh/teams-bot-config.module.css";
import own from "./automate-bots.module.css";

type Props = {
  /** null = tạo mới */
  bot: PublicBot | null;
  onSaved: (message: string) => void;
  onCancel: () => void;
};

/** Tự chọn cột nhận biết dữ liệu mới: cột tự tăng, nếu không có thì khóa chính đơn kiểu số */
function guessCursor(table: DbTable): string {
  const auto = table.columns.find((c) => c.extra.includes("auto_increment"));
  if (auto) return auto.name;
  const primary = table.columns.filter((c) => c.key === "PRI");
  if (primary.length === 1 && isCursorType(primary[0].type)) return primary[0].name;
  return "";
}

export default function BotForm({ bot, onSaved, onCancel }: Props) {
  const [name, setName] = useState(bot?.name ?? "");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [dbKey, setDbKey] = useState<DbKey | null>(bot?.dbKey ?? null);
  const [tableName, setTableName] = useState(bot?.tableName ?? "");
  const [columns, setColumns] = useState<string[]>(bot?.columns ?? []);
  const [cursorColumn, setCursorColumn] = useState(bot?.cursorColumn ?? "");
  const [intervalSec, setIntervalSec] = useState(bot?.intervalSec ?? BOT_LIMITS.intervalSec.default);
  const [maxPerCycle, setMaxPerCycle] = useState(bot?.maxPerCycle ?? BOT_LIMITS.maxPerCycle.default);
  const [enabled, setEnabled] = useState(bot?.enabled ?? true);

  const [tables, setTables] = useState<DbTable[] | null>(null);
  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [tableSearch, setTableSearch] = useState("");
  const [columnSearch, setColumnSearch] = useState("");
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!dbKey) return;
    let cancelled = false; // bỏ kết quả cũ nếu người dùng đổi database trong lúc đang tải
    setTables(null);
    setSchemaError(null);
    fetch(`/api/db/schema?db=${dbKey}`, { cache: "no-store" })
      .then((res) => res.json())
      .then((data: { tables?: DbTable[]; error?: { message: string } }) => {
        if (cancelled) return;
        if (data.tables) setTables(data.tables);
        else setSchemaError(data.error?.message ?? "Không đọc được danh sách bảng.");
      })
      .catch((e: Error) => {
        if (!cancelled) setSchemaError("Không gọi được API: " + e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [dbKey]);

  const table = tables?.find((t) => t.name === tableName);
  const visibleTables = (tables ?? []).filter(
    (t) => t.name === tableName || t.name.toLowerCase().includes(tableSearch.trim().toLowerCase())
  );
  const visibleColumns = (table?.columns ?? []).filter((c) =>
    c.name.toLowerCase().includes(columnSearch.trim().toLowerCase())
  );
  const cursorInfo = table?.columns.find((c) => c.name === cursorColumn);

  function chooseTable(next: string) {
    const nextTable = tables?.find((t) => t.name === next);
    setTableName(next);
    setColumns([]);
    setColumnSearch("");
    setCursorColumn(nextTable ? guessCursor(nextTable) : "");
  }

  function chooseDb(next: DbKey) {
    if (next === dbKey) return;
    setDbKey(next);
    setTableSearch("");
    chooseTable("");
  }

  /** Luôn giữ thứ tự cột theo bảng để tin nhắn dễ đọc */
  function setColumnsInOrder(names: Set<string>) {
    setColumns((table?.columns ?? []).map((c) => c.name).filter((n) => names.has(n)));
  }

  function toggleColumn(column: string) {
    const next = new Set(columns);
    if (!next.delete(column)) next.add(column);
    setColumnsInOrder(next);
  }

  const missing = [
    !name.trim() && "tên bot",
    !webhookUrl.trim() && !bot?.hasWebhook && "URL webhook",
    !dbKey && "database",
    !tableName && "bảng",
    columns.length === 0 && "cột cần gửi",
    !cursorColumn && "cột nhận biết dữ liệu mới",
  ].filter(Boolean);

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
          dbKey,
          tableName,
          columns,
          cursorColumn,
          intervalSec,
          maxPerCycle,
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
        <span className={styles.label}>3. Database</span>
        <div className={styles.chips} style={{ marginTop: 0 }}>
          {DATABASES.map((d) => (
            <button
              key={d.key}
              type="button"
              className={`${styles.chip} ${d.key === dbKey ? styles.chipOn : ""}`}
              aria-pressed={d.key === dbKey}
              onClick={() => chooseDb(d.key)}
            >
              {d.name}
            </button>
          ))}
        </div>
        {schemaError && <div className={styles.error}>{schemaError}</div>}
      </div>

      {dbKey && !schemaError && (
        <div className={styles.field}>
          <label className={styles.label} htmlFor="bot-table">
            4. Bảng
          </label>
          {!tables ? (
            <div className={styles.sub}>Đang tải danh sách bảng...</div>
          ) : (
            <div className={styles.row}>
              <input
                className={styles.input}
                type="search"
                value={tableSearch}
                placeholder="Lọc tên bảng..."
                aria-label="Lọc tên bảng"
                onChange={(e) => setTableSearch(e.target.value)}
              />
              <select id="bot-table" className={styles.input} value={tableName} onChange={(e) => chooseTable(e.target.value)}>
                <option value="">-- Chọn bảng ({visibleTables.length}) --</option>
                {/* Bảng đã lưu nhưng không còn trong database */}
                {tableName && !table && <option value={tableName}>{tableName} (không tìm thấy)</option>}
                {visibleTables.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {table && (
        <>
          <div className={styles.field}>
            <span className={styles.label}>
              5. Cột cần gửi (đã chọn {columns.length}/{table.columns.length}, tối đa {BOT_LIMITS.columns})
            </span>
            <div className={own.toolbar}>
              <input
                className={styles.input}
                type="search"
                value={columnSearch}
                placeholder="Lọc tên cột..."
                aria-label="Lọc tên cột"
                onChange={(e) => setColumnSearch(e.target.value)}
              />
              <button
                type="button"
                className={styles.linkBtnInline}
                onClick={() => setColumnsInOrder(new Set([...columns, ...visibleColumns.map((c) => c.name)]))}
              >
                Chọn các cột đang hiện
              </button>
              <button type="button" className={styles.linkBtnInline} onClick={() => setColumns([])}>
                Bỏ chọn
              </button>
            </div>
            <div className={`${styles.fieldGrid} ${own.columnList}`}>
              {visibleColumns.map((c) => (
                <label key={c.name} className={styles.fieldOption}>
                  <input type="checkbox" checked={columns.includes(c.name)} onChange={() => toggleColumn(c.name)} />
                  <span>
                    {c.name}
                    <code className={styles.colName}>{c.type}</code>
                  </span>
                </label>
              ))}
            </div>
            {columns.length > BOT_LIMITS.readableColumns && (
              <div className={own.warn}>
                Tin nhắn hiển thị dạng bảng. Nên chọn tối đa {BOT_LIMITS.readableColumns} cột, nếu không tên cột
                dài có thể bị cắt thành &quot;…&quot; trên Teams.
              </div>
            )}
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="bot-cursor">
              6. Cột nhận biết dữ liệu mới
            </label>
            <select
              id="bot-cursor"
              className={styles.input}
              value={cursorColumn}
              onChange={(e) => setCursorColumn(e.target.value)}
            >
              <option value="">-- Chọn cột --</option>
              {table.columns
                .filter((c) => isCursorType(c.type))
                .map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.type})
                  </option>
                ))}
            </select>
            <div className={styles.sub}>
              Bot gửi các bản ghi có giá trị cột này lớn hơn lần gửi trước. Thường là ID tự tăng (được chọn sẵn nếu có) hoặc
              thời gian tạo.
            </div>
            {cursorInfo && isDateType(cursorInfo.type) && (
              <div className={own.warn}>
                Cột ngày giờ có thể sót bản ghi nếu nhiều dòng được ghi cùng một thời điểm hoặc ghi trễ. Nên dùng ID tự tăng nếu
                bảng có.
              </div>
            )}
            {cursorInfo && !cursorInfo.key && (
              <div className={own.warn}>Cột này chưa có index: nếu bảng lớn, mỗi lượt quét sẽ chậm. Nên tăng chu kỳ quét.</div>
            )}
          </div>
        </>
      )}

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
              Số dòng tối đa / lượt quét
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
        <button type="button" className={styles.button} disabled={!!busy || missing.length > 0} onClick={() => submit("save")}>
          {busy === "save" ? "Đang lưu..." : bot ? "Lưu thay đổi" : "Tạo bot"}
        </button>
        <button type="button" className={styles.buttonAlt} disabled={!!busy || missing.length > 0} onClick={() => submit("test")}>
          {busy === "test" ? "Đang gửi..." : "Gửi thử bản ghi mới nhất"}
        </button>
        <button type="button" className={styles.buttonAlt} disabled={!!busy} onClick={onCancel}>
          Hủy
        </button>
      </div>
    </div>
  );
}
