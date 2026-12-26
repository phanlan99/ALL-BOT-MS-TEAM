import Link from "next/link";
import Sidebar from "@/components/sidebar/sidebar";
import BotScene from "@/components/trang-chu/bot-scene";
import styles from "@/components/trang-chu/trang-chu.module.css";

export default function HomePage() {
  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      <Sidebar />
      <main style={{ flex: 1, minWidth: 0, padding: 28 }}>
        <div className={styles.wrap}>
          <div className={styles.intro}>
            <div>
              <h1 className={styles.title}>Có tin mới, bot chạy đi báo ngay</h1>
              <p className={styles.sub}>Bot lấy dữ liệu từ máy rồi mang tin và báo cáo đến MS Teams.</p>
            </div>
            <div className={styles.actions}>
              <Link href="/automate-msteam" className={styles.primary}>
                Quản lý bot
              </Link>
              <Link href="/ket-noi" className={styles.secondary}>
                Xem kết nối
              </Link>
            </div>
          </div>
          <BotScene />
        </div>
      </main>
    </div>
  );
}
