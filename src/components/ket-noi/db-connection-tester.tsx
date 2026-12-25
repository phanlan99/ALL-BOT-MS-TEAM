"use client";

import { useCallback, useEffect, useState } from "react";
import type { DbKey, DbTestResult } from "@/lib/db";
import DbSchemaViewer from "./db-schema-viewer";
import styles from "./db-connection-tester.module.css";

type Props = {
  db: DbKey;
  title: string;
  /** Tên biến mật khẩu trong .env.local, dùng cho cảnh báo */
  passwordEnv: string;
};

export default function DbConnectionTester({ db, title, passwordEnv }: Props) {
  const [result, setResult] = useState<DbTestResult | null>(null);
  const [loading, setLoading] = useState(false);

  const runTest = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/db/test?db=${db}&pings=5`, { cache: "no-store" });
      setResult(await res.json());
    } catch (e) {
      setResult({
        ok: false,
        info: { host: "-", port: 0, database: "-", user: "-", hasPassword: false },
        error: { message: "Không gọi được API: " + (e as Error).message },
        testedAt: new Date().toISOString(),
      });
    } finally {
      setLoading(false);
    }
  }, [db]);

  useEffect(() => {
    runTest();
  }, [runTest]);

  const status = loading ? "loading" : result?.ok ? "ok" : result ? "fail" : "idle";

  return (
    <div className={styles.wrap}>
      <div className={styles.card}>
        <div className={styles.header}>
          <div>
            <div className={styles.title}>{title}</div>
            <div className={styles.sub}>
              {result
                ? `${result.info.user}@${result.info.host}:${result.info.port}/${result.info.database}`
                : "Đang tải cấu hình..."}
            </div>
          </div>
          <span className={`${styles.status} ${styles[status]}`}>
            {status === "loading" && "Đang kiểm tra..."}
            {status === "ok" && "● Kết nối ổn định"}
            {status === "fail" && "● Kết nối lỗi"}
            {status === "idle" && "Chưa kiểm tra"}
          </span>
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
          <div className={styles.grid}>
            <Stat label="Thời gian kết nối" value={`${result.connectMs} ms`} />
            <Stat label="Ping thành công" value={`${result.stats.success}/${result.stats.total}`} />
            <Stat label="Ping TB / Min / Max" value={`${result.stats.avg} / ${result.stats.min} / ${result.stats.max} ms`} />
            <Stat label="MySQL version" value={result.version ?? "-"} />
            <Stat label="Database" value={result.currentDb ?? "-"} />
            <Stat label="Số bảng" value={String(result.tableCount ?? "-")} />
            <Stat label="Giờ server DB" value={result.serverTime ?? "-"} />
          </div>
        )}

        {result?.pings && (
          <div className={styles.pings}>
            {result.pings.map((p) => (
              <span key={p.attempt} className={`${styles.ping} ${p.ok ? styles.pingOk : styles.pingFail}`} title={p.error}>
                #{p.attempt}: {p.ok ? `${p.ms} ms` : "lỗi"}
              </span>
            ))}
          </div>
        )}

        <div className={styles.footer}>
          <span className={styles.sub}>
            {result ? `Lần kiểm tra: ${new Date(result.testedAt).toLocaleString("vi-VN")}` : ""}
          </span>
          <button className={styles.button} onClick={runTest} disabled={loading}>
            {loading ? "Đang kiểm tra..." : "Kiểm tra lại"}
          </button>
        </div>

        <DbSchemaViewer db={db} />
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
