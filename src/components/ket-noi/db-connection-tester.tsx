"use client";

import { useCallback, useEffect, useState } from "react";
import type { DbKey, DbTestResult } from "@/lib/db";
import DbSchemaViewer from "./db-schema-viewer";
import styles from "./db-connection-tester.module.css";

/** passwordEnv: tên biến mật khẩu trong .env.local, dùng cho cảnh báo */
const DATABASES: { key: DbKey; name: string; passwordEnv: string }[] = [
  { key: "dnc", name: "DncControl", passwordEnv: "DB_PASSWORD" },
  { key: "laser", name: "NewLaserMarking", passwordEnv: "LASER_DB_PASSWORD" },
  { key: "press", name: "PressAMRFY26", passwordEnv: "PRESS_DB_PASSWORD" },
];

type TestState = { loading: boolean; result?: DbTestResult };

const STATUS_LABEL = {
  loading: "Đang kiểm tra...",
  ok: "● Ổn định",
  fail: "● Lỗi",
};

function getStatus(state?: TestState): keyof typeof STATUS_LABEL {
  if (!state || state.loading || !state.result) return "loading";
  return state.result.ok ? "ok" : "fail";
}

export default function DbConnectionTester() {
  const [active, setActive] = useState<DbKey>("dnc");
  // Database đã mở giữ nguyên trên trang (chỉ ẩn đi) để không mất cột đã tích khi chuyển qua lại
  const [visited, setVisited] = useState<DbKey[]>(["dnc"]);
  const [tests, setTests] = useState<Partial<Record<DbKey, TestState>>>({});

  const runTest = useCallback(async (db: DbKey) => {
    setTests((prev) => ({ ...prev, [db]: { ...prev[db], loading: true } }));
    let result: DbTestResult;
    try {
      const res = await fetch(`/api/db/test?db=${db}&pings=5`, { cache: "no-store" });
      result = await res.json();
    } catch (e) {
      result = {
        ok: false,
        info: { host: "-", port: 0, database: "-", user: "-", hasPassword: true },
        error: { message: "Không gọi được API: " + (e as Error).message },
        testedAt: new Date().toISOString(),
      };
    }
    setTests((prev) => ({ ...prev, [db]: { loading: false, result } }));
  }, []);

  useEffect(() => {
    DATABASES.forEach((d) => runTest(d.key));
  }, [runTest]);

  function open(db: DbKey) {
    setActive(db);
    setVisited((prev) => (prev.includes(db) ? prev : [...prev, db]));
  }

  const current = DATABASES.find((d) => d.key === active)!;

  return (
    <div className={styles.wrap}>
      <div className={styles.picker} role="group" aria-label="Chọn database">
        {DATABASES.map((d) => {
          const status = getStatus(tests[d.key]);
          return (
            <button
              key={d.key}
              type="button"
              className={`${styles.dbButton} ${d.key === active ? styles.dbActive : ""}`}
              onClick={() => open(d.key)}
              aria-pressed={d.key === active}
            >
              <span className={styles.dbName}>{d.name}</span>
              <span className={`${styles.status} ${styles[status]}`}>{STATUS_LABEL[status]}</span>
            </button>
          );
        })}
      </div>

      <ConnectionInfo state={tests[active]} passwordEnv={current.passwordEnv} onRetest={() => runTest(active)} />

      {DATABASES.filter((d) => visited.includes(d.key)).map((d) => (
        <div key={d.key} hidden={d.key !== active}>
          <DbSchemaViewer db={d.key} />
        </div>
      ))}
    </div>
  );
}

type ConnectionInfoProps = {
  state?: TestState;
  passwordEnv: string;
  onRetest: () => void;
};

function ConnectionInfo({ state, passwordEnv, onRetest }: ConnectionInfoProps) {
  const result = state?.result;
  const loading = getStatus(state) === "loading";

  return (
    <div className={styles.info}>
      <div className={styles.infoRow}>
        <span className={styles.sub}>
          {result
            ? `${result.info.user}@${result.info.host}:${result.info.port}/${result.info.database}`
            : "Đang tải cấu hình..."}
          {result?.stats && ` · Ping TB ${result.stats.avg} ms`}
        </span>
        <button type="button" className={styles.button} onClick={onRetest} disabled={loading}>
          {loading ? "Đang kiểm tra..." : "Kiểm tra lại kết nối"}
        </button>
      </div>

      {result && !result.info.hasPassword && (
        <div className={styles.warn}>
          ⚠️ Chưa có {passwordEnv} trong <code>.env.local</code>.
        </div>
      )}

      {result?.error && (
        <div className={styles.error}>
          <b>{result.error.code ?? "ERROR"}</b>: {result.error.message}
        </div>
      )}

      {result?.stats && (
        <details>
          <summary className={styles.summary}>Thông số kết nối</summary>
          <div className={styles.grid}>
            <Stat label="Thời gian kết nối" value={`${result.connectMs} ms`} />
            <Stat label="Ping thành công" value={`${result.stats.success}/${result.stats.total}`} />
            <Stat label="Ping TB / Min / Max" value={`${result.stats.avg} / ${result.stats.min} / ${result.stats.max} ms`} />
            <Stat label="MySQL version" value={result.version ?? "-"} />
            <Stat label="Database" value={result.currentDb ?? "-"} />
            <Stat label="Số bảng" value={String(result.tableCount ?? "-")} />
            <Stat label="Giờ server DB" value={result.serverTime ?? "-"} />
            <Stat label="Lần kiểm tra" value={new Date(result.testedAt).toLocaleString("vi-VN")} />
          </div>
          <div className={styles.pings}>
            {result.pings?.map((p) => (
              <span key={p.attempt} className={`${styles.ping} ${p.ok ? styles.ok : styles.fail}`} title={p.error}>
                #{p.attempt}: {p.ok ? `${p.ms} ms` : "lỗi"}
              </span>
            ))}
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
