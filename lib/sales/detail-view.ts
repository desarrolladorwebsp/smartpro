const saleDetailViews = ["resumen", "cobros", "entregas", "comentarios"] as const;

export type SaleDetailView = typeof saleDetailViews[number];

export function parseSaleDetailView(value: unknown): SaleDetailView | null {
  return saleDetailViews.find((view) => view === value) ?? null;
}
