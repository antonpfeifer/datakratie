import { Prisma } from "generated/prisma";
import { z } from "zod";

import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";
import { CPI_ITEM_ID } from "~/server/budget";

export type ItemWithValue = {id: number, value: number, label: string};

export const yearsRouter = createTRPCRouter({
    /** Newest date with budget values (not just a price index), or null. */
    latest: publicProcedure.query(async ({ ctx }) => {
        const res = await ctx.db.values.aggregate({
            where: { titles: { item: { not: CPI_ITEM_ID } } },
            _max: { date: true },
        });

        return res._max.date;
    }),

    all: publicProcedure.query(async ({ ctx, input }) => {
        const res = await ctx.db.values.findMany
        ({
            distinct: ["date"],
            select: {
                date: true,
            },
            orderBy: {
                date: "asc",
            },
        });

        return res;
            }),
        });