import { NextResponse } from "next/server";
import { getSchema, isDbKey } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/db/schema?db=dnc|laser|press
export async function GET(req: Request) {
  const db = new URL(req.url).searchParams.get("db") ?? "";
  if (!isDbKey(db)) {
    return NextResponse.json({ error: { message: "Tham số db không hợp lệ" } }, { status: 400 });
  }

  try {
    return NextResponse.json({ tables: await getSchema(db) });
  } catch (e) {
    const err = e as { code?: string; message?: string };
    return NextResponse.json(
      { error: { code: err.code, message: err.message || "Lỗi không xác định" } },
      { status: 500 }
    );
  }
}
