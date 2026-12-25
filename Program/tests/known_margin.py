"""Simulated wafers with WAT and Raw Data and a known relation, to check what WAT Analysis finds.

Every site gets devices that differ by wafer, by place and by chance. The weakest cell of a chip then fails to read at
a voltage that follows from one of three worlds:

cause     the Read SNM of the nearest site, so the wafer, the place and the local deviation all count
place     only the radius of the chip: WAT and Vmin both change from center to edge, without anything to do with each other
nothing   chance

Run it to see what is found:  python tests/known_margin.py [wafers] [seed]
"""
from collections import Counter
import csv
from pathlib import Path
from random import Random
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import margin_workspace as margin
import sram_margin
import wat_data
from lot_database import LotDatabase

VOLTS = [round(.9 - .02 * step, 2) for step in range(16)]
MONITOR = "R-Low pBL Monitor"
FLOW = {"EA": {"rows": [*({"tno": 370 + i, "name": "Scan4N", "type": MONITOR, "vdd": v, "vddc": v, "vddit": v, "fail_cat": None} for i, v in enumerate(VOLTS)),
                        {"tno": 390, "name": "Vmin", "type": MONITOR, "vdd": 1, "vddc": 1, "vddit": 1, "fail_cat": None}]}}
CHIPS = [(10 + i % 10, 10 + i // 10) for i in range(100)]
SITES = {"1": (14, 14), "2": (11, 14), "3": (18, 14), "4": (14, 11), "5": (14, 18), "6": (12, 12), "7": (17, 12), "8": (12, 17), "9": (17, 17)}
USUAL = ((.385, 44, 2e-5), (.365, 82, 1e-4), (.355, 124, 1.5e-4))


def radius(x, y):
    return ((x - 14.5) ** 2 + (y - 14.5) ** 2) ** .5 / 6.4


def make(folder, world="cause", wafers=10, seed=1):
    """WAT.csv and one ASC per wafer. Returns their paths."""
    draw, folder, paths = Random(seed), Path(folder), []
    with (folder / "WAT.csv").open("w", newline="") as stream:
        table = csv.writer(stream)
        table.writerow(["Lot ID", "Wafer", "Site", "X", "Y"] + [f"{d} {k}" for d in ("PU", "PG", "PD") for k in ("Vtsat (mV)", "Idsat (uA)", "Ioff (pA)")])
        for wafer in range(1, wafers + 1):
            base = [(draw.gauss(0, .006), draw.gauss(0, .015)) for _ in USUAL]
            read = {}
            for site, (x, y) in SITES.items():
                row, cell = ["FAX000.01", wafer, site, x, y], []
                for (vt, idsat, ioff), (dv, di), slope in zip(USUAL, base, (0, .010, -.006)):
                    local = draw.gauss(0, .008)
                    vt, idsat = vt + dv + slope * radius(x, y) + local, idsat * (1 + di - 1.2 * local + draw.gauss(0, .012))
                    ioff *= 10 ** ((-dv - local) / .085)
                    row += [round(-1000 * vt if not cell else 1000 * vt, 2), round(-idsat if not cell else idsat, 3), round(1e6 * ioff, 3)]
                    cell.append(sram_margin.Mos(vt, idsat, ioff))
                table.writerow(row)
                read[x, y] = sram_margin.margins(*cell, sram_margin.Model())["rsnm"]
            text, shift = [f"LOTID=FAX000 WNO={wafer:02} STEP=WTT1", "PROGRAM=SIM_VER_EA"], draw.gauss(0, .015)
            for x, y in CHIPS:
                nearest = min(read, key=lambda at: (at[0] - x) ** 2 + (at[1] - y) ** 2)
                need = .74 + draw.gauss(0, .015) + {"cause": -.0035 * (read[nearest] - 212), "place": .05 * radius(x, y) + shift, "nothing": shift}[world]
                bit, at = (draw.randrange(256), draw.randrange(1024), draw.randrange(16), draw.randrange(16)), f"DUT=1 X={x} Y={y}"
                text.append(f"TNO=0 {at}")
                for i, volt in enumerate(VOLTS):
                    fails = need > volt
                    text.append(f"TNO={370 + i} {at} FCNTD: {int(fails)}")
                    if fails:
                        text += [f"TNO={370 + i} {at} FBC BY BLK: " + " ".join(str(int(blk == bit[0])) for blk in range(256)), f"TNO={370 + i} dbk=1 >",
                                 f"[2,{370 + i},{x},{y},{','.join(map(str, bit))},]"]
                text.append(f"TNO=1000 {at} CATLST: 1" + "0" * 59)
            paths.append(folder / f"FAX000_W{wafer:02}_WT1.asc")
            paths[-1].write_text("\n".join(text) + "\n", encoding="latin-1")
    return folder / "WAT.csv", paths


def check(world, wafers=10, seed=1):
    """The report of a simulated Lot."""
    with TemporaryDirectory() as folder:
        db = LotDatabase(Path(folder) / "Database")
        wat, paths = make(folder, world, wafers, seed)
        ids = [db.import_file(path, lambda *_: None, profiles=FLOW)["id"] for path in paths]
        wat_data.store(db.folder, [wat])
        wat_data.save_site_map(db.folder, {site: [chip] for site, chip in SITES.items()})
        return margin.report(db, {"ids": ids, "target": MONITOR, "bits": 0, "reach": 1}, FLOW)


if __name__ == "__main__":
    wafers, seed = (int(sys.argv[i]) if len(sys.argv) > i else usual for i, usual in ((1, 10), (2, 1)))
    for world in ("cause", "place", "nothing"):
        result = check(world, wafers, seed)
        print(world, result["counts"])
        for row in result["relations"]:
            print(f"  {row['name']:12}", "  ".join(f"{key} r={row[key]['r'] if row[key]['r'] is None else round(row[key]['r'], 2)} {row[key]['result']}" for key in ("wafers", "places", "local")))
