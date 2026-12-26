import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BOT AUTOMATE",
  description: "Bot Automate Dashboard",
};

// Layout gốc để trống – Sidebar được gắn riêng ở từng page để tự custom
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
