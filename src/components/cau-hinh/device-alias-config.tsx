"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import styles from "./teams-bot-config.module.css";

type AliasRow = { projectCode: string; deviceCode: string; alias: string };
type DeviceInHistory = { projectCode: string; deviceCode: string; count: number };

const norm = (s: string) => s.trim().toUpperCase();
const keyOf = (p: string, d: string) => `${norm(p)}|${norm(d)}`;

/**
 * Đặt tên hiển thị cho device_code khi gửi qua MS Teams.
 * VD: PLC1 → "Máy 1". Bỏ trống project_code = áp dụng cho mọi project.
 */
export default function DeviceAliasConfig() {
  const [rows, setRows] = useState<AliasRow[]>([]);
  const [devices, setDevices] = useState<DeviceInHistory[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/teams-bot/devices", { cache: "no-store" });
      const data = (await res.json()) as { aliases?: AliasRow[]; devices?: DeviceInHistory[]; error?: string };
      if (data.error) setMsg({ type: "err", text: data.error });
      setRows(data.aliases ?? []);
      setDevices(data.devices ?? []);
      setDirty(false);
    } catch (e) {
      setMsg({ type: "err", text: "Không gọi được API: " + (e as Error).message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const projectOptions = useMemo(
    () => [...new Set(devices.map((d) => d.projectCode).filter(Boolean))].sort(),
    [devices]
  );
  const deviceOptions = useMemo(() => [...new Set(devices.map((d) => d.deviceCode))].sort(), [devices]);

  // Thiết bị có trong dữ liệu nhưng chưa được đặt tên (kể cả dòng "tất cả project")
  const unnamed = useMemo(() => {
    const named = new Set(rows.map((r) => keyOf(r.projectCode, r.deviceCode)));
    return devices.filter(
      (d) => !named.has(keyOf(d.projectCode, d.deviceCode)) && !named.has(keyOf("", d.deviceCode))
    );
  }, [rows, devices]);

  const change = (i: number, k: keyof AliasRow, v: string) => {
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, [k]: v } : r)));
    setDirty(true);
  };
  const remove = (i: number) => {
    setRows((rs) => rs.filter((_, idx) => idx !== i));
    setDirty(true);
  };
  const add = (projectCode = "", deviceCode = "") => {
    setRows((rs) => [...rs, { projectCode, deviceCode, alias: "" }]);
    setDirty(true);
  };

  async function save() {
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/teams-bot/devices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aliases: rows }),
      });
      const data = (await res.json()) as { aliases?: AliasRow[]; error?: string };
      if (!res.ok || data.error) throw new Error(data.error ?? `HTTP ${res.status}`);
      setRows(data.aliases ?? []);
      setDirty(false);
      setMsg({ type: "ok", text: `Đã lưu ${data.aliases?.length ?? 0} tên thiết bị. Áp dụng từ tin gửi tiếp theo.` });
    } catch (e) {
      setMsg({ type: "err", text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={styles.card}>
      <div className={styles.header}>
        <div>
          <div className={styles.title}>Tên thiết bị hiển thị trên Teams</div>
          <div className={styles.sub}>
            Đổi device_code thành tên dễ hiểu khi gửi qua MS Teams, VD: <code>PLC1</code> → <b>Máy 1</b>. Bỏ trống
            project_code = áp dụng cho mọi project; nếu có cả 2, dòng đúng project được ưu tiên.
          </div>
        </div>
      </div>

      <datalist id="alias-projects">
        {projectOptions.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      <datalist id="alias-devices">
        {deviceOptions.map((d) => (
          <option key={d} value={d} />
        ))}
      </datalist>

      {loading ? (
        <div className={styles.sub}>Đang tải...</div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th style={{ width: "28%" }}>project_code</th>
                <th style={{ width: "18%" }}>device_code</th>
                <th>Tên hiển thị trên Teams</th>
                <th style={{ width: 40 }}></th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={4} className={styles.sub}>
                    Chưa đặt tên thiết bị nào – Teams sẽ hiển thị nguyên device_code.
                  </td>
                </tr>
              )}
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>
                    <input
                      className={styles.input}
                      list="alias-projects"
                      placeholder="(tất cả project)"
                      value={r.projectCode}
                      maxLength={50}
                      onChange={(e) => change(i, "projectCode", e.target.value)}
                    />
                  </td>
                  <td>
                    <input
                      className={styles.input}
                      list="alias-devices"
                      placeholder="PLC1"
                      value={r.deviceCode}
                      maxLength={10}
                      onChange={(e) => change(i, "deviceCode", e.target.value)}
                    />
                  </td>
                  <td>
                    <input
                      className={styles.input}
                      placeholder="VD: Máy 1, PMG..."
                      value={r.alias}
                      maxLength={100}
                      onChange={(e) => change(i, "alias", e.target.value)}
                    />
                  </td>
                  <td>
                    <button type="button" className={styles.linkBtn} title="Xóa dòng" onClick={() => remove(i)}>
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {unnamed.length > 0 && (
        <>
          <div className={styles.sub}>Thiết bị có trong dữ liệu alarm nhưng chưa đặt tên (bấm để thêm):</div>
          <div className={styles.chips}>
            {unnamed.slice(0, 60).map((d) => (
              <button
                key={keyOf(d.projectCode, d.deviceCode)}
                type="button"
                className={styles.chip}
                title={`${d.count} bản ghi`}
                onClick={() => add(d.projectCode, d.deviceCode)}
              >
                + {d.projectCode || "(trống)"} · {d.deviceCode}
              </button>
            ))}
          </div>
        </>
      )}

      {msg && <div className={msg.type === "ok" ? styles.okMsg : styles.error}>{msg.text}</div>}

      <div className={styles.actions}>
        <button className={styles.button} disabled={saving || loading || !dirty} onClick={save}>
          {saving ? "Đang lưu..." : "Lưu tên thiết bị"}
        </button>
        <button className={styles.buttonAlt} disabled={saving} onClick={() => add()}>
          + Thêm dòng
        </button>
        <button className={styles.buttonAlt} disabled={saving || loading} onClick={load}>
          {dirty ? "Hủy thay đổi" : "Tải lại"}
        </button>
      </div>
    </div>
  );
}
