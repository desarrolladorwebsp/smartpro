import { redirect } from "next/navigation";

export default async function ActivitiesPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) {
    for (const item of typeof value === "string" ? [value] : value ?? []) query.append(name, item);
  }
  redirect(query.size ? `/dashboard/calendario?${query}` : "/dashboard/calendario");
}
