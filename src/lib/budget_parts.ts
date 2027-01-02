/**
 * How the parts of an item look, so that the circle, the list and the history
 * chart show the same part in the same color.
 */

const PART_COLORS = [
  "#cf4f5d",
  "#e07f4a",
  "#e5ad47",
  "#a5b552",
  "#5fa873",
  "#3f9f95",
  "#45a0c0",
  "#4f82c2",
  "#6570bd",
  "#8669b8",
  "#aa66b0",
  "#c8648f",
  "#a97c6d",
  "#c29163",
  "#7f936c",
  "#6d8ea8",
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

/** Address of an item's page. */
export function getItemHref(path: string): string {
  return `/item/${path}`;
}
