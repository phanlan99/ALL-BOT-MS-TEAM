import { NextResponse } from "next/server";
import { isDbKey, testConnection } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/db/test?db=dnc|laser|press&pings=5
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const pings = Math.min(Math.max(Number(searchParams.get("pings") ?? 5) || 5, 1), 20);

  const db = searchParams.get("db") ?? "dnc";
  if (!isDbKey(db)) {
    return NextResponse.json({ error: { message: "Tham số db không hợp lệ" } }, { status: 400 });
  }

  const result = await testConnection(pings, db);
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
