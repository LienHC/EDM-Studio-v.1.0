import gzip
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from openpyxl import load_workbook
import app
from lot_database import LotDatabase, unpack_original, unpack_pins


FLOW = """Type,Test Number,Fail Cat,Test Name,VDD/VDDC/VDDIT
Open/Short,105,,Open,0/0/0
Open/Short,106,,Short,0/0/0
Leak,701,,Input Leak,1/1/1
ISB Judge,702,,ISB VDDC,0.9/0.9/0.9
ISB Monitor,703,,ISB VDD,0.9/0.9/0.9
Function,704,,FCNTD demo,0.9/0.8/0.9
Function,705,,VMIN demo,//
"""


class RawWorkflowTests(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.db = LotDatabase(self.root / "Database")
        self.enterContext(patch.object(app, "LOT_DB", self.db))
        self.enterContext(patch.object(app, "PROFILES", self.root / "settings.json"))
        app.flow_folder().mkdir(parents=True)
        (app.flow_folder() / "Ver.EA.csv").write_text(FLOW, encoding="utf8")

    def test_one_flow_archive_then_report(self):
        sample = self.root / "01.asc"
        sample.write_text("LOT=FAX000 WNO=01 STEP=WTT1\nPROGRAM=SIM_VER_EA\n"
                          "TNO=105 X=1 Y=2 -411MV -412MV\nTNO=702 X=1 Y=2 CURRENT=0 UA\n")
        number = self.db.import_file(sample, lambda _: None)["id"]
        sample.unlink()
        out, issues = [], []
        app.measurement_outputs(dict(source_ids=[number], _stage=self.root, use_general=True), out, issues)
        self.assertFalse(issues)
        book = load_workbook(out[0], read_only=True)
        self.addCleanup(book.close)
        rows = list(book["Test Flow"].values)
        self.assertEqual(len(rows), 8)
        self.assertEqual(rows[1][-3:], ("No measurement", 0, 1))
        self.assertEqual(rows[4][1:4], ("ISB Judge", 702, "ISB VDDC"))
        self.assertEqual(rows[4][-3:], ("CURRENT", 1, 1))
        self.assertEqual(rows[6][5:8], (0.9, 0.8, 0.9))
        self.assertIn("Expected 45", list(book["Import Warnings"].values)[1][-1])
        self.assertEqual(len(self.db.catalog("FAX000")["sources"]), 1)

    def test_no_cross_version_fallback(self):
        sample = self.root / "01.asc"
        sample.write_text("LOT=FAX000 WNO=01 STEP=WTT1\nPROGRAM=SIM_VER_EB\nTNO=702 X=1 Y=2 CURRENT=1 UA\n")
        out, issues = [], []
        app.measurement_outputs(dict(paths=[str(sample)], use_general=True), out, issues)
        self.assertFalse(out)
        self.assertIn("Ver.EB", issues[0])

    def test_legacy_pin_compression(self):
        path = app.MEASUREMENT_DEMO / "Integrated_01.asc"
        number = self.db.import_file(path, lambda _: None)["id"]
        params = dict(sources=[number], kind="PIN", pin="Pin29", tno=105)
        expected = self.db.analyze(params)
        with self.db.connection(write=True) as db:
            for sid, part, data in db.execute("SELECT * FROM originals").fetchall():
                db.execute("UPDATE originals SET data=? WHERE source=? AND part=?",
                           (gzip.compress(unpack_original(data), 1), sid, part))
            for tno,x,y,value in db.execute("SELECT tno,x,y,value FROM readings WHERE kind='PIN'").fetchall():
                db.execute("UPDATE readings SET value=? WHERE tno=? AND x=? AND y=?", (unpack_pins(value),tno,x,y))
            db.execute("PRAGMA user_version=4")
        self.db.compact(lambda _: None)
        restored = self.root / "copy.asc"
        self.db.export_original(number, restored)
        self.assertEqual(restored.read_bytes(), path.read_bytes())
        self.assertEqual(self.db.analyze(params), expected)
        with self.db.connection() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM readings WHERE kind='PIN' AND typeof(value)='blob'").fetchone()[0],24)
