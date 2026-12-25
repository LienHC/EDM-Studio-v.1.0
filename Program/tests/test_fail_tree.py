from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest import TestCase, main

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fail_chain
import fail_logic
import fail_tree
import fbm_workspace as fbm
from lot_database import LotDatabase

VOLTS = (1.2, 1.035, .99)


def row(tno, group, name, vddc, cat=None):
    return {"tno": tno, "name": name, "type": group, "vdd": vddc, "vddc": vddc, "vddit": vddc, "fail_cat": cat}


FLOW = {"EA": {"rows": [
    row(105, "O/S", "Open", None, "C10"),
    row(500, "Function (Typ+10%)", "Scan0", 1.2, "C9"), row(503, "Function (Typ)", "Scan0", 1.035, "C9"), row(520, "Function (0.99V)", "Scan0", .99, "C8"),
    *(row(first + step, group, "Scan0" if first == 280 else "Scan4N", volt) for first, group in
      ((280, "Scan4N Monitor"), (350, "W-Low pBL Monitor"), (370, "R-Low pBL Monitor")) for step, volt in enumerate(VOLTS)),
    *(row(tno, group, "Vmin", 1) for tno, group in ((292, "Scan4N Monitor"), (361, "W-Low pBL Monitor"), (381, "R-Low pBL Monitor")))]}}
LIMITS = {"wl": 8, "bl": 8, "huge": 16, "io": 1}
BIT, OTHER = (5, 1, 2, 3), (6, 2, 3, 4)
LINE = [(7, word, 4, 9) for word in range(1000)]


class FailTreeTests(TestCase):
    def setUp(self):
        self.folder = TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.db = LotDatabase(Path(self.folder.name) / "Database")

    def chips(self, *dies, tests=None):
        """dies: (Cat, {tno: addresses}). Every other test passes. tests: the tests the raw data hold."""
        text = ["LOTID=FAX000 WNO=01 STEP=WTT1", "PROGRAM=SIM_VER_EA"]
        for number, (cat, fails) in enumerate(dies):
            at = f"DUT=1 X={10 + number} Y=10"
            text.append(f"TNO=0 {at}")
            for tno in tests or [item["tno"] for item in FLOW["EA"]["rows"][1:]]:
                bits = sorted(fails.get(tno, ()))
                blocks = [0] * 256
                for bit in bits:
                    blocks[bit[0]] += 1
                text.append(f"TNO={tno} {at} FCNTD: {len(bits)}")
                if bits:
                    text += [f"TNO={tno} {at} FBC BY BLK: " + " ".join(map(str, blocks)), f"TNO={tno} dbk=1 >",
                             *(f"[2,{tno},{10 + number},10,{b},{w},{l},{i},]" for b, w, l, i in bits)]
            text.append(f"TNO=1000 {at} CATLST: " + "".join("1" if cat == n else "0" for n in range(1, 61)))
        path = Path(self.folder.name) / "FAX000_W01_WT1.asc"
        path.write_text("\n".join(text) + "\n", encoding="latin-1")
        source = self.source = self.db.import_file(path, lambda *_: None, profiles=FLOW)["id"]
        wafer = fail_tree.report(self.db, {"ids": [source], "limits": LIMITS, "tests": [372]}, FLOW)["wafers"][0]
        self.assertEqual(len(wafer["points"]), len(dies))
        return wafer["chips"]

    def test_few_bits_that_grow_into_a_line_stand_for_the_line(self):
        few, many = [(7, word, 4, 9) for word in (10, 400, 900)], [(7, word, 4, 9) for word in range(0, 1000, 12)]
        judge = {500: few, 503: many, 520: many, 280: few, 281: many, 282: many}
        away = {500: [BIT], 503: [BIT, *many], 520: [BIT, *many], 280: [BIT], 281: [BIT, *many], 282: [BIT, *many]}
        line, cell = self.chips((9, judge), (9, away))
        name = lambda kind: fbm.TYPES[kind]
        self.assertEqual((name(line["main"]), name(line["first"]), line["listed"]), ("BL Scattered", "1-Bit", 3))
        # A cell beside the line keeps its own type.
        self.assertEqual((name(cell["main"]), cell["first"]), ("1-Bit", None))

    def test_a_type_changed_by_hand_reaches_tree_and_chain(self):
        few, many = [(7, word, 4, 9) for word in (10, 400, 900)], [(7, word, 4, 9) for word in range(0, 1000, 12)]
        fails = {500: few, 503: many, 520: many, 370: few, 371: many, 372: many}
        chip, = self.chips((9, fails))
        source, line = self.source, fbm.BL + fbm.SCATTERED
        self.assertEqual((chip["main"], chip["first"]), (line, fbm.ONE))
        ask = {"ids": [source], "limits": LIMITS}
        fbm.change(self.db, {**ask, "monitor": "TNO 500", "x": 10, "y": 10, "step": 0, "type": "Others", "one": True,
                             "failures": [[list(bit)] for bit in few]}, FLOW)
        chip, = fail_tree.report(self.db, ask, FLOW)["wafers"][0]["chips"]
        # The type chosen by hand stays, although the bits belong to a line at a lower voltage.
        self.assertEqual((chip["main"], chip["first"], chip["types"]), (fbm.OTHERS, None, {fbm.OTHERS: [1, 3]}))
        chain, = fail_chain.report(self.db, ask, FLOW)["wafers"][0]["chips"]
        self.assertEqual([failure[0] for failure in chain["failures"]], [fbm.OTHERS])
        self.assertEqual(chain["grows"][0], [fbm.OTHERS, False])

    def test_the_flow_gives_the_branches(self):
        base = fail_tree.branches(FLOW["EA"]["rows"])
        self.assertEqual([(branch["cat"], branch["group"]) for branch in base["cats"]], [(9, "hard"), (8, "soft"), (10, "dc")])
        self.assertEqual([[test["tno"], sorted(test["monitors"])] for test in base["cats"][0]["tests"]], [[500, [280, 350, 370]], [503, [281, 351, 371]]])
        self.assertEqual(base["cats"][0]["tests"][0]["monitors"][0], 280)  # The same Pattern comes first.
        self.assertEqual(base["cats"][2]["tests"], [{"tno": 105, "monitors": []}])

    def test_hard_fail_at_the_top_voltage(self):
        every = [500, 503, 520, *range(280, 283), *range(350, 353), *range(370, 373)]
        chip, = self.chips((9, dict.fromkeys(every, LINE)))
        self.assertEqual((chip["state"], chip["tno"], chip["voltage"], chip["count"]), ("judged", 500, 1.2, 1000))
        self.assertEqual((chip["match"], chip["onset"]), ("both", "top"))
        self.assertEqual(fbm.TYPES[chip["main"]], "BL Whole")
        self.assertEqual(sorted(chip["monitors"]), [[280, 1000, 1000], [350, 1000, 1000], [370, 1000, 1000]])

    def test_soft_fail_sides(self):
        chips = self.chips((8, {520: [BIT], 352: [BIT]}), (8, {520: [BIT], 372: [BIT]}), (8, {520: [BIT], 352: [BIT], 372: [BIT]}),
                           (8, {520: [BIT], 282: [BIT]}), (8, {520: [BIT]}), (8, {520: [BIT], 352: [OTHER]}), (8, {}), (1, {520: [BIT]}))
        self.assertEqual([chip["match"] for chip in chips[:6]], ["write", "read", "both", "other", "none", "none"])
        self.assertEqual([chip["asked"]["372"] for chip in chips], [0, 1, 1, 0, 0, 0, 0])
        self.assertEqual({(chip["onset"], fbm.TYPES[chip["main"]]) for chip in chips[:6]}, {("below", "1-Bit")})
        self.assertEqual(chips[6]["state"], "passes")
        self.assertEqual(len(chips), 7)  # A passing chip has no path.

    def test_half_of_the_addresses_must_repeat(self):
        many = [(5, word, 2, 3) for word in range(0, 40, 10)]
        chips = self.chips((8, {520: many, 352: many[:2]}), (8, {520: many, 352: many[:1]}))
        self.assertEqual([chip["match"] for chip in chips], ["write", "none"])

    def test_only_monitor_data(self):
        monitors = [item["tno"] for item in FLOW["EA"]["rows"] if "Monitor" in item["type"]]
        chips = self.chips((9, {351: [BIT], 352: [BIT]}), (9, {}), (10, {}), tests=monitors)
        self.assertEqual((chips[0]["state"], chips[0]["tno"], chips[0]["voltage"], chips[0]["match"]), ("monitor", None, 1.035, "write"))
        self.assertEqual((chips[1]["state"], chips[2]["state"], chips[2]["tno"]), ("unrecorded", "dc", 105))

    def test_process_leaves_out_what_split_analysis_leaves_out(self):
        readings = [[{"lot": "FAX000", "wafer": wafer, "level": wafer} for wafer in range(1, 5)]]
        self.assertEqual(fail_tree.process(self.db.folder, {"readings": readings}), {"lots": [], "left": [], "rows": []})


class FailLogicTests(TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def rule(self, **values):
        return {"group": "soft", "cats": [], "onset": "", "matches": ["write"], "types": ["1-Bit"], "nature": fail_logic.NATURES[0],
                "cause": "Own cause", "process": "VTN", "check": "", "status": "Confirmed", "note": "", **values}

    def test_built_in_rules_are_sound_and_answer_every_path(self):
        rules = fail_logic.load(self.folder)
        self.assertEqual(len({rule["id"] for rule in rules}), len(rules))
        self.assertLessEqual({name for rule in rules for name in rule["types"]}, set(fbm.TYPES))
        self.assertEqual({rule["status"] for rule in rules}, {"Suggested"})
        fails = [[cat, onset, match, kind] for cat in range(5, 20) for onset in (None, "top", "below") for match in fail_logic.MATCHES for kind in (None, *fbm.TYPES)]
        self.assertNotIn(None, fail_logic.causes(self.folder, fails))
        self.assertEqual(fail_logic.causes(self.folder, [[9, "top", "both", "BL Whole"], [8, "below", "write", "1-Bit"]]), ["hard-bl-whole", "soft-write"])

    def test_own_rule_comes_first_and_can_be_removed(self):
        fail = [[8, "below", "write", "1-Bit"]]
        own = next(rule for rule in fail_logic.save(self.folder, self.rule()) if rule["kind"] == "own")
        self.assertEqual(fail_logic.causes(self.folder, fail), [own["id"]])
        fail_logic.save(self.folder, {**own, "status": "Ruled out"})
        self.assertEqual(fail_logic.causes(self.folder, fail), ["soft-write"])
        self.assertEqual([rule["kind"] for rule in fail_logic.remove(self.folder, own["id"])], ["built-in"] * len(fail_logic.BUILT_IN))

    def test_a_changed_built_in_rule_goes_back(self):
        before = next(rule for rule in fail_logic.load(self.folder) if rule["id"] == "soft-write")
        rules = fail_logic.save(self.folder, {**before, "status": "Confirmed", "note": "FA done"})
        changed = next(rule for rule in rules if rule["id"] == "soft-write")
        self.assertEqual((changed["kind"], changed["note"], len(rules)), ("changed", "FA done", len(fail_logic.BUILT_IN)))
        self.assertEqual(next(rule for rule in fail_logic.remove(self.folder, "soft-write") if rule["id"] == "soft-write"), before)

    def test_a_rule_needs_a_cause(self):
        with self.assertRaises(ValueError):
            fail_logic.save(self.folder, self.rule(cause=" "))


if __name__ == "__main__":
    main()
