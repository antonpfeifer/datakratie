import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";
import { CPI_ITEM_ID } from "~/server/budget";

export const yearsRouter = createTRPCRouter({
  /** Dates with budget values (not just a price index), newest first. */
  all: publicProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db.values.groupBy({
      by: ["date"],
      where: { titles: { item: { not: CPI_ITEM_ID } } },
      orderBy: { date: "desc" },
    });

    return rows.map((row) => row.date);
  }),
});
