from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from openpyxl import load_workbook
import app



class WeekOneTests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = app.LotDatabase(self.root/"Database")
        self.enterContext(patch.object(app,"LOT_DB",self.db))
        self.enterContext(patch.object(app,"STATE",{}))
    def report(self, **params):
        output, warnings = [], []
        entries = app.function_outputs(params,output,warnings)
        book = load_workbook(output[0], read_only=True)
        self.addCleanup(book.close)
        return entries,warnings,{s.title:list(s.values)[1:] for s in book}

    def test_all_wafers_reimport_and_fill_gap(self):
        demo = app.DesktopAPI().request("week-demo",{})
        self.assertEqual(len(demo["paths"]), 3)
        entries, issues, data = self.report(**demo)
        self.assertFalse(issues)
        self.assertEqual(data["Lot Coverage"][0][2:5], (3, 2, "02"))
        self.assertEqual(len(data["Wafer List"]), 3)
        for family in ("Scan", "March", "Retention"):
            self.assertEqual(len(data[family]), 3)
        self.assertEqual({r[3] for r in data["Yield Summary"]}, {801,802,803})
        hit = next(r for r in data["Func Fail"] if r[5]==802)
        self.assertEqual(hit[12:15], (1007,1000,"Reached"))
        self.assertEqual(hit[18], "6=7")
        self.assertTrue(any(r[17]=="Incomplete: BLK required" for r in data["Func Fail"]))
        repeated, _, again = self.report(**demo)
        self.assertTrue(all(r["duplicate"] for r in repeated))
        self.assertEqual(data, again)
        _, _, restored = self.report(source_ids=[entries[0]["id"]])
        self.assertEqual(restored, data)
        extra = self.root/"extra.asc"
        extra.write_text("LOT=FAX000.A WNO=02 STEP=WTT1\nPROGRAM=SIM_VER_XX\nTNO=801 X=1 Y=1 FCNTD=0\n")
        _, _, updated = self.report(paths=[str(extra)])
        self.assertEqual(updated["Lot Coverage"][0][2:5], (3,3,None))
        self.assertNotIn("FAX000.A", str(updated))
        self.assertTrue(updated["Yield Summary"])

    def test_demo_flow_does_not_apply_to_other_lots(self):
        demo = app.DesktopAPI().request("week-demo", {})
        other = self.root/"other.asc"
        other.write_text("LOT=SIM000 WNO=01 STEP=WTT1\nPROGRAM=SIM_VER_XX\nTNO=801 X=1 Y=1 FCNTD=1\n")
        demo["paths"].append(str(other))
        _, warnings, data = self.report(**demo)
        self.assertEqual(len(data["Lot Coverage"]), 2)
        self.assertTrue(any("SIM000" in w for w in warnings))
        self.assertEqual({r[0] for r in data["Yield Summary"]}, {"FAX000"})
