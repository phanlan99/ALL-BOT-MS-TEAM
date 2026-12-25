import { NextResponse } from "next/server";
import { loadConfig, setLastSentId, validateWebhookUrl } from "@/lib/teams-bot/config";
import { getMaxAlarmId, runCycle, sendTest } from "@/lib/teams-bot/scheduler";
import { isCardField, isFactField } from "@/lib/teams-bot/teams";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = {
  action?: string;
  webhookUrl?: string;
  cardFields?: unknown;
  projectCodes?: unknown;
  hiddenFacts?: unknown;
};

/**
 * POST /api/teams-bot/action
 *  - { action: "test", webhookUrl? } : gửi thử bản ghi mới nhất (dùng URL vừa nhập, nếu không có thì dùng URL đã lưu)
 *  - { action: "run-now" }           : chạy 1 lượt quét ngay
 *  - { action: "reset-cursor" }      : đặt mốc = id lớn nhất hiện tại (bỏ qua alarm tồn đọng)
 */
export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Body không phải JSON hợp lệ." }, { status: 400 });
  }

  try {
    switch (body.action) {
      case "test": {
        let url = typeof body.webhookUrl === "string" ? body.webhookUrl.trim() : "";
        if (url) {
          const err = validateWebhookUrl(url);
          if (err) return NextResponse.json({ error: err }, { status: 400 });
        } else {
          url = (await loadConfig()).webhookUrl;
        }
        if (!url) return NextResponse.json({ error: "Chưa có URL webhook." }, { status: 400 });
        // Gửi thử theo các cột đang tick trên form (kể cả chưa lưu)
        const fields = Array.isArray(body.cardFields) ? body.cardFields.map(String).filter(isCardField) : undefined;
        const projects = Array.isArray(body.projectCodes) ? body.projectCodes.map(String).slice(0, 100) : undefined;
        const hidden = Array.isArray(body.hiddenFacts) ? body.hiddenFacts.map(String).filter(isFactField) : undefined;
        const log = await sendTest(url, fields, projects, hidden);
        return NextResponse.json({ ok: log.ok, log }, { status: log.ok ? 200 : 502 });
      }
      case "run-now": {
        const result = await runCycle();
        return NextResponse.json({ ok: !result.failed, result });
      }
      case "reset-cursor": {
        const maxId = await getMaxAlarmId();
        await setLastSentId(maxId);
        return NextResponse.json({ ok: true, lastSentId: maxId });
      }
      default:
        return NextResponse.json({ error: "action không hợp lệ." }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
