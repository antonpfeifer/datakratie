import { getLeaves, type Rect, type Tile, type WorldLayout } from "./layout";

/** Screen position = world position * k + (x, y). */
export type View = { k: number; x: number; y: number };

/** Size of the map on the screen and the part not covered by controls. */
export type Viewport = { width: number; height: number; safe: Rect };

export type Point = { x: number; y: number };

/**
 * A tile starts to show its parts when it covers this share of the screen, and
 * shows nothing but them from the second value on. See getCoverage.
 */
const OPENING_START = 0.52;
const OPENING_END = 0.62;

/** Share of the screen that a tile gets when the map flies to it. */
const OPENED_SHARE = 0.94;
/** Tiles without parts stay smaller, so that their surroundings are visible. */
const LEAF_SHARE = 0.66;
/** Narrow tiles get at least this many pixels, so that their names fit. */
const LEAF_MIN_SIDE = 180;
/** Limits the above, as some tiles are little more than a line. */
const LEAF_MAX_ENLARGEMENT = 12;

export function toScreen(rect: Rect, view: View): Rect {
  return {
    x: rect.x * view.k + view.x,
    y: rect.y * view.k + view.y,
    w: rect.w * view.k,
    h: rect.h * view.k,
  };
}

export function toWorld(point: Point, view: View): Point {
  return { x: (point.x - view.x) / view.k, y: (point.y - view.y) / view.k };
}

export function zoomAround(view: View, k: number, anchor: Point): View {
  const world = toWorld(anchor, view);
  return { k, x: anchor.x - world.x * k, y: anchor.y - world.y * k };
}

export function getCenter({ safe }: Viewport): Point {
  return { x: safe.x + safe.w / 2, y: safe.y + safe.h / 2 };
}

/** The view that centers a rectangle and fits it into a share of the screen. */
export function fitRect(rect: Rect, viewport: Viewport, share = 1): View {
  const { safe } = viewport;
  const k = Math.min((safe.w * share) / rect.w, (safe.h * share) / rect.h);
  const center = getCenter(viewport);
  return {
    k,
    x: center.x - (rect.x + rect.w / 2) * k,
    y: center.y - (rect.y + rect.h / 2) * k,
  };
}

/** How much of the screen a tile of this size takes up, from 0 to 1 or more. */
function getCoverage(rect: Rect, k: number, { safe }: Viewport): number {
  const width = (rect.w * k) / safe.w;
  const height = (rect.h * k) / safe.h;
  // Long and narrow tiles count by their length, as they never fill the screen.
  return Math.max(Math.sqrt(width * height), 0.8 * Math.max(width, height));
}

/** From 0 (closed, shows its own name) to 1 (open, shows its parts). */
export function getOpenness(tile: Tile, k: number, viewport: Viewport): number {
  if (tile.children.length === 0) return 0;
  if (tile.depth === 0) return 1;
  const progress =
    (getCoverage(tile, k, viewport) - OPENING_START) /
    (OPENING_END - OPENING_START);
  const t = Math.min(1, Math.max(0, progress));
  return t * t * (3 - 2 * t);
}

/** The view for a closer look at a tile. */
export function getTileView(tile: Tile, viewport: Viewport): View {
  const view = fitRect(
    tile,
    viewport,
    tile.children.length > 0 ? OPENED_SHARE : LEAF_SHARE,
  );
  const { parent } = tile;
  if (tile.children.length === 0) {
    const side = Math.min(LEAF_MIN_SIDE, viewport.safe.w * LEAF_SHARE);
    const k = Math.min(
      view.k * LEAF_MAX_ENLARGEMENT,
      Math.max(view.k, side / Math.min(tile.w, tile.h)),
    );
    // At this size, the item around it is always open.
    if (k > view.k) return zoomAround(view, k, getCenter(viewport));
  }
  if (!parent || getOpenness(parent, view.k, viewport) === 1) return view;

  // A large part of an item can be reached before the item has opened.
  const k =
    view.k * (OPENING_END / getCoverage(parent, view.k, viewport)) * 1.001;
  return zoomAround(view, k, getCenter(viewport));
}

/** The smallest visible tile at a point of the screen. */
export function getTileAt(
  layout: WorldLayout,
  point: Point,
  view: View,
  viewport: Viewport,
): Tile | null {
  const { x, y } = toWorld(point, view);
  const find = (tiles: Tile[]) =>
    tiles.find(
      (tile) =>
        x >= tile.x &&
        x < tile.x + tile.w &&
        y >= tile.y &&
        y < tile.y + tile.h,
    ) ?? null;

  let tile = find(layout.islands);
  while (tile && getOpenness(tile, view.k, viewport) >= 0.5) {
    const part = find(tile.children);
    if (!part) break;
    tile = part;
  }
  return tile;
}

/** The tile the user is looking at, or null for the whole map. */
export function getFocus(
  layout: WorldLayout,
  view: View,
  viewport: Viewport,
): Tile | null {
  const home = fitRect(layout, viewport);
  if (view.k <= home.k * 1.1) return null;

  const tile = getTileAt(layout, getCenter(viewport), view, viewport);
  const isLarge = tile && getCoverage(tile, view.k, viewport) >= OPENING_START;
  return tile && !isLarge && tile.parent ? tile.parent : tile;
}

export function getZoomRange(
  layout: WorldLayout,
  viewport: Viewport,
): [number, number] {
  const views = getLeaves(layout.islands).map((tile) =>
    getTileView(tile, viewport),
  );
  const home = fitRect(layout, viewport);
  return [home.k * 0.7, Math.max(home.k, ...views.map((view) => view.k)) * 1.3];
}

/** Keeps the map from being dragged out of sight. */
export function constrain(
  view: View,
  layout: WorldLayout,
  viewport: Viewport,
  [min, max]: [number, number],
): View {
  const center = getCenter(viewport);
  const k = Math.min(max, Math.max(min, view.k));
  const { x, y } = k === view.k ? view : zoomAround(view, k, center);
  return {
    k,
    x: Math.min(center.x, Math.max(center.x - layout.w * k, x)),
    y: Math.min(center.y, Math.max(center.y - layout.h * k, y)),
  };
}

/**
 * A flight between two views that zooms out on long ways. Returns the view at a
 * progress from 0 to 1 and the length of the flight.
 * (van Wijk, Nuij: Smooth and efficient zooming and panning, 2003)
 */
export function createFlight(
  from: View,
  to: View,
  viewport: Viewport,
): { length: number; at: (progress: number) => View } {
  const rho = 1.2;
  const center = getCenter(viewport);
  const start = toWorld(center, from);
  const end = toWorld(center, to);
  const w0 = viewport.safe.w / from.k;
  const w1 = viewport.safe.w / to.k;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const distance = Math.hypot(dx, dy);

  const toView = (x: number, y: number, w: number): View => {
    const k = viewport.safe.w / w;
    return { k, x: center.x - x * k, y: center.y - y * k };
  };

  if (distance < 1e-6 * w0) {
    return {
      length: Math.abs(Math.log(w1 / w0)) / rho,
      at: (t) => toView(end.x, end.y, w0 * (w1 / w0) ** t),
    };
  }

  const getR = (w: number, sign: number) => {
    const b =
      (w1 * w1 - w0 * w0 + sign * rho ** 4 * distance * distance) /
      (2 * w * rho * rho * distance);
    return Math.log(Math.sqrt(b * b + 1) - b);
  };
  const r0 = getR(w0, 1);
  const length = (getR(w1, -1) - r0) / rho;

  return {
    length,
    at: (t) => {
      if (t >= 1) return to;
      const s = rho * t * length + r0;
      const moved =
        (w0 / (rho * rho * distance)) *
        (Math.cosh(r0) * Math.tanh(s) - Math.sinh(r0));
      return toView(
        start.x + moved * dx,
        start.y + moved * dy,
        (w0 * Math.cosh(r0)) / Math.cosh(s),
      );
    },
  };
}
