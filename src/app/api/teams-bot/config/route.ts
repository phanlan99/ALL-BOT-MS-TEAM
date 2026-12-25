import { NextResponse } from "next/server";
import { loadConfig, saveConfig, toPublicConfig, type ConfigInput } from "@/lib/teams-bot/config";
import { getRuntime, restartTeamsBot, startTeamsBot } from "@/lib/teams-bot/scheduler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function runtimeInfo() {
  const { started, running, lastRunAt, lastSuccessAt, lastError, sentCount, failCount, logs } = getRuntime();
  return { started, running, lastRunAt, lastSuccessAt, lastError, sentCount, failCount, logs };
}

// GET /api/teams-bot/config – cấu hình (đã che webhook) + trạng thái bot
export async function GET() {
  startTeamsBot(); // phòng trường hợp instrumentation chưa chạy
  try {
    const cfg = await loadConfig();
    return NextResponse.json({ config: toPublicConfig(cfg), runtime: runtimeInfo() });
  } catch (e) {
    return NextResponse.json(
      { error: "Không đọc được cấu hình: " + (e as Error).message, runtime: runtimeInfo() },
      { status: 500 }
    );
  }
}

// PUT /api/teams-bot/config – lưu cấu hình
export async function PUT(req: Request) {
  let body: ConfigInput;
  try {
    body = (await req.json()) as ConfigInput;
  } catch {
    return NextResponse.json({ error: "Body không phải JSON hợp lệ." }, { status: 400 });
  }

  try {
    const cfg = await saveConfig({
      enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
      webhookUrl: typeof body.webhookUrl === "string" ? body.webhookUrl : undefined,
      clearWebhook: body.clearWebhook === true,
      intervalSec: Number.isFinite(Number(body.intervalSec)) ? Number(body.intervalSec) : undefined,
      eventTypes: Array.isArray(body.eventTypes) ? body.eventTypes.map(String) : undefined,
      levels: Array.isArray(body.levels) ? body.levels.map(String) : undefined,
      projectCodes: Array.isArray(body.projectCodes) ? body.projectCodes.map(String) : undefined,
      maxPerCycle: Number.isFinite(Number(body.maxPerCycle)) ? Number(body.maxPerCycle) : undefined,
      cardFields: Array.isArray(body.cardFields) ? body.cardFields.map(String) : undefined,
      hiddenFacts: Array.isArray(body.hiddenFacts) ? body.hiddenFacts.map(String) : undefined,
    });
    restartTeamsBot();
    return NextResponse.json({ config: toPublicConfig(cfg), runtime: runtimeInfo() });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
