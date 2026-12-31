import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: "/chat",
        destination: "/",
        permanent: false,
      },
      {
        source: "/assignments",
        destination: "/",
        permanent: false,
      },
      {
        source: "/radio",
        destination: "/",
        permanent: false,
      },
      {
        source: "/login",
        destination: "/",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
