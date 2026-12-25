"""Effects of recipes with the Lots and the other key layers held constant."""
from random import Random
import unittest

import split_model as sm


def tables(**lots):
    return {lot: [{"name": name, "values": (list(values) + [""] * 25)[:25]} for name, values in layers.items()] for lot, layers in lots.items()}


def wafers(lot, levels):
    return [{"lot": lot, "wafer": number, "level": level} for number, level in enumerate(levels, 1)]


class SplitModelTest(unittest.TestCase):
    def test_t_distribution(self):
        for free, limit in ((1, 12.7062), (4, 2.7764), (10, 2.2281), (30, 2.0423), (120, 1.9799)):  # Printed t tables, 5% two-sided.
            self.assertAlmostEqual(sm.t_limit(free), limit, places=4)
            self.assertAlmostEqual(sm.chance_of(limit, free), .05, places=5)
        self.assertEqual(sm.chance_of(0, 7), 1)

    def test_unevenly_mixed_layers_are_told_apart(self):
        # B2 stands mostly with A2. Only A has an effect, and the second Lot is 50 higher.
        a, b = "A1 A1 A1 A1 A1 A2 A2 A2 A2 A2".split(), "B1 B1 B1 B1 B2 B2 B2 B2 B2 B1".split()
        noise = [.1, -.1, .05, -.05, .02, -.02, .08, -.08, .03, -.03]
        levels = [(10 if own == "A2" else 0) + extra for own, extra in zip(a, noise)]
        data = tables(FAX001={"A": a, "B": b}, FAX002={"A": a, "B": b})
        found = sm.impact(data, wafers("FAX001", levels) + wafers("FAX002.1", [level + 50 for level in levels]))
        first, second = found["effects"]
        self.assertEqual((first["layer"], first["recipe"], first["reference"], first["result"]), ("A", "A2", "A1", "higher"))
        self.assertAlmostEqual(first["effect"], 10, delta=.1)
        self.assertLess(abs(second["effect"]), .1)
        self.assertEqual(second["result"], "unclear")
        self.assertAlmostEqual(found["base"], 25, delta=.1)
        self.assertAlmostEqual(sum(share for _, share in found["layers"]), 1, delta=.001)

    def test_balanced_split_equals_the_plain_difference(self):
        a, b = ["x", "y"] * 6, ["p", "p", "q", "q"] * 3
        levels = [Random(number).gauss(0, 1) for number in range(12)]
        found = sm.impact(tables(FAX001={"A": a, "B": b}), wafers("FAX001", levels))
        plain = sum(level if own == "y" else -level for own, level in zip(a, levels)) / 6
        effect = next(entry for entry in found["effects"] if entry["layer"] == "A")
        self.assertAlmostEqual(effect["effect"], plain)
        self.assertAlmostEqual((effect["low"] + effect["high"]) / 2, plain)
        # Balanced layers do not share anything, so the share is that of the layer alone.
        mean = sum(levels) / 12
        self.assertAlmostEqual(dict(found["layers"])["A"], 3 * plain ** 2 / sum((level - mean) ** 2 for level in levels))

    def test_layers_that_always_change_together(self):
        a, b, c = ["x"] * 6 + ["y"] * 6, ["p"] * 6 + ["q"] * 6, ["m", "n"] * 6
        found = sm.impact(tables(FAX001={"A": a, "B": b, "C": c}), wafers("FAX001", [1, 2, 3, 1, 2, 3, 4, 5, 6, 4, 5, 6]))
        by = {entry["layer"]: entry for entry in found["effects"]}
        self.assertEqual((by["A"]["result"], by["A"]["with"], by["B"]["with"]), ("not-separable", ["B"], ["A"]))
        self.assertIn("effect", by["C"])
        shares = dict(found["layers"])
        self.assertAlmostEqual(shares["A"], shares["B"])

    def test_wafers_that_cannot_be_used(self):
        a = ["x"] * 5 + ["y"] * 5 + [""]
        found = sm.impact(tables(FAX001={"A": a, "B": ["p"] * 11}), wafers("FAX001", [1, 2, 1, 2, None, 5, 6, 5, 6, 5, 99]))
        self.assertEqual((found["used"], found["unknown"], found["single"]), (9, 1, ["B"]))
        self.assertEqual(found["effects"][0]["result"], "higher")
        few = sm.impact(tables(FAX001={"A": ["x"] * 8 + ["y"] * 2}), wafers("FAX001", [1, 2, 1, 2, 1, 2, 1, 2, 9, 9]))
        self.assertEqual(few["effects"][0]["result"], "few-wafers")
        self.assertEqual(sm.impact(tables(FAX001={"A": ["x", "y"]}), wafers("FAX001", [1, 2]))["effects"], [])
        same = sm.impact(tables(FAX001={"A": ["x"] * 5 + ["y"] * 5}), wafers("FAX001", [3] * 10))
        self.assertEqual((same["effects"][0]["effect"], same["effects"][0]["result"], same["layers"]), (0, "unclear", [["A", 0]]))

    def test_no_effect_is_rarely_called_one(self):
        draw, hits = Random(11), 0
        for _ in range(300):
            data = tables(FAX001={"A": draw.sample(["x"] * 8 + ["y"] * 8, 16), "B": draw.sample(["p"] * 8 + ["q"] * 8, 16)})
            hits += any(entry["result"] in ("lower", "higher") for entry in sm.impact(data, wafers("FAX001", [draw.gauss(0, 1) for _ in range(16)]))["effects"])
        self.assertLess(hits / 300, .08)


if __name__ == "__main__":
    unittest.main()
