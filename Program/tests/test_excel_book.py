from io import BytesIO
import unittest
from zipfile import ZipFile

from openpyxl import load_workbook

import chart_tables
from excel_book import Book, text_pixels
from workbook_settings import flow_workbook


def pixels(sheet, column):
    return sheet.column_dimensions[column].width * 7


class ExcelBookTest(unittest.TestCase):
    def build(self, fill, **options):
        stream = BytesIO()
        with Book(stream, {"in_memory": not options, **options}) as book:
            fill(book, book.add_worksheet("A"))
        return load_workbook(BytesIO(stream.getvalue()))["A"]

    def test_columns_fit_text_numbers_and_formulas_in_calibri(self):
        long = "Repeated WNO across sublots"

        def fill(book, sheet):
            bold = book.add_format({"bold": True, "font_name": "Consolas"})
            sheet.write_spill(0, 0, "A title that is much longer than its column " * 3, bold)
            sheet.write_row(1, 0, ["X", long, "Rate", "Sum", "晶圓名稱晶圓名稱"], bold)
            sheet.write_row(2, 0, [1, "b", None, None, "c"])
            sheet.write_number(2, 2, 12345.678901, book.add_format({"num_format": "#,##0.0"}))
            sheet.write_formula(2, 3, "=A3*2", None, 1234567890)
            sheet.autofilter(1, 0, 2, 4)

        for options in ({}, {"constant_memory": True}):
            sheet = self.build(fill, **options)
            self.assertEqual({(cell.font.name, cell.font.scheme) for row in sheet for cell in row}, {("Calibri", None)})
            self.assertLess(pixels(sheet, "A"), 80)
            self.assertGreaterEqual(pixels(sheet, "B"), text_pixels(long, True))
            self.assertLess(pixels(sheet, "B"), text_pixels(long, True) + 50)
            self.assertLess(pixels(sheet, "C"), 95)
            self.assertGreaterEqual(pixels(sheet, "D"), 70)
            self.assertGreaterEqual(pixels(sheet, "E"), 8 * 15)

    def test_very_long_text_is_limited_and_charts_keep_their_room(self):
        def fill(_, sheet):
            sheet.write_row(0, 0, ["x" * 5000, "a", "b"])
            sheet.keep_room(1, 4, 740)

        sheet = self.build(fill)
        self.assertLess(pixels(sheet, "A"), 720)
        # openpyxl keeps equal neighbours as one entry, so read the entries.
        total = sum((entry.max - entry.min + 1) * entry.width * 7 for key, entry in sheet.column_dimensions.items() if key != "A")
        self.assertGreaterEqual(total, 730)

    def test_map_columns_share_one_width_without_the_title(self):
        rows = [["FAX000 #12 WT1 with a long title", None, None], [None, 10, 11], [10, .5, 1234.5]]
        book = load_workbook(BytesIO(chart_tables.workbook([{"name": "Maps", "map": True, "decimal": True, "rows": rows}])))
        entries = [entry for entry in book["Maps"].column_dimensions.values() if entry.width]
        self.assertEqual(len({entry.width for entry in entries}), 1)
        self.assertLess(entries[0].width * 7, 80)

    def test_charts_name_the_font(self):
        stream = BytesIO()
        with Book(stream, {"in_memory": True}) as book:
            sheet = book.add_worksheet("A")
            sheet.write_column(0, 0, [1, 2])
            chart = book.add_chart({"type": "line"})
            chart.add_series({"values": "=A!$A$1:$A$2", "data_labels": {"value": True, "font": {"size": 9}}})
            chart.set_title({"name": "Title", "name_font": {"size": 12}})
            sheet.insert_chart(0, 2, chart)
        with ZipFile(BytesIO(stream.getvalue())) as parts:
            text = parts.read("xl/charts/chart1.xml").decode()
        self.assertGreaterEqual(text.count('<a:latin typeface="Calibri"'), 3)

    def test_flow_file_fits_its_names(self):
        name = "Scan0 Monitor with a long name"
        sheet = load_workbook(BytesIO(flow_workbook("EA", {"rows": [{"tno": 240, "name": name}]})))["EA"]
        self.assertGreaterEqual(pixels(sheet, "B"), text_pixels(name))
        self.assertEqual((sheet["B2"].font.name, sheet["B2"].font.scheme), ("Calibri", None))


if __name__ == "__main__":
    unittest.main()
