"""Excel workbooks in Calibri with columns that fit their content.

XlsxWriter cannot fit columns in constant_memory mode, so widths are measured while cells are written.
"""
from functools import lru_cache
from unicodedata import east_asian_width

from openpyxl.styles import Font
import xlsxwriter
from xlsxwriter.utility import xl_pixel_width
from xlsxwriter.worksheet import Worksheet

FONT = "Calibri"
PADDING, ARROW = 12, 26  # Cell margin, and the filter button of a header.
NARROW, WIDE = 40, 705  # Pixels. The widest column holds about 100 characters.
USUAL = 64  # Excel's own width for a column without content.


@lru_cache(65536)
def text_pixels(text, bold=False, size=11):
    """Width of the longest line in Calibri. Chinese characters take twice a digit."""
    width = max(xl_pixel_width(line[:300]) + 7 * sum(east_asian_width(char) in "WF" for char in line[:300])
                for line in str(text).split("\n"))
    return round(width * size / 11 * (1.12 if bold else 1.09))  # Screen text runs wider than the font table.


def shown(value, number="General"):
    """Text of a number under the few number formats used by the reports."""
    digits = number.partition(".")[2]
    places = digits.count("0") + digits.count("#")
    if number.endswith("%"):
        return f"{value:.{places}%}"
    if places or "," in number:
        return f"{value:{',' if ',' in number else ''}.{places}f}"
    return f"{value:.10g}"


class Sheet(Worksheet):
    def __init__(self):
        super().__init__()
        self.widths, self.equal, self.rooms, self.outlines, self.spill = {}, [], [], {}, False

    def note(self, column, text, style):
        if self.spill or self.widths.get(column, 0) >= WIDE:
            return
        width = text_pixels(text, bool(style and style.bold), style.font_size if style else 11) + PADDING
        if width > self.widths.get(column, 0):
            self.widths[column] = width

    def write_spill(self, row, column, text, style=None):
        """Write a title or note that runs over the empty cells on its right."""
        self.spill = True
        try:
            return self.write_string(row, column, text, style)
        finally:
            self.spill = False

    def same_width(self, first, last):
        """Give the columns of a map one width."""
        self.equal.append((first, last))

    def keep_room(self, first, last, pixels):
        """Keep columns wide enough together for a chart placed over them."""
        self.rooms.append((first, last, pixels))

    def group(self, first, last):
        """Let Excel fold these columns."""
        self.outlines.update(dict.fromkeys(range(first, last + 1), {"level": 1}))

    def fit(self):
        widths = {column: min(WIDE, max(NARROW, width)) for column, width in self.widths.items()}
        for (_, column) in self.filter_cells:
            if column in widths:
                widths[column] = min(WIDE, widths[column] + ARROW)
        for first, last in self.equal:
            widest = max((widths.get(column, 0) for column in range(first, last + 1)), default=0)
            widths.update(dict.fromkeys(range(first, last + 1), widest or NARROW))
        for first, last, pixels in self.rooms:
            columns = range(first, last + 1)
            missing = pixels - sum(widths.get(column, USUAL) for column in columns)
            if missing > 0:
                for column in columns:
                    widths[column] = widths.get(column, USUAL) + -(-missing // len(columns))
        for column in sorted(widths.keys() | self.outlines.keys()):
            self.set_column_pixels(column, column, widths.get(column, USUAL), None, self.outlines.get(column))

    def write_comment(self, row, col, comment, options=None):
        return super().write_comment(row, col, comment, {"font_name": FONT, "font_size": 10, **(options or {})})

    # Every public write method ends in one of these.
    def _write_string(self, row, col, string, cell_format=None):
        self.note(col, string, cell_format)
        return super()._write_string(row, col, string, cell_format)

    def _write_number(self, row, col, number, cell_format=None):
        self.note(col, shown(number, str(cell_format.num_format) if cell_format else "General"), cell_format)
        return super()._write_number(row, col, number, cell_format)

    def _write_formula(self, row, col, formula, cell_format=None, value=0):
        self.note_result(col, value, cell_format)
        return super()._write_formula(row, col, formula, cell_format, value)

    def _write_array_formula(self, first_row, first_col, last_row, last_col, formula, cell_format=None, value=0, atype="static"):
        self.note_result(first_col, value, cell_format)
        return super()._write_array_formula(first_row, first_col, last_row, last_col, formula, cell_format, value, atype)

    def note_result(self, column, value, style):
        number = isinstance(value, (int, float)) and not isinstance(value, bool)
        self.note(column, shown(value, str(style.num_format) if style else "General") if number else str(value), style)

    def _write_url(self, row, col, url, cell_format=None, string=None, tip=None):
        self.note(col, string or str(url), cell_format)
        return super()._write_url(row, col, url, cell_format, string, tip)


class Book(xlsxwriter.Workbook):
    worksheet_class = Sheet

    def __init__(self, filename=None, options=None):
        super().__init__(filename, options)
        self.worksheet_class = Sheet
        for style in self.formats:
            style.font_scheme = None

    def add_format(self, properties=None):
        style = super().add_format({**(properties or {}), "font_name": FONT})
        # A theme font is replaced by the local one, such as PMingLiU on a Chinese Windows.
        style.font_scheme = None
        return style

    def add_chart(self, options):
        chart = super().add_chart(options)
        convert = chart._convert_font_args
        chart._convert_font_args = lambda font: convert({**font, "name": FONT} if font else font)
        return chart

    def close(self):
        if not self.fileclosed:
            for sheet in self.worksheets():
                sheet.fit()
        return super().close()


def fit_sheet(sheet):
    """Do the same for a sheet of openpyxl."""
    font = Font(name=FONT, size=11)
    for cells in sheet.iter_cols():
        width = max((text_pixels(cell.value if isinstance(cell.value, str) else shown(cell.value))
                     for cell in cells if cell.value is not None), default=0)
        for cell in cells:
            cell.font = font
        if width:
            sheet.column_dimensions[cells[0].column_letter].width = (min(WIDE, max(NARROW, width + PADDING)) - 5) / 7
