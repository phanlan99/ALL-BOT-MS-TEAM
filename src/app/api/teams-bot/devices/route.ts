import { NextResponse } from "next/server";
import { listDevicesInHistory, loadAliases, normalizeAliases, saveAliases } from "@/lib/teams-bot/devices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/teams-bot/devices – danh sách tên hiển thị + các device_code đang có trong dữ liệu alarm
export async function GET() {
  try {
    const [aliases, devices] = await Promise.all([loadAliases(), listDevicesInHistory().catch(() => [])]);
    return NextResponse.json({ aliases, devices });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message, aliases: [], devices: [] }, { status: 500 });
  }
}

// PUT /api/teams-bot/devices – { aliases: [{ projectCode, deviceCode, alias }] } (ghi đè toàn bộ)
export async function PUT(req: Request) {
  let body: { aliases?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body không phải JSON hợp lệ." }, { status: 400 });
  }

  let list;
  try {
    list = normalizeAliases(body.aliases);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }

  try {
    const aliases = await saveAliases(list);
    return NextResponse.json({ aliases });
  } catch (e) {
    return NextResponse.json({ error: "Lưu thất bại: " + (e as Error).message }, { status: 500 });
  }
}
