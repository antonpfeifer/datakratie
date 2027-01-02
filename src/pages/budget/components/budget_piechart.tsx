"use client";

import * as React from "react";
import { keepPreviousData } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  Cell,
  DefaultZIndexes,
  Pie,
  PieChart,
  Sector,
  ZIndexLayer,
  usePlotArea,
  type PieSectorShapeProps,
} from "recharts";

import { ChartContainer, type ChartConfig } from "../../../components/ui/chart";
import { useState } from "~/hooks/useState";
import { api } from "~/utils/api";
import type { ItemWithValue } from "~/server/api/routers/items";

import CurrencyUtils from "~/lib/currency_utils";
import ItemUtils from "~/lib/item_utils";
import { YearSelect } from "./dropdown_year";

export const description = "A pie chart with a label list";

/** The regular budget. Its page also shows the special funds next to it. */
const BUDGET_ITEM_ID = 0;
const SPECIAL_FUNDS_ITEM_ID = 1;
const OTHER_PLANS_PATH = "02";

/** Radius of the circles, relative to the largest one that fits. */
const PIE_RADIUS = 0.92;

/** How much further a highlighted slice reaches. */
const HIGHLIGHT_SCALE = 1.06;

/** Smallest slice that is still visible in a tiny circle. */
const MIN_VISIBLE_SLICE = 0.015;

/** Color of the amount that is booked directly on the parent item. */
const REMAINDER_COLOR = "#94a3b8";

type BudgetEntry = {
  key: string;
  /** Undefined for the remainder, which has no page of its own. */
  path?: string;
  label: string;
  value: number;
  fill: string;
};

/** The item at the top level that everything on the page is a share of. */
type Budget = { label: string; total: number };

/** Where a part lies in the circle, as fractions of it, clockwise from the top. */
type Slice = { start: number; size: number };

/** An item whose parts are shown as one circle and one part of the list. */
type BudgetGroup = {
  itemId: number;
  label: string;
  total: number;
  entries: BudgetEntry[];
  budget: Budget;
  /** Where the item lies in the circle of the budget, if known. */
  slice?: Slice;
  /** A related item below the entries that the total does not include. */
  notIncluded?: { path: string; label: string; value: number };
};

/** Everything below an item, next to a line that starts at its name. */
const BRANCH_CLASS = "border-foreground/15 ml-px border-l";

/** Distance of the content from that line. */
const STEP_CLASS = "pl-4 @xl:pl-7";

const WHOLE_CIRCLE: Slice = { start: 0, size: 1 };

const EMPTY_ITEM_VALUES: ItemWithValue[] = [];

const CHART_CONFIG = {} satisfies ChartConfig;

const pieColors = [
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

type PieSliceProps = PieSectorShapeProps & {
  highlightedKey: string | null;
};

const renderPieSlice = (props: PieSliceProps) => {
  const isHighlighted = props.payload?.key === props.highlightedKey;
  const outerRadius = Number(props.outerRadius ?? 0);

  return (
    <Sector
      {...props}
      outerRadius={isHighlighted ? outerRadius * HIGHLIGHT_SCALE : outerRadius}
    />
  );
};

/** The parts of an item in a year, largest first, and their total. */
function useBudgetEntries(
  itemId: number,
  date: Date | null | undefined,
  { enabled = true, firstColor = 0 } = {},
) {
  const input = { item: itemId, date: date ?? new Date(0) };
  const options = {
    enabled: enabled && Boolean(date),
    // Keep the old year while the new one loads, so that nothing jumps.
    placeholderData: keepPreviousData,
  };
  const childrenQuery = api.items.childrenWithValues.useQuery(input, options);
  const totalQuery = api.values.byItemAtDate.useQuery(input, options);

  const children = childrenQuery.data ?? EMPTY_ITEM_VALUES;
  const total = totalQuery.data;
  // The difference between two years would show up as a remainder.
  const isSameYear =
    childrenQuery.isPlaceholderData === totalQuery.isPlaceholderData;
  const entries = React.useMemo(
    () =>
      buildEntries(
        itemId,
        children,
        isSameYear ? total : undefined,
        firstColor,
      ),
    [itemId, children, isSameYear, total, firstColor],
  );

  // Without the parts, an item that is still loading would look like a leaf.
  return {
    entries,
    total: childrenQuery.data ? total : undefined,
    isUpdating: childrenQuery.isPlaceholderData || totalQuery.isPlaceholderData,
  };
}

function buildEntries(
  itemId: number,
  items: ItemWithValue[],
  total: number | undefined,
  firstColor: number,
): BudgetEntry[] {
  const children = items
    .filter((entry) => entry.value !== 0)
    .sort((a, b) => b.value - a.value)
    .map((entry, index) => ({
      key: entry.path,
      path: entry.path,
      label: entry.label.trim(),
      value: entry.value,
      fill: pieColors[(firstColor + index) % pieColors.length]!,
    }));

  if (children.length === 0 || total === undefined) {
    return children;
  }

  // Spending can also be booked on the parent itself. Show it as its own
  // entry so that the parts add up to the total.
  const remainder =
    total - children.reduce((sum, entry) => sum + entry.value, 0);

  return remainder === 0
    ? children
    : [
        ...children,
        {
          key: `remainder-${itemId}`,
          label: "Nicht weiter aufgeschlüsselt",
          value: remainder,
          fill: REMAINDER_COLOR,
        },
      ];
}

/** A pie cannot show negative amounts, so they only appear in the list. */
function getPieEntries(entries: BudgetEntry[]): BudgetEntry[] {
  return entries.filter((entry) => entry.value > 0);
}

/** The slices of the circle by the key of their entry. */
function getSlices(entries: BudgetEntry[]): Map<string, Slice> {
  const pieEntries = getPieEntries(entries);
  const sum = pieEntries.reduce((total, entry) => total + entry.value, 0);
  const slices = new Map<string, Slice>();
  let start = 0;

  for (const entry of pieEntries) {
    const size = entry.value / sum;
    slices.set(entry.key, { start, size });
    start += size;
  }

  return slices;
}

/** Where the slice of a slice lies in the whole circle. */
function nestSlice(
  outer: Slice | undefined,
  inner: Slice | undefined,
): Slice | undefined {
  return outer && inner
    ? {
        start: outer.start + inner.start * outer.size,
        size: inner.size * outer.size,
      }
    : undefined;
}

type Step = {
  path: string;
  label: string;
  /** Undefined while loading. */
  total?: number;
  slice?: Slice;
};

/**
 * The same layout for every item: a staircase of the levels above, the item
 * itself and its parts, below a circle that shows the parts.
 */
export function BudgetPieChart({ path }: { path: string }) {
  // The key keeps the amounts of one item from being shown for the next one.
  return <ItemBudget key={path} path={path} />;
}

function ItemBudget({ path }: { path: string }) {
  const itemId = ItemUtils.getId(path);

  // The levels from the top down to the item itself.
  const levelsQuery = api.items.parents.useQuery({ path });

  // Start with the newest year with data, not today's: the budget for the
  // current year may not have been imported yet.
  const datesQuery = api.years.all.useQuery();
  const dates = datesQuery.data ?? [];
  const selectedYear = useState((state) => state.year);
  const setYear = useState((state) => state.setYear);
  const budgetDate =
    dates.find((date) => date.getUTCFullYear() === selectedYear) ?? dates[0];

  const { entries, total, isUpdating } = useBudgetEntries(itemId, budgetDate);

  const levels = levelsQuery.data ?? [];
  const totalsAbove = api.useQueries((t) =>
    levels.slice(0, -1).map((level) =>
      t.values.byItemAtDate(
        {
          item: ItemUtils.getId(level.path),
          date: budgetDate ?? new Date(0),
        },
        {
          enabled: Boolean(budgetDate),
          placeholderData: keepPreviousData,
        },
      ),
    ),
  );

  // The parts of the levels above, to know where the slice of a level lies.
  const partsAbove = api.useQueries((t) =>
    levels.slice(0, -1).map((level) =>
      t.items.childrenWithValues(
        {
          item: ItemUtils.getId(level.path),
          date: budgetDate ?? new Date(0),
        },
        {
          enabled: Boolean(budgetDate),
          placeholderData: keepPreviousData,
        },
      ),
    ),
  );

  const isBudget = itemId === BUDGET_ITEM_ID;
  const funds = useBudgetEntries(SPECIAL_FUNDS_ITEM_ID, budgetDate, {
    enabled: isBudget,
    // Both circles share one list, so no color should appear twice.
    firstColor: entries.length,
  });
  const otherPlansQuery = api.values.byItemAtDate.useQuery(
    {
      item: ItemUtils.getId(OTHER_PLANS_PATH),
      date: budgetDate ?? new Date(0),
    },
    {
      enabled: isBudget && Boolean(budgetDate),
      placeholderData: keepPreviousData,
    },
  );

  if (
    levelsQuery.isPending ||
    !budgetDate ||
    total === undefined ||
    (isBudget && (funds.total === undefined || otherPlansQuery.isPending))
  ) {
    return (
      <div className="text-muted-foreground flex min-h-[400px] items-center justify-center">
        Lade...
      </div>
    );
  }

  // Every level lies within the slice of the level above it.
  const levelSlices: (Slice | undefined)[] = [WHOLE_CIRCLE];
  for (let index = 1; index < levels.length; index++) {
    const entriesAbove = buildEntries(
      ItemUtils.getId(levels[index - 1]!.path),
      partsAbove[index - 1]?.data ?? EMPTY_ITEM_VALUES,
      totalsAbove[index - 1]?.data,
      0,
    );
    levelSlices.push(
      nestSlice(
        levelSlices[index - 1],
        getSlices(entriesAbove).get(levels[index]!.path),
      ),
    );
  }

  const label = levels.at(-1)?.label.trim() ?? `Item ${itemId}`;
  const budget: Budget = {
    label: levels[0]?.label.trim() ?? label,
    total: levels.length > 1 ? (totalsAbove[0]?.data ?? 0) : total,
  };
  const stepsAbove = levels.slice(0, -1).map((level, index) => ({
    path: level.path,
    label: level.label.trim(),
    total: totalsAbove[index]?.data,
    slice: levelSlices[index],
  }));

  const groups: BudgetGroup[] = [
    {
      itemId,
      label,
      total,
      entries,
      budget,
      slice: levelSlices.at(-1),
      notIncluded:
        isBudget && otherPlansQuery.data
          ? {
              path: OTHER_PLANS_PATH,
              label: "Weitere Nebenpläne",
              value: otherPlansQuery.data,
            }
          : undefined,
    },
  ];
  // Disabled queries still return cached data, so check the item as well.
  if (isBudget && funds.total !== undefined && funds.entries.length > 0) {
    groups.push({
      itemId: SPECIAL_FUNDS_ITEM_ID,
      label: "Sondervermögen",
      total: funds.total,
      entries: funds.entries,
      // No part of the regular budget, so its parts are shares of itself.
      budget: { label: "Sondervermögen", total: funds.total },
      slice: WHOLE_CIRCLE,
    });
  }

  const isDimmed =
    isUpdating ||
    (isBudget && funds.isUpdating) ||
    [...totalsAbove, ...partsAbove].some((query) => query.isPlaceholderData);

  return (
    <div className="relative">
      <div className="absolute top-0 right-0 z-10">
        <YearSelect
          years={dates.map((date) => date.getUTCFullYear())}
          year={budgetDate.getUTCFullYear()}
          onSelect={setYear}
        />
      </div>
      <div className={isDimmed ? "opacity-50" : ""}>
        <BudgetGroups groups={groups} budget={budget} stepsAbove={stepsAbove} />
      </div>
    </div>
  );
}

/**
 * One circle per group above a single list of all entries. Pointing at an entry
 * highlights it in both, a click opens its page.
 */
function BudgetGroups({
  groups,
  budget,
  stepsAbove,
}: {
  /** The current item, followed by the items shown next to it. */
  groups: BudgetGroup[];
  budget: Budget;
  stepsAbove: Step[];
}) {
  const [highlightedKey, setHighlightedKey] = React.useState<string | null>(
    null,
  );

  return (
    <div className="@container">
      <BudgetPies
        groups={groups}
        highlightedKey={highlightedKey}
        onHighlight={setHighlightedKey}
      />
      <div className="text-sm" onMouseLeave={() => setHighlightedKey(null)}>
        <Staircase steps={stepsAbove} budget={budget}>
          {groups.map((group, index) => {
            const slices = getSlices(group.entries);

            return (
              <section key={group.itemId} className={index > 0 ? "mt-10" : ""}>
                <GroupHeading group={group} isCurrent={index === 0} />
                {group.entries.length > 0 || group.notIncluded ? (
                  <ul
                    className={`${BRANCH_CLASS} divide-foreground/15 divide-y`}
                  >
                    {group.entries.map((entry) => (
                      <BudgetRow
                        key={entry.key}
                        rowKey={entry.key}
                        label={entry.label}
                        value={entry.value}
                        parent={group}
                        fill={entry.fill}
                        slice={slices.get(entry.key)}
                        href={entry.path ? getHref(entry.path) : undefined}
                        isHighlighted={entry.key === highlightedKey}
                        onHighlight={setHighlightedKey}
                      />
                    ))}
                    {group.notIncluded ? (
                      <BudgetRow
                        rowKey={group.notIncluded.path}
                        label={group.notIncluded.label}
                        note="Nicht in der Summe enthalten"
                        value={group.notIncluded.value}
                        href={getHref(group.notIncluded.path)}
                        isHighlighted={
                          group.notIncluded.path === highlightedKey
                        }
                        onHighlight={setHighlightedKey}
                      />
                    ) : null}
                  </ul>
                ) : null}
              </section>
            );
          })}
        </Staircase>
      </div>
    </div>
  );
}

/** Links to the levels above, each one step further in, around the content. */
function Staircase({
  steps,
  budget,
  children,
}: {
  steps: Step[];
  budget: Budget;
  children: React.ReactNode;
}) {
  const [step, ...stepsBelow] = steps;
  if (!step) return children;

  return (
    <>
      <div className="text-muted-foreground flex items-baseline gap-3 pr-2">
        <div className="min-w-0 flex-1">
          <Link
            href={getHref(step.path)}
            lang="de"
            className="hover:text-foreground inline-block py-1 font-serif text-base leading-snug break-words hyphens-auto transition-colors @xl:text-lg"
          >
            {step.label}
          </Link>
        </div>
        {step.total !== undefined ? (
          <AmountAndShare
            value={step.total}
            budget={budget}
            slice={step.slice}
            // Phones only have room for the share.
            amountClassName="hidden @xl:inline"
          />
        ) : null}
      </div>
      <div className={`${BRANCH_CLASS} ${STEP_CLASS}`}>
        <Staircase steps={stepsBelow} budget={budget}>
          {children}
        </Staircase>
      </div>
    </>
  );
}

/** The name and amount of an item, above the list of its parts. */
function GroupHeading({
  group,
  isCurrent,
}: {
  group: BudgetGroup;
  /** Whether the page is about this item. */
  isCurrent: boolean;
}) {
  const Heading = isCurrent ? "h1" : "h2";

  return (
    // If space is tight, the amount moves below names that need the full width.
    <div className="flex flex-wrap items-baseline gap-x-3 pt-1 pr-2 pb-1.5 @xl:flex-nowrap">
      <Heading
        lang="de"
        className={`min-w-0 font-serif font-semibold break-words hyphens-auto @xl:flex-1 ${
          isCurrent
            ? "text-2xl leading-tight tracking-tight @xl:text-4xl"
            : "text-xl"
        }`}
      >
        {group.label}
      </Heading>
      <AmountAndShare
        value={group.total}
        budget={group.budget}
        slice={group.slice}
        amountClassName={`font-semibold ${isCurrent ? "text-base @xl:text-lg" : "text-base"}`}
      />
    </div>
  );
}

/**
 * An amount and its share of the whole budget. The columns line up across all
 * levels and rows, and are stacked on phones to leave room for long names.
 */
function AmountAndShare({
  value,
  budget,
  slice,
  amountClassName,
}: {
  value: number;
  /** Undefined for amounts that are no part of the budget. */
  budget?: Budget;
  /** Where the amount lies in the circle of the budget. */
  slice?: Slice;
  amountClassName?: string;
}) {
  const share = budget ? formatShare(value, budget.total) : undefined;

  return (
    <span
      className="ml-auto flex shrink-0 items-baseline gap-3"
      title={budget ? `${share} von „${budget.label}“` : undefined}
    >
      <span className="flex shrink-0 flex-col text-right tabular-nums @xl:flex-row @xl:items-baseline @xl:gap-3">
        <span className={amountClassName}>
          {CurrencyUtils.formatBudgetValue(value)}
        </span>
        <span className="text-muted-foreground @xl:w-14">{share}</span>
      </span>
      <SlicePie slice={budget?.total ? slice : undefined} />
    </span>
  );
}

/**
 * A tiny circle that only shows one slice, at its place in the whole. Takes up
 * the same space without a slice, so that the columns line up.
 */
function SlicePie({
  slice,
  fill = "var(--muted-foreground)",
  title,
}: {
  slice?: Slice;
  fill?: string;
  /** Says what the slice shows, if no text next to it does. */
  title?: string;
}) {
  if (!slice) return <span aria-hidden className="w-6 shrink-0" />;

  return (
    <svg
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      viewBox="0 0 20 20"
      className="-my-0.5 size-6 shrink-0 -rotate-90 self-center"
    >
      {title ? <title>{title}</title> : null}
      <circle cx="10" cy="10" r="10" className="fill-foreground/10" />
      {/* The stroke covers the circle from its center to its edge. */}
      <circle
        cx="10"
        cy="10"
        r="5"
        fill="none"
        stroke={fill}
        strokeWidth="10"
        pathLength="1"
        strokeDasharray={`${Math.max(slice.size, MIN_VISIBLE_SLICE)} 1`}
        strokeDashoffset={-slice.start}
      />
    </svg>
  );
}

/** The circles of all groups that have parts, to the same scale. */
function BudgetPies({
  groups,
  highlightedKey,
  onHighlight,
}: HighlightProps & {
  groups: BudgetGroup[];
  highlightedKey: string | null;
}) {
  const router = useRouter();
  const pies = groups.filter((group) =>
    group.entries.some((entry) => entry.value > 0),
  );
  // Leaves room for the choice of the year in the corner.
  if (pies.length === 0) return <div className="h-12" />;

  const hasSeveral = pies.length > 1;
  const largestTotal = Math.max(...pies.map((group) => group.total));
  // Rows without a slice should not dim the circles.
  const highlightedSlice = pies.some((group) =>
    group.entries.some((entry) => entry.key === highlightedKey),
  )
    ? highlightedKey
    : null;

  return (
    <div
      className={`mx-auto mb-10 flex items-end gap-6 ${
        hasSeveral ? "max-w-[480px]" : "max-w-[260px] @xl:max-w-[310px]"
      }`}
    >
      {pies.map((group) => (
        // The area shows the amount, so the width grows with its square root.
        <div
          key={group.itemId}
          className="min-w-0"
          style={{
            flex: `${hasSeveral ? Math.sqrt(group.total / largestTotal) : 1} 1 0%`,
          }}
        >
          {hasSeveral ? (
            <div className="text-muted-foreground mb-4 text-center text-xs whitespace-nowrap @xl:text-sm">
              {group.label}
            </div>
          ) : null}
          <BudgetPie
            entries={group.entries}
            highlightedKey={highlightedSlice}
            onHighlight={onHighlight}
            onOpen={(path) => void router.push(getHref(path))}
          />
        </div>
      ))}
    </div>
  );
}

type HighlightProps = {
  onHighlight: (key: string | null) => void;
};

function BudgetRow({
  rowKey,
  label,
  note,
  value,
  parent,
  fill,
  slice,
  href,
  isHighlighted,
  onHighlight,
}: HighlightProps & {
  rowKey: string;
  label: string;
  note?: string;
  value: number;
  /** The item above. Undefined for rows that are no part of it. */
  parent?: BudgetGroup;
  fill?: string;
  /** Where the row lies in the circle of the parent, if it has a slice. */
  slice?: Slice;
  /** Undefined for entries without a page of their own. */
  href?: string;
  isHighlighted: boolean;
}) {
  const className = `flex items-center gap-3 py-2.5 pr-2 transition-colors ${STEP_CLASS} ${isHighlighted ? "bg-foreground/5" : ""}`;
  const content = (
    <>
      {parent ? (
        <SlicePie
          slice={slice}
          fill={fill}
          title={`${formatShare(value, parent.total)} von „${parent.label}“`}
        />
      ) : (
        <span
          aria-hidden
          className="border-foreground/30 -my-0.5 size-6 shrink-0 rounded-full border border-dashed"
        />
      )}
      <span lang="de" className="min-w-0 flex-1 break-words hyphens-auto">
        {label}
        {note ? (
          <span className="text-muted-foreground block text-xs">{note}</span>
        ) : null}
      </span>
      <AmountAndShare
        value={value}
        budget={parent?.budget}
        slice={nestSlice(parent?.slice, slice)}
      />
    </>
  );

  return (
    <li onMouseEnter={() => onHighlight(rowKey)}>
      {href ? (
        <Link
          href={href}
          className={className}
          onFocus={() => onHighlight(rowKey)}
          onBlur={() => onHighlight(null)}
        >
          {content}
        </Link>
      ) : (
        <div className={className}>{content}</div>
      )}
    </li>
  );
}

function BudgetPie({
  entries,
  highlightedKey,
  onHighlight,
  onOpen,
}: HighlightProps & {
  entries: BudgetEntry[];
  highlightedKey: string | null;
  onOpen: (path: string) => void;
}) {
  const slices = React.useMemo(() => getPieEntries(entries), [entries]);

  return (
    <ChartContainer
      config={CHART_CONFIG}
      className="aspect-square w-full [&_.recharts-surface]:overflow-visible"
    >
      <PieChart margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
        <Pie
          data={slices}
          dataKey="value"
          nameKey="label"
          // Relative to the container, so that circles can be compared.
          outerRadius={`${PIE_RADIUS * 100}%`}
          startAngle={90}
          endAngle={-270}
          isAnimationActive={false}
          shape={(props: PieSectorShapeProps) =>
            renderPieSlice({ ...props, highlightedKey })
          }
          onMouseEnter={(_, index) => onHighlight(slices[index]?.key ?? null)}
          onMouseLeave={() => onHighlight(null)}
          onClick={(_, index) => {
            const path = slices[index]?.path;
            if (path) onOpen(path);
          }}
        >
          {slices.map((entry) => {
            const isHighlighted = entry.key === highlightedKey;

            return (
              <Cell
                key={entry.key}
                fill={entry.fill}
                // A gap in the color of the page between the slices.
                stroke="var(--color-slate-50)"
                strokeWidth={slices.length > 1 ? 1.5 : 0}
                style={{
                  cursor: entry.path ? "pointer" : undefined,
                  opacity: highlightedKey === null || isHighlighted ? 1 : 0.35,
                  transition: "opacity 150ms",
                }}
              />
            );
          })}
        </Pie>
        <SliceLabels entries={slices} />
      </PieChart>
    </ChartContainer>
  );
}

/** The share of every slice, in a much darker shade of its color. */
function SliceLabels({ entries }: { entries: BudgetEntry[] }) {
  const plotArea = usePlotArea();
  if (!plotArea) return null;

  const { x, y, width, height } = plotArea;
  const radius = (Math.min(width, height) / 2) * PIE_RADIUS;
  const slices = getSlices(entries);
  const labels = layoutSliceLabels(
    entries.map((entry) => slices.get(entry.key)!),
    radius,
  );

  return (
    // Above the slices, which the chart draws after its other content.
    <ZIndexLayer zIndex={DefaultZIndexes.label}>
      <g
        className="pointer-events-none font-semibold"
        textAnchor="middle"
        transform={`translate(${x + width / 2} ${y + height / 2})`}
      >
        {entries.map((entry, index) => {
          const label = labels[index]!;

          return (
            <text
              key={entry.key}
              x={label.radius * Math.sin(label.angle)}
              y={-label.radius * Math.cos(label.angle)}
              dominantBaseline="central"
              fontSize={label.fontSize}
              style={{ fill: `oklch(from ${entry.fill} 0.21 c h)` }}
            >
              {label.text}
            </text>
          );
        })}
      </g>
    </ZIndexLayer>
  );
}

type SliceLabel = {
  text: string;
  fontSize: number;
  /** Clockwise from the top, in radians. */
  angle: number;
  /** Distance from the center of the circle. */
  radius: number;
};

/**
 * Puts every label into its slice: in the middle if it fits there, else closer
 * to the edge and smaller. Labels of even smaller slices go around the circle.
 */
function layoutSliceLabels(slices: Slice[], radius: number): SliceLabel[] {
  const labels = slices.map((slice) => {
    const percent = Math.round(slice.size * 100);
    const text = percent === 0 ? "< 1 %" : `${percent} %`;
    const angle = (slice.start + slice.size / 2) * 2 * Math.PI;

    for (const fontSize of [13, 12, 11, 10]) {
      const { along, across } = getLabelExtent(text, fontSize, angle);
      const outermost = radius - along / 2 - 4;
      for (const distance of [radius / 2, radius * 0.65, outermost]) {
        // The slice is narrowest at the end of the label near the center.
        const inner = Math.min(distance, outermost) - along / 2;
        const available =
          slice.size < 0.5
            ? 2 * inner * Math.tan(slice.size * Math.PI)
            : Infinity;
        if (inner > 0 && available >= across + 1) {
          return {
            text,
            fontSize,
            angle,
            radius: Math.min(distance, outermost),
            isOutside: false,
          };
        }
      }
    }

    const fontSize = 11;
    const { along } = getLabelExtent(text, fontSize, angle);
    return {
      text,
      fontSize,
      angle,
      // Leaves room for the slice to grow when it is highlighted.
      radius: radius * HIGHLIGHT_SCALE + along / 2 + 2,
      isOutside: true,
    };
  });

  // Push labels around the circle apart until none of them overlap.
  const outside = labels.filter((label) => label.isOutside);
  for (let round = 0; round < 50; round++) {
    for (let index = 1; index < outside.length; index++) {
      const a = outside[index - 1]!;
      const b = outside[index]!;
      const width =
        (getLabelExtent(a.text, a.fontSize, a.angle).across +
          getLabelExtent(b.text, b.fontSize, b.angle).across) /
          2 +
        3;
      const overlap =
        width / Math.min(a.radius, b.radius) - (b.angle - a.angle);
      if (overlap > 0) {
        a.angle -= overlap / 2;
        b.angle += overlap / 2;
      }
    }
  }

  return labels;
}

/** Size of a horizontal label along the radius at an angle and across it. */
function getLabelExtent(text: string, fontSize: number, angle: number) {
  // Widths of the characters relative to the font size.
  const digits = text.replace(/\D/g, "").length;
  const width = fontSize * (digits * 0.62 + (text.startsWith("<") ? 2 : 1.1));
  const height = fontSize * 0.75;
  const sin = Math.abs(Math.sin(angle));
  const cos = Math.abs(Math.cos(angle));

  return {
    along: width * sin + height * cos,
    across: width * cos + height * sin,
  };
}

function getHref(path: string): string {
  return `/item/${path}`;
}

function formatShare(value: number, total: number): string {
  if (!total) return "–";

  const percent = (value / total) * 100;
  // Would be rounded to zero.
  return percent > 0 && percent < 0.05
    ? "< 0,1 %"
    : CurrencyUtils.formatPercent(percent);
}

export default function ComponentAsPage() {
  return null;
}
