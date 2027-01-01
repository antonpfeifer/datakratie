import { z } from "zod";

import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";
import {
  combineByYear,
  getPriceIndex,
  getSpendingByYear,
  type YearValue,
} from "~/server/budget";

export type History = {
  points: YearValue[];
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
      const spending = await getSpendingByYear(ctx.db, input.item);

      if (input.modifier?.type === "inflation") {
        const priceIndex = await getPriceIndex(ctx.db);
        const latest = priceIndex.at(-1);

        return {
          ...combineByYear(
            spending,
            priceIndex,
            (value, index) => (value * (latest?.value ?? 0)) / index,
          ),
          unit: "euro",
          priceYear: latest?.date.getUTCFullYear() ?? null,
        };
      }

      if (input.modifier?.type === "relative") {
        return {
          ...combineByYear(
            spending,
            await getSpendingByYear(ctx.db, input.modifier.item),
            (value, reference) => (value / reference) * 100,
          ),
          unit: "percent",
          priceYear: null,
        };
      }

      return {
        points: spending,
        omittedYears: [],
        unit: "euro",
        priceYear: null,
      };
    }),
});
