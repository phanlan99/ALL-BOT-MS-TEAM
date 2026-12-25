/**
 * Chạy 1 lần khi server Next.js khởi động.
 * Khởi động bot gửi alarm qua MS Teams (chỉ ở runtime Node.js).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startTeamsBot } = await import("./lib/teams-bot/scheduler");
    startTeamsBot();
    // Các bot tạo ở trang /automate-msteam
    const { startAutomateBots } = await import("./lib/automate-bots/scheduler");
    startAutomateBots();
  }
}
