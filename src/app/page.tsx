import Sidebar from "@/components/sidebar/sidebar";

export default function HomePage() {
  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      <Sidebar />
      <main style={{ flex: 1, padding: 28 }}>
        <h1 style={{ marginTop: 0 }}>Trang chủ</h1>
        <p style={{ color: "#8b929c" }}>Nội dung trang chủ – tự custom tại đây.</p>
      </main>
    </div>
  );
}
