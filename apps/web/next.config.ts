import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${process.env.SAEWS_API_ORIGIN ?? "http://127.0.0.1:8000"}/api/v1/:path*` }];
  },
};

export default config;
