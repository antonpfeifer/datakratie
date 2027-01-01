"""Reads the official budget files and writes them in one common format.

Usage: python -I read_official.py <folder with the downloaded files> <output folder>

Needs openpyxl, because the 2015 supplementary budgets exist only as .xlsx.
Writes:
  years.csv    complete budgets of 2017 and 2018
  changes.csv  new amounts from the supplementary budgets, in order
"""
import csv, re, sys
from pathlib import Path
import openpyxl

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
COLS = ["year", "step", "title", "is_expense", "should", "before", "description", "flexible",
        "function", "art", "chapter", "chapter_text", "plan", "plan_text", "grp", "grp_text"]

def clean(s):
    return re.sub(r"\s+", " ", str(s or "").replace("\ufeff", "").replace("\x83", "")).strip()

def title_id(chapter, number):
    """Chapter (up to 4 digits) followed by the title number with exactly 5 digits."""
    return int(chapter) * 100000 + int(number)

def read_csv(name, year, step):
    with open(SRC / name, encoding="utf-8-sig", newline="") as f:
        rows = list(csv.reader(f, delimiter=";"))
    head, body = rows[0], rows[1:]
    extra = "bisher" in head            # supplementary files have two more columns
    for r in body:
        if not any(r):
            continue
        grp, grp_text = (r[14], r[15]) if extra else (r[12], r[13])
        yield dict(year=year, step=step, title=title_id(r[4], r[6]), is_expense=r[2].upper() == "A",
                   should=int(r[11] or 0), before=int(r[13] or 0) if extra else "",
                   description=clean(r[8]), flexible=r[9].strip(), function=clean(r[7]), art=clean(r[3]),
                   chapter=int(r[4]), chapter_text=clean(r[5]), plan=int(r[0]), plan_text=clean(r[1]),
                   grp=clean(grp), grp_text=clean(grp_text))

def number(v):
    return int(round(float(str(v).replace(".", "").replace(",", ".")))) if isinstance(v, str) else int(v or 0)

def read_xlsx(name, year, step):
    wb = openpyxl.load_workbook(SRC / name, data_only=True)
    for ws in wb:
        chapter = chapter_text = grp = grp_text = art = ""
        expense = None
        for r in ws.iter_rows(min_row=3, values_only=True):
            first, text = clean(r[0]), clean(r[3])
            if re.fullmatch(r"\d{1,4}", first) and r[4] is None:
                if len(first) < 3:
                    continue                # name of the ministry
                chapter, chapter_text, grp, grp_text, art = int(first), text, "", "", ""
            elif first.startswith("Tgr"):
                grp, grp_text = first.split()[-1], text
            elif first.isdigit():           # Excel dropped leading zeros, title_id adds them
                yield dict(year=year, step=step, title=title_id(chapter, first), is_expense=expense,
                           should=number(r[4]), before=number(r[5]), description=text,
                           flexible="ja" if clean(r[1]) == "F" else "nein", function=clean(r[2]), art=art,
                           chapter=chapter, chapter_text=chapter_text, plan=int(ws.title.split()[-1]),
                           plan_text="", grp=grp, grp_text=grp_text)
            elif first:
                print("not understood:", ws.title, r)
            elif text in ("Einnahmen", "Ausgaben"):
                expense, art, grp, grp_text = text == "Ausgaben", "", "", ""
            elif text and r[4] is None:
                art = text

def write(name, rows):
    with open(OUT / name, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, COLS); w.writeheader(); n = 0
        for row in rows:
            assert (row["title"] % 100000 >= 40000) == row["is_expense"], row
            w.writerow(row); n += 1
    print(name, n)

def chain(*parts):
    for p in parts:
        yield from p

write("years.csv", chain(read_csv("hh_2017_utf8.csv", 2017, 0), read_csv("hh_2018_utf8.csv", 2018, 0)))
write("changes.csv", chain(
    read_xlsx("Nachtragshaushalt-2015-1.xlsx", 2015, 1), read_xlsx("Nachtragshaushalt-2015-2.xlsx", 2015, 2),
    read_csv("hh_2020_n1_utf8.csv", 2020, 1), read_csv("hh_2020_n2_utf8.csv", 2020, 2),
    read_csv("hh_2021_n1_utf8.csv", 2021, 1), read_csv("hh_2021_n2_utf8.csv", 2021, 2),
    read_csv("hh_2023_n1_utf8.csv", 2023, 1)))
