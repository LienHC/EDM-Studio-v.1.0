"""WAT Analysis: Read SNM and write trip of every WAT site, and what they have to do with the place on the wafer, the yield and the Vmin.

By site: a site stands for the chips around its test key. One chip takes its neighbours along. The test keys stand at fixed
places, so one default map serves every Lot. A Lot or a wafer can have its own map.
Mapping: every WAT point belongs to the chip at the X and Y of the file. Then three questions are kept apart, because each has its own unit:

wafers    Do wafers with a higher margin have a higher target? Unit: wafer, inside its Lot.
places    Do the sites with a higher margin have a higher target on the average wafer? Unit: site. Center and edge
          differ in nearly everything, so this alone does not show that one causes the other.
local     Is a site that is higher than usual, for its wafer and for its place, also higher in the target? Both
          averages are taken out first. The chance comes from exchanging whole wafers inside their Lot, so neighbours
          that move together are not counted as independent.
"""
from collections import Counter, defaultdict
from math import cos, hypot, inf, log10, pi, sin, sqrt
from random import Random
from statistics import NormalDist, median

import lot_splits
import sram_margin
import vmin_workspace as vm
import wafer_zones
import wat_data
from engine import lot_key
from split_model import holm
from split_overview import ranks, relation
from yield_table import die_cats

# Key, name, unit and the factor from V and uA.
METRICS = (("rsnm", "Read SNM", "mV", 1), ("trip", "Write trip", "mV", 1), ("cr", "PD/PG", "", 1), ("pr", "PG/PU", "", 1),
           *((f"{device}_{kind}", f"{name} {text}", unit, factor) for device, name in (("pu", "PU"), ("pg", "PG"), ("pd", "PD"))
             for kind, text, unit, factor in (("vt", "Vt", "mV", 1e3), ("idsat", "Idsat", "µA", 1), ("ioff", "Ioff", "pA", 1e6))))
FACTORS = {key: factor for key, _, _, factor in METRICS}
YIELD = "Yield"
RINGS = {"mode": "ring"}
# Usual WAT layouts: rings of (part of the wafer radius, sites, first angle), numbered clockwise from the top.
LAYOUTS = {5: ((0, 1, 0), (.7, 4, 0)), 9: ((0, 1, 0), (.45, 4, 0), (.85, 4, 45)), 13: ((0, 1, 0), (.45, 4, 0), (.85, 8, 0))}
SHUFFLES = 4000
LEAST_WAFERS = 5   # Of one Lot, before local deviations are judged: 5 wafers have 120 orders.
LEAST_SITES = 5    # Common to them.
VOLTAGES = tuple(round(.4 + .1 * step, 1) for step in range(9))


def model_of(data):
    """The model of the page: {wat, vdd, nsat, psat, swing, widths}. An empty velocity limit is the square law."""
    given, usual = data.get("model") or {}, sram_margin.Model()

    def value(key, low, high, name, empty):
        number = given.get(key)
        if number in (None, ""):
            return empty
        if isinstance(number, bool) or not isinstance(number, (int, float)) or not low <= number <= high:
            raise ValueError(f"{name} must be between {low:g} and {high:g}.")
        return float(number)

    model = sram_margin.Model(value("wat", .3, 2, "Ion at Vg = Vd", usual.wat), value("vdd", .3, 2, "Cell VDD", usual.vdd),
                              value("nsat", .05, 20, "N velocity limit", usual.nsat), value("psat", .05, 20, "P velocity limit", usual.psat),
                              value("swing", *sram_margin.SWINGS, "Swing", usual.swing))
    if given.get("square"):
        model = model._replace(nsat=inf, psat=inf)
    return model, {device: value("w" + device, .01, 10, f"W of {device.upper()}", None) for device in ("pu", "pg", "pd")}


def cell_of(row, widths):
    """The devices of a site in V and uA, or None when a Vt or Idsat is missing."""
    cell = []
    for device in ("pu", "pg", "pd"):
        vt, idsat, ioff = row[device]
        if vt is None or idsat is None:
            return None
        if row["wide"] or row["ioff_wide"] and ioff:
            if widths[device] is None:
                raise ValueError(f"This WAT is per um of width. Enter the width of {device.upper()} under Model.")
        cell.append(sram_margin.Mos(vt, idsat * (widths[device] if row["wide"] else 1),
                                    ioff * (widths[device] if row["ioff_wide"] else 1) if ioff else None))
    return tuple(cell)


def layout(chips, count):
    """{site: [chip]} of a usual layout on the dies of a wafer. Every site takes the nearest free die."""
    if not chips:
        return {}
    (x0, x1), (y0, y1) = ((min(side), max(side)) for side in zip(*chips))
    wide, high = x1 - x0 + 1, y1 - y0 + 1
    spots = {(x, y): ((x - (x0 + x1) / 2) / wide, (y - (y0 + y1) / 2) / high) for x, y in sorted(chips)}
    radius, result = max(hypot(*spot) for spot in spots.values()), {}
    for part, sites, first in LAYOUTS[count]:
        for i in range(sites):
            turn = (first + 360 * i / sites) * pi / 180
            across, down = part * radius * sin(turn), -part * radius * cos(turn)
            if spots:
                chip = min(spots, key=lambda chip: round(hypot(spots[chip][0] - across, spots[chip][1] - down), 9))
                del spots[chip]
                result[str(len(result) + 1)] = [list(chip)]
    return result


def places_of(saved, chips, rows, lot=None, wafer=None):
    """The map of a wafer, a Lot or all Lots, and where it comes from: wafer, lot, default, file, built-in or none.

    A saved map counts as a whole. Without any, the X and Y of the file are taken, else the usual layout when the sites
    of the file are numbered as in one.
    """
    for origin, own in (("wafer", saved["wafers"].get(f"{lot}|{wafer}")), ("lot", saved["lots"].get(lot)), ("default", saved["sites"])):
        if own is not None:
            return own, origin
    filed = {}
    for row in rows:
        if (row["x"], row["y"]) in chips:
            filed.setdefault(row["site"], [[row["x"], row["y"]]])
    if filed:
        return filed, "file"
    names = {row["site"] for row in rows}
    if len(names) in LAYOUTS and names == {str(i + 1) for i in range(len(names))} and len(chips) >= len(names):
        return layout(chips, len(names)), "built-in"
    return {}, "none"


def site_map(db, data):
    """The dies of some Lots with the map to show or change: that of all Lots, of a Lot or of a wafer."""
    lots, lot, wafer = [lot_key(name) for name in data["lots"]], data.get("lot"), data.get("wafer")
    if lot is not None:
        lots = [lot_key(lot)]
    chips = set().union(*(db._layout(name) for name in lots))
    rows, saved = [row for own in wat_data.load(db.folder, set(lots)).values() for row in own], wat_data.site_maps(db.folder)
    places, origin = places_of(saved, chips, rows, lots[0] if lot is not None else None, wafer)
    return {"dies": sorted(chips), "sites": places, "origin": origin,
            "own": origin == ("default" if lot is None else "lot" if wafer is None else "wafer"),
            "lots": sorted(saved["lots"]), "wafers": sorted(saved["wafers"]),
            "layouts": {count: layout(chips, count) for count in LAYOUTS if len(chips) >= count}}


def wat_of(rows):
    """{(Lot key, wafer): rows}, and the wafers that stand under two full Lot IDs."""
    found, owners = defaultdict(list), defaultdict(set)
    for lot, sites in rows.items():
        for row in sites:
            found[lot, row["wafer"]].append(row)
            owners[lot, row["wafer"]].add(row["lot"])
    double = {key for key, names in owners.items() if len(names) > 1}
    return {key: own for key, own in found.items() if key not in double}, double


def catalog(db, profiles):
    """The runs and Monitors as in Vmin info., the wafers with WAT, and those without Raw Data."""
    found = vm.catalog(db, profiles)
    rows = wat_data.load(db.folder)
    wat, double = wat_of(rows)
    runs = {(row["lot"], row["wafer"]) for row in found["sources"]}
    sites = {}
    for own in wat.values():
        for row in own:
            if sites.get(row["site"], (None,))[0] is None:
                sites[row["site"]] = row["x"], row["y"]
    order = lambda site: (0, int(site), "") if site.isdigit() else (1, 0, site)
    return found | {"wat": [[lot, wafer, len(own)] for (lot, wafer), own in sorted(wat.items())],
                    "alone": sorted(map(list, wat.keys() - runs)), "double": sorted(map(list, double)),
                    "sites": [[site, *sites[site]] for site in sorted(sites, key=order)], "specs": wat_data.specs(db.folder),
                    "metrics": [[key, text, unit] for key, text, unit, _ in METRICS],
                    "wide": any(row["wide"] or row["ioff_wide"] for own in rows.values() for row in own)}


def wafer_sites(db, rows, data):
    """{source: [site rows with results]} of the chosen wafer runs."""
    model, widths = model_of(data)
    loaded, saved, mapping = wat_data.load(db.folder, {row["lot"] for row in rows}), wat_data.site_maps(db.folder), data.get("mode") == "mapping"
    wat, _ = wat_of(loaded)
    result = {}
    for run in rows:
        points, own = db._layout(run["lot"]), []  # The same chips as the zones.
        places = {} if mapping else places_of(saved, set(points), loaded.get(run["lot"], ()), run["lot"], run["wafer"])[0]
        for row in wat.get((run["lot"], run["wafer"]), ()):
            chips = ([(row["x"], row["y"])] if None not in (row["x"], row["y"]) else []) if mapping else list(map(tuple, places.get(row["site"], ())))
            cell = cell_of(row, widths)
            # A VDD in the file is the one Idsat was measured at.
            used = model._replace(wat=row["vdd"]) if row["vdd"] else model
            values = sram_margin.margins(*cell, used) if cell else None
            own.append({"site": row["site"], "chips": [list(chip) for chip in chips if chip in points], "placed": bool(chips),
                        "devices": [list(mos) for mos in cell] if cell else None, "wat": used.wat, "result": values})
        result[run["id"]] = own
    return result


def margins(db, data, _profiles):
    """The sites of some wafers. The page asks for a few wafers at a time to show how far it is."""
    rows = vm.wafer_rows(db, data)
    sites = wafer_sites(db, rows, data)
    return {"wafers": [{"source": run["id"], "dies": sorted(db._layout(run["lot"])), "sites": sites[run["id"]]} for run in rows]}


def levels(db, data, profiles, rows):
    """{source: {chip: number}} of the target, and its name and unit.

    A Vmin counts in steps of the sweep: a chip that passes the lowest voltage stands one step below it, one that fails
    at the highest stands one step above. Only the order is used, so no voltage is made up for them.
    """
    name = data["target"]
    if name == YIELD:
        found = {}
        for run in rows:
            flat = die_cats(db, run["id"], run["sha256"], None)
            found[run["id"]] = {(flat[i], flat[i + 1]): 100.0 * (flat[i + 2] <= 4) for i in range(0, len(flat), 3)}
        return found, "%", [], 0
    maps = vm.report(db, {"ids": data["ids"], "monitors": [name], "bits": data.get("bits", 0)}, profiles)["maps"]
    steps = maps[0]["voltages"]
    place = {voltage: index for index, voltage in enumerate(steps)}
    known = {"below": -1, "no-fail": -1, "upper": len(steps)}
    return {item["source"]: {(x, y): place[volt] if status == "vmin" else known[status]
                             for x, y, status, volt, *_ in item["cells"] if status == "vmin" or status in known}
            for item in maps}, "step", steps, sum(cell[2] != "vmin" and cell[2] not in known for item in maps for cell in item["cells"])


def near(levels, area, reach):
    """Mean of the chips of a site: the marked ones, or one chip with those up to so many away. None when fewer than three are known,
    or fewer than there are."""
    area = around(area, reach)
    own = [levels[chip] for chip in area if chip in levels]
    return sum(own) / len(own) if own and len(own) >= min(3, len(area)) else None


def around(area, reach):
    if len(area) != 1:
        return list(map(tuple, area))
    (x, y), = area
    return [(x + dx, y + dy) for dx in range(-reach, reach + 1) for dy in range(-reach, reach + 1)]


def shape(found, steps):
    """Middle and deviation (V) of the Vmin of some chips: the weighted line through their ECDF on a normal scale.

    A chip that passes a voltage has its true Vmin at or below it, so the share at every tested voltage is exact and the
    chips outside of the sweep count too. None with fewer than three voltages between 0 and 100%.
    """
    n, normal, points = len(found), NormalDist(), []
    for step, volt in enumerate(steps):
        share = sum(level <= step for level in found) / n if n else 0
        if 0 < share < 1:
            z = normal.inv_cdf(share)
            points.append((volt, z, normal.pdf(z) ** 2 / (share * (1 - share))))
    if len(points) < 3:
        return None, None
    total = sum(weight for *_, weight in points)
    mv, mz = (sum(point[i] * point[2] for point in points) / total for i in (0, 1))
    slope = sum(w * (v - mv) * (z - mz) for v, z, w in points) / sum(w * (v - mv) ** 2 for v, _, w in points)
    return (mv - mz / slope, 1 / slope) if slope > 0 else (None, None)


def centered(table):
    """Take the mean of its wafer and of its site from every value of a full table [wafer][site]."""
    wide, high = len(table[0]), len(table)
    rows, columns = [sum(row) / wide for row in table], [sum(column) / high for column in zip(*table)]
    middle = sum(rows) / high
    return [[value - rows[i] - columns[j] + middle for j, value in enumerate(row)] for i, row in enumerate(table)]


def local(one, other):
    """Relation of the deviations {(lot, wafer, site): value} that neither the wafer nor the site explains, with its chance."""
    lots = defaultdict(lambda: defaultdict(set))
    for lot, wafer, site in one.keys() & other.keys():
        lots[lot][wafer].add(site)
    pairs, sizes, count, used = [], [0.0, 0.0], 0, 0
    for lot, wafers in sorted(lots.items()):
        # Whole wafers are exchanged, so all of them need the same sites. Wafers with few sites are left out first.
        most = max(map(len, wafers.values()))
        kept = sorted(wafer for wafer, sites in wafers.items() if len(sites) >= .8 * most)
        sites = sorted(set.intersection(*(wafers[wafer] for wafer in kept)))
        if len(kept) < LEAST_WAFERS or len(sites) < LEAST_SITES:
            continue
        # Ranks inside the Lot, so that single outliers do not decide.
        tables = []
        for side in (one, other):
            flat = ranks([side[lot, wafer, site] for wafer in kept for site in sites])
            tables.append(centered([flat[i * len(sites):(i + 1) * len(sites)] for i in range(len(kept))]))
        pairs.append([[sum(a * b for a, b in zip(mine, yours)) for yours in tables[1]] for mine in tables[0]])
        for i, table in enumerate(tables):
            sizes[i] += sum(value * value for row in table for value in row)
        count, used = count + len(kept) * len(sites), used + len(kept)
    result = {"n": count, "wafers": used, "r": None, "chance": None}
    if not pairs or min(sizes) <= 1e-9:
        return result
    total = sum(table[i][i] for table in pairs for i in range(len(table)))
    draw, hits = Random(1), 0
    for _ in range(SHUFFLES):
        moved = 0
        for table in pairs:
            order = list(range(len(table)))
            draw.shuffle(order)
            moved += sum(table[i][j] for i, j in enumerate(order))
        hits += abs(moved) >= abs(total) - 1e-9
    return result | {"r": total / sqrt(sizes[0] * sizes[1]), "chance": (hits + 1) / (SHUFFLES + 1)}


def plain(pairs):
    """The usual r of all points together. Without a verdict: the points of a wafer are no independent samples."""
    n = len(pairs)
    if n < 3:
        return {"n": n, "r": None}
    mx, my = (sum(side) / n for side in zip(*pairs))
    size = sum((x - mx) ** 2 for x, _ in pairs) * sum((y - my) ** 2 for _, y in pairs)
    return {"n": n, "r": sum((x - mx) * (y - my) for x, y in pairs) / sqrt(size) if size > 1e-18 else None}


def summary(values, limits):
    """The usual WAT table of every parameter. Cpk takes the deviation inside the wafers, Ppk that of all sites.

    Ioff spreads over decades, so its Cpk and Ppk are those of its logarithm.
    """
    rows = []
    for key, name, unit, _ in METRICS:
        own = values.get(key)
        if not own:
            continue
        low, target, high = limits.get(key) or (None, None, None)
        found, wafers = list(own.values()), defaultdict(list)
        for (lot, wafer, _), value in own.items():
            wafers[lot, wafer].append(value)
        n, mean = len(found), sum(found) / len(found)

        def spread(groups):
            free = sum(len(group) - 1 for group in groups)
            return sqrt(sum((value - sum(group) / len(group)) ** 2 for group in groups for value in group) / free) if free else None

        means = [sum(group) / len(group) for group in wafers.values()]
        scale = log10 if key.endswith("ioff") else float
        turned = [[scale(value) for value in group] for group in wafers.values()]
        flat = [value for group in turned for value in group]
        middle, borders = sum(flat) / n, [None if limit is None or scale is log10 and limit <= 0 else scale(limit) for limit in (low, high)]

        def capability(sigma):
            rooms = [room for limit, room in ((borders[0], middle - (borders[0] or 0)), (borders[1], (borders[1] or 0) - middle)) if limit is not None]
            return min(rooms) / (3 * sigma) if rooms and sigma else None

        rows.append({"metric": key, "name": name, "unit": unit, "n": n, "mean": mean, "median": median(found), "sigma": spread([found]),
                     "inside": spread(wafers.values()), "between": spread([means]), "min": min(found), "max": max(found),
                     "limits": [low, target, high], "cpk": capability(spread(turned)), "ppk": capability(spread([flat])),
                     "out": None if low is None and high is None else sum((low is not None and value < low) or (high is not None and value > high) for value in found)})
    return rows


def relations(values, target, whole):
    """[{metric, wafers, places, local}] with Holm's correction for the metrics inside each question.

    values: {metric: {(lot, wafer, site): value}}, target: the same for the chips around the site, whole: {(lot, wafer): level}
    """
    rows = []
    for metric, name, unit, _ in METRICS:
        own = values.get(metric)
        if not own:
            continue
        groups, sites = defaultdict(list), defaultdict(lambda: ([], []))
        for (lot, wafer, _), value in own.items():
            groups[lot, wafer].append(value)
        both = own.keys() & target.keys()
        means = {}
        for side, table in enumerate((own, target)):
            shared = defaultdict(list)
            for key in both:
                shared[key[:2]].append(table[key])
            means[side] = {key: sum(found) / len(found) for key, found in shared.items()}
        for key in both:
            for side, table in enumerate((own, target)):
                sites[key[2]][side].append(table[key] - means[side][key[:2]])
        profile = [{("", site): sum(found[side]) / len(found[side]) for site, found in sites.items()} for side in (0, 1)]
        rows.append({"metric": metric, "name": name, "unit": unit, "all": plain([(own[key], target[key]) for key in sorted(both)]),
                     "wafers": relation({key: median(found) for key, found in groups.items()}, whole),
                     "places": relation(*profile), "local": local(own, target)})
    for question in ("wafers", "places", "local"):
        entries = [row[question] for row in rows]
        if question == "local":  # Its n counts sites.
            for entry in entries:
                del entry["wafers"]
        judge(entries)
    return rows


def shape_relations(values, shapes):
    """[{metric, middle, sigma}]: what the median of a wafer has to do with the middle and with the deviation of its Vmin."""
    rows = []
    for metric, name, *_ in METRICS:
        groups = defaultdict(list)
        for (lot, wafer, _), value in values.get(metric, {}).items():
            groups[lot, wafer].append(value)
        if groups:
            middles = {key: median(found) for key, found in groups.items()}
            rows.append({"metric": metric, "name": name, **{part: relation(middles, {key: own[i] for key, own in shapes.items() if own[i] is not None})
                                                            for i, part in enumerate(("middle", "sigma"))}})
    for part in ("middle", "sigma"):
        judge([row[part] for row in rows])
    return rows


def judge(entries):
    for entry in entries:
        entry["n"], entry["result"] = entry.pop("wafers", entry.get("n")), "few"
        if entry["chance"] is not None:
            entry.update(raw=entry["chance"], effect=entry["r"])
    holm(entries)


def metric_values(sites):
    """{metric: value} of one site, or nothing."""
    result = sites["result"]
    if not result:
        return {}
    values = {key: result[key] for key in ("rsnm", "trip", "cr", "pr")}
    for device, mos in zip(("pu", "pg", "pd"), sites["devices"]):
        values.update({f"{device}_{kind}": value for kind, value in zip(("vt", "idsat", "ioff"), mos)})
    return {key: value * FACTORS[key] for key, value in values.items() if value is not None}


def report(db, data, profiles):
    """Zones, relations, the typical cell with what moves it, and its margins down the supply."""
    rows, reach = vm.wafer_rows(db, data), data.get("reach", 1)
    if reach not in (0, 1, 2):
        raise ValueError("Choose the chips around a site.")
    sites = wafer_sites(db, rows, data)
    chips, unit, steps, undecided = levels(db, data, profiles, rows)
    config = wafer_zones.settings(data.get("zones")) or wafer_zones.settings(RINGS)
    zones, name = db.lot_zones({row["lot"] for row in rows}, config), lot_splits.namer(db.folder)
    values, target, whole, points, shapes, spread = defaultdict(dict), {}, {}, [], {}, []
    areas = [defaultdict(list) for _ in wafer_zones.names(config)]
    counts = {"sites": 0, "off": 0, "empty": 0, "unread": 0, "stuck": 0}
    seen = set()
    for run in rows:
        lot, wafer = name(run["lot"], run["version"], run["wafer"]), run["wafer"]
        if (lot, wafer) in seen:
            raise ValueError("A wafer is chosen twice. Keep one run of it.")
        seen.add((lot, wafer))
        own, zone = chips.get(run["id"], {}), zones[run["lot"]]
        if own and sites[run["id"]]:
            whole[lot, wafer] = sum(own.values()) / len(own)
            if steps:
                shapes[lot, wafer] = shape(list(own.values()), steps)
                spread.append([run["id"], len(own), *shapes[lot, wafer]])
        for (x, y), level in own.items():
            if (x, y) in zone:
                areas[zone[x, y]]["target"].append(level)
        for site in sites[run["id"]]:
            counts["sites"] += 1
            found = metric_values(site)
            counts["empty"] += not found
            counts["off"] += not site["chips"]
            if found:
                counts["unread"] += found["rsnm"] <= 0
                counts["stuck"] += found.get("trip", -1) < 0
            key = lot, wafer, site["site"]
            for metric, value in found.items():
                values[metric][key] = value
            level = near(own, site["chips"], reach) if site["chips"] else None
            if level is not None and found:
                target[key] = level
            if site["chips"] and found:
                area = areas[Counter(zone[tuple(chip)] for chip in site["chips"]).most_common(1)[0][0]]
                area["sites"].append(1)
                for metric in ("rsnm", "trip"):
                    if metric in found:
                        area[metric].append(found[metric])
            # With the chips themselves, so that the page can put the sites with a high and a low margin side by side.
            points.append([run["id"], site["site"], level, found,
                           [[*chip, own[chip]] for chip in around(site["chips"], reach) if chip in own] if steps and site["chips"] else []])
    model, _ = model_of(data)
    cells = [(site["devices"], site["wat"]) for own in sites.values() for site in own if site["devices"]]
    typical = None
    if cells:
        middle = tuple(sram_margin.Mos(*(median(known) if (known := [cell[i][k] for cell, _ in cells if cell[i][k] is not None]) else None
                                         for k in range(3))) for i in range(3))
        used = model._replace(wat=median(wat for _, wat in cells))
        typical = {"devices": [list(mos) for mos in middle], "result": sram_margin.margins(*middle, used),
                   "changes": sram_margin.sensitivity(middle, used),
                   "sweep": [[volt, *(sram_margin.margins(*middle, used._replace(vdd=volt))[key] for key in ("rsnm", "trip"))] for volt in VOLTAGES]}
    return {"unit": unit, "steps": steps, "points": points, "counts": counts, "typical": typical,
            "zones": [{"name": text, "sites": len(area["sites"]), "chips": len(area["target"]),
                       **{key: median(area[key]) if area[key] else None for key in ("rsnm", "trip")},
                       "target": shape(area["target"], steps)[0] if steps else sum(area["target"]) / len(area["target"]) if area["target"] else None}
                      for text, area in zip(wafer_zones.names(config), areas)],
            "summary": summary(values, wat_data.specs(db.folder)), "relations": relations(values, target, whole),
            "undecided": undecided, "spread": spread, "shapes": shape_relations(values, shapes) if steps else []}


def cell(db, data, _profiles):
    """The butterfly of one site."""
    run = vm.wafer_rows(db, {"ids": [data["source"]]})[0]
    site = next((row for row in wafer_sites(db, [run], data)[run["id"]] if row["site"] == data["site"]), None)
    if site is None or not site["devices"]:
        raise ValueError("Choose a site with a Vt and an Idsat of every device.")
    model = model_of(data)[0]._replace(wat=site["wat"])
    return {"vdd": model.vdd, **sram_margin.butterfly(*(sram_margin.Mos(*mos) for mos in site["devices"]), model)}
