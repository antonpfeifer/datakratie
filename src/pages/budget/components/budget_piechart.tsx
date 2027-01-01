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

import { ChartContainer, type ChartConfig } from "../../../components/ui/chart";
import { Button } from "../../../components/ui/button";
import { api } from "~/utils/api";
import type { ItemWithValue } from "~/server/api/routers/items";

import CurrencyUtils from "~/lib/currency_utils";

export const description = "A pie chart with a label list";

/** The regular budget. Its page also shows the special funds next to it. */
const BUDGET_ITEM_ID = 0;
const SPECIAL_FUNDS_ITEM_ID = 1;

/** Smallest share whose percentage still fits into its pie slice. */
const MIN_LABELED_SHARE = 0.05;

/** Key and color of the amount that is booked directly on the parent item. */
const REMAINDER_KEY = "remainder";
const REMAINDER_COLOR = "#94a3b8";

type BudgetEntry = {
  key: string;
  /** Undefined for the remainder, which has no page of its own. */
  path?: string;
  label: string;
  description: string;
  value: number;
  fill: string;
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
  selectedKey?: string;
};

const renderPieSlice = (props: PieSliceProps) => {
  const isSelected = props.payload?.key === props.selectedKey;
  const outerRadius = Number(props.outerRadius ?? 0);

  return (
    <Sector
      {...props}
      outerRadius={isSelected ? outerRadius * 1.06 : outerRadius}
    />
  );
};

/** The parts of an item in a year, largest first, and their total. */
function useBudgetEntries(itemId: number, date: Date | null | undefined) {
  const input = { item: itemId, date: date ?? new Date(0) };
  const childrenQuery = api.items.childrenWithValues.useQuery(input, {
    enabled: Boolean(date),
  });
  const totalQuery = api.values.byItemAtDate.useQuery(input, {
    enabled: Boolean(date),
  });

  const children = childrenQuery.data ?? EMPTY_ITEM_VALUES;
  const total = totalQuery.data;
  const entries = React.useMemo(
    () => buildEntries(children, total),
    [children, total],
  );

  return { entries, total };
}

function buildEntries(
  items: ItemWithValue[],
  total: number | undefined,
): BudgetEntry[] {
  const children = items
    .filter((entry) => entry.value !== 0)
    .sort((a, b) => b.value - a.value)
    .map((entry, index) => ({
      key: entry.path,
      path: entry.path,
      label: entry.label.trim(),
      description: entry.description,
      value: entry.value,
      fill: pieColors[index % pieColors.length]!,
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
          key: REMAINDER_KEY,
          label: "Nicht weiter aufgeschlüsselt",
          description:
            "Ausgaben, die keinem der anderen Unterposten zugeordnet sind.",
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

  const itemQuery = api.items.byId.useQuery({ id: itemId });
  const rootItemQuery = api.items.byId.useQuery(
    { id: rootItemId },
    { enabled: rootItemId !== itemId },
  );

  const itemLabel = itemQuery.data?.label ?? `Item ${itemId}`;
  const rootLabel = rootItemQuery.data?.label ?? itemLabel;

  // Use the newest year with data, not today's: the budget for the current
  // year may not have been imported yet.
  const latestDateQuery = api.years.latest.useQuery();
  const budgetDate = latestDateQuery.data;

  const { entries, total } = useBudgetEntries(itemId, budgetDate);
  const rootTotalQuery = api.values.byItemAtDate.useQuery(
    { item: rootItemId, date: budgetDate ?? new Date(0) },
    { enabled: Boolean(budgetDate) },
  );

  return (
    <div>
      <div className="pt-15 pb-15 text-center">
        <h2
          lang="de"
          className="font-serif text-4xl leading-none font-semibold tracking-tight break-words hyphens-auto md:text-5xl"
        >
          {itemLabel}
        </h2>
        <div className="text-muted-foreground mt-2 text-lg">
          {total === undefined
            ? "Lade..."
            : CurrencyUtils.formatBudgetValue(total)}
        </div>
        {budgetDate ? (
          <div className="text-muted-foreground text-sm">
            Geplante Ausgaben {budgetDate.getUTCFullYear()}
          </div>
        ) : null}
      </div>
      {itemId === BUDGET_ITEM_ID ? (
        <BudgetWithSpecialFunds
          label={itemLabel}
          entries={entries}
          total={total}
          date={budgetDate}
        />
      ) : entries.length > 0 ? (
        <SingleBudget
          // Start with the largest entry again when the item changes.
          key={itemId}
          entries={entries}
          total={total}
          rootItemId={rootItemId}
          rootShare={
            rootItemId !== itemId
              ? { label: rootLabel, total: rootTotalQuery.data }
              : undefined
          }
        />
      ) : null}
    </div>
  );
}

function SingleBudget({
  entries,
  total,
  rootItemId,
  rootShare,
}: {
  entries: BudgetEntry[];
  total: number | undefined;
  rootItemId: number;
  rootShare?: RootShare;
}) {
  const [selectedKey, setSelectedKey] = React.useState<string>();
  const selected = findSelected(entries, selectedKey);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[minmax(0,400px)_minmax(0,1fr)] md:items-center">
      <div className="mx-auto w-full max-w-[400px]">
        <BudgetPie
          entries={entries}
          selectedKey={selected}
          onSelect={setSelectedKey}
        />
      </div>
      <BudgetEntryList
        entries={entries}
        total={total}
        selectedKey={selected}
        onSelect={setSelectedKey}
        rootItemId={rootItemId}
        rootShare={rootShare}
      />
    </div>
  );
}

/**
 * The regular budget and the special funds as two circles whose areas have the
 * same scale, each with its own list.
 */
function BudgetWithSpecialFunds({
  label,
  entries,
  total,
  date,
}: {
  label: string;
  entries: BudgetEntry[];
  total: number | undefined;
  date: Date | null | undefined;
}) {
  const [selectedKey, setSelectedKey] = React.useState<string>();
  const [selectedFundKey, setSelectedFundKey] = React.useState<string>();
  const funds = useBudgetEntries(SPECIAL_FUNDS_ITEM_ID, date);

  if (!total || funds.total === undefined) {
    return null;
  }

  const circles = [
    {
      itemId: BUDGET_ITEM_ID,
      label,
      entries,
      total,
      selectedKey: findSelected(entries, selectedKey),
      onSelect: setSelectedKey,
    },
    {
      itemId: SPECIAL_FUNDS_ITEM_ID,
      label: "Sondervermögen",
      entries: funds.entries,
      total: funds.total,
      selectedKey: findSelected(funds.entries, selectedFundKey),
      onSelect: setSelectedFundKey,
    },
  ].filter((circle) => circle.total > 0);

  return (
    <div className="grid gap-10">
      <div className="mx-auto flex w-full max-w-[640px] items-end gap-6">
        {circles.map((circle) => (
          // The area shows the amount, so the width grows with its square root.
          <div
            key={circle.itemId}
            className="min-w-0"
            style={{ flex: `${Math.sqrt(circle.total / total)} 1 0%` }}
          >
            <BudgetPie
              entries={circle.entries}
              selectedKey={circle.selectedKey}
              onSelect={circle.onSelect}
            />
            <div className="mt-2 text-center text-xs font-semibold whitespace-nowrap sm:text-sm">
              {circle.label}
            </div>
          </div>
        ))}
      </div>
      <div className="text-muted-foreground -mt-4 grid gap-1 text-center text-sm">
        <p>
          Die Flächen der Kreise zeigen die Beträge im gleichen Maßstab.
          Sondervermögen sind eigene Töpfe neben dem Haushalt.
        </p>
        <p>
          Nicht enthalten sind zum Beispiel die Beiträge an die EU:{" "}
          <Link href="/item/02" className="underline underline-offset-2">
            Weitere Nebenpläne
          </Link>
        </p>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-10 md:grid-cols-2 md:items-start">
        {circles.map((circle) => (
          <section key={circle.itemId}>
            <div className="flex items-baseline justify-between gap-3 border-b px-3 pb-2">
              <h3 className="font-serif text-2xl font-semibold">
                {circle.label}
              </h3>
              <span className="tabular-nums">
                {CurrencyUtils.formatBudgetValue(circle.total)}
              </span>
            </div>
            <BudgetEntryList
              entries={circle.entries}
              total={circle.total}
              selectedKey={circle.selectedKey}
              onSelect={circle.onSelect}
              rootItemId={circle.itemId}
            />
          </section>
        ))}
      </div>
    </div>
  );
}

type SelectionProps = {
  entries: BudgetEntry[];
  selectedKey: string | undefined;
  onSelect: (key: string) => void;
};

function BudgetPie({ entries, selectedKey, onSelect }: SelectionProps) {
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
            renderPieSlice({ ...props, selectedKey })
          }
        >
          {slices.map((entry) => {
            const isSelected = entry.key === selectedKey;

            return (
              <Cell
                key={entry.key}
                fill={entry.fill}
                stroke={isSelected ? "var(--foreground)" : undefined}
                strokeWidth={isSelected ? 2 : 0}
                style={{
                  cursor: "pointer",
                  opacity: isSelected ? 1 : 0.75,
                }}
                onClick={() => onSelect(entry.key)}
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

type RootShare = { label: string; total: number | undefined };

function BudgetEntryList({
  entries,
  total,
  selectedKey,
  onSelect,
  rootItemId,
  rootShare,
}: SelectionProps & {
  total: number | undefined;
  rootItemId: number;
  /** Also shows the share of this larger item for the selected entry. */
  rootShare?: RootShare;
}) {
  const router = useRouter();

  const drillDown = (nextParentPath: string) => {
    void router.push({
      pathname: `/item/${nextParentPath}`,
      query: { rootId: rootItemId },
    });
  };

  return (
    <ul className="divide-y text-sm">
      {entries.map((entry) => {
        const isSelected = entry.key === selectedKey;

        return (
          <li key={entry.key} className={isSelected ? "bg-muted/50" : ""}>
            <button
              type="button"
              aria-expanded={isSelected}
              className="hover:bg-muted/50 flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left sm:gap-3"
              onClick={() => onSelect(entry.key)}
            >
              <span
                aria-hidden
                className="size-3 shrink-0"
                style={{ backgroundColor: entry.fill }}
              />
              <span
                lang="de"
                className={`min-w-0 flex-1 break-words hyphens-auto ${isSelected ? "font-semibold" : ""}`}
              >
                {entry.label}
              </span>
              <span className="shrink-0 tabular-nums">
                {CurrencyUtils.formatBudgetValue(entry.value)}
              </span>
              <span className="text-muted-foreground w-12 shrink-0 text-right sm:w-14 tabular-nums">
                {formatShare(entry.value, total)}
              </span>
            </button>
            {isSelected ? (
              <div className="grid gap-2 pr-3 pb-3 pl-9">
                <div>{entry.description}</div>
                {rootShare ? (
                  <div className="text-muted-foreground">
                    {formatShare(entry.value, rootShare.total)} von „
                    {rootShare.label.trim()}“
                  </div>
                ) : null}
                {entry.path ? (
                  <Button
                    type="button"
                    className="w-fit"
                    onClick={() => drillDown(entry.path!)}
                  >
                    Tiefer anzeigen
                  </Button>
                ) : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** The chosen entry, or the largest one if nothing valid is chosen. */
function findSelected(
  entries: BudgetEntry[],
  key: string | undefined,
): string | undefined {
  return (entries.find((entry) => entry.key === key) ?? entries[0])?.key;
}

function formatShare(value: number, total: number | undefined): string {
  return total ? CurrencyUtils.formatPercent((value / total) * 100) : "–";
}

export default function ComponentAsPage() {
  return null;
}
