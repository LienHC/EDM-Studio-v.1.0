"""Conditions of a key layer compared by wafer, inside each Lot."""
from random import Random
import unittest

import split_compare as sc


def table(**layers):
    return [{"name": name, "values": (values + [""] * 25)[:25]} for name, values in layers.items()]


def wafers(lot, levels):
    return [{"lot": lot, "wafer": number, "level": level} for number, level in enumerate(levels, 1)]


class SplitCompareTest(unittest.TestCase):
    def one(self, tables, rows, layer="A", reference="BSL", name="new"):
        found = sc.compare(tables, rows, layer, reference)
        return next(entry for entry in found["conditions"] if entry["name"] == name)

    def test_known_chance(self):
        tables = {"FAX001": table(A=["BSL"] * 4 + ["new"] * 4)}
        found = self.one(tables, wafers("FAX001", [5, 6, 7, 8, 1, 2, 3, 4]))
        self.assertEqual((found["result"], found["shift"], found["used"]), ("lower", -4, [4, 4]))
        self.assertAlmostEqual(found["chance"], 2 / 70)
        self.assertEqual(self.one(tables, wafers("FAX001", [1, 2, 3, 4, 5, 6, 7, 8]))["result"], "higher")
        self.assertEqual(self.one(tables, wafers("FAX001", [1, 8, 3, 6, 2, 7, 4, 5]))["result"], "unclear")
        same = self.one(tables, wafers("FAX001", [3] * 8))
        self.assertEqual((same["shift"], same["chance"], same["result"]), (0, 1, "unclear"))

    def test_too_few_wafers(self):
        tables = {"FAX001": table(A=["BSL"] * 3 + ["new"] * 3)}
        self.assertEqual(self.one(tables, wafers("FAX001", [7, 8, 9, 1, 2, 3]))["result"], "few-wafers")

    def test_lot_difference_is_not_a_condition_difference(self):
        # The second Lot is three steps higher and has more new wafers.
        tables = {"FAX001": table(A=["BSL"] * 6 + ["new"] * 2), "FAX002": table(A=["BSL"] * 2 + ["new"] * 6)}
        rows = wafers("FAX001", [1, 2, 1, 2, 1, 2, 1, 2]) + wafers("FAX002.1", [4, 5, 4, 5, 4, 5, 4, 5])
        found = self.one(tables, rows)
        self.assertEqual((found["shift"], found["result"], found["lots"]), (0, "unclear", ["FAX001", "FAX002"]))
        apart = {"FAX001": table(A=["BSL"] * 8), "FAX002": table(A=["new"] * 8)}
        self.assertEqual(self.one(apart, rows)["result"], "no-shared-lot")

    def test_wafers_without_reading_and_spelling(self):
        tables = {"FAX001": table(A=["BSL"] * 5 + ["new"] * 5), "FAX002": table(a=["bsl"] * 4 + ["NEW"] * 4)}
        rows = wafers("FAX001", [5, 6, 7, 8, None, 1, 2, 3, 4, None]) + wafers("FAX002", [5, 6, 7, 8, 1, 2, 3, 4])
        found = sc.compare(tables, rows, "A", "BSL")
        self.assertEqual([(entry["name"], len(entry["wafers"])) for entry in found["conditions"]], [("BSL", 9), ("new", 9)])
        self.assertEqual(found["conditions"][1]["used"], [8, 8])
        self.assertEqual(self.one({"FAX001": tables["FAX001"]}, wafers("FAX001", [1] * 5 + [None] * 5))["result"], "no-data")

    def test_layers_that_change_together(self):
        tables = {"FAX001": table(A=["BSL"] * 6 + ["new"] * 6, B=["x"] * 6 + ["y"] * 6, C=["p", "q"] * 6, D=["z"] * 12)}
        self.assertEqual(self.one(tables, wafers("FAX001", range(12)))["mixed"], ["B"])

    def test_several_conditions_and_default_reference(self):
        tables = {"FAX001": table(A=["u"] * 6 + ["POR"] * 4 + ["v"] * 4)}
        rows = wafers("FAX001", [1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 11.5, 12.5, 13.5, 14.5])
        found = sc.compare(tables, rows, "A")
        self.assertEqual((found["reference"], [entry["name"] for entry in found["conditions"]]), ("POR", ["POR", "u", "v"]))
        u, v = found["conditions"][1:]
        self.assertAlmostEqual(u["chance"], 2 * u["raw"])
        self.assertEqual((u["result"], v["result"]), ("lower", "unclear"))
        self.assertEqual(sc.compare(tables, rows, "none")["conditions"], [])

    def test_sample_agrees_with_all_arrangements(self):
        draw = Random(5)
        lots = [([draw.gauss(.8, 1) for _ in range(6)], [draw.gauss(0, 1) for _ in range(6)]), ([1.0, 2.0], [0.5, 1.5])]
        exact = sc.shuffle(lots)
        old, sc.EXACT = sc.EXACT, 0
        try:
            sampled = sc.shuffle(lots)
        finally:
            sc.EXACT = old
        self.assertEqual(exact[0], sampled[0])
        self.assertAlmostEqual(exact[1], sampled[1], delta=.012)

    def test_random_wafers_rarely_differ(self):
        draw, hits = Random(3), 0
        for _ in range(400):
            level = draw.gauss(0, 3)
            hits += sc.shuffle([([draw.gauss(level, 1) for _ in range(4)], [draw.gauss(level, 1) for _ in range(5)])])[1] < sc.CHANCE
        self.assertLess(hits / 400, .08)


if __name__ == "__main__":
    unittest.main()
