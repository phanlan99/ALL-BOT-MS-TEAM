import type { RowDataPacket } from "mysql2/promise";
import { getPool } from "../db-pool";

/**
 * Đặt tên hiển thị cho device_code khi gửi qua Teams (VD: PLC1 → "Máy 1").
 * Bảng `dnc_teams_bot_device_alias`:
 *   - project_code = ''  : áp dụng cho MỌI project
 *   - project_code = 'X' : chỉ áp dụng cho project X (ưu tiên hơn dòng chung)
 */

export type DeviceAlias = { projectCode: string; deviceCode: string; alias: string };

const TABLE = "dnc_teams_bot_device_alias";
const MAX_ROWS = 500;
const g = globalThis as unknown as { _teamsBotAliasTableReady?: boolean };

const norm = (s: unknown) => String(s ?? "").trim().toUpperCase();

export async function ensureAliasTable() {
  if (g._teamsBotAliasTableReady) return;
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS ${TABLE} (
      project_code VARCHAR(50) NOT NULL DEFAULT '' COMMENT 'rỗng = áp dụng mọi project',
      device_code VARCHAR(10) NOT NULL,
      alias VARCHAR(100) NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (project_code, device_code)
    ) ENGINE=InnoDB CHARACTER SET utf8mb4 COMMENT 'Tên hiển thị device_code khi gửi MS Teams'
  `);
  g._teamsBotAliasTableReady = true;
}

export async function loadAliases(): Promise<DeviceAlias[]> {
  await ensureAliasTable();
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT project_code, device_code, alias FROM ${TABLE} ORDER BY project_code, device_code`
  );
  return rows.map((r) => ({
    projectCode: String(r.project_code ?? ""),
    deviceCode: String(r.device_code ?? ""),
    alias: String(r.alias ?? ""),
  }));
}

/** Kiểm tra + chuẩn hóa danh sách. Ném lỗi nếu dữ liệu không hợp lệ. */
export function normalizeAliases(input: unknown): DeviceAlias[] {
  if (!Array.isArray(input)) throw new Error("Dữ liệu không hợp lệ.");
  if (input.length > MAX_ROWS) throw new Error(`Tối đa ${MAX_ROWS} dòng.`);

  const seen = new Set<string>();
  const out: DeviceAlias[] = [];
  input.forEach((raw, i) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const projectCode = norm(r.projectCode);
    const deviceCode = norm(r.deviceCode);
    const alias = String(r.alias ?? "").trim();
    const line = `Dòng ${i + 1}`;

    if (!deviceCode && !alias) return; // dòng trống => bỏ qua
    if (!deviceCode) throw new Error(`${line}: chưa nhập device_code.`);
    if (!alias) throw new Error(`${line}: chưa nhập tên hiển thị cho ${deviceCode}.`);
    if (deviceCode.length > 10) throw new Error(`${line}: device_code tối đa 10 ký tự.`);
    if (projectCode.length > 50) throw new Error(`${line}: project_code tối đa 50 ký tự.`);
    if (alias.length > 100) throw new Error(`${line}: tên hiển thị tối đa 100 ký tự.`);

    const key = `${projectCode}|${deviceCode}`;
    if (seen.has(key)) {
      throw new Error(`${line}: trùng ${deviceCode} cho ${projectCode || "tất cả project"}.`);
    }
    seen.add(key);
    out.push({ projectCode, deviceCode, alias });
  });
  return out;
}

/** Ghi đè toàn bộ danh sách (trong 1 transaction) */
export async function saveAliases(list: DeviceAlias[]): Promise<DeviceAlias[]> {
  await ensureAliasTable();
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(`DELETE FROM ${TABLE}`);
    if (list.length) {
      await conn.query(`INSERT INTO ${TABLE} (project_code, device_code, alias) VALUES ?`, [
        list.map((a) => [a.projectCode, a.deviceCode, a.alias]),
      ]);
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback().catch(() => {});
    throw e;
  } finally {
    conn.release();
  }
  return loadAliases();
}

/** Tìm tên hiển thị: ưu tiên dòng đúng project, sau đó tới dòng "tất cả project" */
export function resolveDeviceAlias(list: DeviceAlias[], projectCode: string, deviceCode: string): string | undefined {
  const p = norm(projectCode);
  const d = norm(deviceCode);
  if (!d) return undefined;
  return (
    list.find((a) => a.projectCode === p && a.deviceCode === d)?.alias ??
    list.find((a) => a.projectCode === "" && a.deviceCode === d)?.alias
  );
}

/** Các cặp project_code / device_code đang có trong dữ liệu alarm (dùng index ix_hist_device) */
export async function listDevicesInHistory() {
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT project_code, device_code, COUNT(*) AS cnt
       FROM dnc_plc_alarm_history
      WHERE device_code <> ''
      GROUP BY project_code, device_code
      ORDER BY project_code, device_code
      LIMIT 500`
  );
  return rows.map((r) => ({
    projectCode: String(r.project_code ?? ""),
    deviceCode: String(r.device_code ?? ""),
    count: Number(r.cnt),
  }));
}
