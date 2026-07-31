import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets the Kali VM (reaching this host at 192.168.254.1 over the VMware
  // host-only adapter) load the dev server without Next's cross-origin guard
  // rejecting the request.
  allowedDevOrigins: ["192.168.254.1"],
  // Content-Security-Policy is set per-request (with a nonce) in src/proxy.ts.
  // These are the static headers that don't need a nonce.
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
