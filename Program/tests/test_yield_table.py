from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import app
import yield_table as yt
from measurement import GeneralTNO


def sample(lot, count, skip=False):
    lines = [f"LOTID={lot} WNO=01 STEP=WTT1", "PROGRAM=X_VER_EA"]
    coords = [(x,y) for y in range(-6,7) for x in range(-6,7) if x*x+y*y <= 45][:count]
    for i, (x,y) in enumerate(coords):
        lines.append(f"TNO=0 DUT=1 X={x} Y={y}")
        if skip and not i:
            continue
        flags = [(3,34),(4,56),(1,),(2,),(9,),(1,),(2,),(1,),(1,),(1,)][i%10]
        bits = "".join("1" if n in flags else "0" for n in range(1,61))
        lines.append(f"TNO=1000 DUT=1 X={x} Y={y} CATLST: {bits}")
        if flags[0] in (3, 4):
            fail_tno = 708 if flags[0] == 3 else 505
            lines.append(f"TNO={fail_tno} X={x} Y={y} FCNTD: 2")
    return "\n".join(lines)+"\n"


class YieldTests(unittest.TestCase):
    def test_bl0_uses_first_failed_item_regardless_of_reject(self):
        flow = GeneralTNO.from_table([
            ["Type", "Test Number", "Fail Cat", "Test Name", "VDD/VDDC/VDDIT", "Reject"],
            ["SWT Judge", 220, 14, "SWT", "1.20/1.20/1.20", "No"],
            ["SWT Judge", 221, 14, "SWT", "1.035/1.035/1.035", "No"],
            ["SWT Judge", 222, 14, "SWT", "0.90/0.90/0.90", "No"],
            ["SWT Judge", 223, 14, "SWT", "0.81/0.81/0.81", "No"],
            ["SWT Judge", 225, 14, "SWT", "0.765/0.765/0.90", "Yes"],
            ["Function", 500, 9, "Scan0", "1.035/1.035/1.035", None],
            ["Function", 712, 34, "March Pass Cat", None, "Yes"],
            ["Function", 520, 8, "Scan1", "0.99/0.99/0.99", "No"],
            ["Function", 709, 18, "March", "0.90/0.90/0.90", "Yes"],
            ["Function", 540, 7, "Scan0", "0.90/0.90/0.90", "Yes"],
        ]).json()
        readings = (
            [(222, 2), (225, 0), (500, 1), (712, 1), (520, 2), (540, 4), (709, 3)],
            [(220, 1), (225, 2), (709, 3)],
            [(223, 1), (225, 0), (540, 0)],
            [(500, 1), (520, 3)],
            [(712, 1), (709, 3), (540, 4)],
            [(225, 0), (540, 0)],
        )
        lines = ["LOTID=FAX000 WNO=01 STEP=WTT1", "PROGRAM=X_VER_EA"]
        for x, die in enumerate(readings):
            lines.extend([f"TNO=0 X={x} Y=0", f"TNO=1000 X={x} Y=0 CATLST: 0010"])
            lines.extend(f"TNO={tno} X={x} Y=0 FCNTD: {count}" for tno, count in die)
        with TemporaryDirectory() as tmp:
            db = app.LotDatabase(Path(tmp)/"db")
            path = Path(tmp)/"01.asc"
            path.write_text("\n".join(lines) + "\n")
            source = db.import_file(path, lambda _: None)["id"]
            result = yt.report(db, {"ids": [source]}, {"EA": flow})

        self.assertEqual(result["runs"][0]["dies"], [
            (0, 0, 3, 14), (1, 0, 3, 14), (2, 0, 3, 14),
            (3, 0, 3, 9), (4, 0, 3, 18), (5, 0, 3, 0),
        ])
        self.assertEqual(result["runs"][0]["differing"], [
            (0, 0, 222, 2), (1, 0, 220, 1), (2, 0, 223, 1), (3, 0, 500, 1), (4, 0, 709, 3),
        ])
        self.assertEqual(result["fail_items"][222], {"name": "SWT", "voltage": 0.90})
        self.assertEqual(result["first_fail"]["total"], 5)

    def test_similar_fails_compare_the_area_with_the_rest(self):
        coords = [(x, y) for y in range(10) for x in range(10)]
        area = [(x, y) for x, y in coords if x < 3 and y < 3]

        def wafer(number, cat_of, points=coords):
            lines = [f"LOTID=FAX000 WNO={number:02} STEP=WTT1", "PROGRAM=X_VER_EA"]
            for x, y in points:
                cat = cat_of(x, y)
                lines += [f"TNO=0 X={x} Y={y}", f"TNO=1000 X={x} Y={y} CATLST: " + "".join("1" if n == cat else "0" for n in range(1, 61))]
                if cat == 3:
                    lines.append(f"TNO=500 X={x} Y={y} FCNTD: 2")
            return "\n".join(lines) + "\n"

        corner = lambda cat: lambda x, y: cat if x < 3 and y < 3 else 1
        wafers = [wafer(1, corner(9)), wafer(2, lambda x, y: 9), wafer(3, corner(18)), wafer(4, lambda x, y: 1),
                  wafer(5, lambda x, y: 9 if (x, y) in area[:6] else 1), wafer(6, corner(9), [p for p in coords if p not in area[:5]]),
                  wafer(7, corner(3))]
        flow = {"rows": [{"tno": 500, "name": "Scan0", "fail_cat": "9", "vddc": 1.2}]}
        with TemporaryDirectory() as tmp:
            db = app.LotDatabase(Path(tmp)/"db")
            ids = []
            for i, text in enumerate(wafers):
                path = Path(tmp)/f"{i}.asc"
                path.write_text(text)
                ids.append(db.import_file(path, lambda _: None)["id"])

            def find(**data):
                found = yt.similar(db, {"source": ids[0], "area": area, "bl": 1, **data}, {"EA": flow})["wafers"]
                return found, {ids.index(row["id"]) + 1: row for row in found}

            found, rows = find()
            # Wafer 2 fails everywhere, so its fails are not in one place. Wafer 6 has too few dies in the area.
            self.assertEqual([n for n, row in rows.items() if row["match"]], [1, 3, 5])
            self.assertEqual((rows[1]["inside"], rows[1]["outside"], rows[1]["gap"]), ([9, 9], [0, 91], 1))
            self.assertEqual((rows[2]["gap"], rows[4]["gap"], rows[6]["gap"], rows[6]["inside"]), (0, 0, None, [4, 4]))
            self.assertEqual(found[-1]["id"], ids[5])
            self.assertEqual([n for n, row in find(cats=[9])[1].items() if row["match"]], [1, 5])
            # A repaired die is a pass with BL=1. With BL=0 it counts by its first failed item.
            self.assertEqual([n for n, row in find(cats=[9], bl=0)[1].items() if row["match"]], [1, 7, 5])
            for bad, text in (([], "Draw an area"), ([(99, 99)], "Draw an area"), (coords, "Leave some dies")):
                with self.assertRaisesRegex(ValueError, text):
                    find(area=bad)
        self.assertAlmostEqual(yt.chance(3, 3, 0, 3), 1 / 20)
        self.assertAlmostEqual(yt.chance(0, 3, 2, 3), 1)

    def test_sections(self):
        starts, results = yt.parse(["TNO=0", "X=-1 Y=2", "X=-1 Y=2", "TNO=1000",
                                    "X=-1 Y=2", "CATLST: 0001", "TNO=1 X=0 Y=0"])
        self.assertEqual(starts, {(-1,2)})
        self.assertEqual(results, {(-1,2):4})

    def test_saved_dies(self):
        with TemporaryDirectory() as tmp:
            db = app.LotDatabase(Path(tmp)/"db")
            path = Path(tmp)/"01.asc"
            path.write_text(sample("FAX000", 63, True))
            db.import_file(path, lambda _: None)
            row, = yt.catalog(db)["sources"]
            first = yt.archived(db, row["id"], row["sha256"])
            self.assertEqual((len(first[0]), len(first[1])), (63, 62))
            yt.archived.cache_clear()
            with patch.object(db, "export_original", side_effect=AssertionError("The ASC was read again.")):
                self.assertEqual(yt.archived(db, row["id"], row["sha256"]), first)
            # A damaged cache is read from the ASC again.
            yt.archived.cache_clear()
            (db.folder / yt.STORE_FILE).write_bytes(b"damaged" * 99)
            # Beside the database are only the folders of Database.
            self.assertEqual({path.name for path in db.folder.iterdir()}, {"lot.sqlite3", "Cache"})
            self.assertEqual(yt.archived(db, row["id"], row["sha256"]), first)

    def test_archive(self):
        with TemporaryDirectory() as tmp:
            db = app.LotDatabase(Path(tmp)/"db")
            self.assertFalse(yt.catalog(db)["sources"])
            path = Path(tmp)/"01.asc"
            for i, count in enumerate([137,63,63]):
                path.write_text(sample("FAX00"+str(i),count,i==2))
                db.import_file(path,lambda _:None)
            rows = yt.catalog(db)["sources"]
            profiles = {"EA": {"rows": [{"tno": 505, "name": "Scan", "fail_cat": 9}, {"tno": 708, "name": "March", "fail_cat": 18}]}}
            data = {"ids":[r["id"] for r in rows[1:]]}
            result = yt.report(db,data,profiles)
            self.assertEqual(len(result["footprint"]),137)
            partial, missing = result["runs"]
            self.assertEqual(len(partial["dies"]),63)
            self.assertIn((3,18),[d[2:] for d in partial["dies"]])
            self.assertIn((4,9),[d[2:] for d in partial["dies"]])
            self.assertIn((0,0),[d[2:] for d in missing["dies"]])
            self.assertTrue(missing["warning"])
            self.assertFalse(partial["warning"])
            unknown = yt.report(db,data,{})["runs"][0]
            self.assertIn((3,0),[d[2:] for d in unknown["dies"]])
            self.assertEqual(yt.report(db, {"ids": [rows[2]["id"]]}, profiles)["footprint"], result["footprint"])

    def test_all_tested_chips_use_fcntd_in_flow_order(self):
        flow = [
            {"tno": 100, "type": "Function", "name": "Before C9", "fail_cat": 8, "vddc": 0.81},
            {"tno": 500, "type": "Function", "name": "Scan0", "fail_cat": 9, "vdd": 1.035, "vddc": 1.035, "vddit": 1.035},
            {"tno": 712, "type": "Function (+15%)", "name": "March Pass Cat", "fail_cat": 34},
            {"tno": 709, "type": "Function (+15%)", "name": "March", "fail_cat": 18, "vdd": 1.1, "vddc": 1.035, "vddit": 1.1},
            {"tno": 520, "type": "Function", "name": "Scan0", "fail_cat": 8, "vdd": 0.99, "vddc": 0.99, "vddit": 0.99},
        ]
        with TemporaryDirectory() as tmp:
            db = app.LotDatabase(Path(tmp)/"db")
            path = Path(tmp)/"01.asc"
            lines = ["LOTID=FAX000 WNO=01 STEP=WTT1", "PROGRAM=X_VER_EA"]
            for x, bits in enumerate(("0010", "0001", "0010", "1000", "", "1000", "0000000001", "0001")):
                lines.append(f"TNO=0 X={x} Y=0")
                if bits:
                    lines.append(f"TNO=1000 X={x} Y=0 CATLST: {bits}")
            lines.extend([
                "TNO=520 X=0 Y=0 FCNTD: 2",
                "TNO=709 X=0 Y=0 FCNTD: 1",
                "TNO=100 X=0 Y=0 FCNTD: 4",
                "TNO=500 X=1 Y=0 FCNTD: 3",
                "TNO=709 X=1 Y=0 FCNTD: 9",
                "TNO=712 X=2 Y=0 FCNTD: 4",
                "TNO=709 X=2 Y=0 FCNTD: 0",
                "[2,709,2,0,3,0,1,0,]",
                "TNO=709 X=2 Y=0 FBC by BLK: " + " ".join(["1"] + ["0"]*255),
                "TNO=709 X=3 Y=0 FCNTD: 4",
                "TNO=500 X=4 Y=0 FCNTD: 1",
                "TNO=520 X=7 Y=0 FCNTD: 1",
            ])
            path.write_text("\n".join(lines) + "\n")
            source = db.import_file(path, lambda _: None)["id"]
            result = yt.report(db, {"ids":[source]}, {"EA":{"rows":flow}})
            self.assertEqual(result["runs"][0]["dies"], [
                (0,0,3,8), (1,0,4,9), (2,0,3,0), (3,0,1,18), (4,0,0,9), (5,0,1,1), (6,0,10,10), (7,0,4,8),
            ])
            self.assertEqual(result["runs"][0]["differing"], [
                (0, 0, 100, 4), (1, 0, 500, 3), (3, 0, 709, 4), (7, 0, 520, 1),
            ])
            self.assertEqual(result["fail_items"][709], {"name": "March", "voltage": 1.035})
            # The test behind the Cat at BL=1 and at BL=0. Dies that pass at BL=1 have none there.
            self.assertEqual(result["runs"][0]["judges"], [
                (0, 0, None, 100), (1, 0, None, 500), (3, 0, None, 709), (4, 0, None, 500), (7, 0, None, 520),
            ])
            self.assertEqual(result["judge_items"][500]["voltage"], next(row["vddc"] for row in flow if row["tno"] == 500))
            path.write_text(path.read_text().replace("WNO=01", "WNO=02"))
            second = db.import_file(path, lambda _: None)["id"]
            result = yt.report(db, {"ids": [source, second, second]}, {"EA": {"rows": flow}})
            self.assertEqual(result["first_fail"], {
                "total": 8,
                "patterns": [
                    {"name": "Scan0", "count": 4},
                    {"name": "Before C9", "count": 2},
                    {"name": "March", "count": 2},
                ],
                "voltages": [
                    {"voltage": 0.81, "count": 2},
                    {"voltage": 1.035, "count": 4},
                    {"voltage": 0.99, "count": 2},
                ],
            })
