"use client";

import { useCallback, useEffect, useState, type MouseEvent } from "react";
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
  const [loading, setLoading] = useState(true);
  const [tables, setTables] = useState<DbTable[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [activeName, setActiveName] = useState<string | null>(null);
  // Tên cột đã tích theo từng bảng; để ở đây để không mất khi chuyển sang bảng khác
  const [selected, setSelected] = useState<Record<string, string[]>>({});

  const load = useCallback(async () => {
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
  }, [db]);

  useEffect(() => {
    load();
  }, [load]);

  const keyword = search.trim().toLowerCase();
  const visible = (tables ?? [])
    .map((table) => ({
      table,
      matches: keyword ? table.columns.filter((c) => c.name.toLowerCase().includes(keyword)).length : 0,
    }))
    .filter(({ table, matches }) => matches > 0 || table.name.toLowerCase().includes(keyword));

  // Chưa bấm bảng nào thì hiện bảng đầu tiên trong danh sách
  const active = tables?.find((t) => t.name === activeName) ?? visible[0]?.table;

  return (
    <div className={styles.panes}>
      <section className={styles.listPane} aria-label="Danh sách bảng">
        <div className={styles.listTools}>
          <input
            className={styles.search}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên bảng hoặc tên cột..."
            aria-label="Tìm tên bảng hoặc tên cột"
          />
          <div className={styles.listMeta}>
            <span className={styles.muted}>{tables ? `${visible.length}/${tables.length} bảng` : ""}</span>
            <button type="button" className={styles.copy} onClick={load} disabled={loading}>
              {loading ? "Đang tải..." : "↻ Tải lại"}
            </button>
          </div>
        </div>

        <div className={styles.list}>
          {error && <div className={styles.error}>{error}</div>}
          {!tables && loading && <div className={styles.message}>Đang đọc cấu trúc database...</div>}
          {tables && visible.length === 0 && (
            <div className={styles.message}>
              {tables.length === 0 ? "Không có bảng nào, hoặc tài khoản chưa có quyền xem." : "Không tìm thấy bảng phù hợp."}
            </div>
          )}
          {visible.map(({ table, matches }) => {
            const isActive = table.name === active?.name;
            const pickedCount = table.columns.filter((c) => selected[table.name]?.includes(c.name)).length;
            return (
              <button
                key={table.name}
                type="button"
                className={`${styles.listItem} ${isActive ? styles.listActive : ""}`}
                onClick={() => setActiveName(table.name)}
                aria-current={isActive || undefined}
              >
                <span className={styles.listName}>{table.name}</span>
                {pickedCount > 0 && <span className={styles.picked}>✓ {pickedCount}</span>}
                <span className={styles.muted}>{matches > 0 ? `${matches} cột khớp` : `${table.columns.length} cột`}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className={styles.detailPane} aria-label="Chi tiết bảng">
        {active ? (
          <TableDetail
            key={active.name}
            table={active}
            keyword={keyword}
            selected={selected[active.name] ?? []}
            onSelect={(names) => setSelected((prev) => ({ ...prev, [active.name]: names }))}
          />
        ) : (
          <div className={styles.message}>Chọn một bảng để xem các cột.</div>
        )}
      </section>
    </div>
  );
}

type TableDetailProps = {
  table: DbTable;
  keyword: string;
  selected: string[];
  onSelect: (names: string[]) => void;
};

function TableDetail({ table, keyword, selected, onSelect }: TableDetailProps) {
  const [filter, setFilter] = useState("");
  const filterText = filter.trim().toLowerCase();
  const shown = table.columns.filter(
    (c) => c.name.toLowerCase().includes(filterText) || c.type.toLowerCase().includes(filterText)
  );

  // Lọc từ table.columns để giữ đúng thứ tự cột trong bảng
  const picked = table.columns.filter((c) => selected.includes(c.name));
  // Không tích cột nào = sao chép cả bảng
  const target = picked.length > 0 ? picked : table.columns;

  const shownPicked = shown.filter((c) => selected.includes(c.name)).length;
  const allShownPicked = shown.length > 0 && shownPicked === shown.length;

  // Ẩn các cột thông tin không có dữ liệu cho gọn
  const hasDefault = table.columns.some((c) => c.defaultValue !== null);
  const hasExtra = table.columns.some((c) => c.extra);
  const hasComment = table.columns.some((c) => c.comment);

  function toggleColumn(name: string) {
    onSelect(selected.includes(name) ? selected.filter((n) => n !== name) : [...selected, name]);
  }

  function toggleShown() {
    const shownNames = shown.map((c) => c.name);
    const others = selected.filter((n) => !shownNames.includes(n));
    onSelect(allShownPicked ? others : [...others, ...shownNames]);
  }

  function onRowClick(e: MouseEvent, column: DbColumn) {
    // Bỏ qua khi bấm nút sao chép / ô tích, hoặc khi đang bôi đen chữ
    if ((e.target as HTMLElement).closest("button, input")) return;
    if (window.getSelection()?.toString()) return;
    toggleColumn(column.name);
  }

  return (
    <>
      <div className={styles.detailHead}>
        <div className={styles.titleRow}>
          <h2 className={styles.title}>{table.name}</h2>
          {table.isView && <span className={styles.badge}>View</span>}
          <CopyButton text={table.name} label="Tên bảng" title={`Sao chép tên bảng ${table.name}`} />
          {table.comment && <span className={styles.muted}>{table.comment}</span>}
        </div>

        <div className={styles.copyBar}>
          <span className={picked.length > 0 ? styles.pickedText : styles.muted}>
            {picked.length > 0
              ? `Sao chép ${picked.length}/${table.columns.length} cột đã chọn:`
              : `Sao chép tất cả ${table.columns.length} cột:`}
          </span>
          <CopyButton
            text={target.map((c) => `${c.name}\t${c.type}`).join("\n")}
            label="Cột + kiểu"
            title="Mỗi cột một dòng, dán vào Excel thành 2 cột"
          />
          <CopyButton
            text={target.map((c) => c.name).join(", ")}
            label="Chỉ tên cột"
            title="Tên cột cách nhau bằng dấu phẩy, dùng cho câu SELECT"
          />
          <CopyButton text={target.map((c) => c.type).join("\n")} label="Chỉ kiểu" title="Mỗi kiểu dữ liệu một dòng" />
          {picked.length > 0 && (
            <button type="button" className={styles.copy} onClick={() => onSelect([])}>
              Bỏ chọn
            </button>
          )}
          <input
            className={`${styles.search} ${styles.columnFilter}`}
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Lọc cột hoặc kiểu..."
            aria-label="Lọc cột hoặc kiểu dữ liệu trong bảng này"
          />
        </div>
      </div>

      <div className={styles.scroll}>
        <table className={styles.columns}>
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={allShownPicked}
                  disabled={shown.length === 0}
                  ref={(el) => {
                    if (el) el.indeterminate = shownPicked > 0 && !allShownPicked;
                  }}
                  onChange={toggleShown}
                  title="Chọn / bỏ chọn tất cả cột đang hiện"
                  aria-label="Chọn tất cả cột đang hiện"
                />
              </th>
              <th>Tên cột</th>
              <th>Kiểu dữ liệu</th>
              <th>Khóa</th>
              <th>Cho phép NULL</th>
              {hasDefault && <th>Mặc định</th>}
              {hasExtra && <th>Khác</th>}
              {hasComment && <th>Ghi chú</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((c) => {
              const isPicked = selected.includes(c.name);
              const isMatch = keyword !== "" && c.name.toLowerCase().includes(keyword);
              return (
                <tr
                  key={c.name}
                  className={isPicked ? styles.rowPicked : isMatch ? styles.match : undefined}
                  onClick={(e) => onRowClick(e, c)}
                >
                  <td>
                    <input
                      type="checkbox"
                      className={styles.checkbox}
                      checked={isPicked}
                      onChange={() => toggleColumn(c.name)}
                      aria-label={`Chọn cột ${c.name}`}
                    />
                  </td>
                  <td className={styles.columnName}>
                    {c.name} <CopyButton text={c.name} title={`Sao chép tên cột ${c.name}`} />
                  </td>
                  <td className={styles.type}>
                    {c.type} <CopyButton text={c.type} title={`Sao chép kiểu dữ liệu ${c.type}`} />
                  </td>
                  <td>{KEY_LABEL[c.key] ?? c.key}</td>
                  <td>{c.nullable ? "Có" : "Không"}</td>
                  {hasDefault && <td>{c.defaultValue === "" ? "''" : c.defaultValue}</td>}
                  {hasExtra && <td>{c.extra}</td>}
                  {hasComment && <td>{c.comment}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 && <div className={styles.message}>Không có cột phù hợp.</div>}
      </div>
    </>
  );
}
