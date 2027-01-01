import pandas as pd

from budget_import import get_should_key
from titles_convert import clean_text, create_chapter, create_id


# First two digits of the title number -> category. The source leaves the
# category out, or repeats an unrelated one, for titles inside a title group.
CATEGORIES: list[tuple[int, str, str]] = [
    # (last number, type, description)
    (1, "rev_tax", "Gemeinschaftsteuern und Gewerbesteuerumlage"),
    (2, "rev_tax", "EU-Eigenmittel"),
    (4, "rev_tax", "Bundessteuern"),
    (9, "rev_tax", "Steuern und steuerähnliche Abgaben"),
    (13, "rev_admin", "Verwaltungseinnahmen"),
    (39, "rev_other", "Übrige Einnahmen"),
    (49, "exp_personnel", "Personalausgaben"),
    (54, "exp_admin", "Sächliche Verwaltungsausgaben"),
    (55, "exp_military", "Militärische Beschaffungen, Anlagen usw."),
    (59, "exp_debt", "Schuldendienst"),
    (69, "alloc_sub", "Zuweisungen und Zuschüsse (ohne Investitionen)"),
    (89, "invest", "Ausgaben für Investitionen"),
    (99, "special_invest", "Besondere Finanzierungsausgaben"),
]


def get_category(title_id: str) -> tuple[str, str]:
    main_number = int(title_id[-5:-3])
    return next((type_, text) for last, type_, text in CATEGORIES if main_number <= last)


map_flexible: dict[str, bool | None] = {
    "ja": True,
    "nein": False,
}

def convert_values(df: pd.DataFrame, year: int) -> pd.DataFrame | None:
    try:
        df['title'] = create_id(df, year)
        # The first digit of the title number is 0-3 for revenue and 4-9 for
        # spending. The source's own column is spelled differently every year.
        df['is_expense'] = df['title'].str[-5].ge('4')
        categories = df['title'].map(get_category)
        df['expense_revenue_type'] = categories.str[0]
        df['expense_revenue_description'] = categories.str[1]
        df['should'] = df[get_should_key(year)]
        df['chapter'] = create_chapter(df, year)
        df['chapter_description'] = clean_text(df['kapitel-text'])
        df['plan'] = df["einzelplan"]
        df['plan_description'] = clean_text(df['einzelplan-text'])
        df['is_flexible'] = df['flex'].astype(str).str.strip().map(map_flexible)
        df['function'] = df['funktion']
        df['group'] = df['titelgruppe'].str.zfill(2)
        df['group_description'] = clean_text(df['tgr-text'])
        df['date'] = f'{year}-01-01'

        return df[['title', 'date', 'is_expense', 'expense_revenue_type', 'expense_revenue_description', 'should', 'is_flexible', 'function', 'group', 'group_description', 'chapter', 'chapter_description', 'plan', 'plan_description']]

    except Exception as e:
        print(f"Fehler: {e}")
