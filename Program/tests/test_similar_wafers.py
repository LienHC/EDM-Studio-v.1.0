from pathlib import Path
from tempfile import TemporaryDirectory
import random
import unittest

from lot_database import LotDatabase
import similar_wafers as sw

DIES = [(x, y) for y in range(8) for x in range(8)]
AREA = [[x, y] for x, y in DIES if x >= 5 and y >= 5]


def text(lot, wafer, value, version="EA", tno=110, step="WTT1", dies=DIES):
    lines = [f"LOTID={lot} WNO={wafer:02} STEP={step}", f"PROGRAM=X_VER_{version}"]
    for x, y in DIES:
        lines.append(f"TNO=0 X={x} Y={y}")
        if (x, y) in dies:
            lines.append(f"TNO={tno} X={x} Y={y} CURRENT={value(x, y):.2f} UA")
    return "\n".join(lines) + "\n"


def flow(tno, *extra):
    return {"rows": [*extra, {"tno": tno, "name": "ISB  VDDIT", "vdd": .9, "vddc": .9, "vddit": .9}]}


class SimilarWaferTests(unittest.TestCase):
    def test_whole_database_is_compared_by_item_and_area(self):
        noise = random.Random(4)
        flat = lambda x, y: 100 + noise.uniform(-5, 5)
        shifted = lambda ratio: lambda x, y: flat(x, y) * (ratio if [x, y] in AREA else 1)
        files = {
            "reference": text("FAX000", 1, shifted(1.5)),
            "other lot": text("FAX001", 1, shifted(1.3)),
            "flat": text("FAX001", 2, flat),
            "all high": text("FAX001", 3, lambda x, y: flat(x, y) * 3),
            "lower": text("FAX001", 4, shifted(.6)),
            "other place": text("FAX001", 5, lambda x, y: flat(x, y) * (1.5 if x < 3 and y < 3 else 1)),
            "other stage": text("FAX001", 6, shifted(1.4), step="WTT2"),
            # The same item has another TNO in this Flow, where TNO 110 is something else.
            "other flow": text("FAX002", 1, shifted(1.4), version="FA", tno=210),
            "no item": text("FAX002", 2, shifted(1.4), version="FA", tno=110),
            "unknown flow": text("FAX003", 1, shifted(1.4), version="GA"),
            "half measured": text("FAX003", 2, shifted(1.4), dies=[die for die in DIES if list(die) not in AREA[:6]]),
        }
        profiles = {"EA": flow(110), "FA": flow(210, {"tno": 110, "name": "ISB VDDIT", "vdd": 1.2, "vddc": 1.2, "vddit": 1.2})}
        with TemporaryDirectory() as folder:
            db = LotDatabase(Path(folder) / "db")
            ids = {}
            for name, content in files.items():
                path = Path(folder) / "wafer.asc"
                path.write_text(content)
                ids[name] = db.import_file(str(path), lambda _: None)["id"]
            names = {number: name for name, number in ids.items()}
            query = {"source": ids["reference"], "tno": 110, "kind": "CURRENT", "zones": {"mode": "custom", "areas": [AREA]}}

            def run(**change):
                return sw.find(db, {**query, **change}, profiles)

            def matches(found):
                return {names[row["id"]] for row in found["wafers"] if row["match"]}

            found = run()
            self.assertEqual((found["zone"], found["direction"], found["total"]), (0, "higher", len(files)))
            self.assertEqual(matches(found), {"reference", "other lot", "other stage", "other flow"})
            self.assertEqual(names[found["wafers"][0]["id"]], "reference")
            first = found["wafers"][0]
            self.assertEqual((first["dies"], first["separation"]), ([9, 55], 1))
            self.assertAlmostEqual(first["inside"] / first["outside"], 1.5, delta=.1)
            self.assertEqual({row["tno"] for row in found["wafers"] if row["version"] == "FA"}, {210})
            self.assertEqual({names[row["id"]]: row["reason"] for row in found["skipped"]}, {
                "no item": "No reading of this item", "unknown flow": "Item not found in Flow Ver.GA",
                "half measured": "Too few dies in or outside the area"})
            self.assertEqual(len(found["wafers"]) + len(found["skipped"]), found["total"])
            self.assertEqual(sum(1 for *_, side in found["lots"]["FAX002"] if side == 0), len(AREA))
            self.assertEqual(matches(run(direction="lower")), {"lower"})
            # Seen from the rest of the wafer, the reference reads lower.
            self.assertEqual((run(zone=1)["direction"], matches(run(zone=1))), ("lower", matches(found)))
            quadrants = run(zones={"mode": "quadrant"})
            self.assertEqual(quadrants["names"][quadrants["zone"]], "Q4 lower right")
            for change, message in (({"zones": None}, "Define at least one area"), ({"source": 999}, "no longer"), ({"zone": 7}, "Select an area"),
                                    ({"zones": {"mode": "custom", "areas": [AREA[:2]]}, "zone": 0}, "too few readings")):
                with self.assertRaisesRegex(ValueError, message):
                    run(**change)

    def test_vmin_is_compared_by_rank(self):
        volts = {"EA": {240: .9, 241: .8, 242: .7, 243: .6}, "FA": {340: .85, 341: .65, 342: .55}}
        profiles = {version: {"rows": [*({"tno": tno, "type": "Scan0 Monitor", "name": "Scan0", "vdd": v, "vddc": v, "vddit": v}
                                         for tno, v in steps.items()),
                                       {"tno": 400, "type": "Scan0 Monitor", "name": "Min VDD=VDDC, FBC=0"}]}
                    for version, steps in volts.items()}
        profiles["GA"] = {"rows": [{"tno": 1, "type": "Function", "name": "Other"}]}

        def sweep(lot, wafer, first, version="EA", dies=DIES):
            """first(x, y): the step where the only Fail Address appears, or None."""
            lines = [f"LOTID={lot} WNO={wafer:02} STEP=WTT1", f"PROGRAM=X_VER_{version}"]
            for x, y in DIES:
                lines.append(f"TNO=0 X={x} Y={y}")
                for step, tno in enumerate(volts.get(version, {1: 1})):
                    if (x, y) in dies:
                        fails = first(x, y) is not None and step >= first(x, y)
                        lines += [f"TNO={tno} X={x} Y={y} FCNTD: {int(fails)}", f"TNO={tno} dbk=1 >"]
                        lines += [f"[2,{tno},{x},{y},3,0,1,0,]"] * fails
            return "\n".join(lines) + "\n"

        def area(inside, outside):
            return lambda x, y: inside if [x, y] in AREA else outside

        files = {
            "reference": sweep("FAX000", 1, area(1, 3)),
            "no fail outside": sweep("FAX000", 2, area(2, None)),
            "fails at the highest step": sweep("FAX000", 3, area(0, 2)),
            "same everywhere": sweep("FAX001", 1, area(1, 1)),
            "better": sweep("FAX001", 2, area(3, 1)),
            "no fail": sweep("FAX001", 3, area(None, None)),
            "other flow": sweep("FAX002", 1, area(1, 2), "FA"),
            "no monitor": sweep("FAX002", 2, area(1, 2), "GA"),
            "no sweep": sweep("FAX002", 3, area(1, 2), "FA", dies=()),
        }
        with TemporaryDirectory() as folder:
            db = LotDatabase(Path(folder) / "db")
            ids = {}
            for name, content in files.items():
                path = Path(folder) / "wafer.asc"
                path.write_text(content)
                ids[name] = db.import_file(str(path), lambda _: None)["id"]
            names = {number: name for name, number in ids.items()}
            query = {"source": ids["reference"], "kind": "VMIN", "monitor": "Scan0 Monitor", "bits": 0,
                     "zones": {"mode": "custom", "areas": [AREA]}}

            def matches(**change):
                return {names[row["id"]] for row in sw.find(db, {**query, **change}, profiles)["wafers"] if row["match"]}

            found = sw.find(db, query, profiles)
            worse = {"reference", "no fail outside", "fails at the highest step", "other flow"}
            self.assertEqual((found["direction"], matches()), ("higher", worse))
            self.assertEqual({names[row["id"]]: row["reason"] for row in found["skipped"]},
                             {"no monitor": "Monitor not found in Flow Ver.GA", "no sweep": "No Vmin sweep data"})
            self.assertEqual(found["wafers"][0]["vmin"], [
                {"median": .9, "exact": 9, "no-fail": 0, "below": 0, "upper": 0, "unknown": 0},
                {"median": .7, "exact": 55, "no-fail": 0, "below": 0, "upper": 0, "unknown": 0}])
            by_name = {names[row["id"]]: row["vmin"] for row in found["wafers"]}
            self.assertEqual((by_name["no fail outside"][1]["no-fail"], by_name["fails at the highest step"][0]["upper"]), (55, 9))
            self.assertEqual(matches(direction="lower"), {"better"})
            # With fewer fail bits than asked for, every die is below the lowest step.
            self.assertEqual(matches(bits=2), set())
            for change, message in (({"bits": -1}, "whole number"), ({"monitor": "Other"}, "Select Monitor groups")):
                with self.assertRaisesRegex(ValueError, message):
                    matches(**change)

    def test_paired_dies_use_the_sign_test(self):
        self.assertEqual(sw.paired([1, 1, 1, 0]), (.875, .125, 3, 1, 0))
        self.assertEqual(sw.paired([0, 0]), (.5, 1.0, 0, 2, 0))
        self.assertEqual(sw.paired([-1, 1]), (.5, .75, 1, 0, 1))
        self.assertEqual(sw.paired([-2] * 7), (0, 1 / 128, 0, 0, 7))
        self.assertLess(sw.paired([1] * 1800 + [-1] * 1400)[1], .001)

    def test_comparison(self):
        share, chance = sw.compare([4, 5, 6], [1, 2, 3])
        self.assertEqual(share, 1)
        self.assertAlmostEqual(chance, .0404, places=3)
        self.assertEqual(sw.compare([0, 0, 0], [0, 0, 0, 0]), (.5, 1.0))
        self.assertAlmostEqual(sw.compare([1, 2], [1, 2])[0], .5)


if __name__ == "__main__":
    unittest.main()
