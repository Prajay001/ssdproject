import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// Allow browser connections only to this app and its own Supabase project.
function supabaseOrigins(): string {
  try {
    const origin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
    return `${origin} ${origin.replace(/^http/, "ws")}`;
  } catch {
    return "https://*.supabase.co wss://*.supabase.co";
  }
}

// Content Security Policy. Next.js inlines small bootstrap scripts, so
// 'unsafe-inline' is still needed for scripts until nonces are added.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "worker-src 'self' blob:", // canvas-confetti draws in a worker
  `connect-src 'self' ${supabaseOrigins()}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false, // don't advertise the framework
  // No remote image hosts: the app never loads outside images.
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // API responses must never be cached by browsers or CDNs.
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
    ];
  },
};

export default nextConfig;
