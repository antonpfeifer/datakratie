import * as React from "react";
import { useRouter } from "next/router";
import { keepPreviousData } from "@tanstack/react-query";
import { Switch } from "~/components/ui/switch";
import { useState, type Item } from "~/hooks/useState";
import { getPartColor, getPartHref, REMAINDER } from "~/lib/budget_parts";
import type { HistoryPart } from "~/server/api/routers/values";
import { api } from "~/utils/api";
import { ChartModifiers } from "./chart_modifiers";
import { HistoryChart, type ChartPart } from "./history_chart";

type HistoryChartCardProps = {
  item: Item | null;
  /**
   * Lets the chart be split into the parts of the item. Their pages open with
   * this item as root.
   */
  partsRootItemId?: number;
};

const NO_PARTS: ChartPart[] = [];

export const HistoryChartCard = ({
  item,
  partsRootItemId,
}: HistoryChartCardProps) =>
  // The key keeps the chart of one item from being shown for the next one.
  item ? (
    <HistoryCard key={item.id} item={item} partsRootItemId={partsRootItemId} />
  ) : null;

/** The chart with the controls that change it, in one frame. */
function HistoryCard({
  item,
  partsRootItemId,
}: HistoryChartCardProps & { item: Item }) {
  const router = useRouter();
  const switchId = React.useId();
  const modifier = useState((state) => state.modifier);
  const showsParts = useState((state) => state.showsParts);
  const setShowsParts = useState((state) => state.setShowsParts);
  const highlightedPart = useState((state) => state.highlightedPart);
  const setHighlightedPart = useState((state) => state.setHighlightedPart);

  const chartQuery = api.values.history.useQuery(
    {
      item: item.id,
      modifier:
        modifier?.type === "relative"
          ? { type: "relative", item: modifier.item.id }
          : modifier,
    },
    // Keep the old chart while the new one loads, so that nothing jumps.
    { placeholderData: keepPreviousData },
  );

  const history = chartQuery.data;
  const isUpdating = chartQuery.isLoading || chartQuery.isPlaceholderData;

  const parts = React.useMemo(
    () =>
      history && partsRootItemId !== undefined
        ? buildParts(item.id, history.parts, partsRootItemId)
        : NO_PARTS,
    [item.id, history, partsRootItemId],
  );

  return (
    <section className="bg-card mt-10 mb-20 border">
      <div className="flex flex-col gap-3 border-b p-4">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <h3 className="font-serif text-2xl font-semibold">
            Ausgaben pro Jahr
          </h3>
          {parts.length > 0 ? (
            <label
              htmlFor={switchId}
              className="flex cursor-pointer items-center gap-2 text-sm"
            >
              Unterposten anzeigen
              <Switch
                id={switchId}
                checked={showsParts}
                onCheckedChange={setShowsParts}
              />
            </label>
          ) : null}
        </div>
        <ChartModifiers />
      </div>
      <div
        className={`flex h-[316px] items-center justify-center py-2 ${isUpdating ? "opacity-50" : ""}`}
      >
        {history && history.points.length > 0 ? (
          <HistoryChart
            points={history.points}
            parts={showsParts ? parts : NO_PARTS}
            label={item.label?.trim() ?? `Item ${item.id}`}
            unit={history.unit}
            highlightedKey={highlightedPart}
            onHighlight={setHighlightedPart}
            onOpen={(href) => void router.push(href)}
          />
        ) : (
          <p className="text-muted-foreground px-4 text-sm">
            {isUpdating
              ? "Lade Verlauf…"
              : history
                ? "Keine Werte für diesen Posten gefunden."
                : "Der Verlauf konnte nicht geladen werden."}
          </p>
        )}
      </div>
    </section>
  );
}

/**
 * The parts in the same order and colors as in the circle, with the amount that
 * is booked directly on the item last. Empty for items without parts.
 */
function buildParts(
  itemId: number,
  history: HistoryPart[],
  rootItemId: number,
): ChartPart[] {
  const used = history.filter(({ points }) =>
    points.some(({ value }) => value),
  );
  const children = used.flatMap(({ path, label, points }) =>
    path === null ? [] : [{ path, label, points }],
  );
  if (children.length === 0) return [];

  const parts: ChartPart[] = children.map(({ path, label, points }, index) => ({
    key: path,
    label: label?.trim() ?? path,
    color: getPartColor(index),
    href: getPartHref(path, rootItemId),
    points,
  }));

  const remainder = used.find(({ path }) => path === null);
  if (remainder) {
    parts.push({
      key: REMAINDER.getKey(itemId),
      label: REMAINDER.label,
      color: REMAINDER.color,
      points: remainder.points,
    });
  }

  return parts;
}

export default function ComponentAsPage() {
  return null;
}
