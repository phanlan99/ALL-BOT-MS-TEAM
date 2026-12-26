"use client";

import { useId, useState } from "react";
import { DATABASES } from "@/lib/databases";
import type { DbKey, DbTable } from "@/lib/db";
import styles from "../cau-hinh/teams-bot-config.module.css";

/** Danh sách bảng của 1 database; undefined = đang tải */
export type SchemaState = { tables?: DbTable[]; error?: string };

/** Ít mục hơn mức này thì không cần ô lọc */
export const FILTER_FROM = 12;

type Props = {
  dbKey: DbKey | null;
  tableName: string;
  schema?: SchemaState;
  /** Các bảng không cho chọn vì đã dùng ở mục khác */
  usedTables?: string[];
  onDbChange: (dbKey: DbKey) => void;
  /** table = undefined khi bỏ chọn */
  onTableChange: (tableName: string, table?: DbTable) => void;
  onReloadSchema: () => void;
};

/** Chọn database rồi chọn bảng */
export default function TablePicker(props: Props) {
  const { dbKey, tableName, schema, usedTables = [], onDbChange, onTableChange, onReloadSchema } = props;
  const uid = useId();
  const [search, setSearch] = useState("");

  const tables = schema?.tables;
  const keyword = search.trim().toLowerCase();
  const visible = (tables ?? []).filter(
    (t) => t.name === tableName || (!usedTables.includes(t.name) && t.name.toLowerCase().includes(keyword))
  );

  return (
    <>
      <div className={styles.field}>
        <span className={styles.label}>Database</span>
        <div className={styles.chips} style={{ marginTop: 0 }}>
          {DATABASES.map((d) => (
            <button
              key={d.key}
              type="button"
              className={`${styles.chip} ${d.key === dbKey ? styles.chipOn : ""}`}
              aria-pressed={d.key === dbKey}
              onClick={() => {
                if (d.key === dbKey) return;
                setSearch("");
                onDbChange(d.key);
              }}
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
          <label className={styles.label} htmlFor={uid}>
            Bảng
          </label>
          {!tables ? (
            <div className={styles.sub}>Đang tải danh sách bảng...</div>
          ) : (
            <div className={styles.row}>
              {tables.length > FILTER_FROM && (
                <input
                  className={styles.input}
                  type="search"
                  value={search}
                  placeholder="Gõ để lọc tên bảng..."
                  aria-label="Lọc tên bảng"
                  onChange={(e) => setSearch(e.target.value)}
                />
              )}
              <select
                id={uid}
                className={styles.input}
                value={tableName}
                onChange={(e) =>
                  onTableChange(
                    e.target.value,
                    tables.find((t) => t.name === e.target.value)
                  )
                }
              >
                <option value="">-- Chọn bảng ({visible.length}) --</option>
                {/* Bảng đã lưu nhưng không còn trong database */}
                {tableName && !tables.some((t) => t.name === tableName) && (
                  <option value={tableName}>{tableName} (không tìm thấy)</option>
                )}
                {visible.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}
    </>
  );
}
