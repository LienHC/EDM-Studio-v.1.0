from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from openpyxl import Workbook

from measurement import GeneralTNO, _parse_value
from workbook_settings import workbook_versions


class CurrentFlowTests(TestCase):
    def test_supply_and_judge_boundaries(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "flow.xlsx"
            book = Workbook()
            sheet = book.active
            sheet.title = "Ver.EA"
            sheet.append(["Type", "Test Number", "Fail Cat", "Test Name", "VDD/VDDC/VDDIT"])
            sheet.append(["ISB Judge", 1, 2, "ISB VDD", "0/-0.6/900mV"])
            sheet.append([None, 2, 2, "ISB VDDC", None])
            sheet.merge_cells("A2:A3")
            sheet.append([None, 3, 2, "ISB VDDIT", "1//0"])
            book.save(path)
            rows = workbook_versions(path)["Ver.EA"]["rows"]
            self.assertEqual([r["type"] for r in rows], ["ISB Judge", "ISB Judge", ""])
            self.assertEqual([(r["vdd"], r["vddc"], r["vddit"]) for r in rows],
                             [(0, -0.6, 0.9), (None, None, None), (1, None, 0)])
            self.assertEqual(GeneralTNO.create(rows).json()["rows"], rows)

    def test_current_scales(self):
        for raw in ("-0.000001 A", "-0.001 mA", "-1 uA", "-1 µA", "-1 μA", "-1000 nA"):
            with self.subTest(raw=raw):
                self.assertEqual(_parse_value("CURRENT", raw, "uA"), -1)
