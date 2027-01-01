-- Checks the data after fix.sql. Every row should say "ok".
WITH RECURSIVE tree AS (
  SELECT id, id AS root FROM items WHERE parent IS NULL
  UNION ALL SELECT c.id, t.root FROM items c JOIN tree t ON c.parent = t.id
), official (year, total) AS (VALUES   -- spending in thousand euros, from bundeshaushalt.de
  (2014, 296500000), (2015, 306900000), (2016, 316900000), (2017, 329100000), (2018, 343600000),
  (2019, 356400000), (2020, 508529758), (2021, 572725714), (2022, 495791475), (2023, 461211782),
  (2024, 476807656), (2025, 502546135), (2026, 524540138)
), sums AS (
  SELECT extract(year FROM v.date)::int AS year, sum(v.should) FILTER (WHERE tr.root = 0 AND v.is_expense) AS spending,
         sum(v.should) FILTER (WHERE NOT v.is_expense AND v.chapter % 100 < 90) AS revenue
  FROM "values" v JOIN titles t ON t.id = v.title LEFT JOIN tree tr ON tr.id = t.item WHERE v.title > 10000000 GROUP BY 1
), checks (name, bad) AS (
  SELECT 'spending ' || o.year, COALESCE(s.spending, 0) - o.total FROM official o LEFT JOIN sums s USING (year)
  UNION ALL SELECT 'revenue ' || o.year, COALESCE(s.revenue, 0) - o.total FROM official o LEFT JOIN sums s USING (year)
  UNION ALL SELECT 'spending without item', count(*) FROM titles WHERE item IS NULL AND id % 100000 >= 40000 AND id > 10000000
  UNION ALL SELECT 'spending on items with children', count(*) FROM titles t WHERE id % 100000 >= 40000 AND id > 10000000
            AND EXISTS (SELECT 1 FROM items i WHERE i.parent = t.item)
  UNION ALL SELECT 'id does not follow from path', count(*) FROM items WHERE id <> replace(path, '.', '')::int
  UNION ALL SELECT 'parent does not follow from path', count(*) FROM items WHERE path LIKE '%.%'
            AND parent IS DISTINCT FROM replace(regexp_replace(path, '\.\d+$', ''), '.', '')::int
  UNION ALL SELECT 'wrong spending flag', count(*) FROM "values" WHERE title > 10000000 AND is_expense <> (title % 100000 >= 40000)
  UNION ALL SELECT 'wrong chapter', count(*) FROM "values" WHERE title > 10000000 AND (chapter <> title % 1000000000 / 100000 OR plan <> chapter / 100)
  UNION ALL SELECT 'missing category', count(*) FROM "values" WHERE expense_revenue_type IS NULL OR expense_revenue_description IS NULL
  UNION ALL SELECT 'invisible characters', count(*) FROM titles WHERE description LIKE U&'%\FEFF%'
  UNION ALL SELECT 'titles without amounts', count(*) FROM titles t WHERE NOT EXISTS (SELECT 1 FROM "values" v WHERE v.title = t.id)
)
SELECT CASE WHEN bad = 0 THEN 'ok' ELSE 'WRONG' END AS result, name, bad FROM checks ORDER BY result DESC, name;
