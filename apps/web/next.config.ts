import type { NextConfig } from "next";

/**
 * Scripts and styles need 'unsafe-inline' for Next's inline bootstrap and the
 * theme script; everything else is closed. Images come only from X (avatars),
 * CoinGecko and GeckoTerminal (coin logos) and wallet-supplied data URLs.
 */
const IS_DEV = process.env.NODE_ENV !== "production";

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // Next's development server needs eval for fast refresh and a websocket for reloads.
  `script-src 'self' 'unsafe-inline'${IS_DEV ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://pbs.twimg.com https://abs.twimg.com https://coin-images.coingecko.com https://assets.coingecko.com https://assets.geckoterminal.com",
  "font-src 'self'",
  `connect-src 'self'${IS_DEV ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ");

const config: NextConfig = {
  // Workspace packages ship TypeScript source.
  transpilePackages: ["@tr/core", "@tr/db"],
  // PGlite loads a WASM file from disk; keep it out of the server bundle.
  serverExternalPackages: ["@electric-sql/pglite"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default config;
