-- Cleans up the budget data. See README.md for what is changed and why.
-- Run with psql from the folder that holds years.csv and changes.csv:
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -1 -f fix.sql
-- "-1" puts everything into one transaction: it is applied completely or not at all.

SET LOCAL statement_timeout = '5min';
LOCK TABLE items, titles, "values" IN SHARE ROW EXCLUSIVE MODE;

-- The script may only run once, on the data it was written for.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM items WHERE id = 1)
     OR NOT EXISTS (SELECT 1 FROM items WHERE id = 9902)
     OR EXISTS (SELECT 1 FROM "values" WHERE title > 10000000
                AND date IN ('2017-01-01', '2018-01-01')) THEN
    RAISE EXCEPTION 'The data fixes were already applied';
  END IF;
END $$;

-- Helpers ------------------------------------------------------------------
-- Title ids are chapter (4 digits) + title number (5 digits). Titles of 2014
-- and 2015 in chapters that were renumbered later get 1,000,000,000 added.
CREATE FUNCTION pg_temp.chapter(id int) RETURNS int LANGUAGE sql IMMUTABLE
  AS 'SELECT id % 1000000000 / 100000';
CREATE FUNCTION pg_temp.is_spending(id int) RETURNS boolean LANGUAGE sql IMMUTABLE
  AS 'SELECT id % 100000 >= 40000';
CREATE FUNCTION pg_temp.clean(s text) RETURNS text LANGUAGE sql IMMUTABLE
  AS $$ SELECT trim(replace(s, U&'\FEFF', '')) $$;

-- 1. Title ids of 2026 that lost a leading zero -----------------------------
CREATE TEMP TABLE zero_fix ON COMMIT DROP AS
SELECT DISTINCT v.title AS old_id, (v.chapter * 100000 + v.title % 10000)::int AS new_id
FROM "values" v
WHERE v.date = '2026-01-01' AND v.title > 10000000 AND v.chapter <> v.title / 100000;

INSERT INTO titles (id, item, description)
SELECT z.new_id, t.item, t.description FROM zero_fix z JOIN titles t ON t.id = z.old_id
ON CONFLICT (id) DO NOTHING;
UPDATE "values" v SET title = z.new_id FROM zero_fix z WHERE v.title = z.old_id;
DELETE FROM titles t USING zero_fix z WHERE t.id = z.old_id;

-- 2. Official budgets 2017 and 2018, supplementary budgets 2015, 2020, 2021, 2023
CREATE TEMP TABLE official (
  year int, step int, title int, is_expense boolean, should bigint, before bigint, description text,
  flexible text, function text, art text, chapter int, chapter_text text, plan int, plan_text text,
  grp text, grp_text text) ON COMMIT DROP;
\copy official FROM 'years.csv' WITH (FORMAT csv, HEADER true)
\copy official FROM 'changes.csv' WITH (FORMAT csv, HEADER true)

INSERT INTO titles (id, description)
SELECT DISTINCT ON (title) title, description FROM official ORDER BY title, year DESC, step DESC
ON CONFLICT (id) DO NOTHING;

-- Every change states the amount before it. They must fit the existing data.
DO $$ DECLARE n int; BEGIN
  SELECT count(*) INTO n FROM official o
  LEFT JOIN official p ON p.year = o.year AND p.title = o.title AND p.step = o.step - 1
  LEFT JOIN "values" v ON v.title = o.title AND v.date = make_date(o.year, 1, 1)
  WHERE o.step > 0 AND o.before <> COALESCE(p.should, v.should, 0);
  IF n > 0 THEN RAISE EXCEPTION '% supplementary amounts do not fit the data', n; END IF;
END $$;

INSERT INTO "values" (date, title, should, is_expense, is_flexible, function, expense_revenue_description,
                      "group", group_description, chapter, chapter_description, plan, plan_description)
SELECT DISTINCT ON (o.year, o.title)
       make_date(o.year, 1, 1), o.title, o.should, o.is_expense,
       CASE o.flexible WHEN 'ja' THEN true WHEN 'nein' THEN false END, NULLIF(o.function, '')::bigint,
       NULLIF(o.art, ''), NULLIF(o.grp, ''), NULLIF(o.grp_text, ''), o.chapter,
       COALESCE((SELECT x.chapter_description FROM "values" x WHERE o.step > 0 AND x.chapter = o.chapter
                 AND x.date = make_date(o.year, 1, 1) AND x.chapter_description IS NOT NULL LIMIT 1), o.chapter_text),
       o.plan,
       COALESCE((SELECT x.plan_description FROM "values" x WHERE o.step > 0 AND x.plan = o.plan
                 AND x.date = make_date(o.year, 1, 1) AND x.plan_description IS NOT NULL LIMIT 1), o.plan_text)
FROM official o
ORDER BY o.year, o.title, o.step DESC
ON CONFLICT (date, title) DO UPDATE SET should = EXCLUDED.should;

-- 3. Columns that the imports filled wrongly --------------------------------
UPDATE "values" SET is_expense = pg_temp.is_spending(title)
WHERE title > 10000000 AND is_expense <> pg_temp.is_spending(title);
UPDATE "values" SET chapter = pg_temp.chapter(title)
WHERE title > 10000000 AND chapter IS DISTINCT FROM pg_temp.chapter(title);
UPDATE titles SET chapter = pg_temp.chapter(id), plan = pg_temp.chapter(id) / 100
WHERE id > 10000000 AND (chapter IS DISTINCT FROM pg_temp.chapter(id) OR plan IS DISTINCT FROM pg_temp.chapter(id) / 100);
UPDATE "values" SET "group" = lpad("group", 2, '0') WHERE "group" ~ '^\d$';

-- The category follows from the official grouping of title numbers. The source
-- leaves it out, or repeats an unrelated one, for titles inside a title group.
CREATE TEMP TABLE category (first int, last int, type text, label text) ON COMMIT DROP;
INSERT INTO category VALUES
  ( 1,  1, 'rev_tax',        'Gemeinschaftsteuern und Gewerbesteuerumlage'),
  ( 2,  2, 'rev_tax',        'EU-Eigenmittel'),
  ( 3,  4, 'rev_tax',        'Bundessteuern'),
  ( 5,  9, 'rev_tax',        'Steuern und steuerähnliche Abgaben'),
  (10, 13, 'rev_admin',      'Verwaltungseinnahmen'),
  (14, 39, 'rev_other',      'Übrige Einnahmen'),
  (40, 49, 'exp_personnel',  'Personalausgaben'),
  (50, 54, 'exp_admin',      'Sächliche Verwaltungsausgaben'),
  (55, 55, 'exp_military',   'Militärische Beschaffungen, Anlagen usw.'),
  (56, 59, 'exp_debt',       'Schuldendienst'),
  (60, 69, 'alloc_sub',      'Zuweisungen und Zuschüsse (ohne Investitionen)'),
  (70, 89, 'invest',         'Ausgaben für Investitionen'),
  (90, 99, 'special_invest', 'Besondere Finanzierungsausgaben');
UPDATE "values" v SET expense_revenue_type = c.type, expense_revenue_description = c.label
FROM category c
WHERE v.title > 10000000 AND v.title % 100000 / 1000 BETWEEN c.first AND c.last
  AND (v.expense_revenue_type IS DISTINCT FROM c.type OR v.expense_revenue_description IS DISTINCT FROM c.label);

-- Invisible characters and quotation marks that lost their opening part.
UPDATE "values" SET chapter_description = pg_temp.clean(chapter_description),
                    group_description = pg_temp.clean(group_description),
                    plan_description = pg_temp.clean(plan_description)
WHERE concat(chapter_description, group_description, plan_description) LIKE U&'%\FEFF%';
UPDATE "values" SET chapter_description =
  regexp_replace(chapter_description, '^(.*(?:Sondervermögens|Gemeinschaftsaufgabe)) (.*)" (.*)"(.*)$', '\1 "\2" \3\4')
WHERE chapter_description ~ '^[^"]*(Sondervermögens|Gemeinschaftsaufgabe) [^"]*" [^"]*"[^"]*$';
UPDATE titles SET description = pg_temp.clean(description) WHERE description LIKE U&'%\FEFF%';
UPDATE titles SET description = regexp_replace(description, '"$', '')
WHERE description ~ '^[^"]*"$';

-- 4. Titles of 2014 and 2015 whose chapter number means something else today --
CREATE TEMP TABLE renumbered ON COMMIT DROP AS
SELECT DISTINCT v.title AS old_id, v.title + 1000000000 AS new_id
FROM "values" v
WHERE v.date < '2016-01-01' AND v.title > 10000000
  AND v.title / 100000 IN (1201, 1202, 1203, 1204, 1205, 1210, 1211, 1212, 1214, 1216, 1217, 1218, 1221, 1222,
                           1223, 1228, 1401, 1404, 1409, 1412, 1501, 1502, 1504, 1505, 1511);
INSERT INTO titles (id, description, chapter, plan)
SELECT r.new_id, t.description, t.chapter, t.plan FROM renumbered r JOIN titles t ON t.id = r.old_id;
UPDATE "values" v SET title = r.new_id FROM renumbered r WHERE v.title = r.old_id AND v.date < '2016-01-01';
DELETE FROM titles t USING renumbered r
WHERE t.id = r.old_id AND NOT EXISTS (SELECT 1 FROM "values" v WHERE v.title = t.id);

-- 5. Items ------------------------------------------------------------------
-- The id of an item is its path without dots and leading zeros.
INSERT INTO items (id, label, description, parent, path) VALUES
  (1,   'Sondervermögen', 'Eigene Töpfe des Bundes neben dem Haushalt, oft über Kredite finanziert. Daten liegen ab 2023 vor.', NULL, '01'),
  (114, 'Sondervermögen Bundeswehr', 'Kreditfinanziertes Sondervermögen für die Ausrüstung der Bundeswehr', 1, '01.14'),
  (190, 'Weitere Sondervermögen', 'Zum Beispiel Versorgungsrücklage und Versorgungsfonds, Kinderbetreuungsausbau, Ganztagsbetreuung, Kommunalinvestitionsförderung', 1, '01.90'),
  (192, 'Klima- und Transformationsfonds', 'Zum Beispiel Gebäudesanierung, Ladeinfrastruktur, Wasserstoff und Entlastungen beim Strompreis. Enthält auch Beträge, die in eine Rücklage fließen (2023: 64,8 Mrd. €).', 1, '01.92'),
  (193, 'Infrastruktur und Klimaneutralität', 'Zum Beispiel Schienen, Brücken, Krankenhäuser, Breitband und Investitionen der Länder. Ohne die Überweisung an den Klima- und Transformationsfonds (10 Mrd. € pro Jahr), die dort enthalten ist.', 1, '01.93'),
  (197, 'Digitale Infrastruktur', 'Gigabitnetze und DigitalPakt Schule. Ende 2024 aufgelöst; ohne die Rückzahlung von 4,1 Mrd. € an den Haushalt.', 1, '01.97'),
  (198, 'Aufbauhilfe', 'Hilfen nach den Hochwassern von 2013 und 2021. Seit 2024 überweist der Haushalt dafür jedes Jahr rund 2,5 Mrd. €, die deshalb auch dort enthalten sind.', 1, '01.98'),
  (199, 'Wirtschaftsstabilisierungsfonds', 'Gas- und Strompreisbremse und weitere Energiehilfen 2023. Enthält auch 43,7 Mrd. €, die in eine Rücklage fließen.', 1, '01.99'),
  (2,   'Weitere Nebenpläne', 'Anlagen zum Haushaltsplan, die weder zum Haushalt noch zu den Sondervermögen zählen. Daten liegen ab 2023 vor.', NULL, '02'),
  (201, 'Eigenmittel der EU', 'Beiträge zum Haushalt der Europäischen Union. Sie werden direkt von den Steuereinnahmen abgezogen und stehen deshalb nicht im Haushalt.', 2, '02.01'),
  (202, 'Agrarmittel der EU', 'Gelder der Europäischen Union für die Landwirtschaft, die der Bund weiterleitet', 2, '02.02'),
  (203, 'Einzelne Teilpläne', 'Genauere Pläne für Aufgaben, die im Haushalt schon enthalten sind: Bundesinstitut für Risikobewertung, Bundesanstalt für Landwirtschaft und Ernährung, Agrarstruktur und Küstenschutz, NATO-Investitionsprogramm', 2, '02.03'),
  (204, 'Überweisungen zwischen den Töpfen', 'Geld, das ein Sondervermögen an ein anderes Sondervermögen oder an den Haushalt überweist. Es wird erst dort ausgegeben.', 2, '02.04'),
  (13,   'Rente und Grundsicherung im Alter', 'Zahlungen des Bundes an die Rentenversicherung und für die Grundsicherung im Alter und bei Erwerbsminderung', 0, '00.13'),
  (1301, 'Zahlungen an die Rentenversicherung', 'Zum Beispiel Bundeszuschüsse und Beiträge für Kindererziehungszeiten', 13, '00.13.01'),
  (1302, 'Grundsicherung im Alter und bei Erwerbsminderung', 'Erstattung der Kosten an die Länder', 13, '00.13.02');

-- Top-level items whose path said they belong to "Sonstige".
INSERT INTO items (id, created_at, label, description, comment, parent, path)
SELECT m.new_id, i.created_at, i.label, i.description, i.comment, 0, m.path
FROM (VALUES (9902, 60, '00.60'), (9903, 61, '00.61'), (9904, 15, '00.15')) m (old_id, new_id, path)
JOIN items i ON i.id = m.old_id;
UPDATE titles t SET item = m.new_id
FROM (VALUES (9902, 60), (9903, 61), (9904, 15)) m (old_id, new_id) WHERE t.item = m.old_id;
DELETE FROM items WHERE id IN (9902, 9903, 9904);

-- The price index is stored as an item, but it is not part of the budget.
UPDATE items SET path = id::text WHERE id = 14050105;

UPDATE items SET label = trim(label), description = trim(description)
WHERE label <> trim(label) OR description <> trim(description);
UPDATE items SET description = 'Der gesamte Bundeshaushalt ohne Sondervermögen' WHERE id = 0;
UPDATE items SET description = 'Ausgaben des Innenministeriums' WHERE id = 6;
UPDATE items SET description = 'Zinsen auf die Schulden des Bundes' WHERE id = 3203;
UPDATE items SET description = 'Ministerium für Wohnen, Stadtentwicklung und Bauwesen. Vor 2022 lagen diese Aufgaben beim Umwelt- und beim Innenministerium.' WHERE id = 9925;

-- 6. Which title belongs to which item --------------------------------------
-- Annexes: the last two digits of the chapter are 90 or higher.
UPDATE titles t SET item = m.item
FROM (VALUES (1491, 114), (690, 190), (691, 190), (1790, 190), (1791, 190), (6091, 190), (6094, 190), (6096, 190),
             (6092, 192), (6093, 193), (6097, 197), (6095, 198), (6098, 198), (6099, 199),
             (6090, 201), (1090, 202), (1091, 203), (1092, 203), (1095, 203), (1490, 203)) m (chapter, item)
WHERE t.chapter = m.chapter;
UPDATE titles SET item = 204 WHERE id IN (609388401, 609761111, 609761121);

-- Pensions, electricity, Ukraine, health insurance
UPDATE titles SET item = CASE WHEN id IN (110263201, 110263202) THEN 1302 ELSE 1301 END WHERE chapter = 1102;
UPDATE titles SET item = 60 WHERE id = 600268307;
UPDATE titles SET item = 61 WHERE id IN (600268703, 600268707);
UPDATE titles SET item = 15 WHERE id IN (150163608, 150185601, 1150263606);

-- Housing and urban development before the ministry was founded
UPDATE titles SET item = 9925 WHERE chapter IN (604, 605, 621, 1606, 1607, 1617);

-- Interest
UPDATE titles SET item = 3203 WHERE chapter = 3205 OR id = 320159501;

-- Amounts that were booked on an item although it has matching sub-items
UPDATE titles SET item = 604 WHERE item = 6;
UPDATE titles SET item = 1413 WHERE item = 14 AND chapter = 1409;
UPDATE titles SET item = CASE
    WHEN id % 100000 IN (55426, 55434, 55435, 55436, 55437, 55439, 55483) THEN 14050102
    WHEN id % 100000 BETWEEN 55400 AND 55499 THEN 14050101
    ELSE 140503 END
WHERE item = 1405 AND pg_temp.is_spending(id);

-- Defence in 2014 and 2015, sorted like the later years
UPDATE titles t SET item = COALESCE(
    (SELECT s.item FROM titles s WHERE s.id = 140500000 + t.id % 100000), 140503)
WHERE t.item IS NULL AND t.chapter = 1416;
UPDATE titles t SET item = m.item
FROM (VALUES (1401, 1413), (1402, 1413), (1403, 1403), (1404, 1413), (1407, 140603), (1409, 140601),
             (1412, 140602), (1420, 1413), (1422, 1413), (1467, 1413), (1468, 1403)) m (chapter, item)
WHERE t.item IS NULL AND t.chapter = m.chapter;

-- Single chapters
UPDATE titles t SET item = m.item
FROM (VALUES (613, 9905), (2211, 9905), (2212, 9905), (1101, 1103), (6003, 9960)) m (chapter, item)
WHERE t.item IS NULL AND t.chapter = m.chapter;
UPDATE titles SET item = 12 WHERE item IS NULL AND plan = 12;
UPDATE titles SET item = 9915 WHERE item IS NULL AND plan = 15;
UPDATE titles SET item = 9960 WHERE item IS NULL AND chapter = 6002 AND pg_temp.is_spending(id);

-- Everything else goes where the rest of its chapter already is. Taxes and
-- loans (plans 32 and 60) are revenue that belongs to no spending item.
UPDATE titles t SET item = c.item
FROM (SELECT DISTINCT ON (chapter) chapter, item FROM titles WHERE item IS NOT NULL AND chapter IS NOT NULL
      GROUP BY chapter, item ORDER BY chapter, count(*) DESC, item) c
WHERE t.item IS NULL AND t.chapter = c.chapter
  AND (pg_temp.is_spending(t.id) OR t.plan NOT IN (32, 60));
