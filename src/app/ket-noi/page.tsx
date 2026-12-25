import Sidebar from "@/components/sidebar/sidebar";
import DbConnectionTester from "@/components/ket-noi/db-connection-tester";

export default function KetNoiPage() {
  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      <Sidebar />
      <main style={{ flex: 1, padding: 28 }}>
        <h1 style={{ marginTop: 0 }}>Kết nối</h1>
        <div style={{ display: "grid", gap: 20 }}>
          <DbConnectionTester db="dnc" title="MySQL – DncControl" passwordEnv="DB_PASSWORD" />
          <DbConnectionTester db="laser" title="MySQL – NewLaserMarking" passwordEnv="LASER_DB_PASSWORD" />
          <DbConnectionTester db="press" title="MySQL – PressAMRFY26" passwordEnv="PRESS_DB_PASSWORD" />
        </div>
      </main>
    </div>
  );
}
