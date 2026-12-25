from pathlib import Path
import sys
from random import Random
from tempfile import TemporaryDirectory
from unittest import TestCase, main

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import correlation_workspace as cor
import vmin_workspace as vm
from lot_database import LotDatabase

SCAN = sorted(cor.PATTERNS["Scan"])
MARCH = [first + step for first in (706, 723, 743, 763, 773, 783) for step in (0, 3, 4, 5, 1, 2)]  # Flow order.
WRITE, READ, OTHER = [350, 351], [370, 371], [300, 301]
SIDES = [["R-Low pBL Monitor"], ["W-Low pBL Monitor"]]
MONITORS = {"W-Low pBL Monitor": (WRITE, 361), "R-Low pBL Monitor": (READ, 381), "Scan0 Monitor": (OTHER, 312)}


def row(tno, group, name="Scan0"):
    return {"tno": tno, "name": name, "type": group, "vdd": tno, "vddc": 1, "vddit": 1, "fail_cat": None}


FLOW = {"EA": {"rows": [*(item for group, (tnos, vmin) in MONITORS.items()
                          for item in (*(row(tno, group) for tno in tnos), row(vmin, group, "Vmin"))),
                        *(row(tno, "Function") for tno in (500, 501, 502, *SCAN, *MARCH))]}}


class CorrelationTests(TestCase):
    def setUp(self):
        self.folder = TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.db = LotDatabase(Path(self.folder.name) / "Database")

    def load(self, dies, cats=(), fbc=(), wt=1):
        """dies: per chip {tno: addresses}. Every other test of the Flow passes."""
        text = [f"LOTID=FAX001 WNO=01 STEP=WTT{wt}", "PROGRAM=SIM_VER_EA"]
        for number, tests in enumerate(dies):
            at = f"DUT=1 X={10 + number} Y=10"
            text.append(f"TNO=0 {at}")
            for tno in (item["tno"] for item in FLOW["EA"]["rows"]):
                bits = sorted(tests.get(tno, ()))
                blocks = [0] * 256
                for bit in bits:
                    blocks[bit[0]] += 1
                for blk, extra in dict(fbc).get((number, tno), {}).items():
                    blocks[blk] += extra
                text.append(f"TNO={tno} {at} FCNTD: {sum(blocks)}")
                if any(blocks):
                    text += [f"TNO={tno} {at} FBC BY BLK: " + " ".join(map(str, blocks)), f"TNO={tno} dbk=1 >",
                             *(f"[2,{tno},{10 + number},10,{b},{w},{l},{i},]" for b, w, l, i in bits)]
            cat = dict(cats).get(number, 1)
            text.append(f"TNO=1000 {at} CATLST: " + "".join("1" if cat == n else "0" for n in range(1, 61)))
        path = Path(self.folder.name) / f"FAX001_W01_WT{wt}.asc"
        path.write_text("\n".join(text) + "\n", encoding="latin-1")
        self.source = self.db.import_file(path, lambda *_: None, profiles=FLOW)["id"]

    def cells(self):
        return [cell[3][1:] for cell in cor.report(self.db, {"ids": [self.source], "sides": SIDES}, FLOW)["maps"][0]["cells"]]

    def test_the_four_parts(self):
        r, w, both, none = (5, 1, 2, 3), (5, 1, 2, 4), (6, 9, 9, 9), (6, 9, 8, 9)
        self.load([{503: [r], 598: [r, w, both, none], 350: [w], 351: [w, both], 371: [r, both], 370: [(6, 9, 8, 8)]}, {}])
        self.assertEqual(self.cells(), [[[[1, 1, 1, 1], 2, 0, False], "pass"], ["pass", "pass"]])
        chip = cor.chip(self.db, {"ids": [self.source], "pattern": "Scan", "sides": SIDES, "x": 10, "y": 10}, FLOW)
        self.assertEqual(chip["addresses"], [
            [cor.ONLY_A, *r, [503, 598], [371], []], [cor.ONLY_B, *w, [598], [], [350, 351]],
            [cor.BOTH, *both, [598], [371], [351]], [cor.NONE, *none, [598], [], []]])

    def test_only_blks_of_the_pattern_count(self):
        hard, scan, march, early = (1, 0, 0, 0), (2, 0, 0, 0), (3, 0, 0, 0), (4, 0, 0, 0)
        self.load([{501: [hard], 503: [early], 598: [hard, scan], 785: [hard, scan, march]}])
        # BLK 4 passes the last test of Scan. BLK 1 is a Hard Fail and BLK 2 belongs to Scan, not to March.
        self.assertEqual(self.cells(), [[[[0, 0, 0, 1], 1, 0, False], [[0, 0, 0, 1], 1, 0, False]]])

    def test_hard_fail_stop_sign(self):
        early, late, scan = (1, 0, 0, 0), (2, 0, 0, 0), (3, 0, 0, 0)
        self.load([{501: [early], 520: [late], 598: [early, late, scan]}])
        def blocks(stop):
            data = {"ids": [self.source], "sides": SIDES, "stop": stop}
            found = cor.report(self.db, data, FLOW)
            chip = cor.chip(self.db, {**data, "pattern": "Scan", "x": 10, "y": 10}, FLOW)
            self.assertEqual(sum(found["maps"][0]["cells"][0][3][1][0]), chip["total"])
            return found["tests"].get("Hard Fail"), {line[1]: line[5] for line in chip["addresses"]}
        usual = [500, 502], {2: [520, 598], 3: [598]}
        self.assertEqual(blocks(None), usual)
        self.assertEqual(blocks(502), usual)
        self.assertEqual(blocks(999), usual)  # Not in this Flow.
        self.assertEqual(blocks(500), ([500, 500], {1: [501, 598], 2: [520, 598], 3: [598]}))
        self.assertEqual(blocks(520), ([500, 520], {3: [598]}))
        self.assertEqual(blocks(0), (None, {1: [501, 598], 2: [520, 598], 3: [598]}))
        # Scan keeps its last test.
        self.assertEqual([tests[0] for tests in cor.catalog(self.db, FLOW)["stops"]["EA"]], [500, 501, 502, *SCAN[:-1]])
        self.assertEqual(blocks(598), usual)

    def test_both_patterns_as_one(self):
        scan, march = (2, 1, 1, 1), (3, 1, 1, 1)
        self.load([{598: [scan], 785: [scan, march], 350: [march]}])
        self.assertEqual(cor.report(self.db, {"ids": [self.source], "sides": SIDES}, FLOW)["maps"][0]["cells"][0][3][0], [[0, 1, 0, 1], 2, 0, False])
        chip = cor.chip(self.db, {"ids": [self.source], "pattern": cor.ALL, "sides": SIDES, "x": 10, "y": 10}, FLOW)
        self.assertEqual(chip["addresses"], [[cor.ONLY_B, *march, [785], [], [350]], [cor.NONE, *scan, [598], [], []]])
        self.assertEqual(cor.together(["pass", "missing"]), "missing")
        self.assertEqual(cor.together([[[1, 0, 0, 0], 1, 0, False], "missing"]), [[1, 0, 0, 0], 1, 0, True])

    def test_later_wts_leave_out_the_fails_of_earlier_ones(self):
        hard, middle, monitor, new = ((blk, 0, 0, 0) for blk in range(1, 5))
        second = [{598: [hard, middle, monitor, new], 371: [new]}, {598: [new]}]
        self.load(second, wt=2)
        found = cor.report(self.db, {"ids": [self.source], "sides": SIDES}, FLOW)["maps"][0]
        self.assertEqual((found["needs"], found["cells"][0][3][0]), ([1], "missing"))
        later = self.source
        # An earlier Function fail counts at any test. A Monitor fail does not. The second chip is a DC fail in WT1.
        self.load([{500: [hard], 540: [middle], 350: [monitor]}, {}], {1: 15})
        self.source = later
        self.assertEqual(self.cells(), [[[[1, 0, 0, 1], 2, 0, False], "pass"], ["excluded", "excluded"]])
        chip = cor.chip(self.db, {"ids": [later], "pattern": "Scan", "sides": SIDES, "x": 10, "y": 10}, FLOW)
        self.assertEqual([line[:2] for line in chip["addresses"]], [[cor.ONLY_A, 4], [cor.NONE, 3]])

    def test_dc_fails_and_missing_addresses(self):
        bit = (7, 7, 7, 7)
        self.load([{598: [bit]}, {598: [bit]}, {598: [bit], 370: [bit]}], {0: 15, 1: 6}, {(1, 598): {9: 3}, (2, 370): {9: 1}})
        self.assertEqual(self.cells(), [["excluded", "excluded"], [[[0, 0, 0, 1], 2, 1, True], "none"], [[[1, 0, 0, 0], 1, 0, True], "pass"]])
        chip = cor.chip(self.db, {"ids": [self.source], "pattern": "Scan", "sides": SIDES, "x": 11, "y": 10}, FLOW)
        self.assertEqual(chip["lost"], [[9, 3]])

    def test_random_chips_against_plain_sets(self):
        random, dies = Random(7), []
        for _ in range(25):
            pool = [(random.randrange(5), random.randrange(3), 0, random.randrange(2)) for _ in range(12)]
            dies.append({tno: set(random.sample(pool, random.randrange(5))) for tno in (*WRITE, *READ, 500, 503, 570, 598, 706, 785)})
        self.load(dies)
        for tests, found in zip(dies, self.cells()):
            blocked = {bit[0] for bit in tests[500]}
            for name, tnos in (("Scan", (503, 570, 598)), ("March", (706, 785))):
                own = {bit[0] for bit in tests[tnos[-1]]} - blocked
                blocked |= {bit[0] for bit in tests[tnos[-1]]}
                bits = {bit for tno in tnos for bit in tests[tno] if bit[0] in own}
                write, read = (set().union(*(tests[tno] for tno in group)) for group in (WRITE, READ))
                state = found[name == "March"]
                if own:
                    self.assertEqual(state[:2], [[len(bits & read - write), len(bits & write - read), len(bits & write & read), len(bits - write - read)], len(own)])
                else:
                    self.assertIsInstance(state, str)

    def test_any_monitor_can_be_on_a_side(self):
        r, w, both, scan0, none = ((5, 1, 2, io) for io in range(5))
        self.load([{598: [r, w, both, scan0, none], 370: [r, both], 351: [w, both], 300: [scan0, r], 301: [scan0]}])
        count = lambda *sides: cor.report(self.db, {"ids": [self.source], "sides": sides}, FLOW)["maps"][0]["cells"][0][3][1][0]
        self.assertEqual(count(["W-Low pBL Monitor"], ["R-Low pBL Monitor"]), [1, 1, 1, 2])
        self.assertEqual(count(["Scan0 Monitor"], SIDES[0]), [1, 1, 1, 2])
        self.assertEqual(count([*SIDES[0], *SIDES[1]], ["Scan0 Monitor"]), [2, 1, 1, 1])
        self.assertEqual(count([], ["Scan0 Monitor"]), [0, 2, 0, 3])
        chip = cor.chip(self.db, {"ids": [self.source], "sides": [[*SIDES[0], *SIDES[1]], ["Scan0 Monitor"]], "pattern": "Scan", "x": 10, "y": 10}, FLOW)
        self.assertEqual([line[-2:] for line in chip["addresses"]], [[[351], []], [[370, 351], []], [[], [300, 301]], [[370], [300]], [[], []]])
        for wrong in ([[], []], [SIDES[0], SIDES[0]], [["Vmin"], []]):
            with self.assertRaisesRegex(ValueError, "Select Monitors"):
                count(*wrong)


if __name__ == "__main__":
    main()
