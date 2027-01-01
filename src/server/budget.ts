import { Prisma, type PrismaClient } from "generated/prisma";

/** Item that holds the consumer price index (2020 = 100, stored times 10). */
export const CPI_ITEM_ID = 14050105;

/**
 * Matches spending rows of "values" v and leaves out revenue.
 *
 * Title ids end in the official five-digit title number, whose first digit is
 * 0-3 for revenue and 4-9 for spending. `is_expense` says the same, except for
 * 2023, where the import marked every row as revenue.
 */
export const isSpending = Prisma.sql`v.title % 100000 >= 40000`;

export type YearValue = { date: Date; value: number };

/** Yearly spending of an item including everything below it. */
export async function getSpendingByYear(
  db: PrismaClient,
  itemId: number,
): Promise<YearValue[]> {
  const rows = await db.$queryRaw<{ date: Date; value: unknown }[]>(Prisma.sql`
    WITH RECURSIVE tree AS (
      SELECT i.id FROM items i WHERE i.id = ${itemId}
      UNION ALL
      SELECT c.id FROM items c JOIN tree t ON c.parent = t.id
    )
    SELECT v.date, COALESCE(SUM(v.should), 0) AS value
    FROM tree t
    JOIN titles ti ON ti.item = t.id
    JOIN "values" v ON v.title = ti.id
    WHERE ${isSpending}
    GROUP BY v.date
    ORDER BY v.date;`);

  return rows.map((row) => ({
    date: new Date(row.date),
    value: Number(row.value),
  }));
}

/** Consumer price index per year, oldest first. */
export async function getPriceIndex(db: PrismaClient): Promise<YearValue[]> {
  const rows = await db.values.findMany({
    where: { titles: { item: CPI_ITEM_ID } },
    select: { date: true, should: true },
    orderBy: { date: "asc" },
  });

  return rows.map((row) => ({ date: row.date, value: Number(row.should ?? 0) }));
}

/**
 * Combines each year with the same year of `reference`. Years without a usable
 * reference value are left out, because showing them unchanged would mix units.
 */
export function combineByYear(
  values: YearValue[],
  reference: YearValue[],
  combine: (value: number, reference: number) => number,
): { points: YearValue[]; omittedYears: number[] } {
  const referenceByYear = new Map(
    reference.map((entry) => [entry.date.getUTCFullYear(), entry.value]),
  );
  const points: YearValue[] = [];
  const omittedYears: number[] = [];

  for (const { date, value } of values) {
    const year = date.getUTCFullYear();
    const referenceValue = referenceByYear.get(year);
    if (referenceValue) {
      points.push({ date, value: combine(value, referenceValue) });
    } else {
      omittedYears.push(year);
    }
  }

  return { points, omittedYears };
}
