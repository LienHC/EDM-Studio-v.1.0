from contextlib import closing
from pathlib import Path
import sqlite3
from random import Random
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from lot_database import LotDatabase
import vmin_workspace as vm


SCAN0, SCAN4, RETENTION = "Scan0 Monitor", "Scan4N Monitor", "Retention Monitor"
VOLTS = {240: .92, 241: .90, 242: .88}


def flow_row(tno, kind, name, volts=None, vddit=None):
    return {"tno": tno, "type": kind, "name": name, "vdd": volts, "vddc": volts,
            "vddit": volts if vddit is None else vddit}


FLOW = [
    *(flow_row(tno, SCAN0, "Scan0", volts) for tno, volts in VOLTS.items()),
    flow_row(257, SCAN0, "Min VDD=VDDC, FBC=0"),
    flow_row(280, SCAN4, "Scan4N", 1.20), flow_row(281, SCAN4, "Scan4N", .81), flow_row(282, SCAN4, "Scan4N", .72),
    flow_row(297, SCAN4, "Min VDD=VDDC, FBC=0"),
    flow_row(410, RETENTION, "Retention", .58, .765), flow_row(411, RETENTION, "Retention", .54, .765),
    flow_row(427, RETENTION, "Min VDD=VDDC, FBC=0"),
    flow_row(500, "Function (Typ+10%)", "Scan0", .91),
]
PROFILES = {"EA": {"rows": FLOW}}
A, B, C, D = (3, 0, 1, 0), (4, 7, 0, 2), (3, 9, 1, 0), (200, 1023, 15, 15)


class VminWorkspaceTests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.db = LotDatabase(self.root / "Database")

    def load(self, dies, extra=()):
        """dies: one {tno: [addresses] or (FCNTD, [addresses])} per X coordinate."""
        lines = ["LOTID=FAX000 WNO=01 STEP=WTT1", "PROGRAM=SIM_VER_EA"]
        for x, tests in enumerate(dies, 10):
            lines.append(f"TNO=0 DUT=1 X={x} Y=10")
            for tno, item in tests.items():
                count, addresses = item if isinstance(item, tuple) else (len(item), item)
                lines += [f"TNO={tno} DUT=1 X={x} Y=10 FCNTD: {count}", f"TNO={tno} dbk=1 >"]
                lines += [f"[2,{tno},{x},10," + ",".join(map(str, address)) + ",]" for address in addresses]
        path = self.root / "sample.asc"
        path.write_text("\n".join([*lines, *extra]) + "\n", encoding="ascii")
        self.source = self.db.import_file(path, lambda _: None)["id"]

    def cells(self, bits, monitor=SCAN0):
        data = {"ids": [self.source], "monitors": [monitor], "bits": bits}
        return [cell[2:4] for cell in vm.report(self.db, data, PROFILES)["maps"][0]["cells"]]

    def chip(self, bits, monitor=SCAN0, x=10):
        return vm.chip(self.db, {"ids": [self.source], "monitor": monitor, "bits": bits, "x": x, "y": 10}, PROFILES)

    def test_vmin_allows_up_to_n_fail_bits(self):
        # The user's example: 3 new fail bits at 0.81 V, 1 at 0.765 V and 6 at 0.72 V.
        steps = tuple(((volts, volts), ((index, 240 + index, volts),))
                      for index, volts in enumerate((.90, .81, .765, .72, .68)))
        counts, new = [0, 3, 4, 10, 12], [0, 3, 1, 6, 2]
        self.assertEqual([vm.evaluate(steps, counts, new, counts, bits)[:2] for bits in range(14)],
                         [["vmin", .90]] * 3 + [["vmin", .81]] + [["vmin", .765]] * 6
                         + [["vmin", .72]] * 2 + [["vmin", .68], ["below", .68]])
        self.assertEqual(vm.evaluate(steps, counts, new, counts, 1)[2:], [[.81, .81], [[241, 3, .81]]])

    def test_bit_ranks_follow_the_vmin_of_every_bit_number(self):
        lowest = min(VOLTS, key=VOLTS.get)
        highest = max(VOLTS, key=VOLTS.get)
        self.load([{tno: [] for tno in VOLTS}, {tno: [A, B] if tno == lowest else [] for tno in VOLTS},
                   {tno: [A] for tno in VOLTS}, {tno: [] for tno in VOLTS if tno != highest}])
        found = vm.bit_ranks(self.db, {"ids": [self.source], "monitors": [SCAN0]}, PROFILES)["wafers"][0]
        steps, voltages = len(set(VOLTS.values())), found["voltages"]
        self.assertEqual(voltages, sorted(set(VOLTS.values())))
        self.assertEqual([chip[2] for chip in found["chips"]],
                         [[0] * 11, [2, 2, 1] + [0] * 8, [steps + 1, steps] + [0] * 9, [None] * 11])
        for bits in range(11):
            for (status, voltage), chip in zip(self.cells(bits), found["chips"]):
                rank = chip[2][bits]
                self.assertEqual(rank, voltages.index(voltage) + 1 if status == "vmin" else
                                 {"below": 0, "no-fail": 0, "upper": steps + 1}.get(status))

    def test_fail_bits_of_every_voltage(self):
        ordered = sorted(VOLTS, key=VOLTS.get, reverse=True)
        first, second, *_, last = ordered
        # A shmoo hole stays failed, an unlisted fail counts through FCNTD, and a missing step gives no counts.
        self.load([{tno: [A] if tno == first else [B] if tno == second else [] for tno in VOLTS},
                   {tno: (5000, [A]) if tno == last else [] for tno in VOLTS},
                   {tno: [] for tno in VOLTS}, {tno: [] for tno in VOLTS if tno != second}])
        found = vm.fail_bits(self.db, {"ids": [self.source], "monitors": [SCAN0]}, PROFILES)["wafers"][0]
        steps = len(VOLTS)
        self.assertEqual(found["voltages"], sorted(VOLTS.values()))
        self.assertEqual([chip[2] for chip in found["chips"]],
                         [[2] * (steps - 1) + [1], [5000] + [0] * (steps - 1), [0] * steps, None])

    def test_bit_numbers_of_a_range(self):
        self.assertEqual(vm.bit_points(0), list(range(11)))
        self.assertEqual([vm.bit_points(n) for n in (1, 5, 20)], [[0, 1], list(range(6)), list(range(21))])
        self.assertEqual([vm.bit_points(n) for n in (25, 32)], [[0, 5, 10, 15, 20, 25], [0, 5, 10, 15, 20, 25, 30, 32]])
        for n in (100, 101, 1000000):
            points = vm.bit_points(n)
            self.assertEqual((len(points), points[0], points[-1]), (21, 0, n))
            self.assertEqual(points, sorted(set(points)))
        self.load([{tno: [A] for tno in VOLTS}])
        found = vm.bit_ranks(self.db, {"ids": [self.source], "monitors": [SCAN0], "bits": 3}, PROFILES)
        self.assertEqual((found["bits"], len(found["wafers"][0]["chips"][0][2])), ([0, 1, 2, 3], 4))

    def test_vmin_matches_a_direct_count(self):
        random, volts = Random(1), (.92, .90, .88, .86)
        steps = tuple(((v, v), ((index, index, v),)) for index, v in enumerate(volts))
        for _ in range(500):
            fails = [{random.randrange(12) for _ in range(random.randrange(4))} for _ in volts]
            masks = [sum(1 << i for i, found in enumerate(fails) if bit in found) for bit in set().union(*fails)]
            new, listed = vm.tally(steps, masks)
            for bits in range(6):
                totals = [len(set().union(*fails[:i + 1])) for i in range(len(volts))]
                # Column by column: exactly n fails give that voltage, more give the one before.
                over = next((i for i, total in enumerate(totals) if total > bits), None)
                if bits and bits in totals:
                    expected = ["vmin", volts[totals.index(bits)]]
                elif over is None:
                    expected = ["below", volts[-1]] if totals[-1] else ["no-fail", None]
                else:
                    expected = ["vmin", volts[over - 1]] if over else ["upper", None]
                self.assertEqual(vm.evaluate(steps, [len(found) for found in fails], new, listed, bits)[:2], expected)

    def test_confirmed_chips(self):
        # Confirmed by the user on 2026-12-24: distinct fail bits down the sweep and 0, 1, 2... bit Vmin.
        # Only the number of fails in a column counts, not how far away the fail before it is.
        volts = (1.20, .72, .68, .64, .60, .56)
        steps = tuple(((v, v), ((index, 240 + index, v),)) for index, v in enumerate(volts))
        for totals, expected in (
            ((1, 1, 2, 2, 2, 2), [None, 1.20, .68]),
            ((0, 1, 1, 1, 2, 2), [1.20, .72, .60]),
            ((1, 1, 4, 5, 5, 6), [None, 1.20, .72, .72, .68, .64, .56]),
            ((1, 1, 1, 1, 2, 6), [None, 1.20, .60, .60, .60, .60, .56]),
            ((0, 2, 2, 2, 6, 6), [1.20, 1.20, .72, .64, .64, .64, .60]),
            ((0, 0, 0, 0, 0, 1), [.60, .56]),
            ((0, 2, 4, 15, 43, 127), [1.20, 1.20, .72, .72, .68, .68, .68]),
            ((0, 0, 1, 3, 6, 10), [.72, .68, .68, .64, .64, .64, .60, .60, .60, .60, .56]),
            ((0, 0, 0, 3, 8, 10), [.68, .68, .68, .64, .64, .64, .64, .64, .60]),
        ):
            new = [total - before for total, before in zip(totals, (0, *totals))]
            self.assertEqual([vm.evaluate(steps, totals, new, totals, bits)[:2] for bits in range(len(expected))],
                             [["upper" if v is None else "vmin", v] for v in expected])
        steady = (1, 1, 2, 2, 2, 2), (1, 0, 1, 0, 0, 0), (1, 1, 2, 2, 2, 2)
        self.assertEqual(vm.evaluate(steps, *steady, 3)[:2], ["below", .56])
        self.assertEqual(vm.evaluate(steps, *steady, 1)[2], [1.20, 1.20])
        self.assertEqual(vm.evaluate(steps, *steady, 2)[2:], [[.68, .68], [[242, 2, .68]]])

    def test_unlisted_addresses_never_give_a_wrong_voltage(self):
        random, volts, found = Random(2), (.92, .90, .88, .86), 0
        steps = tuple(((v, v), ((index, index, v),)) for index, v in enumerate(volts))
        for _ in range(3000):
            fails = [{random.randrange(8) for _ in range(random.randrange(5))} for _ in volts]
            shown = [set(sorted(fail)[:random.choice((0, 1, 2, 8))]) for fail in fails]
            full, part = ([sum(1 << i for i, own in enumerate(kept) if bit in own) for bit in set().union(*kept)]
                          for kept in (fails, shown))
            counts = [len(fail) for fail in fails]
            for bits in range(6):
                truth = vm.evaluate(steps, counts, *vm.tally(steps, full), bits)[:2]
                partial = vm.evaluate(steps, counts, *vm.tally(steps, part), bits)[:2]
                if partial[0] != "uncertain":
                    self.assertEqual(partial, truth)
                    found += 1
        self.assertGreater(found, 9000)

    def test_limit_is_checked_at_every_step(self):
        self.load([{240: [], 241: [A], 242: [A, B, C]}])
        self.assertEqual([self.cells(bits)[0] for bits in range(5)],
                         [["vmin", .92], ["vmin", .90], ["vmin", .90], ["vmin", .88], ["below", .88]])
        chip = self.chip(2)
        self.assertEqual(chip["result"], ["vmin", .90, [.88, .88], [[242, 3, .88]]])
        self.assertEqual([step[1:] for step in chip["steps"]],
                         [[.92, [[240, 0, .92]]], [.90, [[241, 1, .90]]], [.88, [[242, 3, .88]]]])
        self.assertEqual(chip["bits"], [
            [0, "vmin", .92, None, []],
            [1, "vmin", .90, [*A], [False, True, True]],
            [2, "vmin", .90, [*C], [False, False, True]],
            [3, "vmin", .88, [*B], [False, False, True]],
            # Rows up to 10 bit are listed when there are fewer addresses.
            *([number, "below", .88, None, []] for number in range(4, 11)),
        ])
        self.assertEqual(chip["totals"], [(0, 0), (1, 1), (3, 3)])
        self.assertEqual(self.chip(12)["bits"][-1], [12, "below", .88, None, []])
        self.assertEqual((chip["address_total"], chip["incomplete"]), (3, []))

    def test_address_that_later_passes_still_counts(self):
        self.load([{240: [], 241: [A], 242: [B]}])
        self.assertEqual([self.cells(bits)[0] for bits in (1, 2)], [["vmin", .90], ["vmin", .88]])

    def test_no_fail_highest_fail_and_missing_step(self):
        self.load([{240: [], 241: [], 242: []}, {240: [A], 241: [A], 242: [A]}, {240: [], 242: [A]}])
        self.assertEqual(self.cells(0), [["no-fail", None], ["upper", None], ["missing", None]])
        self.assertEqual(self.cells(1), [["no-fail", None], ["vmin", .92], ["missing", None]])

    def test_monitors_are_separate_and_function_is_ignored(self):
        self.load([{500: [D], 240: [], 241: [], 242: [A, B], 280: [], 281: [A], 282: [A], 410: [], 411: [D]}])
        data = {"ids": [self.source], "monitors": [SCAN0, SCAN4, RETENTION], "bits": 0}
        maps = vm.report(self.db, data, PROFILES)["maps"]
        self.assertEqual([(m["monitor"], m["family"], m["cells"][0][3]) for m in maps],
                         [(SCAN0, "standard", .90), (SCAN4, "standard", 1.20), (RETENTION, "retention", .58)])
        self.assertEqual(maps[1]["voltages"], [.72, .81, 1.20])
        self.assertEqual(maps[0]["hist"], {SCAN0: [[.90, 1]]})
        self.assertEqual(self.cells(2), [["vmin", .88]])
        self.assertEqual(self.cells(2, SCAN4), [["below", .72]])

    def test_blocks_use_their_own_addresses(self):
        vector = [0] * 256
        vector[3], vector[4] = 2, 1
        self.load([{240: [], 241: [A], 242: [A, B, C]}],
                  ["TNO=242 DUT=1 X=10 Y=10 FBC BY BLK: " + " ".join(map(str, vector))])
        blocks = self.chip(0)["blocks"]
        self.assertEqual([blocks[blk][:2] for blk in (3, 4, 5)], [["vmin", .92], ["vmin", .90], ["no-fail", None]])
        chip = self.chip(2)
        self.assertEqual([chip["blocks"][blk][:2] for blk in (3, 4)], [["vmin", .88], ["below", .88]])
        self.assertEqual(chip["hist"], {SCAN0: [[.88, 1]]})

    def test_address_limit(self):
        listed = [(1, wl, bl, 0) for bl in range(2) for wl in range(500)]
        self.load([{240: [], 241: (1500, listed), 242: (2500, listed)}])
        self.assertEqual(self.cells(0), [["vmin", .92]])
        self.assertEqual(self.cells(1500), [["vmin", .90]])
        # Up to 1,500 unlisted bits at 0.88 V may differ from the 1,500 at 0.90 V.
        self.assertEqual([self.cells(1499), self.cells(2499)], [[["vmin", .92]], [["vmin", .90]]])
        self.assertEqual(self.cells(2500), [["uncertain", None]])
        chip = self.chip(1500)
        self.assertEqual(chip["incomplete"], [[241, 1000, 1500], [242, 1000, 2500]])
        self.assertEqual(chip["totals"], [(0, 0), (1500, 1500), (2500, 3000)])
        self.assertEqual([row[0] for row in chip["bits"][-3:]], [999, 1000, 1500])
        self.assertEqual(chip["bits"][-1][1:3], ["vmin", .90])
        self.assertEqual([chip["blocks"][blk][0] for blk in (0, 1)], ["uncertain", "uncertain"])
        self.assertEqual(self.chip(999)["blocks"][1][:2], ["vmin", .92])
        self.assertEqual(self.chip(1000)["blocks"][1][:2], ["uncertain", None])

    def test_block_needs_a_recorded_address(self):
        # FBC by BLK is the total of each BLK: 1,007 fail bits, 1,000 of them listed in BLK1.
        listed = [(1, wl, bl, 0) for bl in range(2) for wl in range(500)]
        none, unknown = ["no-fail", None], ["uncertain", None]

        def blocks(bits):
            cells = self.chip(bits)["blocks"]
            return [cells[blk][:2] for blk in (1, 2, 3, 4)]

        def load(blk1, blk2):
            vector = [0] * 256
            vector[1], vector[2] = blk1, blk2
            self.load([{240: [], 241: [A], 242: (1007, listed)}],
                      ["TNO=242 DUT=1 X=10 Y=10 FBC BY BLK: " + " ".join(map(str, vector))])

        load(1005, 2)
        self.assertEqual(blocks(1), [["vmin", .90], unknown, ["vmin", .90], none])
        self.assertEqual(blocks(0), [["vmin", .90], unknown, ["vmin", .92], none])
        self.assertEqual(blocks(1003), [unknown, ["below", .88], ["below", .88], none])
        self.assertEqual(blocks(2)[1], unknown)
        # FCNTD proves BLK2 has only 2 fail bits, although none is listed.
        self.assertEqual(blocks(3)[1], ["below", .88])
        self.assertEqual(blocks(1006), [["below", .88], ["below", .88], ["below", .88], none])

    def test_block_detail_lists_its_addresses(self):
        listed = [(1, wl, bl, 0) for bl in range(2) for wl in range(498)] + [(2, 5, 6, 7), (2, 8, 9, 1)]
        vector = [0] * 256
        vector[1], vector[2], vector[4] = 996, 5, 3
        self.load([{240: [], 241: [(2, 8, 9, 1)], 242: (1004, listed)}],
                  ["TNO=242 DUT=1 X=10 Y=10 FBC BY BLK: " + " ".join(map(str, vector))])

        def detail(blk, bits):
            data = {"ids": [self.source], "monitor": SCAN0, "bits": bits, "x": 10, "y": 10, "blk": blk}
            return vm.chip(self.db, data, PROFILES)["block"]

        block = detail(2, 3)
        self.assertEqual(block["address_total"], 2)
        self.assertEqual([step[2] for step in block["steps"]],
                         [[[240, 0, .92, 0]], [[241, 1, .90, 1]], [[242, 5, .88, 2]]])
        self.assertEqual(block["bits"], [
            [0, "vmin", .92, None, []],
            [1, "vmin", .90, [2, 8, 9, 1], [False, True, True]],
            [2, "uncertain", None, [2, 5, 6, 7], [False, False, True]],
            [3, "uncertain", None, None, []],
            [4, "uncertain", None, None, []],
            [5, "uncertain", None, None, []],
            *([number, "below", .88, None, []] for number in range(6, 11)),
        ])
        self.assertEqual(detail(4, 1)["bits"][1][:3], [1, "uncertain", None])
        self.assertEqual(detail(3, 1)["result"][0], "no-fail")
        self.assertIsNone(detail(None, 1))

    def test_inconsistent_block_counts_do_not_locate_unlisted_bits(self):
        listed = [(1, wl, bl, 0) for bl in range(2) for wl in range(500)]
        self.load([{240: [], 241: [A], 242: (1007, listed)}],
                  ["TNO=242 DUT=1 X=10 Y=10 FBC BY BLK: 0 5 2 " + "0 " * 253])
        blocks = self.chip(1)["blocks"]
        self.assertEqual([blocks[blk][0] for blk in (1, 2, 3, 4)], ["vmin", "uncertain", "vmin", "uncertain"])

    def test_unlisted_bits_can_exceed_the_limit(self):
        # The first bit fails at 0.90 V. Distinct bits may total 2 at 0.88 V, but the ASC lists no address.
        self.load([{240: [], 241: (1, []), 242: (1, [])}])
        self.assertEqual([self.cells(bits)[0] for bits in range(4)],
                         [["vmin", .92], ["vmin", .90], ["uncertain", None], ["below", .88]])

    def test_address_cache_is_limited_by_size(self):
        self.load([{240: [], 241: [A], 242: [A, B]}])
        first = self.source
        expected = self.chip(1)["result"]
        with patch.object(vm, "CACHE", vm.OrderedDict()), patch.object(vm, "CACHE_BYTES", 1), \
                patch.object(vm, "tally_store", side_effect=sqlite3.OperationalError), \
                patch.object(vm, "read_fail_addresses", wraps=vm.read_fail_addresses) as read:
            self.assertEqual([self.chip(1)["result"], self.chip(1)["result"]], [expected, expected])
            self.assertEqual(read.call_count, 1)
            path = self.root / "sample.asc"
            path.write_text(path.read_text().replace("WNO=01", "WNO=02"), encoding="ascii")
            self.source = self.db.import_file(path, lambda _: None)["id"]
            self.assertEqual(self.chip(1)["result"], expected)
            self.assertEqual([key[1] for key in vm.CACHE], [self.source])
            self.source = first
            self.assertEqual(self.chip(1)["result"], expected)
            self.assertEqual(read.call_count, 3)

    def test_counts_are_kept_between_starts(self):
        self.load([{240: [], 241: [A], 242: [A, B]}, {240: [C], 241: [], 242: []}, {}])
        self.assertEqual(vm.prepare(self.db, {"monitor": SCAN0}, PROFILES), {"ids": [self.source]})
        self.assertEqual(vm.prepare(self.db, {"monitor": "Other Monitor"}, PROFILES), {"ids": []})
        vm.prepare(self.db, {"monitor": SCAN0, "ids": [self.source]}, PROFILES)
        self.assertEqual(vm.prepare(self.db, {"monitor": SCAN4}, PROFILES), {"ids": []})
        store = (self.db.folder / vm.TALLY_FILE)
        with patch.object(vm, "fail_addresses", side_effect=AssertionError("read again")):
            expected = [self.cells(bits) for bits in (0, 1, 2)]
        self.assertEqual(expected[0], [["vmin", .92], ["upper", None], ["missing", None]])
        # Another Flow sweep is another calculation, and a damaged or missing file only costs time.
        flow = [{**row, "vddc": row["vddc"] and row["vddc"] - .01} for row in FLOW]
        self.assertEqual(vm.prepare(self.db, {"monitor": SCAN0}, {"EA": {"rows": flow}}), {"ids": [self.source]})
        for content in (b"damaged", None):
            store.unlink()
            if content:
                store.write_bytes(content)
            self.assertEqual([self.cells(bits) for bits in (0, 1, 2)], expected)

    def test_first_ten_addresses_come_from_the_store(self):
        many = [(blk, 1, 2, 3) for blk in range(25)] + [(7, wl, 0, 0) for wl in range(12)]
        self.load([{240: [], 241: many[:3], 242: many}, {240: [], 241: [], 242: []}])
        query = {"ids": [self.source], "monitor": SCAN0, "bits": 1, "x": 10, "y": 10, "blk": 7}

        def restart():
            vm.CACHE.clear()
            return [vm.chip(self.db, {**query, **more}, PROFILES) for more in ({}, {"all": True}, {"x": 11})]

        expected = restart()
        first, everything, clean = expected
        self.assertEqual([len(first["bits"]), len(first["block"]["bits"])], [11, 11])
        self.assertEqual([len(everything["bits"]), len(everything["block"]["bits"])], [38, 14])
        self.assertEqual(everything["bits"][:11], first["bits"])
        self.assertEqual([first[key] == everything[key] for key in ("blocks", "hist", "result", "address_total")], [True] * 4)
        self.assertEqual((first["address_total"], clean["address_total"], clean["result"][0]), (37, 0, "no-fail"))
        self.assertEqual(len(vm.chip(self.db, {**query, "bits": 20}, PROFILES)["bits"]), 21)
        # After a restart no ASC is read again.
        with patch.object(vm, "read_fail_addresses", side_effect=AssertionError("read again")):
            self.assertEqual(restart(), expected)
        # A store of an earlier version has no addresses, and a damaged one is read once more.
        for damage in ("DROP TABLE addresses", "UPDATE addresses SET data=x'00' WHERE monitor>=0"):
            with closing(sqlite3.connect((self.db.folder / vm.TALLY_FILE))) as store, store:
                store.execute(damage)
            with patch.object(vm, "read_fail_addresses", wraps=vm.read_fail_addresses) as read:
                self.assertEqual(restart(), expected)
                self.assertEqual(restart(), expected)
                self.assertEqual(read.call_count, 1)

    def test_selection_errors(self):
        self.load([{240: [], 241: [], 242: []}])
        self.assertEqual(vm.catalog(self.db, PROFILES)["monitors"]["EA"], [SCAN0, SCAN4, RETENTION])
        with self.assertRaisesRegex(ValueError, "Monitor"):
            vm.report(self.db, {"ids": [self.source], "monitors": [], "bits": 0}, PROFILES)
        with self.assertRaisesRegex(ValueError, "outside"):
            self.chip(0, x=99)
