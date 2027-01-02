import { Prisma, type PrismaClient } from "generated/prisma";

import { isSpending } from "~/server/budget";

/** An item with everything below it. */
export type BudgetTreeNode = {
  /** Unique within the tree. */
  id: string;
  /** Path of the item's page, or null for amounts without a page. */
  path: string | null;
  label: string;
  description: string;
  /** Planned spending in thousand euros, including everything below. */
  value: number;
  children: BudgetTreeNode[];
};

type ItemRow = {
  id: number;
  parent: number | null;
  path: string | null;
  label: string | null;
  description: string | null;
  own: unknown;
};

/**
 * The given root items with all items below them and their spending in one
 * year. The amounts are summed from the titles, which are not part of the tree.
 */
export async function getBudgetTree(
  db: PrismaClient,
  rootIds: number[],
  date: Date,
): Promise<BudgetTreeNode[]> {
  const rows = await db.$queryRaw<ItemRow[]>(Prisma.sql`
    WITH RECURSIVE tree AS (
      SELECT i.id FROM items i WHERE i.id IN (${Prisma.join(rootIds)})
      UNION ALL
      SELECT c.id FROM items c JOIN tree t ON c.parent = t.id
    ),
    own AS (
      SELECT ti.item, SUM(v.should) AS value
      FROM titles ti
      JOIN "values" v ON v.title = ti.id
      WHERE v.date = ${date} AND ${isSpending}
      GROUP BY ti.item
    )
    SELECT i.id, i.parent, i.path, i.label, i.description,
      COALESCE(o.value, 0) AS own
    FROM tree t
    JOIN items i ON i.id = t.id
    LEFT JOIN own o ON o.item = i.id
    ORDER BY i.id;`);

  const rowsByParent = new Map<number | null, ItemRow[]>();
  for (const row of rows) {
    const siblings = rowsByParent.get(row.parent);
    if (siblings) siblings.push(row);
    else rowsByParent.set(row.parent, [row]);
  }

  const build = (row: ItemRow): BudgetTreeNode => {
    const children = (rowsByParent.get(row.id) ?? []).map(build);
    const own = Number(row.own);
    const path = row.path ?? String(row.id);

    // Spending can also be booked on the parent itself. Show it as its own
    // part so that the parts add up to the total.
    if (children.length > 0 && own !== 0) {
      children.push({
        id: `${path}/remainder`,
        path: null,
        label: "Nicht weiter aufgeschlüsselt",
        description: "",
        value: own,
        children: [],
      });
    }

    return {
      id: path,
      path,
      label: row.label?.trim() ?? `Item ${row.id}`,
      description: row.description?.trim() ?? "",
      value:
        children.length > 0
          ? children.reduce((sum, child) => sum + child.value, 0)
          : own,
      children,
    };
  };

  return rootIds.flatMap((id) =>
    rows.filter((row) => row.id === id).map(build),
  );
}
