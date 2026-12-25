import { NextResponse } from "next/server";
import { parseBotId, parseBotInput } from "@/lib/automate-bots/parse";
import { clearBotError, runBot, sendTest } from "@/lib/automate-bots/scheduler";
import { getBot, resetCursor } from "@/lib/automate-bots/store";
import { validateWebhookUrl } from "@/lib/teams-bot/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/automate-bots/action
 *  - { action: "test", id?, ...form }  : gửi thử bản ghi mới nhất theo form đang nhập (kể cả chưa lưu)
 *  - { action: "run-now", id }         : quét ngay 1 lượt
 *  - { action: "reset-cursor", id }    : bỏ qua dữ liệu đang chờ
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const id = parseBotId(body.id);

    if (body.action === "test") {
      const input = parseBotInput(body);
      const saved = id == null ? null : await getBot(id);
      const url = input.webhookUrl?.trim() || saved?.webhookUrl;
      if (!url) throw new Error("Chưa có URL webhook.");
      const urlError = validateWebhookUrl(url);
      if (urlError) throw new Error(urlError);

      const log = await sendTest(
        url,
        input.name?.trim() || "Bot chưa đặt tên",
        {
          dbKey: input.dbKey ?? "dnc",
          tableName: input.tableName ?? "",
          columns: input.columns ?? [],
          cursorColumn: input.cursorColumn ?? "",
        },
        saved?.id
      );
      if (!log.ok) throw new Error(`Gửi thử thất bại: ${log.error ?? "không rõ"}`);
      return NextResponse.json({ message: `Đã gửi thử (${log.ms} ms). Kiểm tra kênh Teams.` });
    }

    if (id == null) throw new Error("Thiếu id bot.");

    if (body.action === "run-now") {
      const result = await runBot(id);
      if (result.failed) throw new Error(result.message);
      return NextResponse.json({
        message: result.message ?? (result.sent ? `Đã gửi ${result.sent} dòng dữ liệu.` : "Không có dữ liệu mới."),
      });
    }

    if (body.action === "reset-cursor") {
      const cursor = await resetCursor(id);
      clearBotError(id);
      return NextResponse.json({ message: `Đã bỏ qua dữ liệu chờ. Mốc mới: ${cursor}.` });
    }

    throw new Error("action không hợp lệ.");
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
