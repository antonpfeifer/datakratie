"use client";

import * as React from "react";
import { keepPreviousData } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  Cell,
  Pie,
  PieChart,
  Sector,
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

/** The level above an item, of which the item is a share. */
type Parent = { label: string; total: number; slice?: Slice };

/** Where a part lies in the circle, as fractions of it, clockwise from the top. */
type Slice = { start: number; size: number };

/** An item whose parts are shown as one circle and one part of the list. */
type BudgetGroup = {
  itemId: number;
  label: string;
  total: number;
  entries: BudgetEntry[];
  /** Undefined for items at the top level. */
  parent?: Parent;
  /** A related item below the entries that the total does not include. */
  notIncluded?: { path: string; label: string; value: number };
};

/** Everything below an item, next to a line that starts at its name. */
const BRANCH_CLASS = "border-foreground/15 ml-px border-l";

/** Distance of the content from that line. */
const STEP_CLASS = "pl-4 @xl:pl-7";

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
  "#8f6152",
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
      outerRadius={isHighlighted ? outerRadius * 1.06 : outerRadius}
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

type Step = {
  path: string;
  label: string;
  /** Undefined while loading. */
  total?: number;
  parent?: Parent;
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

  const getParent = (index: number): Parent | undefined => {
    const level = levels[index];
    const levelAbove = levels[index - 1];
    const totalAbove = totalsAbove[index - 1]?.data;
    if (!level || !levelAbove || totalAbove === undefined) return undefined;

    const entriesAbove = buildEntries(
      ItemUtils.getId(levelAbove.path),
      partsAbove[index - 1]?.data ?? [],
      totalAbove,
      0,
    );

    return {
      label: levelAbove.label.trim(),
      total: totalAbove,
      slice: getSlices(entriesAbove).get(level.path),
    };
  };
  const stepsAbove = levels.slice(0, -1).map((level, index) => ({
    path: level.path,
    label: level.label.trim(),
    total: totalsAbove[index]?.data,
    parent: getParent(index),
  }));

  const groups: BudgetGroup[] = [
    {
      itemId,
      label: levels.at(-1)?.label.trim() ?? `Item ${itemId}`,
      total,
      entries,
      parent: getParent(levels.length - 1),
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
        <BudgetGroups groups={groups} stepsAbove={stepsAbove} />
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
  stepsAbove,
}: {
  /** The current item, followed by the items shown next to it. */
  groups: BudgetGroup[];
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
        <Staircase steps={stepsAbove}>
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
                        share={formatShare(entry.value, group.total)}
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
  children,
}: {
  steps: Step[];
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
          <LevelAmounts
            total={step.total}
            parent={step.parent}
            // Phones only have room for the share.
            amountClassName="hidden @xl:inline"
          />
        ) : null}
      </div>
      <div className={`${BRANCH_CLASS} ${STEP_CLASS}`}>
        <Staircase steps={stepsBelow}>{children}</Staircase>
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
      <LevelAmounts
        total={group.total}
        parent={group.parent}
        amountClassName={`font-semibold ${isCurrent ? "text-base @xl:text-lg" : "text-base"}`}
      />
    </div>
  );
}

/**
 * The amount of a level of the staircase and its share of the level above, in
 * the same columns as the amounts and shares of the rows.
 */
function LevelAmounts({
  total,
  parent,
  amountClassName,
}: {
  total: number;
  parent?: Parent;
  amountClassName: string;
}) {
  const share = parent ? formatShare(total, parent.total) : undefined;

  return (
    <span
      className="ml-auto flex shrink-0 items-baseline gap-3"
      title={parent ? `${share} von „${parent.label}“` : undefined}
    >
      <AmountColumns
        amount={
          <span className={amountClassName}>
            {CurrencyUtils.formatBudgetValue(total)}
          </span>
        }
        detail={
          parent ? (
            <>
              {share}
              <span className="sr-only"> von {parent.label}</span>
            </>
          ) : undefined
        }
      />
      <SlicePie slice={parent?.slice} />
    </span>
  );
}

/**
 * A tiny copy of the circle that only shows one slice, at the same place. Takes
 * up the same space without a slice, so that the columns line up.
 */
function SlicePie({
  slice,
  fill = "var(--muted-foreground)",
}: {
  slice?: Slice;
  fill?: string;
}) {
  if (!slice) return <span aria-hidden className="w-6 shrink-0" />;

  return (
    <svg
      aria-hidden
      viewBox="0 0 20 20"
      className="size-6 shrink-0 -rotate-90 self-center"
    >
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
        strokeDasharray={`${slice.size} 1`}
        strokeDashoffset={-slice.start}
      />
    </svg>
  );
}

/** An amount and its detail, stacked on phones to leave room for long names. */
function AmountColumns({
  amount,
  detail,
}: {
  amount: React.ReactNode;
  detail?: React.ReactNode;
}) {
  return (
    <span className="flex shrink-0 flex-col text-right tabular-nums @xl:flex-row @xl:items-baseline @xl:gap-3">
      {/* Not wrapped, so that a hidden amount takes up no line. */}
      {amount}
      <span className="text-muted-foreground @xl:w-14">{detail}</span>
    </span>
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
            <div className="text-muted-foreground mb-2 text-center text-xs whitespace-nowrap @xl:text-sm">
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
  share,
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
  share?: string;
  /** Undefined for rows that are no part of the circle. */
  fill?: string;
  /** Undefined for rows without a slice in the circle. */
  slice?: Slice;
  /** Undefined for entries without a page of their own. */
  href?: string;
  isHighlighted: boolean;
}) {
  const className = `flex items-center gap-3 py-2.5 pr-2 transition-colors ${STEP_CLASS} ${isHighlighted ? "bg-foreground/5" : ""}`;
  const content = (
    <>
      <span
        aria-hidden
        className={`size-3 shrink-0 rounded-xs ${fill ? "" : "border-foreground/30 border"}`}
        style={{ backgroundColor: fill }}
      />
      <span lang="de" className="min-w-0 flex-1 break-words hyphens-auto">
        {label}
        {note ? (
          <span className="text-muted-foreground block text-xs">{note}</span>
        ) : null}
      </span>
      <AmountColumns
        amount={CurrencyUtils.formatBudgetValue(value)}
        detail={share}
      />
      <SlicePie slice={slice} fill={fill} />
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
    <ChartContainer config={CHART_CONFIG} className="aspect-square w-full">
      <PieChart margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
        <Pie
          data={slices}
          dataKey="value"
          nameKey="label"
          // Relative to the container, so that circles can be compared.
          outerRadius="92%"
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
      </PieChart>
    </ChartContainer>
  );
}

function getHref(path: string): string {
  return `/item/${path}`;
}

function formatShare(value: number, total: number): string {
  return total ? CurrencyUtils.formatPercent((value / total) * 100) : "–";
}

export default function ComponentAsPage() {
  return null;
}
