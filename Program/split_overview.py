"""All readings of Split Analysis side by side: what a recipe gains in one and loses in another.

Every reading gets the same model as in Impact Ranking, so an effect here is the effect there.
Two readings are related by the order of the wafers inside their Lot, so a difference between
Lots does not look like a relation. Wafers are the unit in both.
"""
from itertools import combinations
from math import sqrt
from statistics import median

from correlation_workspace import functions
from engine import lot_key
from split_compare import CHANCE
from split_model import LEAST_FREE, chance_of, holm, impact, within
import split_readings
import split_table
import vmin_workspace as vm

MOST_READINGS = 12
LEAST_CHIPS = 20  # A wafer with fewer chips gets no correlation of its own.
USUAL_MONITORS = ("W-Low pBL Monitor", "R-Low pBL Monitor")


def defaults(db, data, profiles):
    """The readings to start with: two Monitors, one ISB test and the last test of Scan and of March."""
    rows = vm.wafer_rows(db, data)
    flow = profiles.get(rows[0]["version"], {}).get("rows", [])
    items = split_readings.items(db, data, profiles)
    monitors = list(vm.monitor_groups(flow))
    chosen = [{"measure": "vmin", "item": name, "text": name}
              for name in [name for name in USUAL_MONITORS if name in monitors] or monitors[:2]]
    currents = items["isb"]
    if currents:
        # VDDC feeds the cells.
        _, tno, text = next((row for row in currents if "VDDC" in row[2].upper()), currents[0])
        chosen.append({"measure": "isb", "item": str(tno), "text": text})
    texts = {tno: text for _, tno, text in items["function"]}
    try:
        patterns = functions(flow)[0]
    except ValueError:  # A Flow without Scan and March.
        patterns = {}
    for name, tnos in patterns.items():
        # Scan and March read alike in the list of tests, so the name says which one ends here.
        if tnos[-1] in texts:
            chosen.append({"measure": "function", "item": str(tnos[-1]), "text": f"{name} end · {texts[tnos[-1]]}"})
    return {"readings": [{**row, "bits": 0} for row in chosen]}


def ranks(values):
    """Places from the lowest, equal values share the mean of theirs."""
    order, result = sorted(range(len(values)), key=values.__getitem__), [0.0] * len(values)
    start = 0
    while start < len(order):
        end = start
        while end + 1 < len(order) and values[order[end + 1]] == values[order[start]]:
            end += 1
        for place in order[start:end + 1]:
            result[place] = (start + end) / 2
        start = end + 1
    return result


def relation(one, other):
    """Rank correlation inside the Lots of two readings {(lot, wafer): level}, with its two-sided chance."""
    lots = {}
    for key in sorted(one.keys() & other.keys()):
        lots.setdefault(key[0], []).append(key)
    lots = {lot: keys for lot, keys in lots.items() if len(keys) > 1}
    names = [lot for lot, keys in lots.items() for _ in keys]
    result = {"wafers": len(names), "r": None, "chance": None}
    free = len(names) - len(lots) - 1
    if free < LEAST_FREE:
        return result
    x, y = (within([place for keys in lots.values() for place in ranks([side[key] for key in keys])], names) for side in (one, other))
    size = sum(a * a for a in x) * sum(b * b for b in y)
    if size <= 0:  # All wafers of every Lot are equal in one of them.
        return result
    r = max(-1.0, min(1.0, sum(a * b for a, b in zip(x, y)) / sqrt(size)))
    result.update(r=r, chance=chance_of(r * sqrt(free / (1 - r * r)), free) if abs(r) < 1 - 1e-12 else 0.0)
    return result


def chip_relation(wafers):
    """Rank correlation of two readings of the same chips. wafers: [{lot, pairs: [[x, y], ...]}].

    Inside the wafers every chip is compared with the others of its wafer only. Between
    the wafers their medians are compared inside a Lot. Chips next to each other are not
    independent, so only the wafers get a chance.
    """
    sides, middles, own = ({}, {}), ({}, {}), []
    for number, wafer in enumerate(wafers):
        chips = [{(number, place): pair[side] for place, pair in enumerate(wafer["pairs"])} for side in (0, 1)]
        for side in (0, 1):
            sides[side].update(chips[side])
            if chips[side]:
                middles[side][wafer["lot"], number] = median(chips[side].values())
        own.append(relation(*chips)["r"] if len(wafer["pairs"]) >= LEAST_CHIPS else None)
    inside = relation(*sides)
    return {"inside": {"chips": inside["wafers"], "r": inside["r"]}, "between": relation(*middles), "own": own}


def verdict(cells):
    results = [cell["result"] for cell in cells]
    better, worse = results.count("lower"), results.count("higher")
    if better and worse:
        return "trade-off"
    if better or worse:
        return "better" if better else "worse"
    return "unclear" if "unclear" in results else "not-judged"


def overview(tables, readings, references=None, together=False):
    """readings: one list [{lot, wafer, level}] per reading, all with the same wafers. Lower is better in all of them.

    together: the readings answer one question, so one correction covers all of them.
    """
    if not 1 <= len(readings) <= MOST_READINGS:
        raise ValueError(f"Select 1 to {MOST_READINGS} readings.")
    # Without any level missing the model names every recipe and the reference that all readings must share.
    frame = impact(tables, [{**row, "level": 0} for row in readings[0]], references)
    models = [impact(tables, wafers, references, pairs=True) for wafers in readings]
    if together:
        holm([entry for model in models for entry in model["effects"]])
        holm([entry for model in models for entry in model.get("interactions", ())])
    place = lambda entry: (entry["layer"].casefold(), entry["recipe"].casefold(), entry["reference"].casefold())
    found = [{place(entry): entry for entry in model["effects"]} for model in models]
    shares = [dict(model["layers"]) for model in models]
    rows = []
    for entry in frame["effects"]:
        cells = []
        for own, model in zip(found, models):
            cell = own.get(place(entry), {})
            cells.append({key: cell[key] for key in ("effect", "low", "high", "chance", "with", "wafers", "reach") if key in cell}
                         | {"result": cell.get("result", "no-data"), "base": model.get("base")})
        rows.append({key: entry[key] for key in ("layer", "recipe", "reference", "wafers")} | {"cells": cells, "verdict": verdict(cells)})
    largest = {row["layer"]: max((share.get(row["layer"], 0) for share in shares), default=0) for row in rows}
    rows.sort(key=lambda row: (-largest[row["layer"]], row["layer"].casefold(), row["recipe"].casefold()))
    levels = [{(lot_key(row["lot"]), int(row["wafer"])): float(row["level"]) for row in wafers if row["level"] is not None}
              for wafers in readings]
    pairs = [{"x": first, "y": second, **relation(levels[first], levels[second])} for first, second in combinations(range(len(levels)), 2)]
    # Holm, as for the recipes of a reading: with ten pairs, one of them is easily below 5% by accident.
    floor, tested = 0, sorted((pair for pair in pairs if pair["r"] is not None), key=lambda pair: pair["chance"])
    for turn, pair in enumerate(tested):
        pair["chance"] = floor = min(1, max(floor, pair["chance"] * (len(tested) - turn)))
        pair["related"] = floor < CHANCE
    return {"rows": rows, "pairs": pairs, "used": [model["used"] for model in models], "unknown": frame["unknown"], "single": frame["single"],
            "interactions": [[entry for entry in model.get("interactions", ()) if entry["result"] != "unclear"] for model in models],
            "untested": max(model.get("untested", 0) for model in models)}


def branches(tables, data):
    """The effect of every recipe on the branches below the readings.

    wafers: [{lot, wafer}]. levels: one list of branches per level of the tree, a branch is its reading per
    wafer. There are many more branches than recipes, so Holm covers all recipes and branches of a level.
    """
    result = []
    for level in data["levels"]:
        found = [impact(tables, [{**row, "level": value} for row, value in zip(data["wafers"], values, strict=True)], data.get("references"))["effects"]
                 for values in level]
        holm([entry for entries in found for entry in entries])
        result.append([[{key: value for key, value in entry.items() if key != "raw"} for entry in entries] for entries in found])
    return {"levels": result}


def report(folder, data):
    return overview(split_table.load(folder), data["readings"], data.get("references"))
