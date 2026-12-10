import type { NextConfig } from "next";

const demoTunnelHost = process.env.SECURED_DEMO_TUNNEL_HOST?.trim();
const nextConfig: NextConfig = {
  allowedDevOrigins: demoTunnelHost ? [demoTunnelHost] : undefined,
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
