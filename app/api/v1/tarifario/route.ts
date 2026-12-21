import { getScopedService } from "@/lib/api/v1/catalog";
import { createApiPreflight, createApiRoute } from "@/lib/api/v1/handler";
import { presentTarifario } from "@/lib/api/v1/presenters";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const METHODS = ["GET"] as const;

export const GET = createApiRoute({
  scope: "catalog:read",
  methods: METHODS,
  handler: async ({ auth }) => {
    await getScopedService(auth.client, "desarrollo-web");
    const data = presentTarifario();
    return { data, count: data.groups.reduce((total, group) => total + group.services.length, 0) };
  },
});

export const OPTIONS = createApiPreflight(METHODS);
