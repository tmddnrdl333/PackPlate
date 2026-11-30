import type { ItemResult } from "./types";

export type MenuVisibility = "all" | "without-conflicts" | "confirmed";

export function visibleSizes<T extends { results?: readonly ItemResult[] }>(
  sizes: readonly T[],
  visibility: MenuVisibility,
): readonly T[] {
  if (visibility === "confirmed") {
    return sizes.filter((size) => size.results?.[0]?.verdict === "fits");
  }
  if (
    visibility === "without-conflicts" &&
    sizes.every((size) => size.results?.[0]?.verdict === "conflicts")
  ) {
    return [];
  }
  return sizes;
}
