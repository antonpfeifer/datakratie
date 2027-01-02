import { Prisma, type PrismaClient } from "generated/prisma";

import { isSpending } from "~/server/budget";

/** An item with everything below it, or one of its titles. */
export type BudgetTreeNode = {
  /** Unique within the tree. */
  id: string;
  label: string;
  /** Planned spending in thousand euros, including everything below. */
  value: number;
  /** Path of the item's page. Titles have none. */
  path?: string;
  description?: string;
  children?: BudgetTreeNode[];
};

type ItemRow = {
  id: number;
  parent: number | null;
  path: string | null;
  label: string | null;
  description: string | null;
};

type TitleRow = {
  id: number;
  item: number;
  description: string | null;
  value: unknown;
};

/**
 * The given root items with all items and titles below them and their spending
 * in one year. Titles without an amount in that year are left out.
 */
export async function getBudgetTree(
  db: PrismaClient,
  rootIds: number[],
  date: Date,
): Promise<BudgetTreeNode[]> {
  const itemTree = Prisma.sql`
    WITH RECURSIVE tree AS (
      SELECT i.id FROM items i WHERE i.id IN (${Prisma.join(rootIds)})
      UNION ALL
      SELECT c.id FROM items c JOIN tree t ON c.parent = t.id
    )`;
  const [items, titles] = await Promise.all([
    db.$queryRaw<ItemRow[]>(Prisma.sql`
      ${itemTree}
      SELECT i.id, i.parent, i.path, i.label, i.description
      FROM tree t
      JOIN items i ON i.id = t.id
      ORDER BY i.id;`),
    db.$queryRaw<TitleRow[]>(Prisma.sql`
      ${itemTree}
      SELECT ti.id, ti.item, ti.description, v.should AS value
      FROM tree t
      JOIN titles ti ON ti.item = t.id
      JOIN "values" v ON v.title = ti.id
      WHERE v.date = ${date} AND ${isSpending} AND v.should <> 0
      ORDER BY ti.id;`),
  ]);

  const itemsByParent = groupBy(items, (row) => row.parent);
  const titlesByItem = groupBy(titles, (row) => row.item);

  const build = (row: ItemRow): BudgetTreeNode => {
    const path = row.path ?? String(row.id);
    const children = [
      ...(itemsByParent.get(row.id) ?? []).map(build),
      ...(titlesByItem.get(row.id) ?? []).map((title) => ({
        id: `${path}/${title.id}`,
        label: title.description?.trim() ?? `Titel ${title.id}`,
        value: Number(title.value),
      })),
    ];

    return {
      id: path,
      path,
      label: row.label?.trim() ?? `Item ${row.id}`,
      description: row.description?.trim(),
      value: children.reduce((sum, child) => sum + child.value, 0),
      children,
    };
  };

  return rootIds.flatMap((id) =>
    items.filter((row) => row.id === id).map(build),
  );
}

function groupBy<Row, Key>(
  rows: Row[],
  getKey: (row: Row) => Key,
): Map<Key, Row[]> {
  const groups = new Map<Key, Row[]>();
  for (const row of rows) {
    const group = groups.get(getKey(row));
    if (group) group.push(row);
    else groups.set(getKey(row), [row]);
  }
  return groups;
}
