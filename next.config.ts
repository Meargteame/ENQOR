import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets two sessions build side by side without overwriting each other's output
  // (e.g. NEXT_DIST_DIR=.next-b npx next build && NEXT_DIST_DIR=.next-b npx next start -p 4001).
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
