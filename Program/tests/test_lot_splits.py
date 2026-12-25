"""Sub-lots: typed Lot IDs for groups of wafers, kept beside the archive."""
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import lot_splits
from lot_database import distributions

LOTS = {("FAX001", "EA"), ("FAX002", "EA"), ("FAX001", "FA")}


class LotSplitsTest(unittest.TestCase):
    def setUp(self):
        self.folder = TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)

    def save(self, parts, lot="FAX001", version="EA"):
        return lot_splits.save(self.folder.name, lot, version, [{"name": name, "wafers": wafers} for name, wafers in parts], LOTS)

    def test_split_and_undo(self):
        self.save([("  Old   recipe ", []), ("新製程", [3, 1]), ("Empty", [])])
        name = lot_splits.namer(self.folder.name)
        self.assertEqual([name("FAX001.1", "EA", wafer) for wafer in (1, 2, 3)], ["新製程", "Old recipe", "新製程"])
        self.assertEqual([name("FAX001", "FA", 1), name("FAX002", "EA", 1)], ["FAX001", "FAX002"])
        self.assertEqual(self.save([("FAX001", [])]), [])

    def test_rename_only(self):
        self.save([("Pilot", [])])
        self.assertEqual(lot_splits.namer(self.folder.name)("FAX001", "EA", 9), "Pilot")

    def test_label_leaves_the_lot_id(self):
        def label(text, lot="FAX001"):
            return lot_splits.save(self.folder.name, lot, "EA", [{"name": lot, "wafers": [], "label": text}], LOTS)
        self.assertEqual(label("  Seal  6nm ")[0]["parts"], [{"name": "FAX001", "wafers": [], "label": "Seal 6nm"}])
        self.assertEqual(lot_splits.namer(self.folder.name)("FAX001", "EA", 9), "FAX001")
        for text, lot in (("seal 6NM", "FAX002"), ("FAX001", "FAX002"), ("FAX002", "FAX001"), ("x" * 25, "FAX001")):
            with self.subTest(text=text), self.assertRaises(ValueError):
                label(text, lot)
        self.assertEqual(label(""), [])

    def test_rejects_mistakes_and_keeps_the_file(self):
        self.save([("A", []), ("B", [1])])
        before = lot_splits.load(self.folder.name)
        for parts, lot in (([("A", []), ("a", [2])], "FAX001"), ([("fax002", [])], "FAX001"), ([("b", [])], "FAX002"), ([("", [])], "FAX001"),
                           ([("x" * 25, [])], "FAX001"), ([("C", []), ("D", [1]), ("E", [1])], "FAX001"), ([("C", []), ("D", [26])], "FAX001"),
                           ([], "FAX001"), ([("C", [])], "FAX009")):
            with self.subTest(parts=parts, lot=lot), self.assertRaises(ValueError):
                self.save(parts, lot)
        self.assertEqual(lot_splits.load(self.folder.name), before)
        # The ID of a renamed Lot is free for another one.
        self.save([("FAX001", [])], "FAX002")

    def test_damaged_file_is_not_replaced(self):
        path = Path(self.folder.name) / lot_splits.SPLITS_FILE
        path.parent.mkdir()
        path.write_text("{", encoding="utf-8")
        with self.assertRaises(ValueError):
            self.save([("A", [])])
        self.assertEqual(path.read_text(encoding="utf-8"), "{")

    def test_groups_are_pooled_separately(self):
        self.save([("FAX001", []), ("New", [2])])
        groups = {("FAX001", "EA", wafer, 1, 1, None): Counter({float(wafer): 4, wafer + .5: 4}) for wafer in (1, 2, 3)}
        whole = distributions(groups, {}, "CURRENT")
        self.assertEqual((whole["batches"], {group["lot"] for group in whole["groups"]}), ([], {"FAX001"}))
        split = distributions(groups, {}, "CURRENT", name=lot_splits.namer(self.folder.name))
        self.assertEqual({batch["lot"]: batch["n"] for batch in split["batches"]}, {"FAX001": 16, "New": 8})
        self.assertEqual([group["lot"] for group in split["groups"]], ["FAX001", "New", "FAX001"])
        self.assertEqual({group["source_lot"] for group in split["groups"]}, {"FAX001"})
        self.assertEqual(split["stats"], whole["stats"])


if __name__ == "__main__":
    unittest.main()
