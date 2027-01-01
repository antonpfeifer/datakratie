import { Prisma, type PrismaClient } from "generated/prisma";

/** Item that holds the consumer price index (2020 = 100, stored times 10). */
export const CPI_ITEM_ID = 14050105;

/**
 * Matches spending rows of "values" v and leaves out revenue.
 *
 * Title ids end in the official five-digit title number, whose first digit is
 * 0-3 for revenue and 4-9 for spending.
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

export type PartSpending = {
  /** Path and label are null for spending booked directly on the item. */
  path: string | null;
  label: string | null;
  spending: YearValue[];
};

/**
 * Yearly spending of an item split into its direct children, each including
 * everything below it. Together they add up to `getSpendingByYear`.
 *
 * Ordered by the spending in the item's newest year, largest first.
 */
export async function getSpendingByPart(
  db: PrismaClient,
  itemId: number,
): Promise<PartSpending[]> {
  const rows = await db.$queryRaw<
    {
      part: number | null;
      path: string | null;
      label: string | null;
      date: Date;
      value: unknown;
    }[]
  >(Prisma.sql`
    WITH RECURSIVE tree AS (
      SELECT i.id, NULL::int AS part FROM items i WHERE i.id = ${itemId}
      UNION ALL
      SELECT c.id, COALESCE(t.part, c.id)
      FROM items c JOIN tree t ON c.parent = t.id
    )
    SELECT t.part, p.path, p.label, v.date, COALESCE(SUM(v.should), 0) AS value
    FROM tree t
    LEFT JOIN items p ON p.id = t.part
    JOIN titles ti ON ti.item = t.id
    JOIN "values" v ON v.title = ti.id
    WHERE ${isSpending}
    GROUP BY t.part, p.path, p.label, v.date
    ORDER BY t.part, v.date;`);

  const parts = new Map<number | null, PartSpending>();
  for (const row of rows) {
    let part = parts.get(row.part);
    if (!part) {
      part =
        row.part === null
          ? { path: null, label: null, spending: [] }
          : {
              path: row.path ?? String(row.part),
              label: row.label ?? `Item ${row.part}`,
              spending: [],
            };
      parts.set(row.part, part);
    }
    part.spending.push({ date: new Date(row.date), value: Number(row.value) });
  }

  const newest = Math.max(...rows.map((row) => new Date(row.date).getTime()));
  const getNewestValue = (part: PartSpending) =>
    part.spending.find(({ date }) => date.getTime() === newest)?.value ?? 0;

  return [...parts.values()].sort(
    (a, b) => getNewestValue(b) - getNewestValue(a),
  );
}

/** Consumer price index per year, oldest first. */
export async function getPriceIndex(db: PrismaClient): Promise<YearValue[]> {
  const rows = await db.values.findMany({
    where: { titles: { item: CPI_ITEM_ID } },
    select: { date: true, should: true },
    orderBy: { date: "asc" },
  });

  return rows.map((row) => ({
    date: row.date,
    value: Number(row.should ?? 0),
  }));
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
