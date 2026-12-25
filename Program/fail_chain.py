"""Data Chain: every failing chip from its judge test through all voltage sweeps to its fail addresses.

Fail Tree compares the judge test with the Monitors at one voltage. Here the same fail addresses are followed
through every step of every sweep:

sweeps    Scan and March of the Function tests, and the Monitors of Vmin info. Each on its own
at        the highest voltage down to which a sweep has listed at least half of the judge addresses. As in the
          n bit Vmin, an address stays failed at all lower voltages
Vmin      the 0 bit Vmin of Vmin info.
grows     the failure type of FBM info. at every step of the Monitor that repeats the fail best
failures  the place of every failure at the judge test: BLK, WL, BL, IO

A chain is complete when a judge test shows the fail, a Monitor repeats its addresses and none of them is missing.
gap names the first link that is not there. Nothing is filled in.

The Monitors are also checked without any address: the first judge test of the Flow at whose voltage a Monitor
fails gives the Cat this Monitor foresees. It is compared with the Cat of the chip, also for passing chips.
"""
from collections import Counter, defaultdict

import correlation_workspace as correlation
import fail_tree
import fbm_workspace as fbm
import vmin_workspace as vm

BINS = 16  # Per axis of the address distribution.
SIZES = {"BLK": 256, "WL": 1024, "BL": 16, "IO": 16}
CLEAR = .05
PASS, UNKNOWN = 0, -1  # Foreseen Cat.
RANK = ("same", "lower", "unknown", "never", "nodata")
nothing = (), ()


def judge_tests(flow, base):
    """[(TNO, Cat, item)] of the judge tests that list fail bits, in Flow order."""
    cats = {test["tno"]: branch["cat"] for branch in base["cats"] for test in branch["tests"]}
    return [(tno, cats[tno], base["items"][str(tno)]) for tno in dict.fromkeys(row["tno"] for row in flow)
            if tno in cats and base["items"][str(tno)]["kind"] == "bits"]


def function_sweeps(judges):
    """{name: [(voltage, TNOs, part of the sweep)]}, highest voltage first.

    A sweep goes down. A test above a voltage that was already tested stands beside it: the fail bits of the
    lower steps say nothing about it.
    """
    result = {}
    for tno, _, item in judges:
        name = "Retention" if item["role"] == "retention" else next(
            (name for name, tnos in correlation.PATTERNS.items() if tno in tnos), "Scan" if tno in correlation.HARD else "Function")
        result.setdefault(name, {}).setdefault(item["voltage"], []).append(tno)
    for name, steps in result.items():
        lowest, own = None, []
        for voltage, tnos in steps.items():
            own.append((voltage, tnos, lowest is None or voltage < lowest))
            lowest = voltage if lowest is None else min(lowest, voltage)
        result[name] = sorted(own, key=lambda step: -step[0])
    return result


def repeated(evidence, first, steps, voltage, near, cut):
    """[state, voltage, judge addresses listed down to each step] of one sweep.

    first: {address: number of the first step that lists it}. cut: a step is complete or not.
    """
    found = [first[address] for address in evidence if address in first]
    shared = [sum(at <= number for at in found) for number in range(len(steps))]
    at = next((number for number, count in enumerate(shared) if evidence and 2 * count >= len(evidence)), None)
    if at is not None and steps[at] >= voltage - near:
        return "same", steps[at], shared
    # Only what is missing down to the judge voltage could still make it the same.
    until = [number for number, own in enumerate(steps) if own >= voltage - near]
    if not evidence or any(cut[number] for number in (until if at is not None else range(len(steps)))):
        return "unknown", None, shared
    return ("lower", steps[at], shared) if at is not None else ("never", None, shared)


def monitor_line(steps, values, addresses, masks, evidence, voltage, near):
    """One Monitor of one chip: its 0 bit Vmin, its fail bits per step and where it repeats the judge addresses."""
    if all(value is None for value in values):
        return {"state": "nodata", "at": None, "vmin": ["missing", None], "steps": []}
    new, listed = vm.tally(steps, masks)
    status, lowest, *_ = vm.evaluate(steps, values, new, listed, 0)
    volts = [pair[1] for pair, _ in steps]
    counts = [max((values[index] for index, _, _ in tests if values[index] is not None), default=None) for _, tests in steps]
    cut = [any(values[index] is None or values[index] > listed[index] for index, _, _ in tests) for _, tests in steps]
    state, at, shared = repeated(evidence, dict(zip(addresses, fbm.first_steps(steps, masks))), volts, voltage, near, cut)
    return {"state": state, "at": at, "vmin": [status, lowest], "steps": [[*own] for own in zip(volts, counts, shared)]}


def function_line(steps, counts, masks, place, evidence, voltage):
    """The same for Scan or March. Tests at one voltage form one step."""
    values = [max((counts[tno] for tno in tnos if counts.get(tno) is not None), default=None) for _, tnos, _ in steps]
    if all(value is None for value in values):
        return {"state": "nodata", "at": None, "steps": []}
    bits = [sum(1 << place[tno] for tno in tnos) for _, tnos, _ in steps]
    inside = [number for number, step in enumerate(steps) if step[2]]
    first = {}
    for address in evidence:
        number = next((at for at, number in enumerate(inside) if masks[address] & bits[number]), None)
        if number is not None:
            first[address] = number
    listed = [sum(bool(mask & bits[number]) for mask in masks.values()) for number in inside]
    cut = [values[number] is None or values[number] > own for number, own in zip(inside, listed)]
    state, at, shared = repeated(evidence, first, [steps[number][0] for number in inside], voltage, 0, cut)
    running = dict(zip(inside, shared))
    # A step beside the sweep shows only what it lists itself.
    return {"state": state, "at": at, "steps": [
        [step[0], values[number], running[number] if number in running else sum(bool(masks[address] & bits[number]) for address in evidence)]
        for number, step in enumerate(steps)]}


def place_of(kind, area, across):
    """[type, BLK, WL, BL, IO, bits] of a failure. A BL runs through all WLs and a WL through all BLs and IOs: -1 there."""
    cell = sorted(area)[len(area) // 2]
    blk, rest = divmod(cell, fbm.BLOCK)
    wl, column = divmod(rest, fbm.ROW)
    io, bl = divmod(column, 16 if across else 17)
    if fbm.HUGE < kind < fbm.WL:
        wl = -1
    elif fbm.WL <= kind < fbm.FOUR:
        bl = io = -1
    return [kind, blk, wl, bl, io, len(area)]


def foreseen(judges, volts, holds, counts, point):
    """The Cat of the first judge test at whose voltage this Monitor fails. volts: {voltage: TNOs}."""
    for _, cat, item in judges:
        if (item["role"] == "retention") != holds:
            continue
        near = min(volts, key=lambda own: abs(own - item["voltage"]))
        if abs(near - item["voltage"]) > (fail_tree.NEAR if holds else 0) + fail_tree.SAME:
            continue
        values = [counts.get((tno, *point)) for tno in volts[near]]
        if any(values):
            return cat
        if None in values:
            return UNKNOWN
    return PASS


def gap_of(chip, repeat):
    if chip["state"] == "dc":
        return "dc"
    if chip["state"] != "judged":
        return "judge"
    if repeat not in ("same", "lower"):
        return "monitor"
    return "address" if chip["cut"] else None


def report(db, data, profiles):
    """The chain of every failing chip, and per wafer how often every Monitor foresees the Cat."""
    limits, rows, result = fbm.limits_of(data), vm.wafer_rows(db, data), []
    flow = profiles.get(rows[0]["version"], {}).get("rows", [])
    base = fail_tree.branches(flow)
    judges = judge_tests(flow, base)
    functions, groups = function_sweeps(judges), vm.monitor_groups(flow)
    ladders = vm.ladders(groups, groups)
    sweeps = tuple(ladders.values())
    holds = {name: bool(fail_tree.RETENTION.search(name)) for name in ladders}
    volts = {name: defaultdict(list) for name in ladders}
    for name, steps in ladders.items():
        for pair, tests in steps:
            volts[name][pair[1]] += [tno for _, tno, _ in tests]
    needs = defaultdict(set)
    for _, cat, item in judges:
        needs[cat].add((item["voltage"], item["role"] == "retention"))

    def covered(name, wanted):
        """A fail can only be foreseen by a Monitor with a step at its judge voltage."""
        near = (fail_tree.NEAR if holds[name] else 0) + fail_tree.SAME
        return all(kept == holds[name] and any(abs(own - voltage) <= near for own in volts[name]) for voltage, kept in wanted)

    tnos = [*(tno for steps in sweeps for tno in vm.ladder_tnos(steps)), *(tno for tno, _, _ in judges)]
    with db.connection() as conn:
        for row, points, cats, place, masks, chips, _ in fail_tree.walk(db, data, profiles):
            counts = vm.die_counts(conn, row["id"], tnos, points)
            dies = [vm.wafer_addresses(db, row["id"], row["sha256"], sweeps, number) for number in range(len(sweeps))]
            foresee, changes = {name: Counter() for name in ladders}, fbm.changes_of(db, row)
            found = {}
            judged = {(chip["x"], chip["y"]): {(chip["voltage"], base["items"][str(chip["tno"])]["role"] == "retention")}
                      for chip in chips if chip["state"] == "judged"}
            for point, cat in cats.items():
                for name in ladders:
                    # Without its judge test every voltage of the Cat must have a step.
                    if point in points and cat and (cat <= 4 or cat in needs and covered(name, judged.get(point, needs[cat]))):
                        found[name, point] = foreseen(judges, volts[name], holds[name], counts, point)
                        foresee[name][PASS if cat <= 4 else cat, found[name, point]] += 1
            lines = []
            for chip in chips:
                point = chip["x"], chip["y"]
                own = {"x": chip["x"], "y": chip["y"], "function": {}, "monitors": {}, "lead": None, "repeat": "nodata", "grows": [],
                       "failures": [], "foresee": {name: found[name, point] for name in ladders if (name, point) in found}}
                lines.append(own)
                if chip["state"] not in ("judged", "monitor"):
                    own["gap"] = gap_of(chip, None)
                    continue
                addresses = masks[point]
                evidence, voltage = fail_tree.evidence_of(chip, addresses, place), chip["voltage"]
                values = {tno: counts[tno, *point] for tno in tnos if (tno, *point) in counts}
                kept = bool(chip["tno"]) and base["items"][str(chip["tno"])]["role"] == "retention" or chip["cat"] in {
                    cat for _, cat, item in judges if item["role"] == "retention"} and chip["state"] == "monitor"
                for name, steps in functions.items():
                    if (name == "Retention") == kept:
                        own["function"][name] = function_line(steps, values, addresses, place, evidence, voltage)
                near = fail_tree.NEAR if kept else fail_tree.SAME
                for number, (name, steps) in enumerate(ladders.items()):
                    if holds[name] == kept:
                        own["monitors"][name] = monitor_line(steps, [values.get(tno) for tno in vm.ladder_tnos(steps)],
                                                             *dies[number].get(point, nothing), evidence, voltage, near)
                if own["monitors"]:
                    # The Monitor that repeats the fail first and with the most of its addresses.
                    lead = min(own["monitors"], key=lambda name: (
                        RANK.index(own["monitors"][name]["state"]), -(own["monitors"][name]["at"] or 0) if own["monitors"][name]["state"] == "lower" else 0,
                        -max((step[2] for step in own["monitors"][name]["steps"] if step[0] >= voltage - near), default=0)))
                    own["repeat"] = own["monitors"][lead]["state"]
                    if own["repeat"] in ("same", "lower"):
                        own["lead"], steps = lead, ladders[lead]
                        kinds = fbm.chip_steps(steps, [values.get(tno) for tno in vm.ladder_tnos(steps)],
                                               *dies[list(ladders).index(lead)].get(point, nothing), limits, changes.get(point, ()))
                        own["grows"] = [None if step is None else [min(step[1], default=None), step[0]] for step in kinds]
                own["failures"] = [place_of(kind, area, limits[-1]) for kind, area, _ in
                                   fbm.sorted_types([fbm.position(address, limits[-1]) for address in evidence], limits, changes.get(point, ()))]
                own["gap"] = gap_of(chip, own["repeat"])
            result.append({"source": row["id"], "chips": lines,
                           "foresee": {name: [[*pair, count] for pair, count in sorted(own.items())] for name, own in foresee.items()}})
    return {"wafers": result, "functions": {name: [step[0] for step in steps] for name, steps in functions.items()},
            "monitors": {name: [pair[1] for pair, _ in steps] for name, steps in ladders.items()},
            "judges": [[cat, item["voltage"], item["role"] == "retention"] for _, cat, item in judges]}


def tails(chances):
    """[chance that at least 0, 1, 2, ... of these independent events happen]."""
    ways = [1.0]
    for chance in chances:
        ways = [stay * (1 - chance) + come * chance for stay, come in zip([*ways, 0.0], [0.0, *ways])]
    result = [0.0]
    for way in reversed(ways):
        result.append(result[-1] + way)
    return [min(1.0, own) for own in result[:0:-1]]


def spread(data):
    """Where the failures of these chips lie. chips: per chip its failures [type, BLK, WL, BL, IO, bits].

    A chip counts once per place, however many failures it has there. The chance tells how often chips with
    as many failures, spread evenly, would meet in one place this often. All places share one correction.
    """
    chips, axes = [[[int(value) for value in own] for own in chip] for chip in data["chips"]], []
    for number, (name, size) in enumerate(SIZES.items(), 1):
        own = [[failure[number] * BINS // size for failure in chip if failure[number] >= 0] for chip in chips]
        own = [bins for bins in own if bins]
        hits = Counter(place for bins in own for place in set(bins))
        chances = [1 - (1 - 1 / BINS) ** len(bins) for bins in own]
        least = tails(chances)
        axes.append({"name": name, "wide": size // BINS, "chips": len(own), "failures": sum(map(len, own)), "expected": sum(chances),
                     "bins": [[hits[place], min(1.0, least[hits[place]] * BINS * len(SIZES)) if hits[place] > sum(chances) else 1.0]
                              for place in range(BINS)]})
    places, repeats, expected = defaultdict(set), [], 0.0
    amounts = defaultdict(Counter)
    for number, chip in enumerate(chips):
        for failure in chip:
            key = tuple(failure[1:5])
            places[key].add(number)
            amounts[tuple(value < 0 for value in key)][number] += 1
    for line, own in amounts.items():
        room = 1
        for skipped, size in zip(line, SIZES.values()):
            room *= 1 if skipped else size
        expected += (sum(own.values()) ** 2 - sum(count * count for count in own.values())) / 2 / room
    repeats = sorted(([*key, sorted(own)] for key, own in places.items() if len(own) > 1), key=lambda row: (-len(row[4]), row[:4]))
    return {"axes": axes, "clear": CLEAR, "repeats": repeats[:200], "repeated": len(repeats), "expected": expected}
