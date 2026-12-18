import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@terra/ui", "@terra/types"],
  async rewrites() {
    const apiTarget = process.env.TERRA_API_URL || "http://127.0.0.1:8000";
    return [
      {
        source: "/api/v1/:path*",
        destination: `${apiTarget}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
