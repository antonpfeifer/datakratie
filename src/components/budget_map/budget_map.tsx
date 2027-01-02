import * as React from "react";
import Link from "next/link";
import { Maximize, Minus, Plus } from "lucide-react";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "~/components/ui/breadcrumb";
import { Button } from "~/components/ui/button";
import { MapController } from "~/lib/budget_map/controller";
import { getAncestry, type Tile } from "~/lib/budget_map/layout";
import { formatAmount } from "~/lib/budget_map/render";
import CurrencyUtils from "~/lib/currency_utils";
import { YearSelect } from "~/pages/budget/components/dropdown_year";
import type { BudgetTreeNode } from "~/server/budget_tree";

const PANEL = "bg-white/95 shadow-sm ring-1 ring-slate-900/10";

/** Largest side of the scale's square in pixels. */
const SCALE_SIZE = 40;

/**
 * The budget as a map: every item and title is a tile with an area in proportion to its
 * amount, and shows its parts when it gets close.
 */
export function BudgetMap({
  roots,
  year,
  years,
  isUpdating,
  startId,
  onYearChange,
  onFocusChange,
}: {
  roots: BudgetTreeNode[];
  year: number;
  /** All years to choose from. */
  years: number[];
  /** Whether the map still shows the previous year. */
  isUpdating: boolean;
  /** Id of the item to show first, instead of the whole map. */
  startId: string | null;
  onYearChange: (year: number) => void;
  onFocusChange: (id: string | null) => void;
}) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const tooltipRef = React.useRef<HTMLDivElement>(null);
  const scaleRef = React.useRef<HTMLDivElement>(null);
  const controllerRef = React.useRef<MapController | null>(null);
  // Only the first place matters, later ones come from the map itself.
  const startIdRef = React.useRef(startId);

  const [focus, setFocus] = React.useState<Tile | null>(null);
  const [hovered, setHovered] = React.useState<Tile | null>(null);
  const [scaleValue, setScaleValue] = React.useState(0);

  const onFocusChangeRef = React.useRef(onFocusChange);
  React.useEffect(() => {
    onFocusChangeRef.current = onFocusChange;
  }, [onFocusChange]);

  React.useEffect(() => {
    const controller = new MapController(
      canvasRef.current!,
      roots,
      {
        onFocus: (tile) => {
          setFocus(tile);
          startIdRef.current = tile?.id ?? null;
          onFocusChangeRef.current(tile?.id ?? null);
        },
        onHover: setHovered,
        // Set directly, as rendering on every move would be slow.
        onPointerMove: ({ x, y }) => {
          const style = tooltipRef.current?.style;
          style?.setProperty("--x", `${x}px`);
          style?.setProperty("--y", `${y}px`);
        },
        onScale: (areaPerValue) => {
          const value = roundDown(SCALE_SIZE ** 2 / areaPerValue);
          setScaleValue(value);
          const side = `${Math.sqrt(value * areaPerValue)}px`;
          scaleRef.current?.style.setProperty("width", side);
          scaleRef.current?.style.setProperty("height", side);
        },
      },
      startIdRef.current,
    );
    controllerRef.current = controller;
    return () => controller.destroy();
  }, [roots]);

  return (
    <div className="@container-size relative h-full w-full overflow-hidden bg-[#cfdde4] text-slate-900 select-none">
      <canvas
        ref={canvasRef}
        tabIndex={0}
        role="application"
        aria-label={`Karte der geplanten Ausgaben ${year}. Pfeiltasten verschieben die Karte, Plus und Minus ändern den Maßstab, 0 zeigt alles.`}
        className={`absolute inset-0 h-full w-full cursor-grab touch-none outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-inset ${isUpdating ? "opacity-50" : ""}`}
      />

      <LocationBar
        focus={focus}
        onShowAll={() => controllerRef.current?.showAll()}
        onShowTile={(tile) => controllerRef.current?.showTile(tile)}
      />

      <div className="absolute top-3 right-3 sm:top-4 sm:right-6">
        <YearSelect years={years} year={year} onSelect={onYearChange} />
      </div>

      <div
        className={`absolute bottom-4 left-3 flex h-13 items-center gap-3 px-3 text-xs sm:left-6 ${PANEL}`}
      >
        <div
          className="flex shrink-0 items-center justify-center"
          style={{ width: SCALE_SIZE, height: SCALE_SIZE }}
        >
          <div
            ref={scaleRef}
            className="border-2 border-slate-900 bg-slate-900/10"
          />
        </div>
        <div>
          <div className="font-semibold tabular-nums">
            = {formatScale(scaleValue)}
          </div>
          <div className="text-slate-600">Geplante Ausgaben {year}</div>
        </div>
      </div>

      <div
        className={`absolute right-3 bottom-4 flex h-13 items-center px-1 sm:right-6 ${PANEL}`}
      >
        <Button
          variant="ghost"
          size="icon"
          aria-label="Vergrößern"
          onClick={() => controllerRef.current?.zoomIn()}
        >
          <Plus />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Verkleinern"
          onClick={() => controllerRef.current?.zoomOut()}
        >
          <Minus />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Ganze Karte zeigen"
          onClick={() => controllerRef.current?.showAll()}
        >
          <Maximize />
        </Button>
      </div>

      <div
        ref={tooltipRef}
        aria-hidden
        className={`pointer-events-none absolute top-0 left-0 w-max max-w-72 px-3 py-2 text-sm ${PANEL} ${hovered ? "" : "invisible"}`}
        style={{
          // Right below the pointer, but never outside the map.
          transform:
            "translate(min(var(--x, 0px) + 16px, 100cqw - 100% - 8px), min(var(--y, 0px) + 18px, 100cqh - 100% - 8px))",
        }}
      >
        {hovered ? <TooltipContent tile={hovered} /> : null}
      </div>
    </div>
  );
}

function LocationBar({
  focus,
  onShowAll,
  onShowTile,
}: {
  focus: Tile | null;
  onShowAll: () => void;
  onShowTile: (tile: Tile) => void;
}) {
  const places = getAncestry(focus);

  return (
    <div
      className={`absolute top-3 left-3 flex max-w-[calc(100%-8rem)] items-center gap-4 px-3 py-2 sm:top-4 sm:left-6 sm:max-w-[calc(100%-10rem)] ${PANEL}`}
    >
      <Breadcrumb className="min-w-0">
        <BreadcrumbList className="flex-nowrap">
          <BreadcrumbItem className="hidden sm:inline-flex">
            <BreadcrumbLink asChild>
              <Link href="/">Faktenlage</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator className="hidden sm:block" />
          <BreadcrumbItem className="shrink-0">
            {focus ? (
              <BreadcrumbLink asChild>
                <button type="button" onClick={onShowAll}>
                  Budgetkarte
                </button>
              </BreadcrumbLink>
            ) : (
              <BreadcrumbPage>Budgetkarte</BreadcrumbPage>
            )}
          </BreadcrumbItem>
          {places.map((tile) => {
            const isLast = tile === focus;
            // Small screens only have room for the current place.
            const visibility = isLast ? "" : "hidden md:inline-flex";
            return (
              <React.Fragment key={tile.id}>
                <BreadcrumbSeparator
                  className={isLast ? "" : "hidden md:block"}
                />
                <BreadcrumbItem className={`min-w-0 ${visibility}`}>
                  {isLast ? (
                    <BreadcrumbPage className="truncate">
                      {tile.label}
                    </BreadcrumbPage>
                  ) : (
                    <BreadcrumbLink asChild>
                      <button
                        type="button"
                        className="truncate"
                        onClick={() => onShowTile(tile)}
                      >
                        {tile.label}
                      </button>
                    </BreadcrumbLink>
                  )}
                </BreadcrumbItem>
              </React.Fragment>
            );
          })}
        </BreadcrumbList>
      </Breadcrumb>
      <span className="sr-only" aria-live="polite">
        {focus
          ? `${focus.label}: ${CurrencyUtils.formatBudgetValue(focus.value)}`
          : "Ganze Karte"}
      </span>
      {focus?.path ? (
        <Link
          href={`/item/${focus.path}`}
          className="shrink-0 text-xs font-medium underline underline-offset-4"
        >
          Verlauf
        </Link>
      ) : null}
    </div>
  );
}

function TooltipContent({ tile }: { tile: Tile }) {
  const { parent } = tile;

  return (
    <>
      <div className="font-semibold text-balance">{tile.label}</div>
      <div className="tabular-nums">
        {formatAmount(tile)}
        {parent ? (
          <span className="text-slate-600">
            {" · "}
            {CurrencyUtils.formatPercent((tile.value / parent.value) * 100)} von
            „{parent.label}“
          </span>
        ) : null}
      </div>
      {tile.description && tile.description !== tile.label ? (
        <div className="mt-1 text-xs text-slate-600">{tile.description}</div>
      ) : null}
    </>
  );
}

/** The largest of 1, 2, 5, 10, 20, ... that is not above the value. */
function roundDown(value: number): number {
  const power = 10 ** Math.floor(Math.log10(value));
  const digit = value / power;
  return power * (digit >= 5 ? 5 : digit >= 2 ? 2 : 1);
}

/** @param value Amount in thousand euros. */
function formatScale(value: number): string {
  const format = (amount: number) =>
    new Intl.NumberFormat("de-DE").format(amount);
  if (value >= 1_000_000) return `${format(value / 1_000_000)} Mrd. €`;
  if (value >= 1_000) return `${format(value / 1_000)} Mio. €`;
  return `${format(value * 1_000)} €`;
}
