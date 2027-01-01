"use client";

import * as React from "react";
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
      outerRadius={isSelected ? outerRadius + 12 : outerRadius}
    />
  );
};

export function BudgetPieChart({ itemId }: { itemId: number }) {
  const router = useRouter();
  const { rootId } = router.query;
  const [selectedKey, setSelectedKey] = React.useState<string>();

  const parsedRootId =
    typeof rootId === "string" ? parseInt(rootId, 10) : itemId;
  const rootItemId = !isNaN(parsedRootId) ? parsedRootId : itemId;
  const currentParentId = itemId;

  const currentParentQuery = api.items.byId.useQuery({ id: currentParentId });

  const rootItemQuery = api.items.byId.useQuery(
    { id: rootItemId },
    { enabled: rootItemId !== currentParentId },
  );

  const currentParentLabel =
    currentParentQuery.data?.label ?? `Item ${currentParentId}`;
  const rootItemLabel = rootItemQuery.data?.label ?? currentParentLabel;

  // Use the newest year with data, not today's: the budget for the current
  // year may not have been imported yet.
  const latestDateQuery = api.years.latest.useQuery();
  const budgetDate = latestDateQuery.data ?? new Date(0);
  const hasBudgetDate = Boolean(latestDateQuery.data);

  const chartQuery = api.items.childrenWithValues.useQuery(
    { item: currentParentId, date: budgetDate },
    { enabled: hasBudgetDate },
  );

  const parentTotalQuery = api.values.byItemAtDate.useQuery(
    { item: currentParentId, date: budgetDate },
    { enabled: hasBudgetDate },
  );

  const rootTotalQuery = api.values.byItemAtDate.useQuery(
    { item: rootItemId, date: budgetDate },
    { enabled: hasBudgetDate },
  );

  const isLoadingTotal =
    latestDateQuery.isLoading || parentTotalQuery.isLoading;

  const rawData = chartQuery.data ?? EMPTY_ITEM_VALUES;
  const parentTotal = parentTotalQuery.data;
  const rootTotal = rootTotalQuery.data ?? 0;

  const entries = React.useMemo<BudgetEntry[]>(() => {
    const children = rawData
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

    if (children.length === 0 || parentTotal === undefined) {
      return children;
    }

    // Spending can also be booked on the parent itself. Show it as its own
    // entry so that the parts add up to the total.
    const remainder =
      parentTotal - children.reduce((sum, entry) => sum + entry.value, 0);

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
  }, [rawData, parentTotal]);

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

  const selectedEntry =
    entries.find((entry) => entry.key === selectedKey) ?? entries[0];

  const drillDown = (nextParentPath: string) => {
    void router.push({
      pathname: `/item/${nextParentPath}`,
      query: { rootId: rootItemId },
    });
  };

  return (
    <div>
      <div className="pt-15 pb-15 text-center">
        <h2 className="font-serif text-4xl leading-none font-semibold tracking-tight md:text-5xl">
          {currentParentLabel}
        </h2>
        <div className="text-muted-foreground mt-2 text-lg">
          {isLoadingTotal
            ? "Lade..."
            : CurrencyUtils.formatBudgetValue(parentTotal ?? 0)}
        </div>
        {latestDateQuery.data ? (
          <div className="text-muted-foreground text-sm">
            Geplante Ausgaben {latestDateQuery.data.getUTCFullYear()}
          </div>
        ) : null}
      </div>
      {entries.length > 0 ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[minmax(0,400px)_minmax(0,1fr)] md:items-center">
          <ChartContainer
            config={CHART_CONFIG}
            className="mx-auto h-[400px] w-full max-w-[400px]"
          >
            <PieChart>
              <Pie
                data={slices}
                dataKey="value"
                nameKey="label"
                startAngle={90}
                endAngle={-270}
                isAnimationActive={false}
                shape={(props: PieSectorShapeProps) =>
                  renderPieSlice({ ...props, selectedKey: selectedEntry?.key })
                }
              >
                {slices.map((entry) => {
                  const isSelected = entry.key === selectedEntry?.key;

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
                      onClick={() => setSelectedKey(entry.key)}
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

          <ul className="divide-y text-sm">
            {entries.map((entry) => {
              const isSelected = entry.key === selectedEntry?.key;

              return (
                <li key={entry.key} className={isSelected ? "bg-muted/50" : ""}>
                  <button
                    type="button"
                    aria-expanded={isSelected}
                    className="hover:bg-muted/50 flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left"
                    onClick={() => setSelectedKey(entry.key)}
                  >
                    <span
                      aria-hidden
                      className="size-3 shrink-0"
                      style={{ backgroundColor: entry.fill }}
                    />
                    <span
                      className={`min-w-0 flex-1 ${isSelected ? "font-semibold" : ""}`}
                    >
                      {entry.label}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {CurrencyUtils.formatBudgetValue(entry.value)}
                    </span>
                    <span className="text-muted-foreground w-14 shrink-0 text-right tabular-nums">
                      {formatShare(entry.value, parentTotal)}
                    </span>
                  </button>
                  {isSelected ? (
                    <div className="grid gap-2 pr-3 pb-3 pl-9">
                      <div>{entry.description}</div>
                      {rootItemId !== currentParentId ? (
                        <div className="text-muted-foreground">
                          {formatShare(entry.value, rootTotal)} von „
                          {rootItemLabel.trim()}“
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
        </div>
      ) : null}
    </div>
  );
}

function formatShare(value: number, total: number | undefined): string {
  return total ? CurrencyUtils.formatPercent((value / total) * 100) : "–";
}

export default function ComponentAsPage() {
  return null;
}
