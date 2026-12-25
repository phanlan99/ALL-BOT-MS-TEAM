import Sidebar from "@/components/sidebar/sidebar";
import DbConnectionTester from "@/components/ket-noi/db-connection-tester";

export default function KetNoiPage() {
  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      <Sidebar />
      {/* minWidth: 0 để bảng rộng cuộn bên trong, không đẩy tràn cả trang */}
      <main style={{ flex: 1, minWidth: 0, padding: "20px 24px" }}>
        <h1 style={{ margin: "0 0 16px", fontSize: 24 }}>Kết nối</h1>
        <DbConnectionTester />
      </main>
    </div>
  );
}
