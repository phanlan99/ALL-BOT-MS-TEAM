import Sidebar from "@/components/sidebar/sidebar";
import AutomateBots from "@/components/automate-msteam/automate-bots";

export default function AutoMateMSTeamPage() {
  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      <Sidebar />
      <main style={{ flex: 1, minWidth: 0, padding: 28 }}>
        <h1 style={{ marginTop: 0 }}>AutoMate MSTeam</h1>
        <AutomateBots />
      </main>
    </div>
  );
}
