import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // Keep AGENTS.md as written: without this, next dev adds its own block to it.
  agentRules: false,
  // The sample sessions and the clinic file are read at runtime.
  outputFileTracingIncludes: { "/**/*": ["./test-data/**/*", "./config/**/*"] },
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
