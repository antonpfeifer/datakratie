"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  Cell,
  LabelList,
  Pie,
  PieChart,
  Sector,
  type PieSectorShapeProps,
} from "recharts";
import { ChevronRight } from "lucide-react";

import { ChartContainer, type ChartConfig } from "../../../components/ui/chart";
import { api } from "~/utils/api";
import type { ItemWithValue } from "~/server/api/routers/items";

import CurrencyUtils from "~/lib/currency_utils";

export const description = "A pie chart with a label list";

/** The regular budget. Its page also shows the special funds next to it. */
const BUDGET_ITEM_ID = 0;
const SPECIAL_FUNDS_ITEM_ID = 1;

/** Smallest share whose percentage still fits into its pie slice. */
const MIN_LABELED_SHARE = 0.05;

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

/** An item whose parts are shown as one circle and one part of the list. */
type BudgetGroup = {
  itemId: number;
  label: string;
  total: number;
  entries: BudgetEntry[];
};

const EMPTY_ITEM_VALUES: ItemWithValue[] = [];

const CHART_CONFIG = {} satisfies ChartConfig;

const pieColors = [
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
  const options = { enabled: enabled && Boolean(date) };
  const childrenQuery = api.items.childrenWithValues.useQuery(input, options);
  const totalQuery = api.values.byItemAtDate.useQuery(input, options);

  const children = childrenQuery.data ?? EMPTY_ITEM_VALUES;
  const total = totalQuery.data;
  const entries = React.useMemo(
    () => buildEntries(itemId, children, total, firstColor),
    [itemId, children, total, firstColor],
  );

  return { entries, total };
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

export function BudgetPieChart({ itemId }: { itemId: number }) {
  const router = useRouter();
  const { rootId } = router.query;

  const parsedRootId =
    typeof rootId === "string" ? parseInt(rootId, 10) : itemId;
  const rootItemId = !isNaN(parsedRootId) ? parsedRootId : itemId;
  const hasRoot = rootItemId !== itemId;

  const itemQuery = api.items.byId.useQuery({ id: itemId });
  const rootItemQuery = api.items.byId.useQuery(
    { id: rootItemId },
    { enabled: hasRoot },
  );
  const itemLabel = itemQuery.data?.label ?? `Item ${itemId}`;

  // Use the newest year with data, not today's: the budget for the current
  // year may not have been imported yet.
  const latestDateQuery = api.years.latest.useQuery();
  const budgetDate = latestDateQuery.data;

  const { entries, total } = useBudgetEntries(itemId, budgetDate);
  const rootTotalQuery = api.values.byItemAtDate.useQuery(
    { item: rootItemId, date: budgetDate ?? new Date(0) },
    { enabled: hasRoot && Boolean(budgetDate) },
  );

  const showsFunds = itemId === BUDGET_ITEM_ID;
  const funds = useBudgetEntries(SPECIAL_FUNDS_ITEM_ID, budgetDate, {
    enabled: showsFunds,
    // Both circles share one list, so no color should appear twice.
    firstColor: entries.length,
  });

  const groups: BudgetGroup[] = [];
  if (total !== undefined && entries.length > 0) {
    groups.push({ itemId, label: itemLabel, total, entries });
  }
  if (showsFunds && funds.total !== undefined && funds.entries.length > 0) {
    groups.push({
      itemId: SPECIAL_FUNDS_ITEM_ID,
      label: "Sondervermögen",
      total: funds.total,
      entries: funds.entries,
    });
  }

  const year = budgetDate?.getUTCFullYear();
  const caption =
    hasRoot && total !== undefined && rootTotalQuery.data
      ? `Geplante Ausgaben ${year} · ${formatShare(total, rootTotalQuery.data)} von „${rootItemQuery.data?.label.trim() ?? ""}“`
      : `Geplante Ausgaben ${year}`;

  return (
    <div>
      <div className="pt-15 pb-10 text-center">
        <h2
          lang="de"
          className="font-serif text-4xl leading-none font-semibold tracking-tight break-words hyphens-auto md:text-5xl"
        >
          {itemLabel}
        </h2>
        {/* Items without parts have no circle that could show their amount. */}
        {total === undefined ? (
          <div className="text-muted-foreground mt-2 text-lg">Lade...</div>
        ) : entries.length === 0 ? (
          <>
            <div className="mt-2 text-lg font-semibold tabular-nums">
              {CurrencyUtils.formatBudgetValue(total)}
            </div>
            <div className="text-muted-foreground text-sm">{caption}</div>
          </>
        ) : null}
      </div>
      {groups.length > 0 && (!showsFunds || funds.total !== undefined) ? (
        <BudgetGroups
          // Forget the highlighted entry when the item changes.
          key={itemId}
          groups={groups}
          caption={caption}
          rootItemId={hasRoot ? rootItemId : undefined}
        />
      ) : null}
    </div>
  );
}

/**
 * One circle per group and a single list of all entries. Pointing at an entry
 * highlights it in both, a click opens its page.
 */
function BudgetGroups({
  groups,
  caption,
  rootItemId,
}: {
  groups: BudgetGroup[];
  /** Says what the amounts are. */
  caption: string;
  /** The item whose share is shown on the next page, by default the group. */
  rootItemId?: number;
}) {
  const router = useRouter();
  const [highlightedKey, setHighlightedKey] = React.useState<string | null>(
    null,
  );
  const hasSeveral = groups.length > 1;
  const largestTotal = Math.max(...groups.map((group) => group.total));

  const getHref = (group: BudgetGroup, path: string) =>
    `/item/${path}?rootId=${rootItemId ?? group.itemId}`;

  return (
    <div
      className={`grid grid-cols-[minmax(0,1fr)] gap-8 md:items-center ${
        hasSeveral
          ? "md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"
          : "md:grid-cols-[minmax(0,400px)_minmax(0,1fr)]"
      }`}
    >
      <div
        className={`mx-auto w-full ${hasSeveral ? "max-w-[520px]" : "max-w-[400px]"}`}
      >
        <div className="flex items-end gap-6">
          {groups.map((group) => (
            // The area shows the amount, so the width grows with its square root.
            <div
              key={group.itemId}
              className="min-w-0"
              style={{ flex: `${Math.sqrt(group.total / largestTotal)} 1 0%` }}
            >
              <div className="mb-1 text-center whitespace-nowrap">
                {hasSeveral ? (
                  <div className="text-xs sm:text-sm">{group.label}</div>
                ) : null}
                <div className="text-sm font-semibold tabular-nums sm:text-lg">
                  {CurrencyUtils.formatBudgetValue(group.total)}
                </div>
              </div>
              <BudgetPie
                entries={group.entries}
                highlightedKey={highlightedKey}
                onHighlight={setHighlightedKey}
                onOpen={(path) => void router.push(getHref(group, path))}
              />
            </div>
          ))}
        </div>
        <p className="text-muted-foreground mt-2 text-center text-xs text-balance">
          {caption}
          {hasSeveral ? (
            <>
              . Die Flächen der Kreise zeigen die Beträge im gleichen Maßstab.
              Nicht enthalten sind zum Beispiel die Beiträge an die EU:{" "}
              <Link href="/item/02" className="underline underline-offset-2">
                Weitere Nebenpläne
              </Link>
            </>
          ) : null}
        </p>
      </div>

      <div className="text-sm" onMouseLeave={() => setHighlightedKey(null)}>
        {groups.map((group, index) => (
          <section key={group.itemId} className={index > 0 ? "mt-6" : ""}>
            {hasSeveral ? (
              <div className="border-foreground flex items-baseline gap-2 border-b px-3 pb-1.5 font-semibold sm:gap-3">
                <h3 className="min-w-0 flex-1 font-serif text-lg">
                  {group.label}
                </h3>
                <span className="tabular-nums">
                  {CurrencyUtils.formatBudgetValue(group.total)}
                </span>
                {/* Keeps the amounts in line with those of the rows. */}
                <span aria-hidden className="hidden w-14 sm:block" />
                <span aria-hidden className="w-4" />
              </div>
            ) : null}
            <ul className="divide-y">
              {group.entries.map((entry) => (
                <BudgetRow
                  key={entry.key}
                  entry={entry}
                  total={group.total}
                  href={entry.path ? getHref(group, entry.path) : undefined}
                  isHighlighted={entry.key === highlightedKey}
                  onHighlight={setHighlightedKey}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

type HighlightProps = {
  onHighlight: (key: string | null) => void;
};

function BudgetRow({
  entry,
  total,
  href,
  isHighlighted,
  onHighlight,
}: HighlightProps & {
  entry: BudgetEntry;
  total: number;
  /** Undefined for entries without a page of their own. */
  href?: string;
  isHighlighted: boolean;
}) {
  const className = `flex items-center gap-2 px-3 py-2 sm:gap-3 ${isHighlighted ? "bg-muted" : ""}`;
  const content = (
    <>
      <span
        aria-hidden
        className="size-3 shrink-0"
        style={{ backgroundColor: entry.fill }}
      />
      <span lang="de" className="min-w-0 flex-1 break-words hyphens-auto">
        {entry.label}
      </span>
      {/* Stacked on phones to leave room for long names. */}
      <span className="flex shrink-0 flex-col text-right tabular-nums sm:flex-row sm:gap-3">
        <span>{CurrencyUtils.formatBudgetValue(entry.value)}</span>
        <span className="text-muted-foreground sm:w-14">
          {formatShare(entry.value, total)}
        </span>
      </span>
      {href ? (
        <ChevronRight
          aria-hidden
          className="text-muted-foreground size-4 shrink-0"
        />
      ) : (
        <span aria-hidden className="w-4 shrink-0" />
      )}
    </>
  );

  return (
    <li onMouseEnter={() => onHighlight(entry.key)}>
      {href ? (
        <Link
          href={href}
          className={className}
          onFocus={() => onHighlight(entry.key)}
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
  // A pie cannot show negative amounts, so they only appear in the list.
  const slices = React.useMemo(() => {
    const positive = entries.filter((entry) => entry.value > 0);
    const sum = positive.reduce((total, entry) => total + entry.value, 0);

    return positive.map((entry) => ({
      ...entry,
      shareLabel:
        entry.value / sum >= MIN_LABELED_SHARE
          ? `${Math.round((entry.value / sum) * 100)} %`
          : "",
    }));
  }, [entries]);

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
                stroke={isHighlighted ? "var(--foreground)" : undefined}
                strokeWidth={isHighlighted ? 2 : 0}
                style={{
                  cursor: entry.path ? "pointer" : undefined,
                  opacity: isHighlighted ? 1 : 0.75,
                }}
              />
            );
          })}
          <LabelList
            dataKey="shareLabel"
            className="fill-foreground"
            stroke="none"
            fontSize={12}
            style={{ pointerEvents: "none" }}
          />
        </Pie>
      </PieChart>
    </ChartContainer>
  );
}

function formatShare(value: number, total: number): string {
  return total ? CurrencyUtils.formatPercent((value / total) * 100) : "–";
}

export default function ComponentAsPage() {
  return null;
}
