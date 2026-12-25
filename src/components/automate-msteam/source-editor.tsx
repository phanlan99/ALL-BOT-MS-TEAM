"use client";

import { useId, useState } from "react";
import { BOT_LIMITS, isCursorType, isDateType } from "@/lib/automate-bots/shared";
import { DATABASES, getDbName } from "@/lib/databases";
import type { DbKey, DbTable } from "@/lib/db";
import styles from "../cau-hinh/teams-bot-config.module.css";
import own from "./automate-bots.module.css";

/** 1 bảng đang nhập trên form */
export type SourceDraft = {
  /** Khóa tạm cho React, không gửi lên server */
  key: number;
  /** id đã lưu; undefined = bảng mới thêm */
  id?: number;
  title: string;
  dbKey: DbKey | null;
  tableName: string;
  columns: string[];
  /** Tên hiển thị theo tên cột */
  columnLabels: Record<string, string>;
  cursorColumn: string;
};

/** Danh sách bảng của 1 database; undefined = đang tải */
export type SchemaState = { tables?: DbTable[]; error?: string };

/** Các mục còn thiếu, rỗng = đã đủ */
export function missingInSource(s: SourceDraft): string[] {
  return [
    !s.dbKey && "database",
    !s.tableName && "bảng",
    s.columns.length === 0 && "cột cần gửi",
    !s.cursorColumn && "cột nhận biết dữ liệu mới",
  ].filter((x) => x !== false);
}

/** Tự chọn cột nhận biết dữ liệu mới: cột tự tăng, nếu không có thì khóa chính đơn kiểu số / ngày giờ */
function guessCursor(table: DbTable): string {
  const auto = table.columns.find((c) => c.extra.includes("auto_increment"));
  if (auto) return auto.name;
  const primary = table.columns.filter((c) => c.key === "PRI");
  if (primary.length === 1 && isCursorType(primary[0].type)) return primary[0].name;
  return "";
}

type Props = {
  index: number;
  source: SourceDraft;
  schema?: SchemaState;
  /** Các bảng cùng database đã được chọn ở mục khác */
  usedTables: string[];
  canRemove: boolean;
  onChange: (patch: Partial<SourceDraft>) => void;
  onRemove: () => void;
  onReloadSchema: () => void;
};

export default function SourceEditor(props: Props) {
  const { index, source, schema, usedTables, canRemove, onChange, onRemove, onReloadSchema } = props;
  const uid = useId();
  // Bảng đã lưu thì thu gọn sẵn để form ngắn
  const [open, setOpen] = useState(source.id === undefined);
  const [tableSearch, setTableSearch] = useState("");
  const [columnSearch, setColumnSearch] = useState("");

  const { dbKey, tableName, columns, cursorColumn } = source;
  const tables = schema?.tables;
  const table = tables?.find((t) => t.name === tableName);
  const cursorInfo = table?.columns.find((c) => c.name === cursorColumn);
  const missing = missingInSource(source);

  const tableKeyword = tableSearch.trim().toLowerCase();
  const visibleTables = (tables ?? []).filter(
    (t) => t.name === tableName || (!usedTables.includes(t.name) && t.name.toLowerCase().includes(tableKeyword))
  );
  const columnKeyword = columnSearch.trim().toLowerCase();
  const visibleColumns = (table?.columns ?? []).filter((c) => c.name.toLowerCase().includes(columnKeyword));

  function chooseDb(next: DbKey) {
    if (next === dbKey) return;
    setTableSearch("");
    setColumnSearch("");
    onChange({ dbKey: next, tableName: "", columns: [], columnLabels: {}, cursorColumn: "" });
  }

  function chooseTable(next: string) {
    const nextTable = tables?.find((t) => t.name === next);
    setColumnSearch("");
    onChange({
      tableName: next,
      columns: [],
      columnLabels: {},
      cursorColumn: nextTable ? guessCursor(nextTable) : "",
    });
  }

  /** Luôn giữ thứ tự cột theo bảng để tin nhắn dễ đọc */
  function setColumnsInOrder(names: Set<string>) {
    onChange({ columns: (table?.columns ?? []).map((c) => c.name).filter((n) => names.has(n)) });
  }

  function toggleColumn(column: string) {
    const next = new Set(columns);
    if (!next.delete(column)) next.add(column);
    setColumnsInOrder(next);
  }

  return (
    <div className={own.source}>
      <div className={own.sourceHead}>
        <button type="button" className={own.sourceToggle} onClick={() => setOpen(!open)} aria-expanded={open}>
          <span aria-hidden>{open ? "▾" : "▸"}</span>
          <span>
            <b>
              Bảng {index + 1}
              {tableName && dbKey && `: ${getDbName(dbKey)} · ${tableName}`}
            </b>
            {source.title.trim() && <span className={own.summary}>Tiêu đề: {source.title}</span>}
            <span className={missing.length ? own.missing : own.summary}>
              {missing.length ? `Còn thiếu: ${missing.join(", ")}` : `${columns.length} cột: ${columns.join(", ")}`}
            </span>
          </span>
        </button>
        {canRemove && (
          <button type="button" className={styles.linkBtn} onClick={onRemove} aria-label={`Bỏ bảng ${index + 1}`}>
            Bỏ bảng này
          </button>
        )}
      </div>

      {open && (
        <div className={own.sourceBody}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor={`${uid}-title`}>
              Tiêu đề hiện phía trên bảng này (bỏ trống = không hiện)
            </label>
            <input
              id={`${uid}-title`}
              className={styles.input}
              value={source.title}
              maxLength={BOT_LIMITS.title}
              placeholder="VD: Nội dung marking"
              onChange={(e) => onChange({ title: e.target.value })}
            />
          </div>

          <div className={styles.field}>
            <span className={styles.label}>Database</span>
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
            {schema?.error && (
              <div className={styles.error}>
                {schema.error}{" "}
                <button type="button" className={styles.linkBtnInline} onClick={onReloadSchema}>
                  Thử lại
                </button>
              </div>
            )}
          </div>

          {dbKey && !schema?.error && (
            <div className={styles.field}>
              <label className={styles.label} htmlFor={`${uid}-table`}>
                Bảng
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
                  <select
                    id={`${uid}-table`}
                    className={styles.input}
                    value={tableName}
                    onChange={(e) => chooseTable(e.target.value)}
                  >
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
                  Cột cần gửi (đã chọn {columns.length}/{table.columns.length}, tối đa {BOT_LIMITS.columns})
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
                  <button type="button" className={styles.linkBtnInline} onClick={() => onChange({ columns: [] })}>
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
                    Tin nhắn hiển thị dạng bảng. Nên chọn tối đa {BOT_LIMITS.readableColumns} cột, nếu không tên cột dài có thể bị
                    cắt thành &quot;…&quot; trên Teams.
                  </div>
                )}
              </div>

              {columns.length > 0 && (
                <details className={own.advanced}>
                  <summary>Đặt tên hiển thị cho cột (tên ngắn giúp bảng thoáng hơn)</summary>
                  <div className={`${styles.fieldGrid} ${own.labelGrid}`}>
                    {columns.map((c) => (
                      <label key={c} className={own.labelField}>
                        <span>{c}</span>
                        <input
                          className={styles.input}
                          value={source.columnLabels[c] ?? ""}
                          maxLength={BOT_LIMITS.columnLabel}
                          placeholder={c}
                          onChange={(e) => onChange({ columnLabels: { ...source.columnLabels, [c]: e.target.value } })}
                        />
                      </label>
                    ))}
                  </div>
                </details>
              )}

              <div className={styles.field}>
                <label className={styles.label} htmlFor={`${uid}-cursor`}>
                  Cột nhận biết dữ liệu mới
                </label>
                <select
                  id={`${uid}-cursor`}
                  className={styles.input}
                  value={cursorColumn}
                  onChange={(e) => onChange({ cursorColumn: e.target.value })}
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
                    Cột ngày giờ có thể sót bản ghi nếu nhiều dòng được ghi cùng một thời điểm hoặc ghi trễ. Nên dùng ID tự tăng
                    nếu bảng có.
                  </div>
                )}
                {cursorInfo && !cursorInfo.key && (
                  <div className={own.warn}>
                    Cột này chưa có index: nếu bảng lớn, mỗi lượt quét sẽ chậm. Nên tăng chu kỳ quét.
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
