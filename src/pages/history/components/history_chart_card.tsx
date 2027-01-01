import { keepPreviousData } from "@tanstack/react-query";
import { useState, type Item } from "~/hooks/useState";
import { api } from "~/utils/api";
import { ChartModifiers } from "./chart_modifiers";
import { HistoryChart } from "./history_chart";

export const HistoryChartCard = ({ item }: { item: Item | null }) =>
  // The key keeps the chart of one item from being shown for the next one.
  item ? <HistoryCard key={item.id} item={item} /> : null;

/** The chart with the controls that change it, in one frame. */
function HistoryCard({ item }: { item: Item }) {
  const modifier = useState((state) => state.modifier);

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
  const chartData =
    history?.points.map(({ date, value }) => ({
      date: date.toISOString(),
      value,
    })) ?? [];

  return (
    <section className="bg-card mt-10 mb-20 border">
      <div className="flex flex-col gap-3 border-b p-4">
        <h3 className="font-serif text-2xl font-semibold">Ausgaben pro Jahr</h3>
        <ChartModifiers />
      </div>
      <div
        className={`flex h-[316px] items-center justify-center py-2 ${isUpdating ? "opacity-50" : ""}`}
      >
        {history && chartData.length > 0 ? (
          <HistoryChart
            chartData={chartData}
            tooltipLabel={item.label ?? `Item ${item.id}`}
            unit={history.unit}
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

export default function ComponentAsPage() {
  return null;
}
