import { NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getPool } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type ProjectInfo = { code: string; count: number; lastAt: string | null };

// GET /api/teams-bot/projects – danh sách project_code có trong dnc_plc_alarm_history
// (dùng index ix_hist_project_time nên không quét toàn bảng)
export async function GET() {
  try {
    const [rows] = await getPool().query<RowDataPacket[]>(
      `SELECT project_code AS code, COUNT(*) AS cnt, MAX(occurred_at) AS lastAt
         FROM dnc_plc_alarm_history
        GROUP BY project_code
        ORDER BY lastAt DESC
        LIMIT 200`
    );
    const projects: ProjectInfo[] = rows.map((r) => ({
      code: String(r.code),
      count: Number(r.cnt),
      lastAt: r.lastAt ?? null,
    }));
    return NextResponse.json({ projects });
  } catch (e) {
    return NextResponse.json({ projects: [], error: (e as Error).message }, { status: 500 });
  }
}
