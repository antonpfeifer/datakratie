# Data fixes, January 2027

One-time clean-up of the budget data in the database. The budget files come from
<https://www.bundeshaushalt.de> (data portal, planned amounts in thousand euros).

## What it changes

| Problem | Fix |
| --- | --- |
| 2017 and 2018 missing | imported from the official files |
| 2015, 2020, 2021 and 2023 held the original budget | all supplementary budgets applied |
| Pensions, electricity subsidy, health insurance loan and others had no item | assigned; pensions are a new item with two parts |
| Most of 2014/2015 had no item | assigned like the later years |
| Chapter numbers of 2014/2015 were reused with another meaning from 2016 | those titles get `1,000,000,000 + id` |
| Special funds were mixed into ministries or had no item | own root item `01`, other annexes in `02` |
| Ukraine aid and housing jumped between items | one item for all years |
| 51 titles of 2026 lost a leading zero | correct ids, joined with the other years |
| 2023: all rows marked as revenue, chapters shortened | corrected |
| Category missing or wrong for titles in title groups | derived from the title number |
| Items 9902, 9903, 9904 had a path below "Sonstige" | now `00.60`, `00.61`, `00.15` |
| Interest was booked on "Bundesschuld" itself | moved to "Verzinsung" |
| Invisible characters, typos, stray spaces and quotation marks | cleaned |

## How to run it

1. Back up the database (`pg_dump -Fc -n public`).
2. Download these files from `https://www.bundeshaushalt.de/static/daten/`, 30
   seconds apart (see its robots.txt), into one folder:
   `2015/soll/n1/Nachtragshaushalt-2015-1.xlsx`, `2015/soll/n2/Nachtragshaushalt-2015-2.xlsx`,
   `2017/soll/hh_2017_utf8.csv`, `2018/soll/hh_2018_utf8.csv`,
   `2020/soll/n1/hh_2020_n1_utf8.csv`, `2020/soll/n2/hh_2020_n2_utf8.csv`,
   `2021/soll/n1/hh_2021_n1_utf8.csv`, `2021/soll/n2/hh_2021_n2_utf8.csv`,
   `2023/soll/n1/hh_2023_n1_utf8.csv`
3. `python read_official.py <download folder> <work folder>` (needs `openpyxl`)
4. In the work folder: `psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -1 -f fix.sql`
   It applies everything or nothing, and refuses to run twice.
5. `psql "$DIRECT_URL" -f verify.sql`: every line must say `ok`.
   It compares spending and revenue of all years with the official totals.

## Good to know

- Amounts are planned, not actual, spending.
- Special funds are only available from 2023, as annexes of the budget file.
- Money a special fund passes on to another fund or to the budget is in item
  `02.04`, so that it is not counted twice.
