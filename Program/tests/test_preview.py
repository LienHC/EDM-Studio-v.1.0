"""Acceptance cases for the first Studio review build."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from openpyxl import load_workbook
import app
from engine import identity
from lot_database import LotDatabase


class PreviewTests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = LotDatabase(self.root / "Database")

    def source(self, suffix, records):
        p = self.root / f"FAX000{suffix}_WT2.asc"
        p.write_text(f"LOT=FAX000{suffix} WNO=01 STEP=12\nProgram=TEST_VER_EA\n"+records)
        return p

    def test_same_prefix_different_sublots_keep_distinct_originals(self):
        ids = set()
        for suffix in (".01","B02"):
            p = self.source(suffix, "TNO=500 X=1 Y=2 FCNTD=2\n")
            self.assertEqual(identity(p).label,"FAX000#01")
            self.assertNotIn("FAX000"+suffix,app.asc_labels([p])[0])
            row = self.db.import_file(p, lambda _:None)
            ids.add(row["id"])
            with patch.object(app,"LOT_DB",self.db):
                restored = Path(app.DesktopAPI()._export_asc(row["id"])["path"])
            self.assertEqual(p.read_bytes(),restored.read_bytes())
            self.assertNotIn("FAX000"+suffix,restored.name)
            self.assertEqual(identity(restored).source_wt,2)
        self.assertEqual(len(ids),2)

    def test_incomplete_archive_never_replaces_destination(self):
        p = self.source("A","TNO=501 X=1 Y=2 FCNTD=1\n")
        with patch("lot_database.CHUNK_SIZE",10):
            number = self.db.import_file(p,lambda _:None)["id"]
        out = self.root / "existing.asc"
        out.write_bytes(b"previous")
        with self.db.connection(write=True) as db:
            db.execute("DELETE FROM originals WHERE part=1")
        with self.assertRaisesRegex(ValueError,"segment"):
            self.db.export_original(number,out)
        self.assertEqual(out.read_bytes(),b"previous")

    def test_rejected_conflict_does_not_change_statistics(self):
        p = self.source("A","TNO=500 X=1 Y=2 CURRENT=12 UA\nX=1 Y=2 CURRENT=13 UA\n")
        with self.assertRaisesRegex(ValueError,"Review"):
            self.db.import_file(p,lambda _:None)
        self.assertEqual(next((self.db.folder/"Records"/"Review").glob("*.asc")).read_bytes(),p.read_bytes())
        self.assertEqual(self.db.catalog()["lots"],[])

    def test_audit_preserves_events_without_inflating_yield(self):
        p = self.source("A01","DUT=2 X=1 Y=2 DC=Pass\nTNO=1000 X=1 Y=2 CATLST: 0010\n"
                        "TNO=500 X=1 Y=2 CURRENT=12 UA\nX=1 Y=2 CURRENT=0.012 MA\n"
                        "TNO=501 X=1 Y=2 FBC BY BLK= "+"0 "*256+"\n"
                        "[2,501,1,2,3,4,5,6,]\n[2,501,1,2,\n3,4,5,6,]\n")
        number=self.db.import_file(p,lambda _:None)["id"]
        state={}
        with patch.object(app,"LOT_DB",self.db), patch.object(app,"STATE",state):
            app.run_job("raw-audit",{"id":number})
        self.assertFalse(state["error"],state["error"])
        book=load_workbook(state["output"][0])
        try:
            self.assertEqual(book["Summary"]["B2"].value,"FAX000")
            self.assertEqual(book["Measurements"].max_row,3)
            self.assertEqual(book["Chip events"]["G3"].value,"0010")
            self.assertEqual(book["BLK counts"].max_column,260)
            rows=list(book["Address events"].values)
            self.assertEqual([r[0] for r in rows[1:]],[8,9])
            self.assertEqual(rows[1][1:],(2,501,1,2,3,4,5,6))
            self.assertEqual(rows[1][1:],rows[2][1:])
        finally:
            book.close()
        self.assertEqual(self.db.analyze({"sources":[number],"tno":500,"kind":"CURRENT"})["stats"]["n"],1)
