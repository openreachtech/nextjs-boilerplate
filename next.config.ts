import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const DEFAULT_BACKEND_ORIGIN = "http://127.0.0.1:8000";

function resolveBackendOrigin(): string {
  const raw = process.env.BACKEND_ORIGIN ?? DEFAULT_BACKEND_ORIGIN;
  try {
    return new URL(raw).origin;
  } catch {
    throw new Error(`Invalid BACKEND_ORIGIN: "${raw}". Expected an absolute HTTP(S) origin.`);
  }
}

export default function nextConfig(phase: string): NextConfig {
  if (phase === PHASE_DEVELOPMENT_SERVER) {
    const origin = resolveBackendOrigin();
    return {
      agentRules: false,
      experimental: { agentUpgrade: false },
      async rewrites() {
        return [{ source: "/api/:path*", destination: `${origin}/api/:path*` }];
      },
    };
  }

  return {
    output: "export",
    images: { unoptimized: true },
  };
}
