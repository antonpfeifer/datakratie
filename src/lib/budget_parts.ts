/**
 * How the parts of an item look, so that the circle, the list and the history
 * chart show the same part in the same color.
 */

const PART_COLORS = [
  "#ef4444",
  "#f97316",
  "#f59e0b",
  "#84cc16",
  "#22c55e",
  "#14b8a6",
  "#06b6d4",
  "#3b82f6",
  "#6366f1",
  "#8b5cf6",
  "#d946ef",
  "#ec4899",
  "#f43f5e",
  "#a3e635",
  "#2dd4bf",
  "#38bdf8",
];

/** Color of a part, by its position among the parts from largest to smallest. */
export function getPartColor(index: number): string {
  return PART_COLORS[index % PART_COLORS.length]!;
}

/** The amount that is booked directly on an item and not on one of its parts. */
export const REMAINDER = {
  label: "Nicht weiter aufgeschlüsselt",
  color: "#94a3b8",
  getKey: (itemId: number) => `remainder-${itemId}`,
};

/** Address of a part's page, which shows its share of the root item. */
export function getPartHref(path: string, rootItemId: number): string {
  return `/item/${path}?rootId=${rootItemId}`;
}
