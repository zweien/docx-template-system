import type { NextConfig } from "next";
import pkg from "./package.json";
import os from "os";

function getLocalIPs(): string[] {
  const interfaces = os.networkInterfaces();
  const ips: string[] = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === "IPv4" && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: [
    "node-cron",
  ],
  images: {
    unoptimized: true,
  },
  env: {
    NEXT_PUBLIC_APP_VERSION: pkg.version,
  },
  outputFileTracingIncludes: {
    // 关于页运行时读取 CHANGELOG.md，需将其打入 standalone 产物
    "/about": ["./CHANGELOG.md"],
  },
  allowedDevOrigins: getLocalIPs(),
};

export default nextConfig;
