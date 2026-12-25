"""Excel tables of the data shown in Studio charts and maps."""
from io import BytesIO
import math
import re

from excel_book import Book

MAX_CELLS = 3_000_000
COLOR = re.compile(r"#[0-9a-f]{6}", re.I)


def workbook(sheets):
    """Write sheets of rows. A cell is a value or {v, fill, ink, bold, percent, places}."""
    if not isinstance(sheets, list) or not sheets:
        raise ValueError("There is no table to export.")
    if sum(len(row) for sheet in sheets for row in sheet["rows"]) > MAX_CELLS:
        raise ValueError("The table is too large. Select fewer wafers.")
    stream = BytesIO()
    book = Book(stream, {"in_memory": True, "strings_to_formulas": False,
                         "strings_to_urls": False, "strings_to_numbers": False})
    formats, names = {}, set()

    def style(fill=None, ink=None, bold=False, number=None, spill=False):
        key = fill, ink, bold, number, spill
        if key not in formats:
            look = {"align": "center", "valign": "vcenter", "border": 1, "border_color": "#D9D9D9"}
            if fill:
                look["bg_color"] = fill
            if ink:
                look["font_color"] = ink
            if bold:
                look.update(bold=True, text_wrap=not spill)
            if spill:
                look["align"] = "left"
            if number:
                look["num_format"] = number
            formats[key] = book.add_format(look)
        return formats[key]

    title = book.add_format({"bold": True, "font_size": 14})
    note = book.add_format({"font_color": "#7F7F7F"})
    for sheet in sheets:
        # Excel limits sheet names to 31 characters, without []:*?/\\ and without repeats.
        name = base = re.sub(r"[\[\]:*?/\\]", "_", str(sheet["name"])).strip("' ")[:28] or "Table"
        number = 2
        while name.casefold() in names:
            name, number = f"{base[:25]}_{number}", number + 1
        names.add(name.casefold())
        page = book.add_worksheet(name)
        page.write_spill(0, 0, str(sheet.get("title") or name), title)
        if sheet.get("note"):
            page.write_spill(1, 0, str(sheet["note"]), note)
        heads, last = int(sheet.get("heads", 0)), 0
        for index, row in enumerate(sheet["rows"]):
            for column, cell in enumerate(row):
                if cell is None:
                    continue
                look = cell if isinstance(cell, dict) else {"v": cell}
                fill, ink = (look.get(key) if COLOR.fullmatch(str(look.get(key))) else None for key in ("fill", "ink"))
                head = index < heads
                value = look.get("v")
                places = min(6, int(look.get("places") or 0))
                number = "#,##0." + "0" * places if places else None
                if look.get("percent"):
                    number = "0." + "0" * (places or 2) + "%"
                # Show one decimal like the page. The cell keeps the full value.
                if sheet.get("decimal") and isinstance(value, float) and not value.is_integer() and abs(value) >= .1:
                    number = number or "#,##0.0"
                # A map title runs over the empty cells beside it.
                spill = bool(sheet.get("map") and isinstance(value, str) and len(value) > 8
                             and (column + 1 == len(row) or row[column + 1] is None))
                chosen = style(fill or ("#D9E1F2" if head else None), ink, head or bool(look.get("bold")), number, spill)
                if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value):
                    page.write_number(index + 3, column, value, chosen)
                elif value is None or value == "":
                    page.write_blank(index + 3, column, None, chosen)
                else:
                    (page.write_spill if spill else page.write_string)(index + 3, column, str(value), chosen)
                last = max(last, column)
        if sheet.get("map"):
            page.same_width(0, last)
        if heads:
            page.freeze_panes(3 + heads, int(sheet.get("fixed", 0)))
    book.close()
    return stream.getvalue()
