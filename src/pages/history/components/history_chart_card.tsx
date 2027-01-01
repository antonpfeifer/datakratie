import { useState, type ChartModifier, type Item } from "~/hooks/useState";
import type { History } from "~/server/api/routers/values";
import { api } from "~/utils/api";
import { ChartModifiers } from "./chart_modifiers";
import { HistoryChart } from "./history_chart";

export const HistoryChartCard = ({ item }: { item: Item | null }) => {
  const modifier = useState((state) => state.modifier);

  const chartQuery = api.values.history.useQuery(
    {
      item: item?.id ?? 0,
      modifier:
        modifier?.type === "relative"
          ? { type: "relative", item: modifier.item.id }
          : modifier,
    },
    { enabled: item !== null },
  );

  if (!item) {
    return <></>;
  }

  const history = chartQuery.data;
  const chartData =
    history?.points.map(({ date, value }) => ({
      date: date.toISOString(),
      value,
    })) ?? [];

  return (
    <div className="flex flex-col gap-4 pt-10 pb-20">
      <ChartModifiers />
      {chartQuery.isLoading ? (
        <p className="text-muted-foreground text-sm">Lade Verlauf…</p>
      ) : chartQuery.isError ? (
        <p className="text-muted-foreground text-sm">
          Der Verlauf konnte nicht geladen werden.
        </p>
      ) : !history || chartData.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Keine Werte für diesen Posten gefunden.
        </p>
      ) : (
        <>
          <p className="text-muted-foreground text-sm">
            {describe(history, modifier)}
          </p>
          <HistoryChart
            chartData={chartData}
            tooltipLabel={item.label ?? `Item ${item.id}`}
            unit={history.unit}
          />
        </>
      )}
    </div>
  );
};

function describe(history: History, modifier: ChartModifier | null): string {
  const omitted = history.omittedYears.join(", ");

  if (modifier?.type === "inflation") {
    return (
      `Ausgaben in Preisen von ${history.priceYear}, berechnet nach dem Verbraucherpreisindex.` +
      (omitted ? ` Ohne ${omitted}: noch kein Preisindex vorhanden.` : "")
    );
  }
  if (modifier?.type === "relative") {
    return (
      `Ausgaben im Verhältnis zu „${modifier.item.label}“ (= 100 %).` +
      (omitted ? ` Ohne ${omitted}: keine Vergleichswerte vorhanden.` : "")
    );
  }
  return "Ausgaben pro Jahr, nicht inflationsbereinigt.";
}

export default function ComponentAsPage() {
  return null;
}
