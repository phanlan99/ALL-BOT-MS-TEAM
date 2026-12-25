import { NextResponse } from "next/server";
import { parseBotId, parseBotInput } from "@/lib/automate-bots/parse";
import { clearBotErrors, forgetBot, startAutomateBots, toPublicBot } from "@/lib/automate-bots/scheduler";
import { deleteBot, listBots, saveBot } from "@/lib/automate-bots/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (e: unknown, status: number) => NextResponse.json({ error: (e as Error).message }, { status });

// GET /api/automate-bots – danh sách bot (đã che webhook) + trạng thái
export async function GET() {
  startAutomateBots(); // phòng trường hợp instrumentation chưa chạy
  try {
    return NextResponse.json({ bots: (await listBots()).map(toPublicBot) });
  } catch (e) {
    return fail(e, 500);
  }
}

// POST /api/automate-bots – tạo bot mới
export async function POST(req: Request) {
  try {
    const id = await saveBot(null, parseBotInput(await req.json()));
    return NextResponse.json({ id }, { status: 201 });
  } catch (e) {
    return fail(e, 400);
  }
}

// PUT /api/automate-bots – cập nhật bot: { id, ...các trường cần đổi }
export async function PUT(req: Request) {
  try {
    const body = await req.json();
    const id = parseBotId(body.id);
    if (id == null) throw new Error("Thiếu id bot.");
    await saveBot(id, parseBotInput(body));
    clearBotErrors(id);
    return NextResponse.json({ id });
  } catch (e) {
    return fail(e, 400);
  }
}

// DELETE /api/automate-bots?id=1
export async function DELETE(req: Request) {
  try {
    const id = parseBotId(new URL(req.url).searchParams.get("id"));
    if (id == null) throw new Error("Thiếu id bot.");
    await deleteBot(id);
    forgetBot(id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e, 400);
  }
}
