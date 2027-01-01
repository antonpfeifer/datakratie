import pandas as pd

def convert_titles(df: pd.DataFrame, year: int) -> pd.DataFrame | None:
    try:
        df['id'] = create_id(df, year)
        df['description'] = clean_text(df['titel-text'])

        return df[['id', 'description']]

    except Exception as e:
        print(f"Fehler: {e}")


def create_chapter(df: pd.DataFrame, year: int) -> pd.Series:
    """Four-digit chapter. In 2023 the source gives only its last two digits."""
    if year == 2023:
        return df['einzelplan'].str.zfill(2) + df['kapitel'].str.zfill(2)
    return df['kapitel'].str.zfill(4)


def create_id(df: pd.DataFrame, year: int) -> pd.Series:
    """Chapter + five-digit title number. Some sources drop its leading zeros."""
    return create_chapter(df, year) + df['titel'].str.strip().str.zfill(5)


def clean_text(column: pd.Series) -> pd.Series:
    """Removes the invisible characters (U+FEFF) that some sources contain."""
    return column.str.replace('\ufeff', '', regex=False).str.strip()
