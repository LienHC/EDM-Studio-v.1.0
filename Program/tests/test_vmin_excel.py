"""Excel box plots: chart data must match the box plot rules of the Vmin page."""
from io import BytesIO
import unittest
from zipfile import ZipFile

from openpyxl import load_workbook

import vmin_excel


def example(cells, voltages=(.56, .60, .64, .68, .72, 1.20), monitors=("Scan0 Monitor",)):
    maps = [{"source": 1, "monitor": name, "cells": cells, "voltages": list(voltages)} for name in monitors]
    return vmin_excel.workbook(maps, {1: {"lot": "FAX001", "wafer": 3}}, 2, ["FAX001"])


class VminExcelTest(unittest.TestCase):
    def test_box_values(self):
        box = vmin_excel.summary([.60, .64, .64, .68, .68, .72, 1.20])
        self.assertAlmostEqual(box["q1"], .64)
        self.assertAlmostEqual(box["median"], .68)
        self.assertAlmostEqual(box["q3"], .70)
        self.assertEqual((box["low"], box["high"]), (.60, .72))

    def test_tested_steps_are_evenly_spaced(self):
        self.assertEqual([round(p, 6) for p in vmin_excel.axis_positions([.56, .60, .64, .72, 1.20])], [2, 3, 4, 5, 6])
        self.assertEqual(vmin_excel.axis_positions([.56]), [2])

    def test_counts_and_labels(self):
        cells = [[10, 10, "vmin", .64], [11, 10, "vmin", .68], [12, 10, "below", .56], [13, 10, "no-fail", None],
                 [14, 10, "upper", None], [15, 10, "missing", None], [16, 10, "uncertain", None]]
        book = load_workbook(BytesIO(example(cells)), data_only=True)
        row = [cell.value for cell in book["Scan0"][vmin_excel.FIRST + 2]]
        self.assertEqual(row[:3] + row[8:11], ["FAX001", "#03", 2, 1, 1, 3])
        shown = [cell.value for column in book["Scan0 Data"].iter_cols(3, 3, 3) for cell in column]
        self.assertEqual(shown, [.64, .68, "≤0.56", "No Fail"] + ["Can't Judge"] * 3)

    def test_lowest_and_highest_median_are_marked(self):
        marks = vmin_excel.median_marks
        sets = [[.6], [.7], [], [.6, .6, .7], [.65]]
        self.assertEqual(marks(sets, False), ["better", "worse", None, None, None])
        self.assertEqual(marks(sets, True), ["worse", "better", None, None, None])
        self.assertEqual(marks([[.6], [.7], [.6]], False), ["better", "worse", "better"])
        self.assertEqual(marks([[.6], [.6, .6, .7], []], False), [None] * 3)
        self.assertEqual(marks([[.6], []], False), [None] * 2)
        maps = [{"source": i, "monitor": "Scan0 Monitor", "voltages": [.56, .60, .64], "cells": [[1, 1, "vmin", volts]]}
                for i, volts in enumerate((.60, .56, .64), 1)]
        sources = {i: {"lot": "FAX001", "wafer": i} for i in (1, 2, 3)}
        for higher, colors in ((False, ["FF1565D8", "FFD32F2F"]), (True, ["FFD32F2F", "FF1565D8"])):
            sheet = load_workbook(BytesIO(vmin_excel.workbook(maps, sources, 0, ["FAX001"], higher)))["Scan0"]
            fills = [sheet.cell(vmin_excel.FIRST + 2 + i, 6).fill.fgColor.rgb for i in range(3)]
            self.assertEqual(fills[1:], colors)
            self.assertNotIn(fills[0], colors)

    def test_monitors_of_a_wafer_are_compared_side_by_side(self):
        steps = {"Scan0 Monitor": (.56, .60), "Retention Monitor": (.30, .60)}
        maps = [{"source": source, "monitor": name, "voltages": list(volts), "cells": [[1, 1, "vmin", .60], [2, 1, "below", volts[0]]]}
                for source in (1, 2) for name, volts in steps.items()]
        sources = {1: {"lot": "FAX001", "wafer": 1}, 2: {"lot": "FAX001", "wafer": 2}}
        book = load_workbook(BytesIO(vmin_excel.workbook(maps, sources, 0, ["FAX001"])), data_only=True)
        self.assertEqual(book.sheetnames, ["Comparison", "Comparison Data", "Scan0", "Scan0 Data", "Retention", "Retention Data"])
        rows = [[cell.value for cell in book["Comparison"][vmin_excel.FIRST + 2 + i]] for i in range(4)]
        self.assertEqual([row[:3] + [row[8]] for row in rows], [["FAX001 #01", "Scan0", 1, 1], [None, "Retention", 1, 1],
                                                                ["FAX001 #02", "Scan0", 1, 1], [None, "Retention", 1, 1]])
        self.assertEqual(book["Comparison Data"]["C4"].value, "≤Lowest")
        self.assertEqual(book["Retention Data"]["C4"].value, "≤0.30")

    def test_typed_title_names_its_chart(self):
        maps = [{"source": 1, "monitor": name, "voltages": [.56, .60], "cells": [[1, 1, "vmin", .60]]} for name in ("A Monitor", "B Monitor")]
        payload = vmin_excel.workbook(maps, {1: {"lot": "FAX001", "wafer": 1}}, 0, ["FAX001"],
                                      titles={"A Monitor/B Monitor": "=比較圖", "B Monitor": "Mine"})
        book = load_workbook(BytesIO(payload))
        self.assertEqual([book[name]["A1"].value.split(" - Vmin(")[0] for name in ("Comparison", "A", "B")],
                         ["=比較圖", "Vmin Box Plot - A", "Mine"])
        with ZipFile(BytesIO(payload)) as parts:
            # A leading = would turn the chart title into a formula.
            self.assertIn("<a:t>比較圖 (FBC1", parts.read("xl/charts/chart1.xml").decode())

    def test_typed_monitor_names_label_the_comparison(self):
        maps = [{"source": 1, "monitor": name, "voltages": [.56, .60], "cells": [[1, 1, "vmin", .60]]} for name in ("Scan0 Monitor", "Retention Monitor")]
        data = vmin_excel.workbook(maps, {1: {"lot": "FAX001", "wafer": 3}}, 0, ["FAX001"], names={"Scan0 Monitor": "=Fast", "Other Monitor": "X"})
        sheet = load_workbook(BytesIO(data))["Comparison"]
        first = [sheet.cell(vmin_excel.FIRST + 2 + i, 2) for i in range(2)]
        self.assertEqual([(cell.value, cell.data_type) for cell in first], [("=Fast", "s"), ("Retention", "s")])
        self.assertTrue(sheet.cell(vmin_excel.FIRST - 2, 1).value.endswith("=Fast = Scan0."))

    def test_sub_lots_are_labeled_apart(self):
        maps = [{"source": i, "monitor": "Scan0 Monitor", "voltages": [.56, .60], "cells": [[1, 1, "vmin", .60]]} for i in (1, 2)]
        sources = {1: {"lot": "FAX001", "wafer": 1, "label": "=New"}, 2: {"lot": "FAX001", "wafer": 2, "label": "Old process"}}
        book = load_workbook(BytesIO(vmin_excel.workbook(maps, sources, 0, ["Old process", "=New"])))
        cells = {(cell.value, cell.data_type) for sheet in book for row in sheet.iter_rows() for cell in row if cell.value}
        self.assertTrue({("=New", "s"), ("Old process", "s")} <= cells)
        self.assertNotIn(("FAX001", "s"), cells)

    def test_median_labels_are_optional(self):
        maps = [{"source": 1, "monitor": "Scan0 Monitor", "voltages": [.56, .60], "cells": [[1, 1, "vmin", .60]]}]
        for labels in (True, False):
            payload = vmin_excel.workbook(maps, {1: {"lot": "FAX001", "wafer": 1}}, 0, ["FAX001"], labels=labels)
            with ZipFile(BytesIO(payload)) as book:
                self.assertEqual("$F$28" in book.read("xl/charts/chart1.xml").decode(), labels)

    def test_chart_has_no_question_mark_or_no_fail(self):
        with ZipFile(BytesIO(example([[10, 10, "vmin", .64], [11, 10, "uncertain", None]]))) as book:
            chart = book.read("xl/charts/chart1.xml").decode()
        self.assertIn("Can't Judge", chart)
        for text in ("No Fail", "<c:v>?</c:v>", "break"):
            self.assertNotIn(text, chart)

    def test_wafer_without_exact_values_and_single_step(self):
        load_workbook(BytesIO(example([[10, 10, "no-fail", None]])))
        load_workbook(BytesIO(example([[10, 10, "vmin", .56]], (.56,))))

    def test_sheet_names_are_valid_and_unique(self):
        names = load_workbook(BytesIO(example([[10, 10, "vmin", .64]],
            monitors=("A very long Monitor name/one", "A very long Monitor name/two")))).sheetnames
        self.assertEqual(len(set(names)), 6)
        self.assertTrue(all(len(name) <= 31 for name in names))


if __name__ == "__main__":
    unittest.main()
