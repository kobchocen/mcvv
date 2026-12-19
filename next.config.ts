import createNextIntlPlugin from "next-intl/plugin";
import type { NextConfig } from "next";

import { securityHeaders } from "./src/lib/security/headers";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["onnxruntime-web"],
  // PDF doklad a tiskové sestavy čtou přibalené fonty z disku (src/lib/receipts/fonts.ts).
  outputFileTracingIncludes: {
    "/api/prihlasky/[rok]/[id]/doklad": ["./src/assets/fonts/*.ttf"],
    "/api/admin/startovka/pdf": ["./src/assets/fonts/*.ttf"],
    "/api/admin/tisk/cisla": ["./src/assets/fonts/*.ttf", "./src/assets/print/*"],
    "/api/admin/tisky": ["./src/assets/fonts/*.ttf", "./src/assets/print/*"],
    "/api/statistiky/[slug]/pdf": ["./src/assets/fonts/*.ttf"],
    "/[locale]/bezec/[id]/souboj/[id2]/opengraph-image": ["./src/assets/fonts/*.ttf"],
    "/[locale]/karta/[token]/obrazek": ["./src/assets/fonts/*.ttf", "./src/assets/wrapped/*"],
    "/api/admin/bezci/profilovky/davka": [
      "./src/assets/models/face_detection_yunet_2023mar.onnx",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs",
    ],
    "/api/admin/bezci/[id]/profilovka": [
      "./src/assets/models/face_detection_yunet_2023mar.onnx",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs",
    ],
  },
  poweredByHeader: false,
  experimental: {
    // forbidden() → HTTP 403 pro omezené role (Časomíra) mimo povolenou sekci administrace.
    authInterrupts: true,
    // Nahrání banneru newsletteru a loga partnera (max. 1 MB souboru + zbytek formuláře).
    serverActions: { bodySizeLimit: "2mb" },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders({ dev: process.env.NODE_ENV === "development" }),
      },
    ];
  },
  images: {
    // /api/fotka blobs are immutable per id; keep optimized variants for 30 days.
    minimumCacheTTL: 2592000,
    localPatterns: [
      {
        pathname: "/api/fotka",
      },
      {
        pathname: "/api/test/fotka",
      },
      {
        pathname: "/navod/**",
      },
      {
        pathname: "/images/**",
      },
      {
        pathname: "/illustrations/**",
      },
      {
        pathname: "/partners/**",
      },
    ],
  },
  /* config options here */
};

export default withNextIntl(nextConfig);
