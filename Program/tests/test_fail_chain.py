"""The Data Chain of Fail Tree: every sweep against the judge addresses, and where the failures lie."""
from pathlib import Path
from random import Random
import sys
import unittest

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parent)]
import fail_chain
import fail_tree
import fbm_workspace as fbm
import known_chain as sim


# Few lines: each one has 1,024 bits in every test, which only takes time.
RATES = {**dict.fromkeys(sim.KINDS, .13), "bit line open": .02}


class KnownChains(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows, cls.chain = sim.simulate(3, 5, rates=RATES)

    def test_every_sweep_repeats_the_fail_where_its_cells_fail(self):
        self.assertGreater(len(self.rows), 60)
        seen = set()
        for kind, cells, path, chip in self.rows:
            self.assertEqual(path["state"], "judged")
            side = "march" if path["cat"] == 18 else "both"
            evidence = [cell for cell in cells.values() if sim.need(cell, side) > path["voltage"]]
            self.assertEqual(path["count"], len(evidence))
            if path["cut"]:
                continue
            sweeps = {"Scan": ("both", sim.SOFT), "March": ("march", sim.SOFT[1:]),
                      **{name: (own, sim.SWEPT) for name, _, own in sim.MONITORS}}
            for name, (own, voltages) in sweeps.items():
                line, at = {**chip["function"], **chip["monitors"]}[name], sim.expected_at(evidence, own, voltages)
                self.assertEqual(line["at"], at, (kind, name))
                self.assertEqual(line["state"], "never" if at is None else "same" if at >= path["voltage"] else "lower")
                for volt, count, shared in line["steps"]:
                    self.assertEqual(count, sum(sim.need(cell, own) > volt for cell in cells.values()))
                    self.assertEqual(shared, sum(sim.need(cell, own) > volt for cell in evidence))
                seen.add((name, line["state"]))
        for expected in (("W-Low pBL Monitor", "never"), ("W-Low pBL Monitor", "lower"), ("R-Low pBL Monitor", "same"), ("March", "same"), ("Scan", "never")):
            self.assertIn(expected, seen)

    def test_vmin_and_places_are_those_of_the_cells(self):
        for _, cells, path, chip in self.rows:
            for name, _, side in sim.MONITORS:
                worst = max(sim.need(cell, side) for cell in cells.values())
                first = next((step for step, volt in enumerate(sim.SWEPT) if worst > volt), None)
                want = ["no-fail", None] if first is None else ["vmin", sim.SWEPT[first - 1]] if first else ["upper", None]
                self.assertEqual(chip["monitors"][name]["vmin"], want)
            side = "march" if path["cat"] == 18 else "both"
            bits = {cell for cell, own in cells.items() if sim.need(own, side) > path["voltage"]}
            self.assertEqual(sum(failure[5] for failure in chip["failures"]), path["listed"])
            for kind, blk, wl, bl, io, count in chip["failures"]:
                if kind == fbm.ONE:
                    self.assertIn((blk, wl, bl, io), bits)
                if fbm.HUGE < kind < fbm.WL:
                    self.assertEqual(wl, -1)
                    self.assertIn((blk, bl, io), {(own[0], own[2], own[3]) for own in bits})

    def test_a_monitor_foresees_the_cat(self):
        sums = {}
        for wafer in self.chain["wafers"]:
            for name, own in wafer["foresee"].items():
                for cat, found, count in own:
                    sums[name, cat, found] = sums.get((name, cat, found), 0) + count
        # Scan4N fails like the Scan tests. Only the March fails are unknown to it.
        self.assertEqual({(cat, found) for (name, cat, found) in sums if name == "Scan4N Monitor" and cat != found}, {(18, 0)})
        self.assertTrue(any(name == "W-Low pBL Monitor" and cat != 18 and not found for name, cat, found in sums if cat))

    def test_the_chain_names_its_first_gap(self):
        for kind, _, path, chip in self.rows:
            if path["cut"]:
                self.assertIn(chip["gap"], ("address", "monitor"))
            elif path["cat"] == 18 and kind == "march":
                self.assertEqual(chip["gap"], "monitor" if chip["repeat"] not in ("same", "lower") else None)
            else:
                self.assertIsNone(chip["gap"])
        self.assertEqual(fail_chain.gap_of({"state": "monitor", "cut": False}, "same"), "judge")
        self.assertEqual(fail_chain.gap_of({"state": "dc", "cut": False}, None), "dc")

    def test_noise_leaves_the_kind_readable(self):
        rows, _ = sim.simulate(2, 8, noise=.004, rates=RATES)
        good = sum(sim.side_of(chip) == ("both" if kind == "bit line open" else kind) for kind, _, _, chip in rows)
        self.assertGreater(good / len(rows), .85)


class Rules(unittest.TestCase):
    def test_missing_addresses_are_not_called_a_pass(self):
        steps, good = [1.2, .9, .8], [False] * 3
        look = lambda evidence, first, cut: fail_chain.repeated(evidence, first, steps, .9, 1e-9, cut)[:2]
        self.assertEqual(look([1, 2], {1: 1}, good), ("same", .9))
        self.assertEqual(look([1, 2], {1: 2}, good), ("lower", .8))
        self.assertEqual(look([1, 2, 3], {1: 0}, good), ("never", None))
        self.assertEqual(look([1, 2], {}, [False, False, True]), ("unknown", None))
        self.assertEqual(look([1, 2], {1: 2}, [False, True, False]), ("unknown", None))
        self.assertEqual(look([1, 2], {1: 2}, [False, False, True]), ("lower", .8))
        self.assertEqual(look([], {}, good), ("unknown", None))

    def test_a_step_out_of_order_stands_beside_the_sweep(self):
        flow = sim.FLOW["EA"]["rows"]
        sweeps = fail_chain.function_sweeps(fail_chain.judge_tests(flow, fail_tree.branches(flow)))
        self.assertEqual([step[0] for step in sweeps["March"]], [1.26, 1.035, .99, .9, .81, .765])
        self.assertEqual([step[2] for step in sweeps["March"]], [False] + [True] * 5)
        self.assertTrue(all(step[2] for step in sweeps["Scan"]))

    def test_places_of_lines(self):
        for across in (False, True):
            cells = [blk * fbm.BLOCK + wl * fbm.ROW + io * (16 if across else 17) + bl for blk, wl, bl, io in ((3, 7, 5, 9),)]
            self.assertEqual(fail_chain.place_of(fbm.ONE, cells, across), [fbm.ONE, 3, 7, 5, 9, 1])
            self.assertEqual(fail_chain.place_of(fbm.WL, cells, across), [fbm.WL, 3, 7, -1, -1, 1])
            self.assertEqual(fail_chain.place_of(fbm.BL, cells, across), [fbm.BL, 3, -1, 5, 9, 1])


class Spread(unittest.TestCase):
    @staticmethod
    def chips(draw, count, io=None):
        return [[[fbm.ONE, draw.randrange(256), draw.randrange(1024), draw.randrange(16), draw.randrange(16) if io is None or draw.random() > .4 else io, 1]
                 for _ in range(draw.randint(1, 4))] for _ in range(count)]

    def test_a_weak_io_stands_out_and_an_even_spread_does_not(self):
        draw = Random(4)
        found = fail_chain.spread({"chips": self.chips(draw, 60, io=6)})
        clear = [(axis["name"], place) for axis in found["axes"] for place, (_, chance) in enumerate(axis["bins"]) if chance < found["clear"]]
        self.assertEqual(clear, [("IO", 6)])
        false = sum(any(chance < fail_chain.CLEAR for axis in fail_chain.spread({"chips": self.chips(draw, 60)})["axes"] for _, chance in axis["bins"]) for _ in range(200))
        self.assertLessEqual(false, 18)

    def test_the_same_address_in_several_chips(self):
        bit, line = [fbm.ONE, 1, 2, 3, 4, 1], [fbm.BL, 1, -1, 3, 4, 1024]
        found = fail_chain.spread({"chips": [[bit, bit], [bit, line], [line], [[fbm.ONE, 9, 9, 9, 9, 1]]]})
        self.assertEqual(found["repeats"], [[1, -1, 3, 4, [1, 2]], [1, 2, 3, 4, [0, 1]]])
        self.assertLess(found["expected"], .01)
        self.assertEqual([axis["chips"] for axis in found["axes"]], [4, 3, 4, 4])

    def test_the_chance_is_a_binomial_tail(self):
        self.assertAlmostEqual(fail_chain.tails([.5] * 4)[3], 5 / 16)
        self.assertAlmostEqual(fail_chain.tails([.2, .7])[1], 1 - .8 * .3)
        self.assertEqual(fail_chain.tails([]), [1])


if __name__ == "__main__":
    unittest.main()
