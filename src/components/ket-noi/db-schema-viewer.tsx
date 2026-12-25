"use client";

import { useState } from "react";
import type { DbColumn, DbKey, DbTable } from "@/lib/db";
import CopyButton from "./copy-button";
import styles from "./db-schema-viewer.module.css";

type SchemaResponse = {
  tables?: DbTable[];
  error?: { code?: string; message: string };
};

const KEY_LABEL: Record<string, string> = {
  PRI: "Khóa chính",
  UNI: "Duy nhất",
  MUL: "Index",
};

export default function DbSchemaViewer({ db }: { db: DbKey }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tables, setTables] = useState<DbTable[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  // Tên cột đã tích theo từng bảng; để ở đây để không mất khi bảng bị lọc khỏi danh sách
  const [selected, setSelected] = useState<Record<string, string[]>>({});

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/db/schema?db=${db}`, { cache: "no-store" });
      const data: SchemaResponse = await res.json();
      if (data.tables) {
        setTables(data.tables);
      } else {
        setError([data.error?.code, data.error?.message ?? "Lỗi không xác định"].filter(Boolean).join(": "));
      }
    } catch (e) {
      setError("Không gọi được API: " + (e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  function toggle() {
    if (!open && !tables && !loading) load();
    setOpen(!open);
  }

  const keyword = search.trim().toLowerCase();
  const visible = (tables ?? []).filter(
    (t) =>
      t.name.toLowerCase().includes(keyword) ||
      t.columns.some((c) => c.name.toLowerCase().includes(keyword))
  );

  return (
    <div className={styles.wrap}>
      <button type="button" className={styles.toggle} onClick={toggle} aria-expanded={open}>
        {open ? "▾ Ẩn chi tiết bảng" : "▸ Xem chi tiết bảng"}
      </button>

      {open && (
        <div className={styles.body}>
          <div className={styles.toolbar}>
            <input
              className={styles.search}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên bảng hoặc tên cột..."
              aria-label="Tìm tên bảng hoặc tên cột"
            />
            {tables && (
              <span className={styles.muted}>
                {visible.length}/{tables.length} bảng
              </span>
            )}
            <button type="button" className={styles.reload} onClick={load} disabled={loading}>
              {loading ? "Đang tải..." : "Tải lại"}
            </button>
          </div>

          {error && <div className={styles.error}>{error}</div>}
          {!tables && loading && <div className={styles.muted}>Đang đọc cấu trúc database...</div>}
          {tables && visible.length === 0 && (
            <div className={styles.muted}>
              {tables.length === 0 ? "Không có bảng nào, hoặc tài khoản chưa có quyền xem." : "Không tìm thấy bảng phù hợp."}
            </div>
          )}

          {visible.map((t) => (
            <TableItem
              key={t.name}
              table={t}
              keyword={keyword}
              selected={selected[t.name] ?? []}
              onSelect={(names) => setSelected((prev) => ({ ...prev, [t.name]: names }))}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Mỗi cột 1 dòng, cách nhau bằng tab để dán vào Excel thành 2 cột */
function toNameAndType(columns: DbColumn[]) {
  return columns.map((c) => `${c.name}\t${c.type}`).join("\n");
}

type TableItemProps = {
  table: DbTable;
  keyword: string;
  selected: string[];
  onSelect: (names: string[]) => void;
};

function TableItem({ table, keyword, selected, onSelect }: TableItemProps) {
  const [open, setOpen] = useState(false);
  // Lọc từ table.columns để giữ đúng thứ tự cột trong bảng
  const picked = table.columns.filter((c) => selected.includes(c.name));
  const allPicked = picked.length > 0 && picked.length === table.columns.length;

  function toggleColumn(name: string) {
    onSelect(selected.includes(name) ? selected.filter((n) => n !== name) : [...selected, name]);
  }

  return (
    <div className={styles.table}>
      <div className={styles.tableRow}>
        <button type="button" className={styles.tableHeader} onClick={() => setOpen(!open)} aria-expanded={open}>
          <span aria-hidden>{open ? "▾" : "▸"}</span>
          <span className={styles.tableName}>{table.name}</span>
          {table.isView && <span className={styles.badge}>View</span>}
          {table.comment && <span className={styles.muted}>{table.comment}</span>}
          <span className={styles.count}>{table.columns.length} cột</span>
        </button>
        <div className={styles.actions}>
          <CopyButton text={table.name} label="Tên bảng" title={`Sao chép tên bảng ${table.name}`} />
          <CopyButton
            text={toNameAndType(table.columns)}
            label="Tất cả cột + kiểu"
            title={`Sao chép tất cả tên cột và kiểu dữ liệu của bảng ${table.name}`}
          />
        </div>
      </div>

      {open && (
        <div className={styles.selection}>
          {picked.length === 0 ? (
            <span className={styles.muted}>Tích chọn các cột cần dùng để sao chép.</span>
          ) : (
            <>
              <span className={styles.selectedCount}>
                Đã chọn {picked.length}/{table.columns.length} cột
              </span>
              <CopyButton text={toNameAndType(picked)} label="Cột + kiểu" title="Sao chép tên cột và kiểu dữ liệu đã chọn" />
              <CopyButton
                text={picked.map((c) => c.name).join(", ")}
                label="Chỉ tên cột"
                title="Sao chép tên các cột đã chọn, cách nhau bằng dấu phẩy"
              />
              <CopyButton
                text={picked.map((c) => c.type).join("\n")}
                label="Chỉ kiểu"
                title="Sao chép kiểu dữ liệu của các cột đã chọn, mỗi kiểu một dòng"
              />
              <button type="button" className={styles.copy} onClick={() => onSelect([])}>
                Bỏ chọn
              </button>
            </>
          )}
        </div>
      )}

      {open && (
        <div className={styles.scroll}>
          <table className={styles.columns}>
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    className={styles.checkbox}
                    checked={allPicked}
                    ref={(el) => {
                      if (el) el.indeterminate = picked.length > 0 && !allPicked;
                    }}
                    onChange={() => onSelect(allPicked ? [] : table.columns.map((c) => c.name))}
                    title="Chọn / bỏ chọn tất cả"
                    aria-label={`Chọn tất cả cột của bảng ${table.name}`}
                  />
                </th>
                <th>#</th>
                <th>Tên cột</th>
                <th>Kiểu dữ liệu</th>
                <th>Cho phép NULL</th>
                <th>Khóa</th>
                <th>Mặc định</th>
                <th>Khác</th>
                <th>Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              {table.columns.map((c, i) => (
                <tr key={c.name} className={keyword && c.name.toLowerCase().includes(keyword) ? styles.match : undefined}>
                  <td>
                    <input
                      type="checkbox"
                      className={styles.checkbox}
                      checked={selected.includes(c.name)}
                      onChange={() => toggleColumn(c.name)}
                      aria-label={`Chọn cột ${c.name}`}
                    />
                  </td>
                  <td>{i + 1}</td>
                  <td className={styles.columnName}>
                    {c.name} <CopyButton text={c.name} title={`Sao chép tên cột ${c.name}`} />
                  </td>
                  <td className={styles.type}>
                    {c.type} <CopyButton text={c.type} title={`Sao chép kiểu dữ liệu ${c.type}`} />
                  </td>
                  <td>{c.nullable ? "Có" : "Không"}</td>
                  <td>{KEY_LABEL[c.key] ?? c.key}</td>
                  <td>{c.defaultValue === "" ? "''" : c.defaultValue}</td>
                  <td>{c.extra}</td>
                  <td>{c.comment}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
