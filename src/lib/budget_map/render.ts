import CurrencyUtils from "~/lib/currency_utils";

import type { Rect, Tile, WorldLayout } from "./layout";
import { getOpenness, toScreen, type View, type Viewport } from "./view";

const INK = "#0f172a";
const MUTED_INK = "rgb(15 23 42 / 0.72)";
const COAST = "#ffffff";
const SHALLOW_WATER = "rgb(255 255 255 / 0.45)";

/** Smaller tiles have no room for a name. */
const MIN_LABELED_SIDE = 24;
const MIN_FONT_SIZE = 11;
const MAX_FONT_SIZE = 30;
const LINE_HEIGHT = 1.2;
const LABEL_WEIGHT = 600;
const HEADER_HEIGHT = 24;

/** Opacity of the lines that hint at the parts of a closed tile. */
const HINT_OPACITY = 0.35;

/** Labels of tiles that reach beyond the screen stay below the location bar. */
const LABEL_TOP = 64;

type TextBlock = { size: number; lines: string[]; width: number };

/** Draws the map. Keeps text measurements between frames. */
export class MapRenderer {
  private widths = new Map<string, number>();

  constructor(
    private context: CanvasRenderingContext2D,
    private fontFamily: string,
  ) {}

  /** Call when the fonts have loaded, as all measurements change. */
  reset() {
    this.widths.clear();
  }

  draw(
    layout: WorldLayout,
    view: View,
    viewport: Viewport,
    pixelRatio: number,
    hovered: Tile | null,
  ) {
    const { context } = this;
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.clearRect(0, 0, viewport.width, viewport.height);
    context.textBaseline = "alphabetic";

    for (const island of layout.islands) {
      const rect = toScreen(island, view);
      this.fillRect(grow(rect, 8), SHALLOW_WATER, viewport);
      this.fillRect(grow(rect, 2), COAST, viewport);
      this.drawIslandName(island, rect);
      this.drawContent(island, view, viewport, 1, 1, []);
    }

    context.globalAlpha = 1;
    if (hovered) this.drawOutline(toScreen(hovered, view), viewport);
  }

  /**
   * Draws everything on top of a tile's own color.
   *
   * @param opacity How visible the tile is while its parent opens.
   * @param textOpacity The same for its text, which appears later.
   * @param headers Areas covered by headers, which labels have to avoid.
   */
  private drawContent(
    tile: Tile,
    view: View,
    viewport: Viewport,
    opacity: number,
    textOpacity: number,
    headers: Rect[],
  ) {
    const { context } = this;
    const rect = toScreen(tile, view);
    const openness = getOpenness(tile, view.k, viewport);
    const parts = tile.children.filter((part) =>
      isVisible(toScreen(part, view), viewport),
    );

    if (openness > 0) {
      context.globalAlpha = opacity * openness;
      for (const part of parts) {
        this.fillRect(toScreen(part, view), part.fill, viewport);
      }
    }

    // The borders are faint at first and show that there is more inside.
    context.globalAlpha =
      opacity * (HINT_OPACITY + (1 - HINT_OPACITY) * openness);
    this.drawBorders(
      parts.map((part) => toScreen(part, view)),
      tile.depth === 0 ? 2.5 : 1 + openness * 0.5,
      viewport,
    );

    // The name leaves before the names of the parts arrive.
    if (openness < 0.5) {
      context.globalAlpha = textOpacity * (1 - openness * 2);
      this.drawLabel(tile, rect, viewport, headers);
    }
    if (openness === 0) return;

    const partTextOpacity = textOpacity * Math.max(0, openness * 2 - 1);
    const header =
      tile.depth > 0 ? this.placeHeader(tile, rect, viewport, headers) : null;
    for (const part of parts) {
      const { w, h } = toScreen(part, view);
      if (Math.min(w, h) < MIN_LABELED_SIDE) continue;
      this.drawContent(
        part,
        view,
        viewport,
        opacity * openness,
        partTextOpacity,
        header ? [...headers, header.rect] : headers,
      );
    }
    if (header) {
      context.globalAlpha = partTextOpacity;
      this.drawHeader(tile, header);
    }
  }

  /** Draws all borders at once, so that shared ones do not add up. */
  private drawBorders(rects: Rect[], width: number, viewport: Viewport) {
    const { context } = this;
    const isSmall = (rect: Rect) => Math.min(rect.w, rect.h) < 8;
    context.strokeStyle = COAST;
    for (const small of [true, false]) {
      context.beginPath();
      for (const rect of rects) {
        // Borders would hide the tiniest tiles.
        if (isSmall(rect) !== small || Math.min(rect.w, rect.h) < 2) continue;
        const { x, y, w, h } = clip(rect, viewport);
        context.rect(x, y, w, h);
      }
      context.lineWidth = small ? 0.5 : width;
      context.stroke();
    }
  }

  private drawIslandName(island: Tile, rect: Rect) {
    const { context } = this;
    const amount = CurrencyUtils.formatBudgetValue(island.value);
    const size = clamp(rect.w * 0.045, 15, 24);
    const nameWidth = this.measure(island.label, 700) * size;
    const amountWidth = this.measure(amount, 400) * size;
    const fitsOneLine = nameWidth + amountWidth + size * 0.6 <= rect.w;
    const baseline = rect.y - 16;

    context.globalAlpha = 1;
    context.fillStyle = INK;
    this.setFont(700, size);
    context.fillText(
      island.label,
      rect.x,
      fitsOneLine ? baseline : baseline - size * LINE_HEIGHT,
    );
    this.setFont(400, size);
    context.fillText(
      amount,
      fitsOneLine ? rect.x + nameWidth + size * 0.6 : rect.x,
      baseline,
    );
  }

  /** Name and amount, if there is room for them. */
  private drawLabel(
    tile: Tile,
    rect: Rect,
    viewport: Viewport,
    headers: Rect[],
  ) {
    const { context } = this;
    const shortSide = Math.min(rect.w, rect.h);
    const padding = clamp(shortSide * 0.06, 5, 16);
    // Never wider than the screen, so that the whole text can be seen.
    const width = Math.min(rect.w, viewport.safe.w) - 2 * padding;
    const height = Math.min(rect.h, viewport.safe.h) - 2 * padding;
    const amount = CurrencyUtils.formatBudgetValue(tile.value);
    const text = this.fitText(tile.label, amount, width, height, rect);
    if (!text) return;

    const line = text.size * LINE_HEIGHT;
    const labelHeight = (text.lines.length + 1) * line;
    const description = this.fitDescription(
      tile,
      text.size,
      width,
      height - labelHeight - line * 0.5,
    );
    const block = {
      w: Math.max(text.width, description?.width ?? 0),
      h:
        labelHeight +
        (description
          ? line * 0.5 + description.lines.length * description.size * 1.4
          : 0),
    };
    const position = this.placeInTile(block, rect, padding, viewport, headers);
    if (!position) return;

    if (tile.children.length > 0) {
      // Keeps the borders of the parts out of the text.
      const opacity = context.globalAlpha;
      context.globalAlpha = opacity * 0.85;
      this.fillRect(grow({ ...position, ...block }, 4), tile.fill, viewport);
      context.globalAlpha = opacity;
    }

    const { x } = position;
    let y = position.y + text.size * 0.95;
    context.fillStyle = INK;
    this.setFont(LABEL_WEIGHT, text.size);
    for (const words of text.lines) {
      context.fillText(words, x, y);
      y += line;
    }
    this.setFont(400, text.size);
    context.fillText(amount, x, y);

    if (description) {
      y += line * 0.5 + description.size * 1.4;
      context.fillStyle = MUTED_INK;
      this.setFont(400, description.size);
      for (const words of description.lines) {
        context.fillText(words, x, y);
        y += description.size * 1.4;
      }
    }
  }

  /** The largest size at which the name and the amount fit, or null. */
  private fitText(
    label: string,
    amount: string,
    width: number,
    height: number,
    rect: Rect,
  ): TextBlock | null {
    const start = clamp(
      Math.sqrt(rect.w * rect.h) * 0.085,
      MIN_FONT_SIZE,
      MAX_FONT_SIZE,
    );
    for (let size = start; ; size = Math.max(MIN_FONT_SIZE, size - 1)) {
      const amountWidth = this.measure(amount, 400) * size;
      if (amountWidth <= width) {
        const wrapped = this.wrap(label, LABEL_WEIGHT, size, width);
        if (
          wrapped &&
          (wrapped.lines.length + 1) * size * LINE_HEIGHT <= height
        ) {
          return {
            size,
            lines: wrapped.lines,
            width: Math.max(wrapped.width, amountWidth),
          };
        }
      }
      if (size === MIN_FONT_SIZE) {
        return amountWidth <= width
          ? this.cutText(label, size, width, height, amountWidth)
          : null;
      }
    }
  }

  /** The start of a name that is too long, if that is more than one line. */
  private cutText(
    label: string,
    size: number,
    width: number,
    height: number,
    amountWidth: number,
  ): TextBlock | null {
    const count = Math.floor(height / (size * LINE_HEIGHT)) - 1;
    const wrapped = this.wrap(label, LABEL_WEIGHT, size, width);
    if (!wrapped || count < 2) return null;
    const lines = wrapped.lines.slice(0, count);
    const last = this.shorten(`${lines.pop()} …`, LABEL_WEIGHT, size, width);
    if (last) lines.push(last);
    return { size, lines, width: Math.max(wrapped.width, amountWidth) };
  }

  /** What an item contains. */
  private fitDescription(
    tile: Tile,
    labelSize: number,
    width: number,
    height: number,
  ): TextBlock | null {
    const isRepetition = tile.description === tile.label;
    if (!tile.description || isRepetition) return null;
    const size = Math.min(16, labelSize * 0.62);
    if (size < 12) return null;
    const wrapped = this.wrap(
      tile.description,
      400,
      size,
      Math.min(width, size * 32),
    );
    return wrapped && wrapped.lines.length * size * 1.4 <= height
      ? { size, ...wrapped }
      : null;
  }

  private placeHeader(
    tile: Tile,
    rect: Rect,
    viewport: Viewport,
    headers: Rect[],
  ): { rect: Rect; label: string; amount: string } | null {
    // The location bar names tiles that reach beyond the screen on all sides.
    const { safe } = viewport;
    const coversScreen =
      rect.x <= safe.x &&
      rect.y <= safe.y &&
      rect.x + rect.w >= safe.x + safe.w &&
      rect.y + rect.h >= safe.y + safe.h;
    if (coversScreen) return null;

    const size = 13;
    const visibleWidth =
      Math.min(rect.x + rect.w, safe.x + safe.w) - Math.max(rect.x, safe.x);
    const labelWidth = this.measure(tile.label, LABEL_WEIGHT) * size;
    let amount = formatAmount(tile);
    if (labelWidth + this.measure(amount, 400) * size + 40 > visibleWidth) {
      amount = CurrencyUtils.formatBudgetValue(tile.value);
    }
    const amountWidth = this.measure(amount, 400) * size;
    const available = visibleWidth - 40 - amountWidth;
    const label = this.shorten(tile.label, LABEL_WEIGHT, size, available);
    if (!label) return null;

    const block = {
      w: this.measure(label, LABEL_WEIGHT) * size + amountWidth + 28,
      h: HEADER_HEIGHT,
    };
    const position = this.placeInTile(block, rect, 6, viewport, headers);
    return position ? { rect: { ...position, ...block }, label, amount } : null;
  }

  private drawHeader(
    tile: Tile,
    { rect, label, amount }: { rect: Rect; label: string; amount: string },
  ) {
    const { context } = this;
    context.fillStyle = tile.deepFill;
    context.fillRect(rect.x, rect.y, rect.w, rect.h);
    context.fillStyle = "#ffffff";
    this.setFont(LABEL_WEIGHT, 13);
    context.fillText(label, rect.x + 10, rect.y + 16.5);
    const width = this.measure(label, LABEL_WEIGHT) * 13;
    this.setFont(400, 13);
    context.fillText(amount, rect.x + width + 18, rect.y + 16.5);
  }

  /**
   * The top left corner for a block in a tile. It stays on the screen while
   * the tile is partly outside, and below the headers.
   */
  private placeInTile(
    block: { w: number; h: number },
    tile: Rect,
    padding: number,
    { safe }: Viewport,
    headers: Rect[],
  ): { x: number; y: number } | null {
    const maxX = tile.x + tile.w - padding - block.w;
    const maxY = tile.y + tile.h - padding - block.h;
    const x = Math.min(maxX, Math.max(tile.x + padding, safe.x));
    let y = Math.min(maxY, Math.max(tile.y + padding, LABEL_TOP));

    for (const header of headers) {
      const isCovered =
        x < header.x + header.w &&
        header.x < x + block.w &&
        y < header.y + header.h + 4 &&
        header.y < y + block.h;
      if (isCovered) y = header.y + header.h + 4;
    }
    return y <= maxY + 0.5 ? { x, y } : null;
  }

  private drawOutline(rect: Rect, viewport: Viewport) {
    const { context } = this;
    const { x, y, w, h } = clip(shrink(rect, 1), viewport);
    context.strokeStyle = INK;
    context.lineWidth = 2;
    context.strokeRect(x, y, w, h);
  }

  private fillRect(rect: Rect, color: string, viewport: Viewport) {
    const { x, y, w, h } = clip(rect, viewport);
    this.context.fillStyle = color;
    this.context.fillRect(x, y, w, h);
  }

  /** Breaks a text into lines, or returns null if a word is too long. */
  private wrap(text: string, weight: number, size: number, maxWidth: number) {
    const space = this.measure(" ", weight) * size;
    const lines: string[] = [];
    let line = "";
    let lineWidth = 0;
    let width = 0;

    for (const word of text.split(/\s+/)) {
      const wordWidth = this.measure(word, weight) * size;
      if (wordWidth > maxWidth) return null;
      if (line && lineWidth + space + wordWidth <= maxWidth) {
        line += ` ${word}`;
        lineWidth += space + wordWidth;
      } else {
        if (line) lines.push(line);
        line = word;
        lineWidth = wordWidth;
      }
      width = Math.max(width, lineWidth);
    }
    lines.push(line);
    return { lines, width };
  }

  private shorten(text: string, weight: number, size: number, max: number) {
    if (this.measure(text, weight) * size <= max) return text;
    for (let length = text.length - 1; length > 3; length--) {
      const shortened = `${text.slice(0, length).trimEnd()}…`;
      if (this.measure(shortened, weight) * size <= max) return shortened;
    }
    return null;
  }

  /** Width of a text at a font size of one pixel. */
  private measure(text: string, weight: number): number {
    const key = `${weight}${text}`;
    let width = this.widths.get(key);
    if (width === undefined) {
      this.setFont(weight, 100);
      width = this.context.measureText(text).width / 100;
      this.widths.set(key, width);
    }
    return width;
  }

  private setFont(weight: number, size: number) {
    this.context.font = `${weight} ${size}px ${this.fontFamily}`;
  }
}

/** The amount of a tile and what has been deducted from its parts. */
export function formatAmount(tile: Tile): string {
  const amount = CurrencyUtils.formatBudgetValue(tile.value);
  return tile.deductions < 0
    ? `${amount} nach Abzug von ${CurrencyUtils.formatBudgetValue(-tile.deductions)}`
    : amount;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function grow({ x, y, w, h }: Rect, by: number): Rect {
  return { x: x - by, y: y - by, w: w + 2 * by, h: h + 2 * by };
}

/** Leaves a gap around a tile, which is narrower for very small tiles. */
function shrink(rect: Rect, by: number): Rect {
  return grow(rect, -Math.min(by, rect.w * 0.15, rect.h * 0.15));
}

function isVisible(rect: Rect, { width, height }: Viewport): boolean {
  return (
    rect.x < width &&
    rect.y < height &&
    rect.x + rect.w > 0 &&
    rect.y + rect.h > 0
  );
}

/** Cuts off what is far outside, as canvases are imprecise with large numbers. */
function clip(rect: Rect, { width, height }: Viewport): Rect {
  const margin = 20;
  const x = Math.max(-margin, rect.x);
  const y = Math.max(-margin, rect.y);
  return {
    x,
    y,
    w: Math.max(0, Math.min(width + margin, rect.x + rect.w) - x),
    h: Math.max(0, Math.min(height + margin, rect.y + rect.h) - y),
  };
}
