"""The files of an earlier version move into Database, and nothing is replaced or lost."""
from contextlib import closing
import json
from pathlib import Path
import shutil
import sqlite3
import sys
from tempfile import TemporaryDirectory
from unittest import TestCase, main, skipUnless

import data_folder
from lot_database import LotDatabase


class DataFolderTests(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / "EDM Studio"
        self.root.mkdir()

    def write(self, name, text="x"):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def lots(self, folder, lot="FAX000AA", reports=()):
        db = LotDatabase(self.root / folder)
        with db.connection(write=True) as store:
            store.execute("INSERT INTO sources(sha256,filename,lot,wafer,step,wt,version,size) VALUES(?,?,?,1,1,1,'EA',1)", (lot, lot, lot))
            store.executemany("INSERT INTO reports(lot_key,kind,path,wafers) VALUES('FAX000',?,?,'[1]')", reports)
        return db

    def files(self):
        return {path.relative_to(self.root).as_posix(): path.read_bytes() for path in self.root.rglob("*") if path.is_file()}

    def old_version(self):
        self.lots("Lot_Data", reports=[("lot-chart", "../Chart_Output/FAX000/ISB/a.png"), ("lot-chart", "FAX000/LOT_Charts/old.png"),
                                       ("measurement", "FAX000/Wafer_Measurement/m.xlsx"), ("lot-chart", "../Chart_Output/FAX000/ISB/deleted.png")])
        for name in ("Lot_Data/FAX000/LOT_Charts/old.png", "Lot_Data/FAX000/Wafer_Measurement/m.xlsx", "Lot_Data/Weekly/w.xlsx",
                     "Lot_Data/Review/r.asc", "Lot_Data/Flow_History/h.json", "Lot_Data/TNO_Flows/General TNO Ver.EA.xlsx",
                     "Lot_Data/split_tables.json", "Lot_Data/split_tables.before.json", "Lot_Data/vmin_cache.sqlite3", "Lot_Data/My notes/n.txt",
                     "Chart_Output/FAX000/ISB/a.png", "Chart_Output/FAX001/Vmin/b.png", "settings.local.json", "TNO_Flows/Ver.FA.csv"):
            self.write(name, name)

    def check_new_layout(self):
        found = self.files()
        found.pop("Database/lot.sqlite3")
        self.assertEqual({name: text.decode() for name, text in found.items()}, {
            "Database/Output/FAX000/LOT_Charts/old.png": "Lot_Data/FAX000/LOT_Charts/old.png",
            "Database/Output/FAX000/Wafer_Measurement/m.xlsx": "Lot_Data/FAX000/Wafer_Measurement/m.xlsx",
            "Database/Output/Weekly/w.xlsx": "Lot_Data/Weekly/w.xlsx",
            "Database/Records/Review/r.asc": "Lot_Data/Review/r.asc",
            "Database/Records/Flow_History/h.json": "Lot_Data/Flow_History/h.json",
            "Database/TNO_Flows/General TNO Ver.EA.xlsx": "Lot_Data/TNO_Flows/General TNO Ver.EA.xlsx",
            "Database/Settings/split_tables.json": "Lot_Data/split_tables.json",
            "Database/Settings/split_tables.before.json": "Lot_Data/split_tables.before.json",
            "Database/Cache/vmin_cache.sqlite3": "Lot_Data/vmin_cache.sqlite3",
            "Database/My notes/n.txt": "Lot_Data/My notes/n.txt",
            "Database/Output/FAX000/ISB/a.png": "Chart_Output/FAX000/ISB/a.png",
            "Database/Output/FAX001/Vmin/b.png": "Chart_Output/FAX001/Vmin/b.png",
            "Database/Settings/settings.json": "settings.local.json",
            "Database/Records/Old_TNO_Flows/Ver.FA.csv": "TNO_Flows/Ver.FA.csv"})
        self.assertEqual([path.name for path in self.root.iterdir()], ["Database"])
        db = LotDatabase(self.root / "Database")
        paths = {row["name"]: row for row in db.catalog(key="FAX000")["outputs"]}
        for name in ("a.png", "old.png", "m.xlsx"):
            self.assertEqual(db.output_file(paths[name]["id"]).name, name)

    def test_everything_of_an_earlier_version(self):
        self.old_version()
        self.assertEqual(data_folder.arrange(self.root), "")
        self.check_new_layout()
        before = self.files()
        self.assertEqual(data_folder.arrange(self.root), "")  # The next starts change nothing.
        self.assertEqual(self.files(), before)

    def test_database_moves_to_a_new_version(self):
        self.old_version()
        data_folder.arrange(self.root)
        old, self.root = self.root, self.root.with_name("EDM Studio new")
        self.root.mkdir()
        shutil.move(old / "Database", self.root / "Database")
        self.assertEqual(data_folder.arrange(self.root), "")
        self.check_new_layout()

    def test_a_new_version_that_was_started_first(self):
        self.write("Database/Settings/settings.json", "new")
        self.write("Database/TNO_Flows/General TNO Ver.EA.xlsx", "template")
        self.old_version()
        self.assertEqual(data_folder.arrange(self.root), "")
        found = self.files()
        self.assertEqual(found["Database/Settings/settings.json"], b"settings.local.json")
        self.assertEqual(found["Database/TNO_Flows/General TNO Ver.EA.xlsx"], b"Lot_Data/TNO_Flows/General TNO Ver.EA.xlsx")
        self.assertEqual(found["Database/Records/Database_before/Settings/settings.json"], b"new")

    def test_lots_on_both_sides_stay(self):
        self.lots("Database", "FAX001AA")
        self.old_version()
        before = self.files()
        self.assertIn("already holds Lots", data_folder.arrange(self.root))
        self.assertEqual(self.files(), before)

    def test_same_names_are_both_kept(self):
        self.old_version()
        self.write("Lot_Data/FAX000/ISB/a.png", "other")
        data_folder.arrange(self.root)
        kept = [text for name, text in self.files().items() if name.startswith("Database/Output/FAX000/ISB/a")]
        self.assertEqual(sorted(kept), [b"Chart_Output/FAX000/ISB/a.png", b"other"])
        db = LotDatabase(self.root / "Database")
        row = next(row for row in db.catalog(key="FAX000")["outputs"] if row["name"].startswith("a"))
        self.assertEqual(db.output_file(row["id"]).read_bytes(), b"Chart_Output/FAX000/ISB/a.png")

    @skipUnless(sys.platform == "win32", "Only Windows keeps an open file in its place")
    def test_open_files_wait_for_the_next_start(self):
        self.old_version()
        before = self.files()
        with (self.root / "Lot_Data/split_tables.json").open("rb"):
            with self.assertRaisesRegex(OSError, "Nothing was changed"):
                data_folder.arrange(self.root)
            self.assertEqual(self.files(), before)
            self.assertFalse((self.root / "Database").exists())
        with (self.root / "Chart_Output/FAX000/ISB/a.png").open("rb"):
            self.assertIn("a.png", data_folder.arrange(self.root))
            self.assertIn("Chart_Output/FAX000/ISB/a.png", self.files())
        self.assertEqual(data_folder.arrange(self.root), "")
        self.check_new_layout()

    def test_paths_are_repaired_after_a_stopped_start(self):
        self.old_version()
        real, data_folder.update_paths = data_folder.update_paths, lambda *_: None
        try:
            data_folder.arrange(self.root)
        finally:
            data_folder.update_paths = real
        data_folder.arrange(self.root)
        self.check_new_layout()

    def test_first_start_makes_only_the_folder(self):
        data_folder.arrange(self.root)
        self.assertEqual([path.name for path in self.root.rglob("*")], ["Database"])


if __name__ == "__main__":
    main()
