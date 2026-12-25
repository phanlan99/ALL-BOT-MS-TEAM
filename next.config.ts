import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // mysql2 chỉ chạy phía server, không bundle vào client
  serverExternalPackages: ["mysql2"],
};

export default nextConfig;
