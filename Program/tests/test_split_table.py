"""Split tables: conditions per key layer and wafer, kept beside the archive."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import split_table


def layer(name, **wafers):
    return {"name": name, "values": [wafers.get(f"w{wafer}", "") for wafer in range(1, 26)]}


class SplitTableTest(unittest.TestCase):
    def setUp(self):
        self.folder = TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)

    def save(self, *layers, lot="FAX001"):
        return split_table.save(self.folder.name, lot, list(layers))

    def test_round_trip(self):
        self.assertEqual(split_table.load(self.folder.name), {})
        self.assertEqual(self.save(layer("  Layer   1 ", w1="  BSL ", w25="條件 A"), layer("Layer 2"), lot="fax001.1"), {"lot": "FAX001", "mark": split_table.mark(self.folder.name)})
        self.save(layer("X", w2="1"), lot="NEW001")
        tables = split_table.load(self.folder.name)
        self.assertEqual(list(tables), ["FAX001", "NEW001"])
        self.assertEqual([row["name"] for row in tables["FAX001"]], ["Layer 1", "Layer 2"])
        self.assertEqual((tables["FAX001"][0]["values"][0], tables["FAX001"][0]["values"][24]), ("BSL", "條件 A"))
        self.save()
        self.assertEqual(list(split_table.load(self.folder.name)), ["NEW001"])

    def test_rejects_mistakes_and_keeps_the_table(self):
        self.save(layer("A", w1="x"))
        before = split_table.load(self.folder.name)
        for layers in ([layer("")], [layer("A"), layer("a")], [layer("x" * 41)], [layer("A", w3="x" * 41)],
                       [{"name": "A", "values": ["x"] * 24}], [layer(str(i)) for i in range(61)]):
            with self.subTest(layers=layers[0]["name"]), self.assertRaises(ValueError):
                self.save(*layers)
        with self.assertRaises(ValueError):
            self.save(layer("A"), lot=" ")
        self.assertEqual(split_table.load(self.folder.name), before)

    def test_parts_stay_beside_the_tables(self):
        empty = {"recipes": [], "layers": [], "labels": {}, "orders": {}, "branches": {}, "removed": {}, "masked": {}}
        self.save(layer("A", w1="x"))
        self.assertEqual(split_table.parts(self.folder.name), empty)
        moved = [3, 1, 2, *range(4, 26)]
        split_table.save_parts(self.folder.name, {"recipes": ["x", " new  one "], "layers": ["A", "B"], "labels": {"FAX001": "Pilot  1"},
                                                  "orders": {"FAX001": moved}, "branches": {"A": ["x"], "B": [" new  one "]},
                                                  "removed": {"fax001.1": [25, 24, 25]}, "masked": {"FAX001": [3], "FAX002": []}})
        self.save(layer("A", w1="y"))
        self.assertEqual(split_table.parts(self.folder.name), {"recipes": ["x", "new one"], "layers": ["A", "B"], "labels": {"FAX001": "Pilot 1"},
                                                               "orders": {"FAX001": moved}, "branches": {"A": ["x"], "B": ["new one"]},
                                                               "removed": {"FAX001": [24, 25]}, "masked": {"FAX001": [3]}})
        self.assertEqual(split_table.load(self.folder.name)["FAX001"][0]["values"][0], "y")
        for wrong in ({"recipes": [""]}, {"recipes": ["x" * 41]}, {"recipes": ["x"] * 501}, {"labels": {"FAX001": ""}}, {"labels": {"FAX001": "x" * 25}},
                      {"orders": {"FAX001": [1, 1, *range(3, 26)]}}, {"orders": {"FAX001": list(range(1, 25))}}, {"orders": {"FAX001": []}},
                      {"branches": {"": []}}, {"branches": {"A": [""]}},
                      {"removed": {"FAX001": [0]}}, {"masked": {"FAX001": [26]}}, {"removed": {"FAX001": list(range(1, 26))}}):
            with self.subTest(wrong=str(wrong)[:40]), self.assertRaises(ValueError):
                split_table.save_parts(self.folder.name, {**empty, **wrong})
        self.assertEqual(split_table.parts(self.folder.name)["orders"], {"FAX001": moved})

    def test_reads_files_of_the_first_version(self):
        path = Path(self.folder.name) / split_table.TABLES_FILE
        path.parent.mkdir()
        path.write_text('{"lots": [], "recipes": ["A", "B"], "layers": []}', encoding="utf-8")
        self.assertEqual(split_table.parts(self.folder.name), {"recipes": ["A", "B"], "layers": [], "labels": {}, "orders": {}, "branches": {}, "removed": {}, "masked": {}})

    def test_damaged_file_is_not_replaced(self):
        path = Path(self.folder.name) / split_table.TABLES_FILE
        path.parent.mkdir()
        path.write_text("{", encoding="utf-8")
        with self.assertRaises(ValueError):
            self.save(layer("A"))
        self.assertEqual(path.read_text(encoding="utf-8"), "{")

    def test_a_page_with_older_tables_does_not_overwrite_newer_ones(self):
        folder, layer = self.folder.name, {"name": "GOX", "values": ["BSL"] + [""] * 24}
        seen = split_table.mark(folder)
        newer = split_table.save(folder, "FAX001", [layer], seen)["mark"]
        for old in (lambda: split_table.save(folder, "FAX001", [], seen),
                    lambda: split_table.save_parts(folder, {**split_table.parts(folder), "layers": ["Other"]}, seen)):
            with self.assertRaises(split_table.Changed):
                old()
        self.assertEqual(split_table.load(folder), {"FAX001": [layer]})
        self.assertEqual(split_table.save(folder, "FAX001", [], newer)["mark"], split_table.mark(folder))


if __name__ == "__main__":
    unittest.main()
