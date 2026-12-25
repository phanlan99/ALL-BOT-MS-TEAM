import type { DbKey } from "./db-pool";

/**
 * Danh sách database hiển thị trên giao diện (/ket-noi, /automate-msteam).
 * Dùng được ở client: không chứa thông tin kết nối.
 * passwordEnv: tên biến mật khẩu trong .env.local, dùng cho cảnh báo.
 */
export const DATABASES: { key: DbKey; name: string; passwordEnv: string }[] = [
  { key: "dnc", name: "DncControl", passwordEnv: "DB_PASSWORD" },
  { key: "laser", name: "NewLaserMarking", passwordEnv: "LASER_DB_PASSWORD" },
  { key: "press", name: "PressAMRFY26", passwordEnv: "PRESS_DB_PASSWORD" },
];

export const getDbName = (key: DbKey) => DATABASES.find((d) => d.key === key)?.name ?? key;
