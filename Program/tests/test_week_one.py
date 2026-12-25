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
        self.enterContext(patch.object(app,"PROFILES",self.root/"settings.json"))
        flows = self.root/"Database"/"TNO_Flows"
        flows.mkdir(parents=True,exist_ok=True)
        (flows/"Ver.XX.csv").write_text("Type,Test Number,Fail Cat,Test Name,VDD/VDDC/VDDIT\nFunction (Hard Fail),801,71,Scan demo,1/1/1\n"
            "Function (Soft Fail),802,72,March demo,0.8/0.8/1\nFunction (Hold),803,73,Retention demo,0.7/0.7/1\nFunction (Soft Fail),804,74,Demo Pass Cat,//\n")
        (self.root/"plan.csv").write_text("Lot,Version,Wafers\nFAX000,Ver.XX,01-03\n")
        # TNO 802 has 1,007 fail bits, of which the tester lists 1,000. Only W01 names their BLKs.
        self.raw = {"paths": [self.wafer("01", 1, (1, 1007, 0, 1), blocks=True), self.wafer("01", 2, (0, 0, 0, 1)), self.wafer("03", 1, (1, 1007, 1, 1))],
                    "plan": str(self.root/"plan.csv")}
    def wafer(self, number, stage, counts, blocks=False):
        lines = [f"LOT=FAX000 WNO={number} STEP=WTT{stage}", "PROGRAM=SIM_VER_XX"]
        for tno, count in zip(range(801, 805), counts):
            lines += [f"TNO={tno} X=1 Y=1 FCNTD={count}", f"TNO={tno} X=2 Y=1 FCNTD=0"]
            if count and tno != 804:
                lines += [f"TNO={tno} dbk=1 >", *(f"[2,{tno},1,1,3,{row},1,0,]" for row in range(min(count, 1000)))]
            if blocks and tno == 802:
                lines.append("TNO=802 X=1 Y=1 FBC BY BLK= "+" ".join("7" if block == 6 else "0" for block in range(256)))
        path = self.root/f"W{number}_WT{stage}.asc"
        path.write_text("\n".join(lines)+"\n")
        return str(path)
    def report(self, **params):
        output, warnings = [], []
        entries = app.function_outputs(params,output,warnings)
        book = load_workbook(output[0], read_only=True)
        self.addCleanup(book.close)
        return entries,warnings,{s.title:list(s.values)[1:] for s in book}

    def test_all_wafers_reimport_and_fill_gap(self):
        entries, issues, data = self.report(**self.raw)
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
        repeated, _, again = self.report(**self.raw)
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

    def test_a_flow_does_not_apply_to_other_versions(self):
        other = self.root/"other.asc"
        other.write_text("LOT=SIM000 WNO=01 STEP=WTT1\nPROGRAM=SIM_VER_YY\nTNO=801 X=1 Y=1 FCNTD=1\n")
        self.raw["paths"].append(str(other))
        _, warnings, data = self.report(**self.raw)
        self.assertEqual(len(data["Lot Coverage"]), 2)
        self.assertTrue(any("SIM000" in w for w in warnings))
        self.assertEqual({r[0] for r in data["Yield Summary"]}, {"FAX000"})
