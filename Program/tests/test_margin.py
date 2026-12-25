"""WAT Analysis: the cell against slow independent calculations, the WAT import, and the relation with known answers."""
from pathlib import Path
from random import Random
from tempfile import TemporaryDirectory
from unittest import TestCase, main
from unittest.mock import patch

import app
import known_margin
import margin_workspace as margin
import sram_margin
import wat_data
from lot_database import LotDatabase
from sram_margin import Cell, Model, Mos, margins, root

TT = Mos(.385, 44, 2e-5), Mos(.365, 82, 1e-4), Mos(.355, 124, 1.5e-4)
CELLS = {"typical": (TT, Model()), "low supply": (TT, Model(vdd=.6)), "strong PU": ((Mos(.3, 70, 2e-4), *TT[1:]), Model()),
         "weak PD": ((*TT[:2], Mos(.4, 90, 5e-5)), Model())}


class CellTests(TestCase):
    def test_read_snm_is_the_noise_at_which_the_cell_flips(self):
        # Two noise sources against the stored value, as SNM is defined. The largest square must give the same voltage.
        for name, (devices, model) in CELLS.items():
            cell, snm = Cell(*devices, model), margins(*devices, model)["rsnm"] / 1000

            def keeps(noise):
                high, low = model.vdd, 0.0
                for _ in range(300):
                    low = cell.output(min(max(high - noise, 0), model.vdd), True)
                    high = cell.output(min(max(low + noise, 0), model.vdd), True)
                return high > low + 2 * noise
            with self.subTest(name):
                self.assertTrue(keeps(snm - .004))
                self.assertFalse(keeps(snm + .004))

    def test_write_trip_is_the_bit_line_at_which_the_cell_flips(self):
        for name, (devices, model) in CELLS.items():
            cell, trip = Cell(*devices, model), margins(*devices, model)["trip"] / 1000

            def keeps(line):
                node, other = model.vdd, cell.output(model.vdd, True)
                for _ in range(300):
                    node = root(lambda v: cell.pu.current(model.vdd - other, model.vdd - v) - cell.pd.current(other, v)
                                - (cell.pg.current(model.vdd - line, v - line) if v >= line else -cell.pg.current(model.vdd - v, line - v)), min(line, 0.0), model.vdd)
                    other = cell.output(max(node, 0.0), True)
                return node > other
            with self.subTest(name):
                self.assertTrue(keeps(trip + .004))
                self.assertFalse(keeps(trip - .004))

    def test_a_cell_that_flips_while_read_has_no_margin(self):
        self.assertEqual(margins(TT[0], Mos(.25, 200, None), Mos(.5, 30, None), Model())["rsnm"], 0)

    def test_margins_move_as_the_devices_demand(self):
        base = margins(*TT, Model())
        pull_up = margins(TT[0]._replace(idsat=55), *TT[1:], Model())
        access = margins(TT[0], TT[1]._replace(idsat=95), TT[2], Model())
        self.assertLess(pull_up["trip"], base["trip"])
        self.assertGreater(access["trip"], base["trip"])
        self.assertLess(access["rsnm"], base["rsnm"])
        self.assertGreater(margins(*TT, Model(vdd=1.0))["rsnm"], base["rsnm"])

    def test_the_devices_give_back_their_wat(self):
        cell = Cell(*TT, Model())
        for device, mos in zip((cell.pu, cell.pg, cell.pd), TT):
            self.assertAlmostEqual(device.current(.9, .9), mos.idsat, places=6)
            self.assertAlmostEqual(device.current(0, .9) / mos.ioff, 1, places=3)


class WatTests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def read(self, text):
        path = self.root / "wat.csv"
        path.write_text(text, encoding="utf-8")
        return wat_data.parse(path)

    def test_units_and_signs(self):
        rows, _ = self.read("Lot,Wafer,Site,PU Vtsat (mV),PG Vtsat (mV),PD Vtsat (mV),PU Idsat (A),PG Idsat (A),PD Idsat (A),PU Ioff (pA),PG Ioff (pA),PD Ioff (pA)\n"
                            "FAX000,1,1,-385,365,355,-44e-6,82e-6,124e-6,20,100,150\n")
        self.assertAlmostEqual(rows[0]["pu"][0], .385)
        self.assertAlmostEqual(rows[0]["pd"][1], 124)
        self.assertAlmostEqual(rows[0]["pg"][2], 1e-4)

    def test_ion_is_idsat(self):
        for names in ("PU Ion (uA),PG Ion (uA),PD Ion (uA)", "PU_ION,PG_ION,PD_ION", "Ion_PU (uA),Ion_PG (uA),Ion_PD (uA)"):
            with self.subTest(names):
                rows, notes = self.read(f"Lot,Wafer,Site,PU Vt,PG Vt,PD Vt,{names}\nFAX000,1,1,-.385,.365,.355,-44,82,124\n")
                self.assertEqual([rows[0][device][1] for device in ("pu", "pg", "pd")], [44, 82, 124])
                self.assertTrue(any("Ion is used as Idsat" in note for note in notes))
        rows, notes = self.read("Lot,Wafer,Site,PU Vt,PG Vt,PD Vt,PU Ion,PG Ion,PD Ion,PU Idsat,PG Idsat,PD Idsat\nFAX000,1,1,.385,.365,.355,1,2,3,44,82,124\n")
        self.assertEqual(rows[0]["pu"][1], 44)
        self.assertEqual(notes, [])

    def test_long_table(self):
        rows, _ = self.read("Lot,Wafer,Site,Device,Vt,Idsat\nFAX000,1,1,PU,.385,44\nFAX000,1,1,PG,.365,82\nFAX000,1,1,PD,.355,124\n")
        self.assertEqual((len(rows), rows[0]["pd"][:2]), (1, [.355, 124]))

    def test_nothing_is_guessed(self):
        head = "Lot,Wafer,Site,PU Vt,PG Vt,PD Vt,PU Idsat,PG Idsat,PD Idsat"
        with self.assertRaisesRegex(ValueError, "not possible"):
            self.read(head + "\nFAX000,1,1,385,365,355,44,82,124\n")  # mV without a unit.
        with self.assertRaisesRegex(ValueError, "left or right"):
            self.read("Lot,Wafer,Site,PUL Vt\nFAX000,1,1,.385\n")
        rows, notes = self.read(head + ",PU Ioff\nFAX000,1,1,.385,.365,.355,44,82,124,20\n")
        self.assertIsNone(rows[0]["pu"][2])
        self.assertIn("no unit", notes[0])

    def test_a_wafer_that_is_imported_again_is_replaced(self):
        head = "Lot,Wafer,Site,PU Vt,PG Vt,PD Vt,PU Idsat,PG Idsat,PD Idsat\n"
        path = self.root / "wat.csv"
        path.write_text(head + "".join(f"FAX000,{wafer},{site},.385,.365,.355,44,82,124\n" for wafer in (1, 2) for site in (1, 2)))
        wat_data.store(self.root, [path])
        path.write_text(head + "FAX000,2,1,.385,.365,.355,45,82,124\n")
        wat_data.store(self.root, [path])
        rows = wat_data.load(self.root)["FAX000"]
        self.assertEqual(sorted((row["wafer"], row["site"], row["pu"][1]) for row in rows), [(1, "1", 44), (1, "2", 44), (2, "1", 45)])


class RelationTests(TestCase):
    def test_shape_of_a_known_distribution(self):
        draw, steps = Random(1), [round(.6 + .02 * i, 2) for i in range(16)]
        for middle in (.75, .62):  # Half of the second one lies near the end of the sweep.
            found = [next((i for i, volt in enumerate(steps) if volt >= value), len(steps)) for value in (draw.gauss(middle, .03) for _ in range(4000))]
            mu, sigma = margin.shape(found, steps)
            self.assertAlmostEqual(mu, middle, delta=.002)
            self.assertAlmostEqual(sigma, .03, delta=.002)
        self.assertEqual(margin.shape([3] * 50, steps), (None, None))

    def test_capability(self):
        values = {"rsnm": {("L", wafer, site): value for wafer, own in ((1, (9, 11)), (2, (19, 21))) for site, value in enumerate(own)}}
        row = margin.summary(values, {"rsnm": [0, None, 30]})[0]
        self.assertEqual((row["mean"], row["out"]), (15, 0))
        self.assertAlmostEqual(row["inside"], 2 ** .5)
        self.assertAlmostEqual(row["cpk"], 15 / 3 / 2 ** .5)
        self.assertAlmostEqual(row["ppk"], 15 / 3 / (104 / 3) ** .5)

    def test_the_cause_is_found_and_the_place_is_not_taken_for_one(self):
        local = {}
        for world in ("cause", "place"):
            result = known_margin.check(world, 6, 2)
            local[world] = {row["metric"]: row["local"]["result"] for row in result["relations"]}
            self.assertEqual(result["counts"]["off"], 0)
            self.assertEqual(len(result["spread"]), 6)
        self.assertEqual(local["cause"]["rsnm"], "lower")
        self.assertEqual(set(local["place"].values()), {"unclear"})

    def test_mapping_and_sites_reach_the_same_chips_through_the_page(self):
        with TemporaryDirectory() as folder:
            db = LotDatabase(Path(folder) / "Database")
            wat, paths = known_margin.make(folder, "cause", 2, 1)
            ids = [db.import_file(path, lambda *_: None, profiles=known_margin.FLOW)["id"] for path in paths]
            with patch.object(app, "LOT_DB", db), patch.object(app, "flow_profiles", lambda _: known_margin.FLOW):
                ask = app.DesktopAPI().request
                self.assertEqual(ask("wat-import", {"paths": [str(wat)]})["sites"], 18)
                query = {"ids": ids, "target": known_margin.MONITOR, "bits": 0, "reach": 1}
                mapped = ask("wat-report", {**query, "mode": "mapping"})
                # Without a saved map the X and Y of the file count.
                self.assertEqual(ask("wat-report", {**query, "mode": "site"})["points"], mapped["points"])
                ask("wat-sites-save", {"sites": {site: [list(chip)] for site, chip in known_margin.SITES.items()}})
                self.assertEqual(ask("wat-report", {**query, "mode": "site"})["points"], mapped["points"])
                # A wafer with its own map leaves the others alone.
                ask("wat-sites-save", {"sites": {"1": [[10, 10]]}, "lot": "FAX000", "wafer": 2})
                first, second = ask("wat-margins", {**query, "mode": "site"})["wafers"]
                self.assertEqual([len(own["sites"]) - sum(not site["chips"] for site in own["sites"]) for own in (first, second)], [9, 1])
                shown = ask("wat-site-map", {"lots": ["FAX000"], "lot": "FAX000", "wafer": 2})
                self.assertEqual((shown["origin"], shown["own"], shown["wafers"]), ("wafer", True, ["FAX000|2"]))
                ask("wat-sites-save", {"sites": None, "lot": "FAX000", "wafer": 2})
                shown = ask("wat-site-map", {"lots": ["FAX000"], "lot": "FAX000", "wafer": 2})
                self.assertEqual((shown["origin"], shown["own"], shown["wafers"]), ("default", False, []))
                self.assertIn("bridge_error", ask("wat-specs-save", {"specs": {"rsnm": [220, None, 200]}}))
                self.assertEqual(ask("wat-specs-save", {"specs": {"rsnm": [200, 210, 220]}})["specs"], {"rsnm": [200, 210, 220]})
                self.assertGreater(ask("wat-cell", {"source": ids[0], "site": "1", "mode": "site"})["read"]["side"], .1)

    def test_the_map_of_a_wafer_comes_before_that_of_its_lot_and_the_default(self):
        chips = {(x, y) for x in range(1, 13) for y in range(1, 13) if (x - 6.5) ** 2 + (y - 6.5) ** 2 < 40}
        rows = [{"site": str(site), "x": None, "y": None} for site in range(1, 10)]
        with TemporaryDirectory() as folder:
            def origin(own=rows, wafer=3):
                return margin.places_of(wat_data.site_maps(folder), chips, own, "FAX000", wafer)[1]
            self.assertEqual(origin(), "built-in")
            self.assertEqual(origin(rows[:7]), "none")  # No usual layout has seven sites, so none is made up.
            self.assertEqual(origin([{"site": "1", "x": 5, "y": 5}]), "file")
            wat_data.save_site_map(folder, {"1": [[5, 5]]})
            self.assertEqual(origin(), "default")
            wat_data.save_site_map(folder, {"1": [[6, 6]]}, "FAX000.01")
            wat_data.save_site_map(folder, {}, "FAX000", 3)
            self.assertEqual((origin(), origin(wafer=4)), ("wafer", "lot"))
            wat_data.save_site_map(folder, None)
            self.assertEqual((origin(), origin(wafer=4)), ("wafer", "lot"))
            wat_data.save_site_map(folder, None, "FAX000")
            self.assertEqual(origin(wafer=4), "built-in")

    def test_a_built_in_layout_is_even_and_uses_every_die_once(self):
        chips = {(x, y) for x in range(-5, 7) for y in range(1, 21) if ((x - .5) / 6) ** 2 + ((y - 10.5) / 10) ** 2 <= 1}
        for count in margin.LAYOUTS:
            found = margin.layout(chips, count)
            self.assertEqual(list(found), [str(site + 1) for site in range(count)])
            own = [tuple(chip) for spots in found.values() for chip in spots]
            self.assertEqual(len(set(own) & chips), count)
            self.assertTrue(own[1][1] < own[0][1] < own[3][1] and own[4][0] < own[0][0] < own[2][0])

    def test_the_example_can_be_imported(self):
        with TemporaryDirectory() as folder:
            path = app.DesktopAPI().request("wat-demo", {})["paths"]
            self.assertEqual(wat_data.store(folder, path), {"lots": ["FAX000"], "wafers": 2, "sites": 10, "notes": []})


if __name__ == "__main__":
    main()
