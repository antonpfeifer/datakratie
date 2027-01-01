import { z } from "zod";

import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";
import {
  combineByYear,
  getPriceIndex,
  getSpendingByPart,
  getSpendingByYear,
  type YearValue,
} from "~/server/budget";

export type HistoryPart = {
  /** Path and label are null for spending booked directly on the item. */
  path: string | null;
  label: string | null;
  points: YearValue[];
};

export type History = {
  points: YearValue[];
  /** The same values split into the item's parts, largest part first. */
  parts: HistoryPart[];
  /** Years with spending that the modifier has no reference value for. */
  omittedYears: number[];
  unit: "euro" | "percent";
  /** Year whose prices the values are in, if adjusted for inflation. */
  priceYear: number | null;
};

export const valuesRouter = createTRPCRouter({
  /** Spending of an item in one year, including everything below it. */
  byItemAtDate: publicProcedure
    .input(z.object({ item: z.number().int().nonnegative(), date: z.date() }))
    .query(async ({ ctx, input }) => {
      const spending = await getSpendingByYear(ctx.db, input.item);

      return (
        spending.find((entry) => entry.date.getTime() === input.date.getTime())
          ?.value ?? 0
      );
    }),

  byTitles: publicProcedure
    .input(z.object({ titles: z.array(z.number()) }))
    .query(async ({ ctx, input }) => {
      const results = await ctx.db.values.groupBy({
        by: ["date"],
        where: {
          title: {
            in: input.titles,
          },
        },
        _sum: {
          should: true,
        },
      });

      return results.map((res) => ({
        date: res.date,
        value: res._sum.should,
      }));
    }),

  /** Yearly spending of an item, optionally adjusted by one modifier. */
  history: publicProcedure
    .input(
      z.object({
        item: z.number().int().nonnegative(),
        modifier: z
          .discriminatedUnion("type", [
            z.object({ type: z.literal("inflation") }),
            z.object({
              type: z.literal("relative"),
              item: z.number().int().nonnegative(),
            }),
          ])
          .nullable(),
      }),
    )
    .query(async ({ ctx, input }): Promise<History> => {
      const [spending, parts] = await Promise.all([
        getSpendingByYear(ctx.db, input.item),
        getSpendingByPart(ctx.db, input.item),
      ]);

      /** Applies the same change to the item and to each of its parts. */
      const combineAll = (
        reference: YearValue[],
        combine: (value: number, reference: number) => number,
      ) => ({
        ...combineByYear(spending, reference, combine),
        parts: parts.map(({ path, label, spending }) => ({
          path,
          label,
          points: combineByYear(spending, reference, combine).points,
        })),
      });

      if (input.modifier?.type === "inflation") {
        const priceIndex = await getPriceIndex(ctx.db);
        const latest = priceIndex.at(-1);

        return {
          ...combineAll(
            priceIndex,
            (value, index) => (value * (latest?.value ?? 0)) / index,
          ),
          unit: "euro",
          priceYear: latest?.date.getUTCFullYear() ?? null,
        };
      }

      if (input.modifier?.type === "relative") {
        return {
          ...combineAll(
            await getSpendingByYear(ctx.db, input.modifier.item),
            (value, reference) => (value / reference) * 100,
          ),
          unit: "percent",
          priceYear: null,
        };
      }

      return {
        points: spending,
        parts: parts.map(({ path, label, spending }) => ({
          path,
          label,
          points: spending,
        })),
        omittedYears: [],
        unit: "euro",
        priceYear: null,
      };
    }),
});
