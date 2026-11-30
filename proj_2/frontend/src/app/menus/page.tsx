import { MenusBrowser } from "@/components/MenusBrowser";
import { PageShell } from "@/components/PageShell";

// Menus & Nutrition. `?location=<id>` opens that location's menu on arrival
// (the What's Open Now page links here). `&matches=confirmed` shows only the
// dishes that fit, and `&meal=<name>` opens that meal's tab (P3 M4).
export default async function MenusPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const raw = Array.isArray(params.location)
    ? params.location[0]
    : params.location;
  const initialLocationId = raw && /^\d+$/.test(raw) ? Number(raw) : null;
  const confirmedOnly = params.matches === "confirmed";
  const rawMeal = Array.isArray(params.meal) ? params.meal[0] : params.meal;
  const initialMeal = rawMeal && rawMeal.length <= 50 ? rawMeal : null;

  return (
    <PageShell
      title="Menus & Nutrition"
      lede="Menus, allergens, diets and nutrition for every dining location."
    >
      <MenusBrowser
        key={`${initialLocationId}-${confirmedOnly}-${initialMeal}`}
        initialLocationId={initialLocationId}
        initialVisibility={confirmedOnly ? "confirmed" : "all"}
        initialMeal={initialMeal}
      />
    </PageShell>
  );
}
