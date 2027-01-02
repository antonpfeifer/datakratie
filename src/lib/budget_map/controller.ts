import type { BudgetTreeNode } from "~/server/budget_tree";

import {
  createLayout,
  findClosestTile,
  type Tile,
  type WorldLayout,
} from "./layout";
import { MapRenderer } from "./render";
import {
  constrain,
  createFlight,
  fitRect,
  getCenter,
  getFocus,
  getTileAt,
  getTileView,
  getZoomRange,
  zoomAround,
  type Point,
  type View,
  type Viewport,
} from "./view";

export type MapEvents = {
  /** The user looks at another tile, or at the whole map (null). */
  onFocus: (tile: Tile | null) => void;
  onHover: (tile: Tile | null) => void;
  onPointerMove: (point: Point) => void;
  /** @param areaPerValue Square pixels that show a thousand euros. */
  onScale: (areaPerValue: number) => void;
};

type Motion =
  | {
      type: "flight";
      at: (progress: number) => View;
      to: View;
      target: Tile | null;
      start: number;
      duration: number;
    }
  | { type: "zoom"; k: number; anchor: Point }
  | { type: "glide"; velocity: Point };

/** Space around the map for the location bar, island names and controls. */
const MARGIN = { top: 112, bottom: 88, side: 24 };
const MARGIN_SMALL = { top: 104, bottom: 88, side: 12 };

/** Pixels a pointer may move during a click. */
const CLICK_TOLERANCE = 6;
/** Milliseconds without a wheel event after which a new gesture starts. */
const WHEEL_PAUSE = 200;
/** Milliseconds in which a second click counts as an accident. */
const DOUBLE_CLICK_TIME = 350;

const ZOOM_STEP = 1.7;
const PAN_STEP = 90;

/** Connects a canvas with the map: camera, mouse, touch and keyboard. */
export class MapController {
  private layout: WorldLayout | null = null;
  private viewport: Viewport | null = null;
  private view: View = { k: 1, x: 0, y: 0 };
  private zoomRange: [number, number] = [0, Infinity];

  private motion: Motion | null = null;
  private frame: number | null = null;
  private lastFrameTime = 0;

  private pointers = new Map<number, Point>();
  private dragDistance = 0;
  private velocity: Point = { x: 0, y: 0 };
  private lastMoveTime = 0;
  private lastClickTime = -Infinity;

  private lastWheelTime = -Infinity;
  private isMouseWheel = false;
  /** Scale of the last event of a Safari touchpad gesture. */
  private gestureScale = 1;

  private mouse: Point | null = null;
  private hovered: Tile | null = null;
  /** Where a flight has ended, until the user moves the map. */
  private arrivedAt: Tile | null = null;
  /** Undefined until the first report. */
  private focus: Tile | null | undefined = undefined;

  private renderer: MapRenderer;
  private abort = new AbortController();
  private resizeObserver: ResizeObserver;

  /** @param startId Id of the tile to show first, instead of the whole map. */
  constructor(
    private canvas: HTMLCanvasElement,
    private roots: BudgetTreeNode[],
    private events: MapEvents,
    private startId: string | null,
  ) {
    this.renderer = new MapRenderer(
      canvas.getContext("2d")!,
      getComputedStyle(canvas).fontFamily,
    );

    const { signal } = this.abort;
    canvas.addEventListener("pointerdown", this.onPointerDown, { signal });
    canvas.addEventListener("pointermove", this.onPointerMove, { signal });
    canvas.addEventListener("pointerup", this.onPointerUp, { signal });
    canvas.addEventListener("pointercancel", this.onPointerUp, { signal });
    canvas.addEventListener("pointerleave", this.onPointerLeave, { signal });
    canvas.addEventListener("keydown", this.onKeyDown, { signal });

    // Listen around the canvas, so that gestures also work above the controls
    // and never zoom the page.
    const container = canvas.parentElement ?? canvas;
    const options = { signal, passive: false };
    container.addEventListener("wheel", this.onWheel, options);
    container.addEventListener("gesturestart", this.onGesture, options);
    container.addEventListener("gesturechange", this.onGesture, options);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);

    void document.fonts.ready.then(() => {
      if (signal.aborted) return;
      this.renderer.reset();
      this.requestFrame();
    });
  }

  destroy() {
    this.abort.abort();
    this.resizeObserver.disconnect();
    if (this.frame !== null) cancelAnimationFrame(this.frame);
  }

  showAll() {
    if (this.layout && this.viewport) {
      this.flyTo(fitRect(this.layout, this.viewport), null);
    }
  }

  showTile(tile: Tile) {
    if (this.viewport) this.flyTo(getTileView(tile, this.viewport), tile);
  }

  zoomIn() {
    if (this.viewport) this.zoomBy(ZOOM_STEP, getCenter(this.viewport));
  }

  zoomOut() {
    if (this.viewport) this.zoomBy(1 / ZOOM_STEP, getCenter(this.viewport));
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (width === 0 || height === 0) return;

    const margin = width < 640 ? MARGIN_SMALL : MARGIN;
    const viewport: Viewport = {
      width,
      height,
      safe: {
        x: margin.side,
        y: margin.top,
        w: Math.max(50, width - 2 * margin.side),
        h: Math.max(50, height - margin.top - margin.bottom),
      },
    };
    const previous = this.viewport;
    const previousCenter = previous && getCenter(previous);
    this.viewport = viewport;
    this.motion = null;

    const pixelRatio = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(width * pixelRatio);
    this.canvas.height = Math.round(height * pixelRatio);

    // Tiles only move to other places when the screen is turned.
    const aspect = viewport.safe.w / viewport.safe.h;
    const isTurned =
      !this.layout || this.layout.w >= this.layout.h !== aspect >= 1;
    if (isTurned) {
      const targetId = this.layout ? this.focus?.id : this.startId;
      this.layout = createLayout(
        this.roots,
        Math.min(2.4, Math.max(0.5, aspect)),
      );
      const target = targetId
        ? findClosestTile(this.layout.islands, targetId)
        : null;
      this.hovered = null;
      this.focus = undefined;
      this.arrivedAt = target;
      this.view = target
        ? getTileView(target, viewport)
        : fitRect(this.layout, viewport);
    } else if (this.focus === null) {
      this.view = fitRect(this.layout!, viewport);
    } else if (previousCenter) {
      const center = getCenter(viewport);
      this.view = {
        k: this.view.k,
        x: this.view.x + center.x - previousCenter.x,
        y: this.view.y + center.y - previousCenter.y,
      };
    }

    this.zoomRange = getZoomRange(this.layout!, viewport);
    // Resizing clears the canvas, so draw before the browser paints.
    this.draw();
  }

  private flyTo(to: View, target: Tile | null) {
    if (!this.viewport) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.motion = null;
      this.setView(to);
      this.arrivedAt = target;
      return;
    }
    const { length, at } = createFlight(this.view, to, this.viewport);
    this.motion = {
      type: "flight",
      at,
      to,
      target,
      start: performance.now(),
      duration: Math.min(1600, Math.max(350, length * 400)),
    };
    this.requestFrame();
  }

  private zoomBy(factor: number, anchor: Point) {
    const current = this.motion?.type === "zoom" ? this.motion.k : this.view.k;
    const k = this.getK((current / this.view.k) * factor);
    this.motion = { type: "zoom", k, anchor };
    this.requestFrame();
  }

  /** The scale after zooming by a factor, within the limits. */
  private getK(factor: number): number {
    const [min, max] = this.zoomRange;
    return Math.min(max, Math.max(min, this.view.k * factor));
  }

  private panBy(x: number, y: number) {
    this.setView({ ...this.view, x: this.view.x + x, y: this.view.y + y });
  }

  private setView(view: View) {
    if (!this.layout || !this.viewport) return;
    this.view = constrain(view, this.layout, this.viewport, this.zoomRange);
    this.arrivedAt = null;
    this.requestFrame();
  }

  private requestFrame() {
    if (this.frame !== null) return;
    this.frame = requestAnimationFrame((time) => {
      this.frame = null;
      // After a pause, there is no sensible time since the last frame.
      const elapsed = Math.min(50, time - this.lastFrameTime);
      this.lastFrameTime = time;
      this.move(time, elapsed);
      this.draw();
    });
  }

  /** Advances the current motion by one frame. */
  private move(time: number, elapsed: number) {
    const { motion } = this;
    if (!motion) return;

    if (motion.type === "flight") {
      const progress = Math.max(0, (time - motion.start) / motion.duration);
      if (progress >= 1) {
        this.motion = null;
        this.view = motion.to;
        this.arrivedAt = motion.target;
      } else {
        // Slow start and end.
        const eased = progress * progress * (3 - 2 * progress);
        this.view = motion.at(eased);
      }
    } else if (motion.type === "zoom") {
      const remaining = Math.log(motion.k / this.view.k);
      const isDone = Math.abs(remaining) < 0.002;
      const k = isDone
        ? motion.k
        : this.view.k * Math.exp(remaining * (1 - Math.exp(-elapsed / 70)));
      if (isDone) this.motion = null;
      this.setView(zoomAround(this.view, k, motion.anchor));
    } else {
      const { velocity } = motion;
      this.panBy(velocity.x * elapsed, velocity.y * elapsed);
      const friction = Math.exp(-elapsed / 260);
      velocity.x *= friction;
      velocity.y *= friction;
      if (Math.hypot(velocity.x, velocity.y) < 0.02) this.motion = null;
    }
    if (this.motion) this.requestFrame();
  }

  private draw() {
    const { layout, viewport, view } = this;
    if (!layout || !viewport) return;

    this.updateHover();
    this.renderer.draw(
      layout,
      view,
      viewport,
      this.canvas.width / viewport.width,
      this.hovered,
    );

    const island = layout.islands[0];
    if (island) {
      this.events.onScale(
        ((island.w * island.h) / island.value) * view.k * view.k,
      );
    }
    // Do not name all the places a flight passes.
    if (this.motion?.type !== "flight") {
      const focus = this.arrivedAt ?? getFocus(layout, view, viewport);
      if (focus !== this.focus) {
        this.focus = focus;
        this.events.onFocus(focus);
      }
    }
  }

  private updateHover() {
    const isMoving = this.pointers.size > 0 || this.motion?.type === "flight";
    const hovered =
      this.mouse && !isMoving && this.layout && this.viewport
        ? getTileAt(this.layout, this.mouse, this.view, this.viewport)
        : null;
    // The islands have their names next to them.
    const tile = hovered?.parent ? hovered : null;
    if (tile !== this.hovered) {
      this.hovered = tile;
      this.events.onHover(tile);
    }
  }

  private getPoint(event: MouseEvent): Point {
    const bounds = this.canvas.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  private onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    this.canvas.setPointerCapture(event.pointerId);
    if (this.pointers.size === 0) this.dragDistance = 0;
    else this.dragDistance = Infinity; // Two fingers never click.
    this.pointers.set(event.pointerId, this.getPoint(event));
    this.velocity = { x: 0, y: 0 };
    this.lastMoveTime = event.timeStamp;
    this.motion = null;
    this.canvas.style.cursor = "grabbing";
    this.requestFrame();
  };

  private onPointerMove = (event: PointerEvent) => {
    const point = this.getPoint(event);
    const previous = this.pointers.get(event.pointerId);
    if (event.pointerType === "mouse") {
      this.mouse = point;
      this.events.onPointerMove(point);
    }
    if (!previous) {
      this.requestFrame();
      return;
    }

    const other = [...this.pointers].find(
      ([id]) => id !== event.pointerId,
    )?.[1];
    this.pointers.set(event.pointerId, point);

    if (other) {
      // Keep the places under both fingers.
      const middle = (a: Point, b: Point) => ({
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
      });
      const from = middle(previous, other);
      const to = middle(point, other);
      const spread =
        Math.hypot(point.x - other.x, point.y - other.y) /
        Math.max(1, Math.hypot(previous.x - other.x, previous.y - other.y));
      const view = zoomAround(this.view, this.getK(spread), from);
      this.setView({
        ...view,
        x: view.x + to.x - from.x,
        y: view.y + to.y - from.y,
      });
      return;
    }

    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    this.dragDistance += Math.hypot(dx, dy);
    if (this.dragDistance < CLICK_TOLERANCE) return;

    const elapsed = Math.max(1, event.timeStamp - this.lastMoveTime);
    this.lastMoveTime = event.timeStamp;
    this.velocity = {
      x: 0.6 * this.velocity.x + 0.4 * (dx / elapsed),
      y: 0.6 * this.velocity.y + 0.4 * (dy / elapsed),
    };
    this.panBy(dx, dy);
  };

  private onPointerUp = (event: PointerEvent) => {
    if (!this.pointers.delete(event.pointerId)) return;
    if (this.pointers.size > 0) {
      this.velocity = { x: 0, y: 0 };
      return;
    }
    this.canvas.style.cursor = "";
    this.requestFrame();
    if (event.type === "pointercancel") return;

    if (this.dragDistance < CLICK_TOLERANCE) {
      this.click(this.getPoint(event), event.timeStamp);
      return;
    }
    const isThrown =
      event.timeStamp - this.lastMoveTime < 60 &&
      Math.hypot(this.velocity.x, this.velocity.y) > 0.1;
    if (isThrown) this.motion = { type: "glide", velocity: this.velocity };
  };

  private click(point: Point, time: number) {
    const isDoubleClick = time - this.lastClickTime < DOUBLE_CLICK_TIME;
    this.lastClickTime = time;
    if (isDoubleClick || !this.layout || !this.viewport) return;
    const tile = getTileAt(this.layout, point, this.view, this.viewport);
    if (tile) this.showTile(tile);
  }

  private onPointerLeave = () => {
    this.mouse = null;
    this.requestFrame();
  };

  /** Two fingers on a touchpad move the map, pinching or a mouse wheel zooms. */
  private onWheel = (event: WheelEvent) => {
    event.preventDefault();
    if (event.timeStamp - this.lastWheelTime > WHEEL_PAUSE) {
      this.isMouseWheel = isMouseWheel(event);
    }
    this.lastWheelTime = event.timeStamp;

    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 30 : 1;
    const point = this.getPoint(event);
    if (this.isMouseWheel) {
      const delta = Math.max(-240, Math.min(240, event.deltaY * unit));
      this.zoomBy(Math.exp(-delta * 0.002), point);
    } else if (event.ctrlKey || event.metaKey) {
      // Browsers report pinching as a wheel with the control key.
      this.pinchBy(Math.exp(-event.deltaY * unit * 0.01), point);
    } else {
      this.motion = null;
      this.panBy(-event.deltaX * unit, -event.deltaY * unit);
    }
  };

  /** Safari has its own events for pinching on a touchpad. */
  private onGesture = (event: Event) => {
    event.preventDefault();
    // On touch screens, the pointer events already do this.
    if (this.pointers.size > 0) return;
    const { scale } = event as MouseEvent & { scale: number };
    if (event.type === "gesturechange") {
      this.pinchBy(
        scale / this.gestureScale,
        this.getPoint(event as MouseEvent),
      );
    }
    this.gestureScale = scale;
  };

  private pinchBy(factor: number, anchor: Point) {
    this.motion = null;
    this.setView(zoomAround(this.view, this.getK(factor), anchor));
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const actions: Record<string, () => void> = {
      ArrowLeft: () => this.panBy(PAN_STEP, 0),
      ArrowRight: () => this.panBy(-PAN_STEP, 0),
      ArrowUp: () => this.panBy(0, PAN_STEP),
      ArrowDown: () => this.panBy(0, -PAN_STEP),
      "+": () => this.zoomIn(),
      "=": () => this.zoomIn(),
      "-": () => this.zoomOut(),
      "0": () => this.showAll(),
      Escape: () => this.showAll(),
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    this.motion = this.motion?.type === "zoom" ? this.motion : null;
    action();
  };
}

/**
 * Tells a mouse wheel from a touchpad. Browsers do not say which one it is, but
 * a wheel turns in steps of 120, while fingers move by any amount.
 */
function isMouseWheel(event: WheelEvent): boolean {
  if (event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) return true;
  const { wheelDeltaY } = event as WheelEvent & { wheelDeltaY?: number };
  return (
    event.deltaX === 0 &&
    Boolean(wheelDeltaY) &&
    wheelDeltaY! % 120 === 0 &&
    // Chrome on macOS reports touchpads with three times the distance.
    Math.abs(wheelDeltaY!) !== 3 * Math.abs(event.deltaY)
  );
}
