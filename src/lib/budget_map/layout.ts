import type { BudgetTreeNode } from "~/server/budget_tree";

export type Rect = { x: number; y: number; w: number; h: number };

type Color = { l: number; c: number; h: number };

/** An item or a title with its place on the map, in world units. */
export type Tile = Rect & {
  id: string;
  /** Path of the item's page, or null for titles. */
  path: string | null;
  label: string;
  description: string;
  value: number;
  /**
   * Sum of the negative amounts inside, mostly savings that are not yet
   * assigned to a title. They have no tile but make the other parts smaller.
   */
  deductions: number;
  /** 0 for the islands (whole budgets), 1 for their items and so on. */
  depth: number;
  parent: Tile | null;
  children: Tile[];
  color: Color;
  fill: string;
  /** Dark variant of the fill, for the header of an opened tile. */
  deepFill: string;
};

export type WorldLayout = Rect & { islands: Tile[] };

/** Length of the world's side that the islands share. */
const WORLD_SIZE = 1000;

/**
 * Colors only tell neighbors apart, like the countries of a political map. They
 * have no meaning, so a few are enough.
 */
const LAND_COLORS: Color[] = [
  { l: 0.84, c: 0.085, h: 150 },
  { l: 0.88, c: 0.1, h: 92 },
  { l: 0.8, c: 0.085, h: 45 },
  { l: 0.79, c: 0.075, h: 262 },
  { l: 0.81, c: 0.08, h: 350 },
  { l: 0.83, c: 0.07, h: 205 },
  { l: 0.78, c: 0.08, h: 305 },
];

/** Shades for the parts of one item, which all keep the item's hue. */
const SHADES = [0, 0.055, -0.045, 0.09];

const css = ({ l, c, h }: Color) => `oklch(${l} ${c} ${h})`;

/**
 * Places every item and title on the map. One euro covers the same area
 * everywhere, and the parts of an item fill the item exactly. The exception are
 * items with deductions, whose parts share the smaller area that is left.
 *
 * @param aspect Width by height the world should roughly have.
 */
export function createLayout(
  roots: BudgetTreeNode[],
  aspect: number,
): WorldLayout {
  const visible = roots.filter((root) => root.value > 0);
  const total = visible.reduce((sum, root) => sum + root.value, 0);
  const isWide = aspect >= 1;
  const width = isWide ? WORLD_SIZE * aspect : WORLD_SIZE;
  const height = isWide ? WORLD_SIZE : WORLD_SIZE / aspect;
  // Stacked islands need room for the name of the lower one.
  const gap = isWide ? 0.02 * width : 0.085 * height;

  // The islands share one side, so that the other one shows their proportion.
  let offset = 0;
  const islands = visible.map((root) => {
    const length = (root.value / total) * (isWide ? width : height);
    const rect = isWide
      ? { x: offset, y: 0, w: length, h: height }
      : { x: 0, y: offset, w: width, h: length };
    offset += length + gap;

    const island = createTile(root, rect, null);
    addChildren(island, root);
    return island;
  });

  const length = Math.max(0, offset - gap);
  return {
    islands,
    x: 0,
    y: 0,
    w: isWide ? length : width,
    h: isWide ? height : length,
  };
}

function createTile(
  node: BudgetTreeNode,
  rect: Rect,
  parent: Tile | null,
): Tile {
  return {
    ...rect,
    id: node.id,
    path: node.path ?? null,
    label: node.label,
    description: node.description ?? "",
    value: node.value,
    deductions: 0,
    depth: parent ? parent.depth + 1 : 0,
    parent,
    children: [],
    color: { l: 1, c: 0, h: 0 },
    fill: "#fff",
    deepFill: "#334155",
  };
}

function addChildren(tile: Tile, node: BudgetTreeNode) {
  // An area cannot show an amount of zero or less.
  const children = node.children ?? [];
  tile.deductions = children.reduce(
    (sum, child) => sum + Math.min(0, child.value),
    0,
  );
  const parts = children
    .filter((child) => child.value > 0)
    .sort((a, b) => b.value - a.value);
  const rects = squarify(
    parts.map((part) => part.value),
    tile,
  );

  tile.children = parts.map((part, index) =>
    createTile(part, rects[index]!, tile),
  );
  colorTiles(tile.children, tile);
  tile.children.forEach((child, index) => addChildren(child, parts[index]!));
}

/**
 * Splits a rectangle into parts with areas in proportion to the values, which
 * have to be sorted from large to small, and keeps the parts close to squares.
 * (Bruls, Huizing, van Wijk: Squarified Treemaps, 2000)
 */
export function squarify(values: number[], rect: Rect): Rect[] {
  const total = values.reduce((sum, value) => sum + value, 0);
  const scale = (rect.w * rect.h) / total;
  const result: Rect[] = [];
  let { x, y, w, h } = rect;
  let start = 0;

  while (start < values.length) {
    const side = Math.min(w, h);
    let end = start;
    let area = 0;
    let worst = Infinity;

    // Add parts to the row for as long as that makes them more square.
    while (end < values.length) {
      const nextArea = area + values[end]! * scale;
      const thickness = nextArea / side;
      const largest = (values[start]! * scale) / thickness;
      const smallest = (values[end]! * scale) / thickness;
      const nextWorst = Math.max(largest / thickness, thickness / smallest);
      if (nextWorst > worst) break;
      worst = nextWorst;
      area = nextArea;
      end++;
    }

    const thickness = area / side;
    let position = 0;
    for (let index = start; index < end; index++) {
      const length = (values[index]! * scale) / thickness;
      result.push(
        w >= h
          ? { x, y: y + position, w: thickness, h: length }
          : { x: x + position, y, w: length, h: thickness },
      );
      position += length;
    }

    if (w >= h) {
      x += thickness;
      w -= thickness;
    } else {
      y += thickness;
      h -= thickness;
    }
    start = end;
  }

  return result;
}

/** Gives touching tiles different colors. */
function colorTiles(tiles: Tile[], parent: Tile) {
  const options =
    parent.depth === 0
      ? LAND_COLORS
      : SHADES.map((shade) => ({
          ...parent.color,
          // Stay light enough for dark text.
          l: Math.min(0.94, Math.max(0.74, parent.color.l + shade)),
        }));
  const used = options.map(() => 0);
  const chosen: number[] = [];

  for (const tile of tiles) {
    const clashes = options.map(() => 0);
    chosen.forEach((option, index) => {
      if (areTouching(tile, tiles[index]!)) clashes[option]!++;
    });

    let best = 0;
    for (let option = 1; option < options.length; option++) {
      const difference =
        clashes[option]! - clashes[best]! || used[option]! - used[best]!;
      if (difference < 0) best = option;
    }

    used[best]!++;
    chosen.push(best);
    tile.color = options[best]!;
    tile.fill = css(tile.color);
    tile.deepFill = css({ l: 0.36, c: 0.06, h: tile.color.h });
  }
}

function areTouching(a: Rect, b: Rect): boolean {
  const tolerance = 1e-6 * WORLD_SIZE;
  return (
    a.x <= b.x + b.w + tolerance &&
    b.x <= a.x + a.w + tolerance &&
    a.y <= b.y + b.h + tolerance &&
    b.y <= a.y + a.h + tolerance
  );
}

/** The tile itself after everything that contains it, from the island down. */
export function getAncestry(tile: Tile | null): Tile[] {
  return tile ? [...getAncestry(tile.parent), tile] : [];
}

export function findTile(tiles: Tile[], id: string): Tile | null {
  for (const tile of tiles) {
    const match = tile.id === id ? tile : findTile(tile.children, id);
    if (match) return match;
  }
  return null;
}

/**
 * The tile with this id, or the closest one around it: not every title and item
 * has an amount in every year.
 */
export function findClosestTile(tiles: Tile[], id: string): Tile | null {
  const tile = findTile(tiles, id);
  if (tile) return tile;
  // Ids look like 00.14.05/140555408, with the title at the end.
  const end = Math.max(id.lastIndexOf("/"), id.lastIndexOf("."));
  return end > 0 ? findClosestTile(tiles, id.slice(0, end)) : null;
}

export function getLeaves(tiles: Tile[]): Tile[] {
  return tiles.flatMap((tile) =>
    tile.children.length > 0 ? getLeaves(tile.children) : [tile],
  );
}
