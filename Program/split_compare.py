"""Compare the conditions of one key layer by the readings of their wafers.

Wafers are the unit, because the chips of a wafer move together. Conditions are compared inside
each Lot only, so a difference between Lots is not taken for one between conditions.
"""
from itertools import combinations, product
from math import comb, prod
from random import Random

import split_table
from engine import lot_key

CHANCE = 0.05     # Two-sided, after Holm's correction for the conditions of the layer.
EXACT = 50_000    # Arrangements that are all tried. Larger designs use a fixed random sample.
SAMPLE = 20_000
UNEVEN = 0.5      # Share of wafers by which another layer may differ before it is named.


def shuffle(lots):
    """Mean difference inside the Lots and its two-sided chance. lots holds (values, reference values) of Lots with both."""
    weight = sum(len(own) * len(base) / (len(own) + len(base)) for own, base in lots)
    # Sum of the group minus what its share of the Lot would be. Divided by the weight it is the mean difference.
    pools = [(own + base, len(own), len(own) * sum(own + base) / len(own + base)) for own, base in lots]
    moved = sum(sum(own) - middle for (own, _), (_, _, middle) in zip(lots, pools))
    limit, ways = abs(moved) - 1e-9, prod(comb(len(pool), size) for pool, size, _ in pools)
    if ways <= EXACT:
        sums = [[sum(chosen) - middle for chosen in combinations(pool, size)] for pool, size, middle in pools]
        hits = sum(abs(sum(parts)) >= limit for parts in product(*sums))
        chance = hits / ways
    else:
        draw = Random(1).sample
        hits = sum(abs(sum(sum(draw(pool, size)) - middle for pool, size, middle in pools)) >= limit for _ in range(SAMPLE))
        chance = (hits + 1) / (SAMPLE + 1)
    # The smallest chance this number of wafers can reach at all.
    least = (2 if all(len(own) == len(base) for own, base in lots) else 1) / ways
    return moved / weight, chance, least


def _uneven(own, base):
    """Share of wafers that would have to change their condition to make both groups alike."""
    return sum(abs(own.count(value) / len(own) - base.count(value) / len(base)) for value in {*own, *base}) / 2


def usual_reference(groups, wanted=None):
    """The chosen recipe, else the largest one named as a baseline, else the largest one."""
    wanted = (wanted or "").casefold()
    if wanted in groups:
        return wanted
    usual = [key for key in groups if key.startswith(("bsl", "base", "por", "std", "control"))]
    return max(usual or groups, key=lambda key: len(groups[key]))


def compare(tables, wafers, layer, reference=None):
    """tables as stored, wafers as [{lot, wafer, level}] with one mean reading per wafer (None without one)."""
    names, spelling, groups = {}, {}, {}
    for lot, layers in tables.items():
        names[lot] = {row["name"].casefold(): row for row in layers}
    wanted = layer.casefold()
    for row in wafers:
        lot, wafer = lot_key(row["lot"]), int(row["wafer"])
        own = names.get(lot, {}).get(wanted)
        value = own["values"][wafer - 1] if own else ""
        if value:
            key = spelling.setdefault(value.casefold(), value).casefold()
            groups.setdefault(key, []).append({"lot": lot, "wafer": wafer, "level": row["level"]})
    if not groups:
        return {"reference": None, "conditions": [], "chance": CHANCE}
    base = usual_reference(groups, reference)

    others = {name: row["name"] for layers in names.values() for name, row in layers.items() if name != wanted}

    def values(rows, name):
        return [names[row["lot"]][name]["values"][row["wafer"] - 1].casefold() if name in names[row["lot"]] else "" for row in rows]

    result = []
    for key, rows in groups.items():
        entry = {"name": spelling[key], "wafers": [[row["lot"], row["wafer"]] for row in rows]}
        result.append(entry)
        if key == base:
            entry["result"] = "reference"
            continue
        judged = [[row for row in side if row["level"] is not None] for side in (rows, groups[base])]
        shared = sorted({row["lot"] for row in judged[0]} & {row["lot"] for row in judged[1]})
        if not all(judged):
            entry["result"] = "no-data"
            continue
        if not shared:
            entry["result"] = "no-shared-lot"
            continue
        used = [[row for row in side if row["lot"] in shared] for side in judged]
        entry["used"] = [len(side) for side in used]
        entry["lots"] = shared
        entry["shift"], entry["raw"], least = shuffle([tuple([float(row["level"]) for row in side if row["lot"] == lot] for side in used)
                                                       for lot in shared])
        entry["mixed"] = [others[name] for name in others if _uneven(*(values(side, name) for side in used)) >= UNEVEN]
        if least >= CHANCE:
            entry["result"] = "few-wafers"
    # Holm: the smallest chance is multiplied by the number of comparisons, the next by one less, and so on.
    tested, floor = sorted((entry for entry in result if "raw" in entry and "result" not in entry), key=lambda entry: entry["raw"]), 0
    for turn, entry in enumerate(tested):
        entry["chance"] = floor = min(1, max(floor, entry["raw"] * (len(tested) - turn)))
        entry["result"] = ("higher" if entry["shift"] > 0 else "lower") if entry["chance"] < CHANCE else "unclear"
    result.sort(key=lambda entry: entry["result"] != "reference")
    return {"reference": spelling[base], "conditions": result, "chance": CHANCE}


def report(folder, data):
    return compare(split_table.load(folder), data["wafers"], str(data["layer"]), data.get("reference"))
