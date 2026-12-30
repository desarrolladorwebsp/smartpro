import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["localhost", "127.0.0.1", "169.254.15.227"],
  // Keep the MariaDB driver un-bundled; Turbopack bundling breaks its connection pooling.
  serverExternalPackages: ["mariadb", "@prisma/adapter-mariadb", "mercadopago", "pdfkit", "transbank-sdk"],
  outputFileTracingIncludes: {
    "/dashboard/apis/analitica/kit": ["./docs/api/analytics-kit/*.mjs"],
    "/api/autorizaciones/firma": [
      "./lib/authorizations/fonts/*.ttf",
      "./public/images/logo/*.{png,jpg,jpeg}",
      "./public/images/email/logo-smartstudio.png",
    ],
  },
  async redirects() {
    return [
      {
        source: "/dashboard/compras",
        destination: "/dashboard/ventas",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
