"""Several readings of the same wafers next to each other."""
from random import Random
import unittest

import split_model
import split_overview as so
from test_split_model import tables, wafers


class SplitOverviewTest(unittest.TestCase):
    def setUp(self):
        draw = Random(3)
        self.a, self.b = ["A1", "A2"] * 8, ["B1", "B1", "B2", "B2"] * 4
        noise = lambda: draw.gauss(0, .1)
        # A2 lowers the Vmin and raises the ISB, B2 lowers both. The third reading has nothing to do with them.
        self.vmin = [5 - (own == "A2") - (other == "B2") + noise() for own, other in zip(self.a, self.b)]
        self.isb = [100 + 20 * (own == "A2") - 10 * (other == "B2") + noise() for own, other in zip(self.a, self.b)]
        self.rest = [noise() for _ in self.a]
        self.data = tables(FAX001={"A": self.a, "B": self.b})

    def test_trade_off_and_same_effect_as_the_ranking(self):
        readings = [wafers("FAX001", own) for own in (self.vmin, self.isb, self.rest)]
        found = so.overview(self.data, readings)
        rows = {row["recipe"]: row for row in found["rows"]}
        self.assertEqual((rows["A2"]["verdict"], rows["B2"]["verdict"]), ("trade-off", "better"))
        self.assertEqual([cell["result"] for cell in rows["A2"]["cells"][:2]], ["lower", "higher"])
        for number, own in enumerate(readings):
            for entry in split_model.impact(self.data, own)["effects"]:
                self.assertEqual(rows[entry["recipe"]]["cells"][number]["effect"], entry["effect"])
                self.assertEqual(rows[entry["recipe"]]["cells"][number]["result"], entry["result"])

    def test_verdicts(self):
        of = lambda *results: so.verdict([{"result": result} for result in results])
        self.assertEqual([of("lower", "unclear"), of("higher", "no-data"), of("lower", "higher"), of("unclear", "no-data"), of("few-wafers", "no-data")],
                         ["better", "worse", "trade-off", "unclear", "not-judged"])

    def test_reading_without_data_or_with_another_reference(self):
        # Without any A1 wafer the second reading cannot be compared with A1.
        a = ["A1"] * 6 + ["A2"] * 5 + ["A3"] * 5
        gone = [None if own == "A1" else float(number % 3) for number, own in enumerate(a)]
        found = so.overview(tables(FAX001={"A": a}), [wafers("FAX001", [float(n % 3) for n in range(16)]), wafers("FAX001", gone), wafers("FAX001", [None] * 16)])
        self.assertEqual({row["reference"] for row in found["rows"]}, {"A1"})
        for row in found["rows"]:
            self.assertEqual([cell["result"] for cell in row["cells"][1:]], ["no-data", "no-data"])
        self.assertIsNone(found["pairs"][1]["r"])

    def test_chips_are_related_inside_their_wafer(self):
        # Write falls while Read rises in every wafer, but the whole second wafer is higher in both.
        one = [[step % 10, 9 - step % 10] for step in range(40)]
        wafers = [{"lot": "FAX000", "pairs": [[x + 20 * n, y + 20 * n] for x, y in one]} for n in range(8)]
        found = so.chip_relation([*wafers, {"lot": "FAX000", "pairs": [[1, 1], [2, 2]]}, {"lot": "FAX000", "pairs": []}])
        self.assertLess(found["inside"]["r"], -.95)
        self.assertEqual(found["inside"]["chips"], 322)
        self.assertGreater(found["between"]["r"], .9)
        self.assertEqual(found["between"]["wafers"], 9)
        self.assertEqual([value is None for value in found["own"]], [False] * 8 + [True, True])
        # Nothing to compare, or all chips at the same step.
        self.assertIsNone(so.chip_relation([])["inside"]["r"])
        self.assertIsNone(so.chip_relation([{"lot": "FAX000", "pairs": [[0, 3]] * 30}])["inside"]["r"])

    def test_relation_stays_inside_the_lots(self):
        rising = {("L1", n): n for n in range(8)} | {("L2", n): 100 + n for n in range(8)}
        falling = {("L1", n): -n for n in range(8)} | {("L2", n): 100 - n for n in range(8)}
        found = so.relation(rising, falling)  # Over both Lots together it would look positive.
        self.assertAlmostEqual(found["r"], -1)
        self.assertEqual((found["wafers"], found["chance"]), (16, 0))
        self.assertAlmostEqual(so.relation(rising, {key: value ** 3 for key, value in rising.items()})["r"], 1)
        self.assertIsNone(so.relation(rising, dict.fromkeys(rising, 1))["r"])
        self.assertEqual(so.relation({("L1", 1): 1}, {("L1", 1): 1})["wafers"], 0)
        self.assertEqual(so.ranks([5, 1, 5, 0]), [2.5, 1, 2.5, 0])

    def test_unrelated_readings_are_rarely_called_related(self):
        draw, hits = Random(5), 0
        for _ in range(400):
            one, other = ({(lot, n): draw.gauss(0, 1) for lot in "AB" for n in range(10)} for _ in range(2))
            hits += so.relation(one, other)["chance"] < .05
        self.assertLess(abs(hits / 400 - .05), .03)

    def test_branches_have_the_effect_of_the_ranking_and_one_correction(self):
        places = [{"lot": "FAX001", "wafer": wafer} for wafer in range(1, 17)]
        levels = [[self.isb], [self.vmin, self.rest, [None] * 16]]
        found = so.branches(self.data, {"wafers": places, "levels": levels})["levels"]
        self.assertEqual([len(level) for level in found], [1, 3])
        for branches, values in zip(found, levels):
            for entries, own in zip(branches, values):
                alone = {entry["recipe"]: entry for entry in split_model.impact(self.data, wafers("FAX001", own))["effects"]}
                self.assertEqual({entry["recipe"] for entry in entries}, set(alone))
                for entry in entries:
                    self.assertEqual(entry["effect"], alone[entry["recipe"]]["effect"])
                    self.assertGreaterEqual(entry["chance"], alone[entry["recipe"]]["chance"])
        self.assertEqual({entry["recipe"]: entry["result"] for entry in found[1][0]}, {"A2": "lower", "B2": "lower"})
        self.assertEqual({entry["result"] for entry in found[1][1]}, {"unclear"})
        self.assertEqual(found[1][2], [])

    def test_many_branches_by_accident_rarely_look_clear(self):
        draw, hits = Random(9), 0
        places = [{"lot": "FAX001", "wafer": wafer} for wafer in range(1, 17)]
        for _ in range(60):
            level = [[draw.gauss(0, 1) for _ in places] for _ in range(20)]
            hits += any(entry["result"] != "unclear" for entries in so.branches(self.data, {"wafers": places, "levels": [level]})["levels"][0] for entry in entries)
        self.assertLess(hits / 60, .15)

    def test_one_question_with_several_readings_rarely_looks_clear_by_accident(self):
        """As in the process check of Fail Tree: a branch with seven smaller ones, and no difference between the recipes at all."""
        draw, alone, together, rounds = Random(1), 0, 0, 150
        a, b = ["A1", "A2"] * 12, ["B1", "B1", "B2", "B2"] * 6
        data = tables(FAX001={"A": a, "B": b})
        clear = lambda found: any(cell["result"] in ("higher", "lower") for row in found["rows"] for cell in row["cells"])
        for _ in range(rounds):
            readings = [wafers("FAX001", [draw.gauss(0, 1) for _ in a]) for _ in range(8)]
            alone += clear(so.overview(data, readings))
            together += clear(so.overview(data, readings, together=True))
        self.assertGreater(alone / rounds, .2)
        self.assertLessEqual(together / rounds, .07)

    def test_joint_effect_is_named_and_leaves_the_effects_alone(self):
        draw = Random(4)
        a, b = ["A1", "A2"] * 12, ["B1", "B1", "B2", "B2"] * 6
        data = tables(FAX001={"A": a, "B": b})
        levels = wafers("FAX001", [6 * (one == "A2" and other == "B2") + draw.gauss(0, 1) for one, other in zip(a, b)])
        plain, found = split_model.impact(data, levels), split_model.impact(data, levels, pairs=True)
        self.assertEqual(plain["effects"], found["effects"])
        pair, = found["interactions"]
        self.assertEqual(([own["recipe"] for own in pair["pair"]], pair["result"], pair["wafers"]), (["A2", "B2"], "higher", 6))
        self.assertTrue(all(abs(own) < 1.5 for own in pair["alone"]))
        self.assertAlmostEqual(pair["together"], 6, delta=1.5)
        self.assertEqual(len(so.overview(data, [levels])["interactions"][0]), 1)

    def test_joint_effect_is_rarely_seen_by_accident_and_not_judged_without_wafers(self):
        draw, hits, rounds = Random(8), 0, 300
        a, b = ["A1", "A2"] * 12, ["B1", "B1", "B2", "B2"] * 6
        data = tables(FAX001={"A": a, "B": b})
        for _ in range(rounds):
            levels = wafers("FAX001", [2 * (one == "A2") + 2 * (other == "B2") + draw.gauss(0, 1) for one, other in zip(a, b)])
            hits += split_model.impact(data, levels, pairs=True)["interactions"][0]["result"] != "unclear"
        self.assertLessEqual(hits / rounds, .08)
        # A2 and B2 never meet.
        lone = split_model.impact(tables(FAX001={"A": ["A2"] * 6 + ["A1"] * 12, "B": ["B1"] * 12 + ["B2"] * 6}), wafers("FAX001", [draw.gauss(0, 1) for _ in range(18)]), pairs=True)
        self.assertEqual((lone["interactions"], lone["untested"]), ([], 1))

    def test_reach_is_found_in_four_of_five_cases(self):
        draw, a = Random(6), ["A1", "A2"] * 10
        data = tables(FAX001={"A": a})
        reach = [split_model.impact(data, wafers("FAX001", [draw.gauss(0, 1) for _ in a]))["effects"][0]["reach"] for _ in range(200)]
        size = sum(reach) / len(reach)
        hits = sum(split_model.impact(data, wafers("FAX001", [size * (own == "A2") + draw.gauss(0, 1) for own in a]))["effects"][0]["result"] == "higher" for _ in range(400))
        self.assertAlmostEqual(hits / 400, .8, delta=.06)

    def test_number_of_readings(self):
        with self.assertRaises(ValueError):
            so.overview(self.data, [])


if __name__ == "__main__":
    unittest.main()
