
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow development access through the local network IP
  allowedDevOrigins: ["192.168.1.87"],

  experimental: {
    agentFeedback: false,
  },

  cacheComponents: false,
  partialPrefetching: false,

  turbopack: {
    // Explicitly use the Sahand ERP project directory
    root: process.cwd(),

    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
