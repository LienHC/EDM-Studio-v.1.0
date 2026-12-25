from collections import Counter
from random import Random
from unittest import TestCase

import fbm_changes
import fbm_workspace as fbm
import vmin_workspace as vm
from lot_database import pack_address
from test_vmin_workspace import PROFILES, SCAN0, VminWorkspaceTests as Lot, flow_row


def plain_areas(cells, wl_limit, bl_limit, huge):
    """The same rules written a second time, slowly, on (BLK, WL, column) cells."""
    left, result = set(cells), []

    def areas(cells):
        cells = set(cells)
        while cells:
            area, edge = set(), {next(iter(cells))}
            while edge:
                area |= edge
                edge = {(b, w + dw, c + dc) for b, w, c in edge
                        for dw, dc in ((0, 1), (0, -1), (1, 0), (-1, 0))} & cells - area
            cells -= area
            yield area

    def add(kind, area):
        result.append((kind, set(area)))

    everything = set(cells)

    def part(kind, line):
        """Every section of the line is tried here."""
        places = [w if kind == fbm.BL else c for _, w, c in line]
        if len(places) >= .9 * (1024 if kind == fbm.BL else 256):
            return fbm.WHOLE
        for first in places:
            for last in places:
                inside = sum(first <= place <= last for place in places)
                if inside == len(places) // 2 + 1 and inside / (last - first + 1) >= .8:
                    return fbm.PARTIAL
        return fbm.SCATTERED
    for area in list(areas(left)):
        rows, columns = [w for _, w, _ in area], [c for _, _, c in area]
        sides = sorted((max(rows) - min(rows) + 1, max(columns) - min(columns) + 1))
        compact = sides[1] < 2 * sides[0] and 5 * len(area) >= 2 * sides[0] * sides[1]
        # Cells on WLs that fail and have most of their bits outside of this area.
        long = [cell for cell in area for all_, own in [[sum(c[:2] == cell[:2] for c in some) for some in (everything, area)]]
                if all_ >= wl_limit and own < all_ / 2] if len(area) >= huge else []
        if len(area) >= huge and len(long) < len(area) / 2 and compact:
            add(fbm.HUGE, area)
            left -= area
    start, taken = set(left), None
    while taken != left:
        taken = set(left)
        # The longest line, a BL before a WL and the first one if several are equal.
        lines = [(-len(own), kind, line, own) for kind, limit, name in
                 ((fbm.BL, bl_limit, lambda cell: (cell[0], cell[2])), (fbm.WL, wl_limit, lambda cell: cell[:2]))
                 for line, bits in Counter(map(name, start)).items() if bits >= limit
                 for own in [[cell for cell in left if name(cell) == line]] if len(own) >= limit / 2]
        if lines:
            _, kind, line, own = min(lines, key=lambda row: row[:3])
            name = (lambda cell: (cell[0], cell[2])) if kind == fbm.BL else (lambda cell: cell[:2])
            add(kind + part(kind, [cell for cell in start if name(cell) == line]), own)
            left -= set(own)
    for area in areas(left):
        rows, columns = len({w for _, w, _ in area}), len({c for _, _, c in area})
        size = len(area)
        add(fbm.ONE if size == 1 else fbm.TWO_V if size == 2 and rows == 2 else fbm.TWO_H if size == 2 else
            fbm.FOUR if size == 4 and rows == columns == 2 else
            fbm.HUGE if size >= huge and rows > 1 and columns > 1 else fbm.OTHERS, area)
    return result


def plain(*args):
    return Counter((fbm.TYPES[kind], len(area)) for kind, area in plain_areas(*args))


def total(found):
    """Failures per type, with the parts of a line together."""
    names = [fbm.TYPES[kind] for kind, _ in found]
    return dict(Counter(name[:2] if name[:3] in ("BL ", "WL ") else name for name in names))


def types_of(picture, across=False, limits=(5, 5, 12)):
    """Rows are WL 100 and up, columns are BL 0 and up of IO 0."""
    cells = [fbm.position(pack_address(3, 100 + wl, bl, 0), across)
             for wl, row in enumerate(picture.split("/")) for bl, mark in enumerate(row) if mark == "#"]
    return total(fbm.classify(cells, *limits))


class FbmTests(TestCase):
    def test_shapes_of_the_form(self):
        bl, others = "/".join(["...#"] * 8), {"Others": 1}
        for picture, expected in {
            "#": {"1-Bit": 1}, "#/#": {"2-Bits (V)": 1}, "##": {"2-Bits (H)": 1}, "##/##": {"4-Bits": 1},
            bl: {"BL": 1}, "########": {"WL": 1}, "/".join(["####"] * 4): {"Huge-Bits": 1},
            "#/#/#": others, "#/##": others, "#/#/#/#": others, "###/###": others, "##/.##": others,
            "#./.#": {"1-Bit": 2}, "#/./#": {"1-Bit": 2}, "#/#/./#/#": {"2-Bits (V)": 2},
            # A line counts all its fail bits, consecutive or not.
            "#/#/#/./#/#/#": {"BL": 1}, "#/./#/./#/./#/./#": {"BL": 1}, "#/./#/./#/./#": {"1-Bit": 4},
            "###.###": {"WL": 1}, "#.#.#.#.#": {"WL": 1}, "#.#.#.#": {"1-Bit": 4},
            # Five full WLs give every BL five fail bits, but they stay WLs, and a single bit between them stays one.
            "/./".join(["#" * 16] * 5): {"WL": 5}, "/".join([bar := "#" * 16, "..#", bar, ".", bar, ".", bar, ".", bar]): {"WL": 5, "1-Bit": 1},
            "#/#/#/#/#/./#/#": {"BL": 1},
            "...#/...#/...#/...##/...#/...#/...#/...#": {"BL": 1, "1-Bit": 1},
            "...#/...#/...#/########/...#/...#/...#/...#": {"BL": 1, "WL": 1},
            "/".join(["##"] * 8): {"BL": 2}, "/".join(["###"] * 8): {"BL": 3},
            "/".join(["######"] * 6): {"Huge-Bits": 1},
            # The user's irregular area, with 6 and 5 consecutive bits on two BLs.
            "...#/...#/...####/...###/..###/..###/....#": {"Huge-Bits": 1},
        }.items():
            with self.subTest(picture=picture):
                self.assertEqual(types_of(picture), expected)

    def test_io_and_blk_edges(self):
        def types(addresses, across=False):
            cells = [fbm.position(pack_address(*address), across) for address in addresses]
            return total(fbm.classify(cells, 5, 5, 12))
        # (BLK, WL, BL, IO)
        self.assertEqual(types([(0, 103, 3, 0), (0, 103, 3, 1)]), {"1-Bit": 2})
        self.assertEqual(types([(0, 1023, 3, 0), (1, 0, 3, 0)]), {"1-Bit": 2})
        self.assertEqual(types([(0, 5, 15, 15), (0, 6, 0, 0)], True), {"1-Bit": 2})
        crossing = [(0, 103, bl, 0) for bl in (13, 14, 15)] + [(0, 103, bl, 1) for bl in (0, 1, 2)]
        self.assertEqual(types(crossing), {"WL": 1})
        self.assertEqual(types(crossing[1:5]), {"2-Bits (H)": 2})
        self.assertEqual(types(crossing[1:5], True), {"Others": 1})
        self.assertEqual(types(crossing, True), {"WL": 1})
        # The fail bits of a BL are counted per BLK and IO.
        far = [(0, wl, 3, 0) for wl in (0, 200, 400, 1023)]
        self.assertEqual(types(far + [(0, 600, 3, 0)]), {"BL": 1})
        self.assertEqual(types(far + [(0, 600, 3, 1), (1, 600, 3, 0)]), {"1-Bit": 6})
        # A WL runs through all IOs of its BLK.
        self.assertEqual(types([(0, 9, bl, 2) for bl in range(5)] + [(0, 9, 7, 11)]), {"WL": 1})

    def test_lines_side_by_side_count_one_by_one(self):
        def types(addresses):
            cells = [fbm.position(pack_address(*address), False) for address in addresses]
            return total(fbm.classify(cells, 10, 10, 16))
        for number in (1, 2, 3, 5, 9, 10, 16):
            for wls in (range(1024), [wl for wl in range(60) if wl % 3]):
                self.assertEqual(types([(5, wl, bl, 2) for bl in range(number) for wl in wls]), {"BL": number})
        for number in (1, 2, 3, 5, 9, 16):
            full = [(5, 100 + wl, bl, io) for wl in range(number) for bl in range(16) for io in range(16)]
            self.assertEqual(types(full), {"WL": number})
        self.assertEqual(types([(5, wl, bl, 2) for bl in range(9) for wl in range(0, 20, 2)]), {"BL": 9})
        # A block that is about as wide as high stays Huge-Bits.
        self.assertEqual(types([(5, wl, bl, 2) for bl in range(12) for wl in range(20)]), {"Huge-Bits": 1})
        # An area that one full WL runs through stays Huge-Bits.
        block = {(5, 100 + wl, bl, 2) for wl in range(9) for bl in range(9)}
        self.assertEqual(types(block | {(5, 103, bl, io) for bl in range(16) for io in range(16)}), {"Huge-Bits": 1, "WL": 1})

    def test_parts_of_a_line(self):
        def bl(wls, **limits):
            limits = fbm.limits_of({"limits": limits})
            (kind, _), = fbm.classify([fbm.position(pack_address(7, wl, 4, 9), limits[-1]) for wl in wls], *limits)
            return fbm.TYPES[kind]
        self.assertEqual(bl(range(1024)), "BL Whole")
        self.assertEqual((bl(range(922)), bl(range(921))), ("BL Whole", "BL Partial"))
        self.assertEqual((bl(range(512, 1024)), bl(range(512, 1024), whole=51)), ("BL Partial", "BL Partial"))
        self.assertEqual(bl(range(0, 600), whole=51), "BL Whole")
        # A half line with every tenth bit passing and three single bits elsewhere.
        self.assertEqual(bl([wl for wl in range(500, 1000) if wl % 10] + [3, 90, 300]), "BL Partial")
        self.assertEqual((bl(range(0, 1024, 2)), bl(range(0, 1024, 100))), ("BL Scattered", "BL Scattered"))

        def wl(places):
            result = set()
            for across in (False, True):
                cells = [fbm.position(pack_address(7, 88, io * 16 + bit & 15, io), across) for io, bit in places]
                (kind, _), = fbm.classify(cells, 8, 8, 16, 90, across)
                result.add(fbm.TYPES[kind])
            return result
        bits = [(io, bit) for io in range(16) for bit in range(16)]
        # The part does not depend on whether neighbouring IOs touch.
        self.assertEqual((wl(bits), wl(bits[128:]), wl(bits[::16])), ({"WL Whole"}, {"WL Partial"}, {"WL Scattered"}))

    def test_random_patterns_match_a_second_calculation(self):
        rng = Random(7)
        for round_ in range(800):
            limits = rng.randint(2, 6), rng.randint(2, 6), rng.randint(5, 30)
            cells = {(rng.randrange(2), rng.randrange(12), rng.randrange(12)) for _ in range(rng.choice((4, 25, 80, 200)))}
            for _ in range(rng.randrange(3)):
                b, w, c = rng.randrange(2), rng.randrange(12), rng.randrange(12)
                cells |= {(b, i, c) for i in range(12)} if rng.random() < .5 else {(b, w, i) for i in range(12)}
            packed = [b * fbm.BLOCK + w * fbm.ROW + c for b, w, c in cells]
            found = fbm.classify(packed, *limits)
            self.assertEqual(sorted(cell for _, area in found for cell in area), sorted(packed))
            self.assertEqual(Counter((fbm.TYPES[kind], len(area)) for kind, area in found), plain(cells, *limits), (round_, limits))


class FbmDatabaseTests(Lot):
    """Uses the small Lot of the Vmin tests, at 0.92, 0.90 and 0.88 V."""

    def ask(self, handler, **data):
        return handler(self.db, {"ids": [self.source], "monitor": SCAN0, **data}, PROFILES)

    def test_a_flow_with_other_numbers_keeps_every_test(self):
        self.load([{990: (3, [(1, 1, 1, 1)])}])
        flow = {"EA": {"rows": [{"tno": 990, "name": "Scan0", "type": "Function", "vdd": 1, "vddc": 1, "vddit": 1}]}}
        found = fbm.catalog(self.db, flow)
        self.assertEqual(list(found["tests"].values()), [[[990, "Function", "Scan0", 1, True]]])
        self.assertEqual((found["other"], list(found["absent"].values())), ({"EA": []}, [[]]))

    def test_every_test_with_fcntd_can_be_sorted(self):
        rows = [*PROFILES["EA"]["rows"],
                {"tno": 480, "name": "Scan0 pBL", "type": "Scan pBL FBC", "vdd": 1.035, "vddc": 1.035, "vddit": 1.035},
                {"tno": 481, "name": "Scan1 pBL", "type": "Scan pBL FBC", "vdd": 1.035, "vddc": 1.035, "vddit": 1.035},
                {"tno": 482, "name": "Not measured", "type": "Scan pBL FBC", "vdd": 1.035, "vddc": 1.035, "vddit": 1.035}]
        flow, pair = {"EA": {"rows": rows}}, [(5, 9, 3, 2), (5, 10, 3, 2)]
        self.load([{480: pair, 481: [(7, 1, 1, 1)], 990: (3, [(1, 1, 1, 1)])}, {480: []}])
        found = fbm.catalog(self.db, flow)
        self.assertIn(SCAN0, found["monitors"]["EA"])
        self.assertEqual(list(found["tests"].values()), [[
            [480, "Scan pBL FBC", "Scan0 pBL", 1.035, True], [481, "Scan pBL FBC", "Scan1 pBL", 1.035, True],
            [990, fbm.NO_GROUP, "", None, False]]])
        # An address test without data is named, and a Monitor with address tests is never set aside.
        self.assertIn([482, "Scan pBL FBC", "Not measured", 1.035], list(found["absent"].values())[0])
        self.assertNotIn(SCAN0, found["other"]["EA"])

        def cells(tno):
            report = fbm.report(self.db, {"ids": [self.source], "monitor": f"TNO {tno}"}, flow)
            self.assertEqual(report["steps"][0][2], [tno])
            return [cell[2] for cell in report["maps"][0]["cells"]]

        # Tests of one Flow group stand alone: TNO 481 does not hold the bits of TNO 480.
        self.assertEqual(cells(480), [[[False, {fbm.TWO_V: [1, 2]}]], [[False, {}]]])
        self.assertEqual(cells(481), [[[False, {fbm.ONE: [1, 1]}]], [None]])
        self.assertEqual(cells(990), [[[True, {fbm.ONE: [1, 1]}]], [None]])
        chip = fbm.chip(self.db, {"ids": [self.source], "monitor": "TNO 480", "x": 10, "y": 10, "step": 0}, flow)
        self.assertEqual(chip["failures"], [[fbm.TWO_V, [list(bit) for bit in pair]]])
        for name in ("TNO 482", "TNO 240x", None):
            with self.assertRaises(ValueError):
                fbm.report(self.db, {"ids": [self.source], "monitor": name}, flow)

    def test_function_tests_of_one_pattern_make_a_sweep(self):
        rows = [*PROFILES["EA"]["rows"][:-1],
                flow_row(456, "Function Before Stress-1", "Scan0", 1.2), flow_row(457, "Function Before Stress-1", "Scan0", .9),
                flow_row(458, "Function Before Stress-1", "Scan0", 1.035),  # Tested after a lower voltage.
                flow_row(500, "Function (Typ+10%)", "Scan0", 1.2), flow_row(501, "Function (Typ+10%)", "Scan1", 1.2),
                flow_row(502, "Function (Typ+10%)", "WT Pass Cat", 1.2), flow_row(540, "Function (Typ)", "Scan0", .9),
                flow_row(541, "Function (Typ)", "WT Pass Cat", .9), flow_row(560, "Function (-10%)", " Scan0 ", .81, .9),
                flow_row(780, "Function (+40%)", "Scan0", 1.26)]
        flow = {"EA": {"rows": rows}}
        groups = {name: [tno for tests in steps.values() for tno, _ in tests] for name, steps in fbm.pattern_sweeps(rows).items()}
        self.assertEqual(groups, {"Function Before Stress-1 · Scan0": [456, 457], "Function · Scan0": [500, 540, 560]})
        self.assertEqual([sweep for sweep in fbm.fail_bit_sweeps(rows) if not sweep[1]],
                         [["Function Before Stress-1 · Scan0", False, "", [[456, 1.2], [457, .9]]], ["Function · Scan0", False, "", [[500, 1.2], [540, .9], [560, .81]]]])
        one, two = (3, 7, 1, 0), (3, 7, 2, 0)
        self.load([{500: [], 540: [one], 560: [two], 780: [one]}, {456: [one], 457: [], 500: [], 540: [], 560: (1500, [one])}])
        found = fbm.catalog(self.db, flow)
        self.assertEqual([row for row in found["sweeps"]["EA"] if not row[1]], [[name, False, ""] for name in groups])
        self.assertNotIn("Function · Scan0", found["monitors"]["EA"])  # Vmin info. has Monitors only.
        self.assertLessEqual({500, 540, 560, 780}, {row[0] for row in list(found["tests"].values())[0]})
        ask = {"ids": [self.source], "monitor": "Function · Scan0"}
        report = fbm.report(self.db, ask, flow)
        self.assertEqual([step[1:] for step in report["steps"]], [[1.2, [500]], [.9, [540]], [.81, [560]]])
        cells = [cell[2] for cell in report["maps"][0]["cells"]]
        self.assertEqual(cells, [[[False, {}], [False, {fbm.ONE: [1, 1]}], [False, {fbm.TWO_H: [1, 2]}]],
                                 [[False, {}], [False, {}], [True, {fbm.ONE: [1, 1]}]]])
        chip = fbm.chip(self.db, {**ask, "x": 10, "y": 10, "step": 2}, flow)
        self.assertEqual(chip["failures"], [[fbm.TWO_H, [list(one), list(two)]]])
        before = fbm.report(self.db, {**ask, "monitor": "Function Before Stress-1 · Scan0"}, flow)
        self.assertEqual(before["maps"][0]["cells"][1][2], [[False, {fbm.ONE: [1, 1]}]] * 2)

    def test_afm_reset_decides_what_a_sweep_holds(self):
        def flow(*items):
            """(TNO, name, voltage), or None for an AFM Reset."""
            rows, reset = [], False
            for item in items:
                if item:
                    rows.append({**flow_row(item[0], item[3] if len(item) > 3 else "Function (Typ)", *item[1:3]), **({"afm_reset": True} if reset else {})})
                reset = item is None
            return rows

        def kinds(rows):
            return {name: fbm.sweep_kind(fbm.reset_sections(rows), steps)
                    for name, steps in (fbm.joint_sweeps(rows) | fbm.pattern_sweeps(rows)).items()}
        a, b, c, d = "Function · A", "Function · B", "Function · A + B", "Function · C"
        one = [(1, "A", 1.2), (2, "A", 1), (3, "A", .9)]
        self.assertEqual(kinds(flow(*one)), {a: ""})  # Without any AFM Reset the Flow does not tell.
        self.assertEqual(kinds(flow(None, one[0], None, one[1], None, one[2])), {a: "reset"})
        self.assertEqual(kinds(flow(None, *one)), {a: "own"})
        self.assertEqual(kinds(flow((9, "C", 1), None, *one)), {a: "own"})
        self.assertEqual(kinds(flow(None, (9, "C", 1), *one)), {a: "shared"})
        # A result and a current hold no fail address.
        self.assertEqual(kinds(flow(None, (8, "Pass Cat", 1), (9, "ISB VDD", 1), *one)), {a: "own"})
        both = [(1, "A", 1.2), (2, "B", 1.2), (3, "A", 1), (4, "B", 1), (5, "C", .9), (6, "C", .8), (7, "A", .7)]
        rows = flow(None, *both)
        self.assertEqual(kinds(rows), {a: "shared", b: "shared", c: "own", d: "shared"})
        self.assertEqual([[tno for tno, _ in tests] for tests in fbm.joint_sweeps(rows)[c].values()], [[1, 2], [3, 4]])
        # The voltage in a name is not part of the pattern.
        self.assertEqual(list(fbm.pattern_sweeps(flow(None, (1, "W with WAS_0.72v/R_1.035v", .72, "WAS"), None, (2, "W with WAS_0.68v/R_1.035v", .68, "WAS")))),
                         ["WAS · W with WAS/R_1.035v"])

        bits = [(3, 7, 1, 0), (3, 7, 2, 0), (9, 1, 1, 1)]
        self.load([{1: bits[:1], 2: bits[:1], 3: bits[:2], 4: bits}])
        report = fbm.report(self.db, {"ids": [self.source], "monitor": c}, {"EA": {"rows": rows}})
        self.assertEqual(report["steps"], [[1.2, 1.2, [1, 2]], [1, 1, [3, 4]]])
        self.assertEqual(report["maps"][0]["cells"][0][2], [[False, {fbm.ONE: [1, 1]}], [False, {fbm.TWO_H: [1, 2], fbm.ONE: [1, 1]}]])

    def test_types_follow_the_voltage(self):
        one, two = (3, 7, 1, 0), (3, 7, 2, 0)
        # The first bit passes again at 0.88 V, but it has failed before.
        self.load([{240: [], 241: [one], 242: [two]}, {240: [], 241: []}, {240: [], 241: [], 242: []},
                   {240: (1500, [one]), 241: [one], 242: [one]}])
        result = self.ask(fbm.report)
        self.assertEqual([step[1] for step in result["steps"]], [.92, .90, .88])
        cells = [cell[2] for cell in result["maps"][0]["cells"]]
        self.assertEqual(cells[0], [[False, {}], [False, {fbm.ONE: [1, 1]}], [False, {fbm.TWO_H: [1, 2]}]])
        self.assertEqual(cells[1], [[False, {}], [False, {}], None])
        self.assertEqual(cells[2], [[False, {}]] * 3)
        self.assertEqual(cells[3], [[True, {fbm.ONE: [1, 1]}]] * 3)
        chip = self.ask(fbm.chip, x=10, y=10, step=2)
        self.assertEqual((chip["failures"], chip["summary"]), ([[fbm.TWO_H, [list(one), list(two)]]], cells[0]))
        self.assertEqual(self.ask(fbm.chip, x=13, y=10, step=0)["incomplete"], [[240, 1, 1500]])

    def test_vmin_of_chosen_types(self):
        # A BL of 8 bits grows from one bit, next to two bits that stay alone.
        line, one, two = [(3, wl, 1, 0) for wl in range(8)], (9, 7, 1, 0), (9, 500, 1, 0)
        self.load([{240: line[:1], 241: line + [one], 242: line + [one, two]}, {240: line, 241: line, 242: line},
                   {240: [], 241: [one], 242: (1500, [one, two])}])

        def vmin(bits, *types):
            only = {"only": {"types": list(types), "limits": {}}} if types else {}
            cells = self.ask(vm.report, monitors=[SCAN0], bits=bits, **only)["maps"][0]["cells"]
            chip = self.ask(vm.chip, x=10, y=10, bits=bits, **only)
            self.assertEqual(chip["result"], cells[0][2:])
            return [cell[2:4] for cell in cells], chip
        self.assertEqual(vmin(0)[0], [["upper", None], ["upper", None], ["vmin", .92]])
        cells, chip = vmin(0, "1-Bit")
        self.assertEqual(cells, [["vmin", .92], ["no-fail", None], ["vmin", .92]])
        self.assertEqual((chip["totals"], chip["address_total"], chip["recorded"]), ([(0, 0), (1, 1), (2, 2)], 2, 10))
        self.assertEqual([row[3] for row in chip["bits"][1:3]], [list(one), list(two)])
        self.assertEqual((chip["blocks"][3][0], chip["blocks"][9][:2]), ("no-fail", ["vmin", .92]))
        # BLK 9 is the last one listed at 0.88 V, so its bits are sorted at 0.90 V and the rest is open.
        self.assertEqual(vmin(1, "1-Bit")[0], [["vmin", .90], ["no-fail", None], ["vmin", .90]])
        self.assertEqual(vmin(2, "1-Bit")[0], [["vmin", .88], ["no-fail", None], ["uncertain", None]])
        self.assertEqual(vmin(1, "BL Partial")[0], [["vmin", .92], ["upper", None], ["uncertain", None]])
        self.assertEqual(vmin(0, "BL Partial", "1-Bit")[0][0], ["upper", None])
        fails = self.ask(vm.fail_bits, monitors=[SCAN0], only={"types": ["1-Bit"]})["wafers"][0]["chips"]
        self.assertEqual([chip[2] for chip in fails], [[2, 1, 0], [0, 0, 0], [1, 1, 0]])
        for bad in ([], ["Row"], "1-Bit"):
            with self.assertRaises(ValueError):
                self.ask(vm.report, monitors=[SCAN0], only={"types": bad})

    def test_types_changed_by_hand(self):
        # Seven bits on one BL stay below its limit, so each is 1-Bit. At 0.88 V a neighbour joins the pair of BLK 9.
        line, pair, more = [(3, wl, 1, 0) for wl in range(0, 70, 10)], [(9, 7, 1, 0), (9, 8, 1, 0)], (9, 9, 1, 0)
        self.load([{240: pair, 241: line + pair, 242: line + pair + [more]}, {240: pair, 241: pair, 242: pair}])
        lists = lambda *groups: [[list(bit) for bit in group] for group in groups]

        def change(kind, groups, step=1, **more):
            return self.ask(fbm.change, x=10, y=10, step=step, type=kind, failures=lists(*groups), **more)

        def types(x=0):
            return [step[1:] for step in self.ask(fbm.report)["maps"][0]["cells"][x][2]]
        before = types()
        self.assertEqual(before, [[{fbm.TWO_V: [1, 2]}], [{fbm.ONE: [7, 7], fbm.TWO_V: [1, 2]}], [{fbm.ONE: [7, 7], fbm.OTHERS: [1, 3]}]])
        # The same bits have the new type at every voltage, but the pair with a third bit is another failure.
        chip = change("BL Scattered", [pair])
        self.assertEqual(types(), [[{fbm.BL + fbm.SCATTERED: [1, 2]}, 1], [{fbm.ONE: [7, 7], fbm.BL + fbm.SCATTERED: [1, 2]}, 1], before[2]])
        self.assertEqual(chip["failures"][0], [fbm.BL + fbm.SCATTERED, *lists(pair), [(fbm.TWO_V, 1)]])
        self.assertEqual(chip["summary"], self.ask(fbm.report)["maps"][0]["cells"][0][2])
        self.assertEqual(types(1), [[{fbm.TWO_V: [1, 2]}]] * 3)
        # On request also where most of its bits are the same.
        change("4-Bits", [pair], every=True)
        self.assertEqual(types()[2], [{fbm.ONE: [7, 7], fbm.FOUR: [1, 3]}, 1])
        change(None, [pair], every=True)
        self.assertEqual(types(), before)
        # Seven failures become one, and this one can be changed again.
        change("BL Scattered", [[bit] for bit in line], one=True)
        self.assertEqual(types()[1:], [[{fbm.BL + fbm.SCATTERED: [1, 7], fbm.TWO_V: [1, 2]}, 1], [{fbm.BL + fbm.SCATTERED: [1, 7], fbm.OTHERS: [1, 3]}, 1]])
        only = lambda *kinds: self.ask(vm.report, monitors=[SCAN0], bits=0, only={"types": list(kinds)})["maps"][0]["cells"][0][2:4]
        self.assertEqual((only("1-Bit"), only("BL Scattered")), (["no-fail", None], ["vmin", .92]))
        chip = self.ask(vm.chip, x=10, y=10, bits=0, only={"types": ["BL Scattered"]})
        self.assertEqual((chip["result"][:2], chip["address_total"]), (["vmin", .92], 7))
        chip = change("BL Partial", [line])
        self.assertEqual(chip["failures"][0], [fbm.BL + fbm.PARTIAL, *lists(line), [(fbm.ONE, 7)]])
        # It holds with another limit in Setting, which makes the seven bits a BL of their own.
        self.assertEqual(self.ask(fbm.report, limits={"bl": 7})["maps"][0]["cells"][0][2][1][1][fbm.BL + fbm.PARTIAL], [1, 7])
        change(None, [line])
        self.assertEqual(types(), before)
        self.assertEqual(fbm_changes.of_wafer(self.db.folder, "other"), {})
        # Choosing the automatic type is no change.
        change("2-Bits (V)", [pair])
        self.assertEqual(types(), before)
        for kind, groups, more in (("Row", [pair], {}), ("BL Whole", [], {}), ("BL Whole", [pair[:1]], {}), ("BL Whole", [line[:1], pair], {"one": True})):
            with self.assertRaises(ValueError):
                change(kind, groups, **more)
        self.assertEqual(types(), before)
        (self.db.folder / fbm_changes.FILE).write_text("{", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, fbm_changes.FILE):
            types()

    def test_a_line_is_split_into_its_shapes(self):
        # On one BL: a pair, three in a row and four single bits. A WL pair lies in another BLK with six single bits.
        pair, three, ones = [(3, 0, 1, 0), (3, 1, 1, 0)], [(3, wl, 1, 0) for wl in (10, 11, 12)], [(3, wl, 1, 0) for wl in (20, 30, 40, 50)]
        word, more = [(5, 7, bl, 2) for bl in (0, 1, 3, 5, 7, 9, 11, 13)], (3, 60, 1, 0)
        line = pair + three + ones
        self.load([{240: pair, 241: line + word, 242: line + word + [more]}])
        lists = lambda *groups: [[list(bit) for bit in group] for group in groups]

        def change(kind, groups, step=1, **more):
            return self.ask(fbm.change, x=10, y=10, step=step, type=kind, failures=lists(*groups), **more)
        types = lambda: [step[1:] for step in self.ask(fbm.report)["maps"][0]["cells"][0][2]]
        before = types()
        bl, wl = fbm.BL + fbm.SCATTERED, fbm.WL + fbm.SCATTERED
        self.assertEqual(before, [[{fbm.TWO_V: [1, 2]}], [{bl: [1, 9], wl: [1, 8]}], [{bl: [1, 10], wl: [1, 8]}]])
        chip = change(fbm.SPLIT, [line])
        self.assertEqual(types(), [before[0], [{fbm.TWO_V: [1, 2], fbm.OTHERS: [1, 3], fbm.ONE: [4, 4], wl: [1, 8]}, 6], before[2]])
        self.assertIn([fbm.TWO_V, *lists(pair), [(bl, 1)]], chip["failures"])
        # A part is changed alone. Taking it back brings back the whole line.
        change("4-Bits", [three])
        self.assertEqual(types()[1][0], {fbm.TWO_V: [1, 2], fbm.FOUR: [1, 3], fbm.ONE: [4, 4], wl: [1, 8]})
        change("Others", [three])
        self.assertEqual(types()[1][0], {fbm.TWO_V: [1, 2], fbm.OTHERS: [1, 3], fbm.ONE: [4, 4], wl: [1, 8]})
        change("4-Bits", [three])
        change(None, [ones[:1]])
        self.assertEqual(types(), before)
        # At all voltages, and two lines at once.
        change(fbm.SPLIT, [line, word], every=True)
        self.assertEqual(types(), [before[0], [{fbm.TWO_V: [1, 2], fbm.OTHERS: [1, 3], fbm.ONE: [10, 10], fbm.TWO_H: [1, 2]}, 13],
                                   [{fbm.TWO_V: [1, 2], fbm.OTHERS: [1, 3], fbm.ONE: [11, 11], fbm.TWO_H: [1, 2]}, 14]])
        only = lambda *kinds: self.ask(vm.report, monitors=[SCAN0], bits=0, only={"types": list(kinds)})["maps"][0]["cells"][0][2]
        self.assertEqual((only("BL Scattered", "WL Scattered"), only("1-Bit")), ("no-fail", "vmin"))
        # All parts together are the line again.
        chip = change("BL Partial", [pair, three, *([bit] for bit in ones)], one=True)
        self.assertEqual(chip["failures"][0], [fbm.BL + fbm.PARTIAL, *lists(line), [(bl, 1)]])
        change(None, [line, word[:2]], every=True)
        self.assertEqual(types(), before)
        with self.assertRaises(ValueError):
            change(fbm.SPLIT, [pair], step=0)

    def test_sorting_again_goes_down_the_order_of_the_decision(self):
        # A block of 9 x 5 bits, connected to nothing else, and a 4-Bits.
        block, four = [(3, wl, bl, 0) for wl in range(9) for bl in range(5)], [(9, wl, bl, 0) for wl in (0, 1) for bl in (0, 1)]
        self.load([{240: [], 241: block + four, 242: block + four}])
        lists = lambda groups: [[list(bit) for bit in group] for group in groups]

        def change(kind, groups):
            return self.ask(fbm.change, x=10, y=10, step=1, type=kind, failures=lists(groups))
        types = lambda: self.ask(fbm.report)["maps"][0]["cells"][0][2][1][1]
        before = {fbm.HUGE: [1, 45], fbm.FOUR: [1, 4]}
        self.assertEqual(types(), before)
        chip = change(fbm.SPLIT, [block])
        columns = [[bit for bit in block if bit[2] == bl] for bl in range(5)]
        self.assertEqual(types(), {fbm.BL + fbm.PARTIAL: [5, 45], fbm.FOUR: [1, 4]})
        self.assertEqual(chip["failures"][0], [fbm.BL + fbm.PARTIAL, *lists(columns[:1]), [(fbm.HUGE, 1)]])
        # One of these lines goes one step further, and all of it comes back together.
        change(fbm.SPLIT, columns[:1])
        self.assertEqual(types(), {fbm.BL + fbm.PARTIAL: [4, 36], fbm.OTHERS: [1, 9], fbm.FOUR: [1, 4]})
        with self.assertRaises(ValueError):
            change(fbm.SPLIT, [four])
        change(None, columns[1:2])
        self.assertEqual(types(), before)
        # Without lines at the limit the whole area is one other shape.
        self.ask(fbm.change, x=10, y=10, step=1, type=fbm.SPLIT, failures=lists([block]), limits={"bl": 20, "wl": 20})
        self.assertEqual(self.ask(fbm.report, limits={"bl": 20, "wl": 20})["maps"][0]["cells"][0][2][1][1], {fbm.OTHERS: [1, 45], fbm.FOUR: [1, 4]})

    def test_limits_change_the_types(self):
        line = [(3, wl, 1, 0) for wl in range(6)]
        self.load([{240: [], 241: [], 242: line}])
        def types(**limits):
            return self.ask(fbm.report, limits=limits)["maps"][0]["cells"][0][2][2][1]
        self.assertEqual(types(), {fbm.OTHERS: [1, 6]})
        self.assertEqual(types(bl=6), {fbm.BL + fbm.PARTIAL: [1, 6]})
        for bad in ({"wl": 1}, {"bl": 2.5}, {"huge": 4}, {"whole": 50}, {"across": 1}):
            with self.assertRaises(ValueError):
                types(**bad)


# Only the helpers of the Vmin tests are needed here, not its tests.
for name in [name for name in dir(Lot) if name.startswith("test_") and name not in vars(FbmDatabaseTests)]:
    setattr(FbmDatabaseTests, name, None)
del Lot
