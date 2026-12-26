import { NextResponse } from "next/server";
import { parseBotId, parseBotInput } from "@/lib/automate-bots/parse";
import { REPORT_LIMITS } from "@/lib/automate-bots/report-types";
import { buildPreview, clearBotErrors, runBot, sendTest } from "@/lib/automate-bots/scheduler";
import { BOT_LIMITS, DEFAULT_CARD_STYLE } from "@/lib/automate-bots/shared";
import { getBot, resetCursors } from "@/lib/automate-bots/store";
import { validateWebhookUrl } from "@/lib/teams-bot/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/automate-bots/action
 *  - { action: "preview", ...form }     : trả về nội dung card để xem trước, không gửi lên Teams
 *  - { action: "test", id?, ...form }  : gửi thử bản ghi mới nhất của từng bảng và các báo cáo theo form đang nhập (kể cả chưa lưu)
 *  - { action: "run-now", id }         : quét ngay 1 lượt, kể cả bảng gửi theo chu kỳ chưa đến giờ
 *  - { action: "reset-cursor", id }    : bỏ qua dữ liệu đang chờ
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const id = parseBotId(body.id);

    if (body.action === "test" || body.action === "preview") {
      const input = parseBotInput(body);
      const sources = input.sources ?? [];
      const reports = input.reports ?? [];
      if (sources.length + reports.length === 0) throw new Error("Phải có ít nhất 1 bảng hoặc 1 báo cáo.");
      if (reports.length > REPORT_LIMITS.reports) throw new Error(`Tối đa ${REPORT_LIMITS.reports} báo cáo.`);
      if (sources.length > BOT_LIMITS.sources) throw new Error(`Tối đa ${BOT_LIMITS.sources} bảng.`);
      const sample = {
        design: { name: input.name?.trim() || "Tên bot", cardStyle: input.cardStyle ?? DEFAULT_CARD_STYLE },
        sources,
        mergeCards: input.mergeCards ?? true,
        reports,
      };
      if (body.action === "preview") return NextResponse.json(await buildPreview(sample));

      const saved = id == null ? null : await getBot(id);
      const url = input.webhookUrl?.trim() || saved?.webhookUrl;
      if (!url) throw new Error("Chưa có URL webhook.");
      const urlError = validateWebhookUrl(url);
      if (urlError) throw new Error(urlError);

      const { sent, errors } = await sendTest(url, sample, saved?.id);
      if (errors.length) throw new Error(`Đã gửi thử ${sent} card. Lỗi: ${errors.join(" | ")}`);
      return NextResponse.json({ message: `Đã gửi thử ${sent} card. Kiểm tra kênh Teams.` });
    }

    if (id == null) throw new Error("Thiếu id bot.");

    if (body.action === "run-now") {
      const result = await runBot(id, true);
      if (result.failed) throw new Error(result.message);
      return NextResponse.json({
        message: result.message ?? (result.sent ? `Đã gửi ${result.sent} dòng dữ liệu.` : "Không có dữ liệu mới."),
      });
    }

    if (body.action === "reset-cursor") {
      await resetCursors(id);
      clearBotErrors(id);
      return NextResponse.json({ message: "Đã bỏ qua dữ liệu chờ của tất cả các bảng." });
    }

    throw new Error("action không hợp lệ.");
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
