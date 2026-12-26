"""Test Flows are read from the files in Database/TNO_Flows."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from openpyxl import Workbook

import app
from measurement import GeneralTNO
from workbook_settings import flow_workbook, workbook_versions


HEADER = ["Type", "Test Number", "Fail Cat.", "Test Name", "VDD/VDDC/VDDIT", "Reject Item", "Notes"]


def flow(name, volts=1.0):
    return {"rows": [dict(tno=500, name=name, voltage=volts)]}


class GeneralTNOTests(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.flows = self.root / "Database" / "TNO_Flows"
        self.old = self.root / "TNO_Flows"
        self.enterContext(patch.object(app, "LOT_DB", app.LotDatabase(self.root / "Database")))
        self.enterContext(patch.object(app, "PROFILES", self.root / "settings.json"))
        self.enterContext(patch.object(app, "OLD_FLOW_FOLDER", self.old))

    def read(self, **data):
        answer = app.DesktopAPI().request("flows", data)
        self.assertNotIn("bridge_error", answer)
        return answer

    def test_a_new_folder_starts_without_a_flow(self):
        answer = self.read(start=True)
        self.assertEqual((answer["versions"], answer["files"]), ({"Ver.EA": {"rows": []}}, []))
        self.assertTrue(self.flows.is_dir())

    def test_a_missing_file_is_named_without_its_folder(self):
        with patch.object(app, "get_settings", side_effect=FileNotFoundError(2, "No such file", str(self.root / "own" / "Flow.xlsx"))):
            self.assertEqual(app.DesktopAPI().request("flows", {}), {"bridge_error": "File not found: Flow.xlsx"})

    def test_own_flows_go_before_the_example_of_earlier_versions(self):
        full = flow_workbook("Ver.EA", {"rows": [{"tno": 500 + number, "name": f"Scan {number}", "voltage": 1} for number in range(269)]})
        template = flow_workbook("Ver.EA", {"rows": [{"tno": 9001, "name": "Example", "voltage": 1}]})
        self.enterContext(patch.object(app, "EXAMPLE_FLOW", app.hashlib.sha256(template).hexdigest()))
        self.enterContext(patch.object(app, "OLD_EA_TEMPLATES", {app.hashlib.sha256(full).hexdigest()}))
        self.flows.mkdir(parents=True)
        target = self.flows / "General TNO Ver.EA.xlsx"
        for content in (template, b"edited", full):
            target.write_bytes(content)
            app.prepare_flow_folder()
            self.assertEqual(target.read_bytes(), content)
        self.assertEqual(len(self.read(start=True)["versions"]["Ver.EA"]["rows"]), 269)
        # Beside the example, another Ver.EA file is the one in use.
        target.write_bytes(template)
        (self.flows / "Ver.EA.csv").write_text("TNO,Item Name,Voltage\n500,Scan,1\n", encoding="utf8")
        answer = self.read(start=True)
        self.assertEqual([row["tno"] for row in answer["versions"]["Ver.EA"]["rows"]], [500])
        self.assertEqual([file["name"] for file in answer["files"]], ["Ver.EA.csv"])
        (self.flows / "Ver.EA.csv").unlink()
        # A Ver.EA file of another type is enough.
        target.unlink()
        (self.flows / "Ver.EA.csv").write_text("TNO,Item Name,Voltage\n500,Scan,1\n", encoding="utf8")
        app.prepare_flow_folder()
        self.assertFalse(target.exists())

    def test_files_are_read_live_and_problems_are_listed(self):
        self.flows.mkdir(parents=True)
        book = Workbook()
        book.active.title = "Ver.FA"
        book.active.append(HEADER)
        book.active.append(["Function", 500, 9, "Scan0", "0/1/1", True, "For review"])
        book.active.append([None, 501, 9, "Scan1", "1/1/1", "No"])
        book.active.merge_cells("A2:A3")
        for name in ("General TNO Ver.FA.xlsx", "Ver.HA.xlsx", "My flow.xlsx", "~$General TNO Ver.FA.xlsx"):
            book.save(self.flows / name)
        book.close()
        csv = self.flows / "Ver.GA.csv"
        csv.write_text("TNO,Item Name,Voltage\n520,Scan0,0.99\n", encoding="utf8")
        (self.flows / "Ver.FA.csv").write_text("TNO,Item Name,Voltage\n1,Other,1\n", encoding="utf8")
        answer = self.read()
        self.assertEqual(set(answer["versions"]), {"Ver.EA", "Ver.FA", "Ver.GA"})
        errors = {f["name"]: f["error"] for f in answer["files"]}
        self.assertEqual((errors["General TNO Ver.FA.xlsx"], errors["Ver.GA.csv"]), ("", ""))
        self.assertIn("Rename the sheet to Ver.HA", errors["Ver.HA.xlsx"])
        self.assertIn("Name the file", errors["My flow.xlsx"])
        self.assertIn("already provides", errors["Ver.FA.csv"])
        self.assertEqual(len(errors), 5)
        rows = answer["versions"]["Ver.FA"]["rows"]
        self.assertEqual([(r["type"], r["vdd"], r["reject"]) for r in rows], [("Function", 0, "Yes"), ("Function", 1, "No")])
        self.assertEqual(app.flow_profiles(app.get_settings())["FA"]["rows"], rows)
        csv.write_text("TNO,Item Name,Voltage\n520,Changed name,0.99\n", encoding="utf8")
        self.assertEqual(self.read()["versions"]["Ver.GA"]["rows"][0]["name"], "Changed name")
        csv.unlink()
        self.assertNotIn("Ver.GA", self.read()["versions"])

    def test_flows_of_an_earlier_version_are_taken_over_once(self):
        self.old.mkdir()
        for version, name in (("Ver.EB", "file"), ("Ver.FA", "file")):
            (self.old / f"General TNO {version}.xlsx").write_bytes(flow_workbook(version, flow(name)))
        saved = {"general": flow("=saved", 0), "tno_versions": {"general": {"Ver.FA": flow("saved")}, "full": {"Ver.EB": {"rows": []}}},
                 "full": {"mode": "FBC0", "rows": [{"tno": 1}]}, "yield_names": {"EA": {"7": "0.88 V"}}}
        app.PROFILES.write_text(json.dumps(saved), encoding="utf8")
        versions = self.read(start=True)["versions"]
        # Saved settings went before the files, so they still do.
        self.assertEqual({v: c["rows"][0]["name"] for v, c in versions.items()}, {"Ver.EA": "=saved", "Ver.EB": "file", "Ver.FA": "saved"})
        self.assertEqual(versions["Ver.EA"]["rows"][0]["voltage"], 0)
        self.assertEqual(json.loads(app.PROFILES.read_text(encoding="utf8")), saved)
        self.assertEqual(app.get_settings()["yield_names"], saved["yield_names"])
        # From now on only the files in Database count.
        (self.flows / "General TNO Ver.FA.xlsx").unlink()
        (self.flows / "General TNO Ver.EA.xlsx").write_bytes(flow_workbook("Ver.EA", flow("edited")))
        versions = self.read(start=True)["versions"]
        self.assertEqual({v: c["rows"][0]["name"] for v, c in versions.items()}, {"Ver.EA": "edited", "Ver.EB": "file"})

    def test_written_flows_read_back_the_same(self):
        csv = self.root / "own.csv"
        csv.write_text("Type,Test Number,Fail Cat,Test Name,VDD/VDDC/VDDIT\nOpen/Short,1,10,Open,0/0/0\n"
                       "ISB Judge,2,,Current,0.9/0.8/0.9\nFunction,3,5,Scan,//\n", encoding="utf8")
        path = self.root / "copy.xlsx"
        path.write_bytes(flow_workbook("Ver.EA", GeneralTNO.from_csv(csv).json()))
        first = workbook_versions(path)
        self.assertEqual([row["tno"] for row in first["Ver.EA"]["rows"]], [1, 2, 3])
        path.write_bytes(flow_workbook("Ver.EA", first["Ver.EA"]))
        self.assertEqual(workbook_versions(path), first)

    def test_removed_actions_are_rejected(self):
        for action in ("analyze", "batch", "export", "reopen", "pattern-export", "view", "demo", "settings", "save-settings", "flow-refresh"):
            self.assertIn("bridge_error", app.DesktopAPI().request(action, {}), action)

    def test_excel_can_keep_large_tno_and_zero_volts(self):
        with TemporaryDirectory() as folder:
            path = Path(folder)/"items.xlsx"
            book = Workbook()
            book.active.title = "Config"
            book.active.append(["TNO","Item Name","Voltage"])
            book.active.append([5100,"Current",0])
            book.active.append([5101,"Vmin",None])
            book.save(path)
            book.close()
            rows = workbook_versions(path)["Ver.EA"]["rows"]
            self.assertEqual(rows[0], {"tno":5100,"name":"Current","voltage":0})
            self.assertIsNone(rows[1]["voltage"])

    def test_reject_mixed_formats_duplicates_and_nonfinite_voltage(self):
        row = dict(tno=500,name="Current",voltage=1.2)
        for rows in ([row,row],[dict(row,voltage="nan")],[dict(row,stop="Scan")],[dict(row,name="")]):
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                GeneralTNO.create(rows)


class TestCatTests(TestCase):
    """Column G sorts the tests into five kinds."""
    HEAD = ["Type", "Test Number", "Fail Cat", "Test Name", "VDD/VDDC/VDDIT", "Reject", "Test Cat."]

    def flow(self, *cats, head=HEAD):
        return GeneralTNO.from_table([head, *(["Scan0", 1 + i, None, "Scan0", "1V/1V/1V", None, cat] for i, cat in enumerate(cats))]).json()

    def test_the_five_kinds_are_read_and_written(self):
        flow = self.flow("-", " power  PIN", "Fail Bit Count", "vmin", "Current", None)
        self.assertEqual([row.get("test_cat") for row in flow["rows"]], ["-", "Power pin", "Fail Bit Count", "Vmin", "Current", None])
        with TemporaryDirectory() as folder:
            path = Path(folder) / "General TNO Ver.FA.xlsx"
            path.write_bytes(flow_workbook("Ver.FA", flow))
            self.assertEqual(workbook_versions(path)["Ver.FA"], flow)

    def test_afm_reset_belongs_to_the_next_test(self):
        reset, test = [None, None, None, "AFM Reset"], lambda tno: ["Scan0", tno, None, "Scan0", "1V/1V/1V"]
        flow = GeneralTNO.from_table([self.HEAD, test(1), reset, test(2), test(3), reset, reset, test(4), reset]).json()
        self.assertEqual([row.get("afm_reset") for row in flow["rows"]], [None, True, None, True])
        self.assertEqual(GeneralTNO.create(flow["rows"]).json(), flow)
        with TemporaryDirectory() as folder:
            path = Path(folder) / "General TNO Ver.FA.xlsx"
            path.write_bytes(flow_workbook("Ver.FA", flow))
            self.assertEqual(workbook_versions(path)["Ver.FA"], flow)

    def test_another_kind_is_refused_and_another_column_is_not_read(self):
        with self.assertRaisesRegex(ValueError, "TNO 1: Test Cat. must be"):
            self.flow("Voltage")
        self.assertNotIn("test_cat", self.flow("Voltage", head=self.HEAD[:6] + ["Notes"])["rows"][0])

