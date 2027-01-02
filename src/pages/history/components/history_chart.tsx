import React from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  type ChartConfig,
} from "~/components/ui/chart";
import CurrencyUtils from "~/lib/currency_utils";
import type { YearValue } from "~/server/budget";

/** One colored band of the chart. */
export type ChartPart = {
  key: string;
  label: string;
  color: string;
  /** Undefined for parts without a page of their own. */
  href?: string;
  points: YearValue[];
};

type Row = {
  date: string;
  value: number;
  /** In the order of the parts. Null where a part has nothing to show. */
  parts: (number | null)[];
};

const CHART_CONFIG = {} satisfies ChartConfig;

const INACTIVE_COLOR = "#cbd5e1";

const getYear = (date: unknown) =>
  new Date(String(date)).toLocaleDateString("de-DE", { year: "numeric" });

/**
 * The yearly values of an item as a line. With `parts`, the area below the line
 * is split into one band per part, and the part pointed at is highlighted.
 */
export const HistoryChart = ({
  points,
  parts,
  label,
  unit,
  highlightedKey,
  onHighlight,
  onOpen,
}: {
  points: YearValue[];
  /** From bottom to top. */
  parts: ChartPart[];
  label: string;
  unit: "euro" | "percent";
  highlightedKey: string | null;
  onHighlight: (key: string | null) => void;
  onOpen: (href: string) => void;
}) => {
  const rows = React.useMemo(() => buildRows(points, parts), [points, parts]);
  const touchedKey = React.useRef<string | null>(null);

  // The highlighted part can also be one that only the circles show.
  const highlightedIndex = parts.findIndex(({ key }) => key === highlightedKey);

  const formatValue = (value: number) =>
    unit === "percent"
      ? CurrencyUtils.formatPercent(value)
      : CurrencyUtils.formatBudgetValue(value);

  const handleClick = (part: ChartPart, event: React.MouseEvent) => {
    // Touch screens cannot hover: the first tap shows the values of a part,
    // the second one opens it.
    const { pointerType } = event.nativeEvent as PointerEvent;
    if (pointerType === "touch" && touchedKey.current !== part.key) {
      touchedKey.current = part.key;
      return;
    }
    if (part.href) onOpen(part.href);
  };

  return (
    <ChartContainer
      config={CHART_CONFIG}
      // Only the bands react to the pointer, not the lines on top of them.
      // Its layers take focus on a click, which would draw a frame around them.
      className="aspect-auto h-[300px] w-full [&_.recharts-active-dot]:pointer-events-none [&_.recharts-area-curve]:pointer-events-none [&_.recharts-line]:pointer-events-none [&_g]:outline-none"
    >
      <ComposedChart
        accessibilityLayer
        data={rows}
        margin={{
          top: 24,
          left: 0,
          right: 32,
          bottom: 8,
        }}
      >
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="date"
          // Like in a line chart: the first year starts at the axis.
          scale="point"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={32}
          interval="preserveStartEnd"
          tickFormatter={getYear}
        />
        <YAxis
          width={100}
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          tickFormatter={(value) => formatValue(Number(value))}
        />
        <ChartTooltip
          content={({ active, payload }) => {
            const row = payload?.[0]?.payload as Row | undefined;
            if (!active || !row) return null;

            const part = parts[highlightedIndex];

            return (
              <div className="border-border/50 bg-background grid max-w-52 gap-1.5 border px-2.5 py-1.5 text-xs shadow-xl sm:max-w-72">
                <div className="font-medium">{getYear(row.date)}</div>
                {part ? (
                  <TooltipRow
                    color={part.color}
                    label={part.label}
                    value={formatValue(row.parts[highlightedIndex] ?? 0)}
                  />
                ) : null}
                <TooltipRow
                  color="var(--foreground)"
                  label={label}
                  value={formatValue(row.value)}
                />
              </div>
            );
          }}
        />
        {parts.map((part, index) => {
          const isHighlighted = index === highlightedIndex;
          const isInactive = highlightedIndex !== -1 && !isHighlighted;
          const color = isInactive ? INACTIVE_COLOR : part.color;

          return (
            <Area
              key={part.key}
              dataKey={`parts.${index}`}
              stackId="parts"
              type="linear"
              fill={color}
              fillOpacity={isHighlighted ? 0.85 : isInactive ? 0.3 : 0.55}
              stroke={color}
              strokeWidth={1.5}
              activeDot={false}
              isAnimationActive={false}
              style={{ cursor: part.href ? "pointer" : undefined }}
              onMouseEnter={() => onHighlight(part.key)}
              onMouseLeave={() => {
                touchedKey.current = null;
                onHighlight(null);
              }}
              onClick={(_, event) =>
                handleClick(part, event as unknown as React.MouseEvent)
              }
            />
          );
        })}
        <Line
          dataKey="value"
          // Straight lines, so that a part without spending stays invisible
          // and the total runs exactly along the upper edge of the bands.
          type={parts.length > 0 ? "linear" : "monotone"}
          stroke="var(--foreground)"
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ChartContainer>
  );
};

function TooltipRow({
  color,
  label,
  value,
}: {
  color: string;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-2">
      <span
        aria-hidden
        className="mt-0.5 size-2.5 shrink-0"
        style={{ backgroundColor: color }}
      />
      <span
        lang="de"
        className="text-muted-foreground min-w-0 flex-1 break-words hyphens-auto"
      >
        {label}
      </span>
      <span className="font-medium whitespace-nowrap tabular-nums">
        {value}
      </span>
    </div>
  );
}

function buildRows(points: YearValue[], parts: ChartPart[]): Row[] {
  const valuesByPart = parts.map((part) => {
    const valueByTime = new Map(
      part.points.map(({ date, value }) => [date.getTime(), value]),
    );
    const values = points.map(
      ({ date }) => valueByTime.get(date.getTime()) ?? 0,
    );

    // A band of height zero would still draw its line on top of its neighbor.
    // Keep only the zeros that a band grows from or shrinks to.
    return values.map((value, index) =>
      value || values[index - 1] || values[index + 1] ? value : null,
    );
  });

  return points.map(({ date, value }, index) => ({
    date: date.toISOString(),
    value,
    parts: valuesByPart.map((values) => values[index] ?? null),
  }));
}

export default function ComponentAsPage() {
  return null;
}
