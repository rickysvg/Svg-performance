import type { NextConfig } from "next";
import { ensureDatabaseUrl } from "./src/lib/db-provider";
import { PUBLIC_WAITLIST_REDIRECT } from "./src/lib/public-waitlist";

ensureDatabaseUrl();

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "i.ytimg.com", pathname: "/vi/**" },
      { protocol: "https", hostname: "img.youtube.com", pathname: "/vi/**" },
    ],
  },
  serverExternalPackages: ["@prisma/client", "nodemailer", "web-push"],
  async redirects() {
    return [
      { source: "/history", destination: "/training/history", permanent: false },
      { source: "/train", destination: "/training", permanent: false },
      { source: "/coach/chat", destination: "/coach", permanent: false },
      { source: "/coach/chat/:path*", destination: "/coach", permanent: false },
      PUBLIC_WAITLIST_REDIRECT,
    ];
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "32mb",
    },
  },
};

export default nextConfig;
