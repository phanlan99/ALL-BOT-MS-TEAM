import Sidebar from "@/components/sidebar/sidebar";
import TeamsBotConfig from "@/components/cau-hinh/teams-bot-config";
import DeviceAliasConfig from "@/components/cau-hinh/device-alias-config";

export default function CauHinhPage() {
  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      <Sidebar />
      <main style={{ flex: 1, padding: 28 }}>
        <h1 style={{ marginTop: 0 }}>Cấu hình</h1>
        <TeamsBotConfig />
        <div style={{ maxWidth: 900, marginTop: 16 }}>
          <DeviceAliasConfig />
        </div>
      </main>
    </div>
  );
}
