from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

import wafer_zones as wz
from lot_database import LotDatabase

ROUND = {(x, y) for x in range(27) for y in range(21) if ((x - 13) / 13.5) ** 2 + ((y - 10) / 10.5) ** 2 <= 1}


class WaferZoneTests(TestCase):
    def test_rings_follow_the_chip_count(self):
        zones = wz.assign(ROUND, wz.settings({"mode": "ring"}))
        self.assertEqual(set(zones), ROUND)
        counts = Counter(zones.values())
        self.assertTrue(all(abs(counts[i] - len(ROUND) / 3) < 8 for i in range(3)), counts)
        self.assertEqual((zones[13, 10], zones[0, 10], zones[13, 0]), (0, 2, 2))
        # The layout is symmetric, whatever the direction.
        self.assertTrue(all(zones[x, y] == zones[26 - x, y] == zones[x, 20 - y] for x, y in ROUND))
        small = Counter(wz.assign(ROUND, wz.settings({"mode": "ring", "center": 10, "edge": 20})).values())
        self.assertLess(abs(small[0] - len(ROUND) * .1), 8)
        self.assertLess(abs(small[2] - len(ROUND) * .2), 8)

    def test_quadrants_balance_dies_on_the_dividing_lines(self):
        zones = wz.assign(ROUND, wz.settings({"mode": "quadrant"}))
        counts = Counter(zones.values())
        self.assertLessEqual(max(counts.values()) - min(counts.values()), 5)
        self.assertEqual([zones[20, 4], zones[6, 4], zones[6, 16], zones[20, 16]], [0, 1, 2, 3])
        self.assertEqual(wz.names(wz.settings({"mode": "quadrant"}))[0], "Q1 upper right")
        self.assertEqual([zones[13, 0], zones[0, 10], zones[13, 20], zones[26, 10], zones[13, 10]], [1, 2, 3, 0, 0])

    def test_quadrants_turn_clockwise_and_change_in_number(self):
        def turned(**data):
            config = wz.settings({"mode": "quadrant", **data})
            return wz.names(config), wz.assign(ROUND, config)

        base = turned()[1]
        # A quarter turn moves Q1 from the upper right to the lower right.
        names, quarter = turned(angle=90)
        self.assertEqual(names, ("Q1", "Q2", "Q3", "Q4"))
        self.assertEqual({chip: (zone + 1) % 4 for chip, zone in base.items()}, {c: (z + 1) % 4 for c, z in turned(angle=360)[1].items()})
        self.assertEqual({chip: zone for chip, zone in quarter.items() if chip != (13, 10)},
                         {chip: (zone + 1) % 4 for chip, zone in base.items() if chip != (13, 10)})
        self.assertEqual(turned(angle=-270)[1], quarter)
        names, halves = turned(parts=2)
        self.assertEqual((names, halves[20, 10], halves[6, 10]), (("Q1 right", "Q2 left"), 0, 1))
        flipped = turned(parts=2, angle=180)[1]
        self.assertEqual((flipped[20, 10], flipped[6, 10]), (1, 0))
        names, thirds = turned(parts=3)
        self.assertEqual((names, thirds[20, 6], thirds[6, 6], thirds[13, 18]), (("Q1", "Q2", "Q3"), 0, 1, 2))
        # The angle follows the round wafer, so 45 degrees cuts through its diagonal corners.
        diagonal = turned(angle=45)[1]
        self.assertEqual([diagonal[p] for p in ((25, 10), (13, 1), (1, 10), (13, 19))], [0, 1, 2, 3])
        for parts in (2, 3, 4):
            for angle in range(0, 360, 5):
                counts = Counter(turned(parts=parts, angle=angle)[1].values())
                self.assertEqual(len(counts), parts)
                self.assertLess(max(counts.values()) - min(counts.values()), 24, (parts, angle))
        for bad in ({"parts": 5}, {"parts": 2.5}, {"angle": "x"}):
            with self.assertRaises(ValueError):
                turned(**bad)

    def test_custom_areas_and_invalid_settings(self):
        config = wz.settings({"mode": "custom", "areas": [[[1, 1]], [], [[2, 1], [9, 9]]]})
        self.assertEqual(wz.names(config), ("A", "B", "C (rest)"))
        self.assertEqual(wz.assign({(1, 1), (2, 1), (3, 1)}, config), {(1, 1): 0, (2, 1): 1, (3, 1): 2})
        self.assertIsNone(wz.settings({"mode": "custom", "areas": []}))
        self.assertIsNone(wz.settings(None))
        for bad in ({"center": 60, "edge": 40}, {"center": 0}, {"edge": "x"}, {"cx": "nan"}):
            with self.assertRaises(ValueError):
                wz.settings({"mode": "ring", **bad})
        with self.assertRaises(ValueError):
            wz.settings({"mode": "custom", "areas": [[[i, 1]] for i in range(7)]})
        for few in (set(), {(1, 1)}, {(1, 1), (2, 1)}, {(1, 1), (2, 1), (3, 1)}):
            self.assertEqual(set(wz.assign(few, wz.settings({"mode": "ring"}))), few)

    def test_distribution_and_lookup_by_zone(self):
        with TemporaryDirectory() as location:
            db = LotDatabase(Path(location) / "Database")
            for wafer in (1, 2):
                path = Path(location) / f"{wafer}.asc"
                # Wafer 2 lacks the last die of this TNO, but keeps the layout of its Lot.
                rows = [f"TNO=500 X={x} Y={y} CURRENT={5 if x < 3 else 9} UA" for x in range(1, 5) for y in range(1, 5)]
                path.write_text(f"LOT=FAX0010T0 WNO={wafer} STEP=8540\nProgram=X_VER_EA\n" + "\n".join(rows[:len(rows) - wafer + 1]) + "\n")
                db.import_file(str(path), lambda _: None)
            ids = [row["id"] for row in db.catalog(key="FAX001")["sources"]]
            zones = {"mode": "custom", "areas": [[[x, y] for x in (1, 2) for y in range(1, 5)]]}
            query = {"sources": ids, "tno": 500, "kind": "CURRENT"}
            plain, split = db.analyze(query), db.analyze({**query, "zones": zones})
            self.assertNotIn("zones", plain)
            self.assertEqual([(g["wafer"], g["zone"], g["n"], g["median"]) for g in split["groups"]],
                             [(1, 0, 8, 5), (1, 1, 8, 9), (2, 0, 8, 5), (2, 1, 7, 9)])
            self.assertEqual([(b["zone"], b["n"], b["median"]) for b in split["batches"]], [(0, 16, 5), (1, 15, 9)])
            self.assertEqual(split["stats"], plain["stats"])
            self.assertEqual(db.analyze(query)["groups"], plain["groups"])
            found = db.locate({**query, "value": 5, "zones": zones, "zone": 0})
            self.assertEqual(found["total"], 16)
            self.assertEqual(db.locate({**query, "value": 5, "zones": zones, "zone": 1})["total"], 0)
            layout = db.zones({"lots": ["FAX001"], "zones": {"mode": "quadrant"}})
            self.assertEqual(Counter(row[2] for row in layout["lots"]["FAX001"]), {0: 4, 1: 4, 2: 4, 3: 4})
            wafer = db.simulated_wafer({"lots": [], "zones": None})
            self.assertEqual((wafer["lots"], len(wafer["dies"]), wafer["dies"][0]), (["FAX001"], 16, [1, 1, None]))
            self.assertEqual(db.simulated_wafer({"lots": ["FAX0010T0"], "zones": zones})["names"], ["A", "B (rest)"])

    def test_saved_sets_keep_areas_and_names(self):
        with TemporaryDirectory() as location:
            folder = Path(location) / "Database"
            self.assertEqual(wz.load_sets(folder), [])
            data = {"mode": "custom", "areas": [[[2, 1], [1, 1]], [], [[3, 1]]], "names": [" 刮傷  區 ", "unused", ""], "rest": "Others"}
            self.assertEqual(wz.names(wz.settings(data)), ("A: 刮傷 區", "B", "C: Others"))
            saved, = wz.save_set(folder, " Notch check ", data)
            self.assertEqual(saved, {"name": "Notch check", "mode": "custom", "areas": [[[1, 1], [2, 1]], [[3, 1]]],
                                     "names": ["刮傷 區", ""], "rest": "Others"})
            # A saved set gives the same zones when it is used again.
            self.assertEqual(wz.settings(saved), wz.settings(data))
            wz.save_set(folder, "Rings", {"mode": "ring", "center": 20, "edge": "", "cx": ""})
            sets = wz.save_set(folder, "notch CHECK", {**data, "rest": ""})
            self.assertEqual([(entry["name"], entry["mode"]) for entry in sets], [("notch CHECK", "custom"), ("Rings", "ring")])
            self.assertEqual((sets[1]["center"], sets[1]["edge"]), (20, None))
            self.assertEqual([entry["name"] for entry in wz.delete_set(folder, "Rings")], ["notch CHECK"])
            halves = wz.save_set(folder, "Halves", {"mode": "quadrant", "parts": 2, "angle": 45})[0]
            self.assertEqual(halves, {"name": "Halves", "mode": "quadrant", "parts": 2, "angle": 45.0})
            wz.delete_set(folder, "Halves")
            self.assertEqual([path.relative_to(folder).as_posix() for path in folder.rglob("*.*")], ["Settings/wafer_zones.json"])
            for name, bad in (("", data), ("x", {"mode": "custom", "areas": []}), ("x", {"mode": "ring", "center": 90, "edge": 20})):
                with self.assertRaises(ValueError):
                    wz.save_set(folder, name, bad)
            # A damaged file is reported and never overwritten.
            (folder / "Settings/wafer_zones.json").write_text("{", encoding="utf-8")
            with self.assertRaises(ValueError):
                wz.save_set(folder, "x", data)
            self.assertEqual((folder / "Settings/wafer_zones.json").read_text(encoding="utf-8"), "{")
