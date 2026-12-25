"""Find wafers whose readings differ inside one zone in the same direction as on a reference wafer."""
from itertools import groupby
from math import comb
from statistics import NormalDist, median

import fbm_workspace
import vmin_workspace
import wafer_zones
from lot_database import observations
from yield_table import catalog

CHANCE = 0.01      # Probability of such a difference by chance.
SEPARATION = 0.67  # Share of die pairs in which the die in the area reads further in that direction.
FEWEST = 3         # Dies needed on either side.


def compare(inside, outside):
    """Mann-Whitney test: share of pairs with the higher reading inside, and the one-sided chance of a share this far from half."""
    n, m = len(inside), len(outside)
    ordered = sorted([(value, True) for value in inside] + [(value, False) for value in outside])
    ranks = ties = position = 0
    for _, run in groupby(ordered, key=lambda pair: pair[0]):
        run = list(run)
        size = len(run)
        ranks += (position + (size + 1) / 2) * sum(own for _, own in run)
        ties += size ** 3 - size
        position += size
    wins, total = ranks - n * (n + 1) / 2, n + m
    spread = (n * m / 12 * (total + 1 - ties / (total * (total - 1)))) ** .5
    if not spread:
        return .5, 1.0
    return wins / (n * m), 1 - NormalDist().cdf(max(0, abs(wins - n * m / 2) - .5) / spread)


def paired(differences):
    """Sign test on differences of the same dies: share higher with ties as half, one-sided chance, and the higher, equal and lower counts."""
    higher, lower = sum(value > 0 for value in differences), sum(value < 0 for value in differences)
    same, moved = len(differences) - higher - lower, higher + lower
    chance = min(1.0, sum(comb(moved, i) for i in range(max(higher, lower), moved + 1)) / 2 ** moved)
    return (higher + same / 2) / len(differences), chance, higher, same, lower


def item_numbers(profiles, version, tno, versions):
    """The TNO of the same item in every Flow version: same name and voltages, and the same turn when it is repeated."""
    def key(row):
        return " ".join(str(row.get("name") or "").split()).casefold(), row.get("vdd"), row.get("vddc"), row.get("vddit")

    rows = (profiles.get(version) or {}).get("rows", [])
    wanted = next((key(row) for row in rows if int(row["tno"]) == tno), None)
    result = {version: tno}
    if wanted is None or not wanted[0]:
        return result
    turn = [int(row["tno"]) for row in rows if key(row) == wanted].index(tno)
    for other in set(versions) - {version}:
        same = [int(row["tno"]) for row in (profiles.get(other) or {}).get("rows", []) if key(row) == wanted]
        if turn < len(same):
            result[other] = same[turn]
    return result


def vmin_score(status, voltage):
    """Place a Vmin among the others. No fail and ≤ (fewer fail bits than allowed) are below every tested step, a fail at the highest step is above."""
    return {"vmin": voltage, "no-fail": float("-inf"), "below": float("-inf"), "upper": float("inf")}.get(status)


def vmin_summary(cells):
    """The median uses exact Vmin only, like the Vmin page."""
    exact = [voltage for status, voltage in cells if status == "vmin"]
    count = {status: sum(1 for own, _ in cells if own == status) for status in ("no-fail", "below", "upper")}
    return {"median": median(exact) if exact else None, "exact": len(exact), **count,
            "unknown": len(cells) - len(exact) - sum(count.values())}


def find(db, query, profiles):
    """Compare every wafer in the Lot Database. zone and direction are chosen from the reference when they are not given."""
    config = wafer_zones.settings(query.get("zones"))
    if config is None:
        raise ValueError("Define at least one area first.")
    kind = query["kind"]
    if kind not in ("CURRENT", "FBC", "VMIN"):
        raise ValueError("Unsupported map measurement.")
    sources = catalog(db)["sources"]
    reference = next((row for row in sources if row["id"] == query["source"]), None)
    if reference is None:
        raise ValueError("The reference wafer is no longer in the Lot Database.")
    if kind == "VMIN":
        bits = query["bits"]
        if type(bits) is not int or not 0 <= bits <= 1000000:
            raise ValueError("Vmin bit threshold must be a non-negative whole number.")
        only = fbm_workspace.choice_of(query)
        items = vmin_workspace.sweeps_by_version(profiles, query["monitor"])
        if reference["version"] not in items:
            raise ValueError("Select Monitor groups from the recorded Test Flow.")
    else:
        items = item_numbers(profiles, reference["version"], int(query["tno"]), {row["version"] for row in sources})
    layouts = db.lot_zones({row["lot"] for row in sources}, config)
    names = wafer_zones.names(config)

    def readings(conn, row):
        """Readings to compare per zone, and for Vmin also every [status, voltage] per zone."""
        zones, sides, cells = layouts[row["lot"]], [[] for _ in names], [[] for _ in names]
        if kind == "VMIN":
            number, steps, sweeps = items[row["version"]]
            wafer = vmin_workspace.tallies(db, row["id"], row["sha256"], sweeps)
            for x, y, status, voltage, *_ in vmin_workspace.die_cells(db, conn, row, wafer, sweeps, number, steps, bits, only):
                if (x, y) not in zones:
                    continue  # A die without any reading.
                cells[zones[x, y]].append((status, voltage))
                if (score := vmin_score(status, voltage)) is not None:
                    sides[zones[x, y]].append(score)
            return sides, cells
        for x, y, raw in conn.execute("SELECT x,y,value FROM readings WHERE source=? AND tno=? AND kind=?",
                                      (row["id"], items[row["version"]], kind)):
            values, _ = observations(raw, kind, None)
            if values:
                sides[zones[x, y]].append(values[0])
        return sides, None

    def split(sides, zone):
        return sides[zone], [value for i, side in enumerate(sides) if i != zone for value in side]

    def enough(row, inside, outside):
        size = sum(1 for own in layouts[row["lot"]].values() if own == zone)
        rest = len(layouts[row["lot"]]) - size
        return min(len(inside), len(outside)) >= FEWEST and len(inside) * 2 >= size and len(outside) * 2 >= rest

    zone, direction = query.get("zone"), query.get("direction")
    wafers, skipped = [], []
    with db.connection() as conn:
        own, _ = readings(conn, reference)
        if zone is None:
            # The zone that stands out most on the reference wafer.
            pairs = {i: split(own, i) for i in range(len(names))}
            zone = max(pairs, key=lambda i: abs(compare(*pairs[i])[0] - .5) if all(pairs[i]) else -1)
        zone = int(zone)
        if not 0 <= zone < len(names):
            raise ValueError("Select an area of the current zones.")
        inside, outside = split(own, zone)
        if not enough(reference, inside, outside):
            raise ValueError(f"The reference wafer has too few readings. At least {FEWEST} dies are needed inside and outside the area.")
        if direction not in ("higher", "lower"):
            direction = "higher" if compare(inside, outside)[0] >= .5 else "lower"
        for row in sources:
            entry = {key: row[key] for key in ("id", "lot", "wafer", "step", "wt", "version", "scope")}
            if row["version"] not in items:
                skipped.append({**entry, "reason": f"{'Monitor' if kind == 'VMIN' else 'Item'} not found in Flow Ver.{row['version']}"})
                continue
            sides, cells = readings(conn, row)
            inside, outside = split(sides, zone)
            if not inside and not outside:
                skipped.append({**entry, "reason": "No Vmin sweep data" if kind == "VMIN" else "No reading of this item"})
                continue
            if not enough(row, inside, outside):
                skipped.append({**entry, "reason": "Too few dies in or outside the area"})
                continue
            share, chance = compare(inside, outside)
            share = share if direction == "higher" else 1 - share
            wafers.append({**entry, "dies": [len(inside), len(outside)], "separation": share,
                           "match": share >= SEPARATION and chance < CHANCE,
                           **({"vmin": [vmin_summary(side) for side in split(cells, zone)]} if kind == "VMIN" else
                              {"tno": items[row["version"]], "inside": median(inside), "outside": median(outside)})})
    wafers.sort(key=lambda row: (row["id"] != reference["id"], -row["separation"], row["lot"], row["wafer"], row["step"]))
    shown = {row["lot"] for row in wafers if row["match"] or row["id"] == reference["id"]}
    return {"source": reference["id"], "zone": zone, "names": list(names), "direction": direction, "wafers": wafers, "skipped": skipped,
            "total": len(sources),
            # 0: the area, 1: the rest.
            "lots": {lot: [[x, y, int(own != zone)] for (x, y), own in sorted(layouts[lot].items())] for lot in shown}}
