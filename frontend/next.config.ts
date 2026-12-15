import path from "node:path";
import type { NextConfig } from "next";

/**
 * Development preview mode bypasses authentication and must never reach a
 * production bundle. Two independent safeguards:
 *
 *  1. Building for production with the flag enabled is a hard failure, so the
 *     mistake is caught at build time rather than shipped.
 *  2. The module itself is aliased to an inert stub for every non-development
 *     build, so the bypass code is physically absent from the output rather
 *     than merely disabled by a runtime flag.
 */
const isDevelopment = process.env.NODE_ENV === "development";

if (!isDevelopment && process.env.NEXT_PUBLIC_DEV_PREVIEW === "true") {
  throw new Error(
    "NEXT_PUBLIC_DEV_PREVIEW=true is set for a non-development build.\n" +
      "Preview mode bypasses authentication and must never be enabled outside local development.\n" +
      "Remove NEXT_PUBLIC_DEV_PREVIEW from this environment before building.",
  );
}

/**
 * Modules replaced by inert stubs in every non-development build, expressed as
 * [import specifier, real path, stub path]. Applied to both bundlers so the
 * guarantee does not depend on which one produced the build.
 */
const DEV_ONLY_MODULES = [
  ["@/lib/config/dev-preview", "lib/config/dev-preview.ts", "lib/config/dev-preview.stub.ts"],
  [
    "@/components/layout/dev-preview-banner",
    "components/layout/dev-preview-banner.tsx",
    "components/layout/dev-preview-banner.stub.tsx",
  ],
  [
    "@/components/auth/dev-preview-entry",
    "components/auth/dev-preview-entry.tsx",
    "components/auth/dev-preview-entry.stub.tsx",
  ],
] as const;

const nextConfig: NextConfig = {
  // Emit a self-contained server bundle for the Docker runtime stage.
  output: "standalone",

  reactStrictMode: true,

  // Fail the production build on type or lint errors rather than shipping them.
  typescript: { ignoreBuildErrors: false },
  eslint: { ignoreDuringBuilds: false },

  /*
   * Stub aliasing is only ever needed for a production build, so both bundler
   * configs are omitted entirely in development. Defining just one of them
   * unconditionally makes Next warn that the other is unconfigured — and the
   * dev server legitimately wants the real modules anyway.
   */
  ...(isDevelopment
    ? {}
    : {
        turbopack: {
          resolveAlias: Object.fromEntries(
            DEV_ONLY_MODULES.map(([specifier, , stub]) => [specifier, `./${stub}`]),
          ),
        },
        webpack(config: { resolve: { alias?: Record<string, string> } }) {
          config.resolve.alias = {
            ...config.resolve.alias,
            ...Object.fromEntries(
              DEV_ONLY_MODULES.map(([, real, stub]) => [
                path.resolve(__dirname, real),
                path.resolve(__dirname, stub),
              ]),
            ),
          };
          return config;
        },
      }),

  /*
   * Hosted deployment: proxy the API through this origin so the refresh-token
   * cookie is first-party. RAP_BACKEND_ORIGIN is only set on the hosted build.
   */
  async rewrites() {
    const backend = process.env.RAP_BACKEND_ORIGIN;
    return backend ? [{ source: "/api/v1/:path*", destination: `${backend}/api/v1/:path*` }] : [];
  },

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
