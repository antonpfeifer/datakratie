import { Prisma } from "generated/prisma";
import { z } from "zod";

import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";

export type ItemWithValue = {id: number, value: number, label: string};

export const yearsRouter = createTRPCRouter({
    /** Newest budget date that has values, or null if there are none. */
    latest: publicProcedure.query(async ({ ctx }) => {
        const res = await ctx.db.values.aggregate({ _max: { date: true } });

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