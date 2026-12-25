"""Address failure types (FBM) per chip and voltage.

The fail bits of a chip are all distinct bits that have failed down to a voltage,
as in the n bit Vmin. They are sorted into types, largest first, and every bit
belongs to one failure only:

Huge-Bits  a compact connected area at the Huge limit: less than twice as long as wide and at least 40 % filled. WL failures side by side
           are no Huge-Bits in each IO they cross
BL, WL     a line of one BLK with enough fail bits, also when they are not consecutive: a BL
           belongs to one IO, a WL runs through all of them. Longest first. Many lines one way
           also fill the crossing ones, so half the limit must not be on a line found before
Huge-Bits  what is left and connected over several WL and BL, at the Huge limit
           Whole: nearly all bits of the line fail. Partial: more than half of its fail bits
           lie in one section that is at least 80 % filled. Scattered: every other line
4-Bits     2 x 2, 2-Bits (V) on one BL, 2-Bits (H) on one WL, 1-Bit alone
Others     every other connected shape

Bits are connected when they share a side inside one BLK. The numbers of WL and BL
are taken as their physical order. Neighbouring IOs are only connected on request.

Every test with FCNTD can be sorted. The fail bits of a sweep add up from step to step: a Monitor, or the
tests of one pattern down the voltages. The tester keeps fail addresses until an AFM Reset, see sweep_kind().
A test chosen on its own is sorted with the addresses it lists.

A type can be changed by hand, see fbm_changes. Every page takes its types from sorted_types(), so they all follow.
"""
from collections import Counter, defaultdict
from heapq import heapify, heappop, heappush
import re

import fbm_changes
import vmin_workspace as vm
from lot_database import pack_address, unpack_address


# Also the order in which one type stands for a chip on the wafer map.
TYPES = ("Huge-Bits", "BL Whole", "BL Partial", "BL Scattered", "WL Whole", "WL Partial", "WL Scattered",
         "4-Bits", "2-Bits (V)", "2-Bits (H)", "Others", "1-Bit")
HUGE, FOUR, TWO_V, TWO_H, OTHERS, ONE = 0, 7, 8, 9, 10, 11
BL, WL, WHOLE, PARTIAL, SCATTERED = 1, 4, 0, 1, 2  # A line type is BL or WL plus its part.
LENGTH = {BL: 1024, WL: 256}
DEFAULTS = {"wl": 8, "bl": 8, "huge": 16, "whole": 90, "across": False}
RANGES = {"wl": (2, 256), "bl": (2, 1024), "huge": (5, 262144),  # 2 x 2 is always 4-Bits.
          "whole": (51, 100)}  # Percent.
ROW = 273  # One WL: 16 IO of 17 columns and a free column, so its ends never touch the next WL.
BLOCK = 1025 * ROW  # A free WL keeps the BLKs apart.
LONGEST, FILLED = 2, 40  # Percent. A crossing BL and WL fill far less of their area, side by side lines are longer.
DENSE = 80  # Percent of a section that belongs to a partial line.
MOST_FAILURES = 20000  # Listed for one chip.


def limits_of(data):
    limits = {**DEFAULTS, **(data.get("limits") or {})}
    for name, (least, most) in RANGES.items():
        if type(limits[name]) is not int or not least <= limits[name] <= most:
            raise ValueError("Check the Address Failure Type limits in Setting.")
    if type(limits["across"]) is not bool:
        raise ValueError("Check the Address Failure Type limits in Setting.")
    return limits["wl"], limits["bl"], limits["huge"], limits["whole"], limits["across"]


def position(address, across):
    blk, wl, bl, io = unpack_address(address)
    return blk * BLOCK + wl * ROW + io * (16 if across else 17) + bl


def connected(cells):
    left, areas = set(cells), []
    while left:
        area = [left.pop()]
        for cell in area:
            for near in (cell - ROW, cell - 1, cell + 1, cell + ROW):
                if near in left:
                    left.remove(near)
                    area.append(near)
        areas.append(area)
    return areas


def slice_of_wls(area, on_wl, wl_limit):
    """Tell whether at least half of an area lies on failing WLs that are mostly outside of it."""
    own = Counter(cell // ROW for cell in area)
    return 2 * sum(count for wl, count in own.items() if on_wl[wl] >= wl_limit and 2 * count < on_wl[wl]) >= len(area)


def part_of(kind, cells, whole, across):
    """Tell how the fail bits of a BL or WL are spread over its length."""
    if 100 * len(cells) >= whole * LENGTH[kind]:
        return WHOLE
    if kind == BL:
        places = sorted(cell // ROW for cell in cells)
    else:
        columns = sorted(cell % ROW for cell in cells)
        places = columns if across else [column - column // 17 for column in columns]
    most = len(places) // 2 + 1
    if any(100 * most >= DENSE * (last - first + 1) for first, last in zip(places, places[most - 1:])):
        return PARTIAL
    return SCATTERED


def lines_of(cells, wl_limit, bl_limit, whole, across):
    """Return [type, cells] of the BL and WL failures and the cells left over. A crossing counts once."""
    lines = defaultdict(set)
    for cell in cells:
        lines[BL, cell // BLOCK, cell % ROW].add(cell)
        lines[WL, cell // BLOCK, cell // ROW].add(cell)
    limit = {BL: bl_limit, WL: wl_limit}
    lines = {line: found for line, found in lines.items() if len(found) >= limit[line[0]]}
    waiting, failures, left = [(-len(found), line) for line, found in lines.items()], [], set(cells)
    heapify(waiting)
    while waiting:
        size, line = heappop(waiting)
        found = lines[line] & left
        if 2 * len(found) < limit[line[0]]:
            continue
        if len(found) < -size:
            heappush(waiting, (-len(found), line))
            continue
        failures.append([line[0] + part_of(line[0], lines[line], whole, across), list(found)])
        left -= found
    return failures, left


def compact(area):
    rows, columns = {cell // ROW for cell in area}, {cell % ROW for cell in area}
    height, width = max(rows) - min(rows) + 1, max(columns) - min(columns) + 1
    return max(height, width) < LONGEST * min(height, width) and 100 * len(area) >= FILLED * height * width


def shape(area, huge):
    size, first, last = len(area), min(area), max(area)
    if size == 1:
        return ONE
    if size == 2:
        return TWO_H if last - first == 1 else TWO_V
    if size == 4 and set(area) == {first, first + 1, first + ROW, first + ROW + 1}:
        return FOUR
    if size >= huge and len({cell // ROW for cell in area}) > 1 and len({cell % ROW for cell in area}) > 1:
        return HUGE
    return OTHERS


def classify(cells, wl_limit, bl_limit, huge, whole=DEFAULTS["whole"], across=False):
    """Return [type, cells] for every failure. Each cell is in exactly one of them."""
    failures, left, on_wl = [], [], Counter(cell // ROW for cell in cells) if len(cells) >= huge else {}
    for area in connected(cells):
        if len(area) >= huge and compact(area) and not slice_of_wls(area, on_wl, wl_limit):
            failures.append([HUGE, area])
        else:
            left += area
    lines, rest = lines_of(left, wl_limit, bl_limit, whole, across)
    return failures + lines + [[shape(area, huge), area] for area in connected(rest)]


# Instead of a type: the bits are sorted again without the types up to this one. The names are kept in the file.
SPLIT, NO_HUGE = "Split", "No Huge-Bits"  # SPLIT: without Huge-Bits, BL and WL. NO_HUGE: without Huge-Bits only.
AGAIN = SPLIT, NO_HUGE


def changes_of(db, row):
    """{(x, y): [(type or one of AGAIN, fail addresses)]} changed by hand on one wafer: AGAIN first."""
    return {point: ordered(own) for point, own in fbm_changes.of_wafer(db.folder, row["sha256"]).items()}


def ordered(changes):
    """What is sorted again comes first, from the whole to its parts. Chosen types then go from the parts to the whole."""
    again = [(kind, bits) for bits, kind in changes.items() if kind in AGAIN]
    types = [(TYPES.index(kind), bits) for bits, kind in changes.items() if kind in TYPES]
    return sorted(again, key=lambda change: -len(change[1])) + sorted(types, key=lambda change: len(change[1]))


def sort_again(level, cells, limits):
    """[type, cells] without Huge-Bits and, with SPLIT, without BL and WL. A large area left is Others then."""
    lines, left = lines_of(cells, limits[0], limits[1], *limits[3:]) if level == NO_HUGE else ([], cells)
    return lines + [[shape(area, float("inf")), area] for area in connected(left)]


def sorted_types(cells, limits, changes=()):
    """[type, cells, automatic types] of every failure. The last one is None unless the type was changed by hand.

    A change applies where its fail bits are one or more whole failures. With further bits it is another failure.
    """
    automatic = classify(cells, *limits)
    result = [[kind, area, False] for kind, area in automatic]
    for kind, addresses in changes:
        own = {position(address, limits[-1]) for address in addresses}
        inside = [row for row in result if own.issuperset(row[1])]
        if sum(len(area) for _, area, _ in inside) == len(own):
            parts = sort_again(kind, own, limits) if kind in AGAIN else [[kind, list(own)]]
            result = [row for row in result if not own.issuperset(row[1])] + [[*part, True] for part in parts]
    if changes:
        home = {cell: number for number, (_, area) in enumerate(automatic) for cell in area}
    return [[kind, area, Counter(automatic[number][0] for number in {home[cell] for cell in area}) if by_hand else None]
            for kind, area, by_hand in result]


def first_steps(steps, masks):
    step_of = [step for step, (_, tests) in enumerate(steps) for _ in tests]
    return [step_of[(mask & -mask).bit_length() - 1] for mask in masks]


def chip_steps(steps, counts, addresses, masks, limits, changes=()):
    """Per voltage step: None without data, or [incomplete, {type: [failures, bits]}], and the number changed by hand if there is any."""
    across = limits[-1]
    new, listed = vm.tally(steps, masks)
    cells, firsts = [position(address, across) for address in addresses], first_steps(steps, masks)
    result, known, found, lost, by_hand = [], 0, {}, False, 0
    for number, total in enumerate(vm.bounds(steps, counts, new, listed)):
        lost = lost or total is None
        if lost:
            result.append(None)
            continue
        if new[number]:
            known += new[number]
            found = defaultdict(lambda: [0, 0])
            by_hand = 0
            for kind, area, was in sorted_types([cell for cell, first in zip(cells, firsts) if first <= number], limits, changes):
                found[kind][0] += 1
                found[kind][1] += len(area)
                by_hand += was is not None
            found = dict(found)
        result.append([total[1] > known, found, *([by_hand] if by_hand else [])])
    return result


def choice_of(data):
    """The chosen failure types with their limits, or None if every fail bit counts."""
    only = data.get("only")
    if not only:
        return None
    kinds = only.get("types")
    if not isinstance(kinds, list) or not kinds or any(kind not in TYPES for kind in kinds):
        raise ValueError("Select failure types from the list.")
    return {TYPES.index(kind) for kind in kinds}, limits_of(only)


def short_names(kinds):
    """Names for a file: all parts of a line together, and only the number of many types."""
    names = [name for name in TYPES if name in kinds]
    for line in ("BL", "WL"):
        parts = [name for name in names if name.startswith(line + " ")]
        if len(parts) == 3:
            names[names.index(parts[0]):names.index(parts[2]) + 1] = [line]
    return ", ".join(names) if len(names) <= 3 else f"{len(names)} types"


def type_bits(steps, counts, addresses, masks, choice, changes=()):
    """Per address: True if its failure has a chosen type, False if not, None if this is not known.

    A bit can grow into a larger failure at a lower voltage, so every BLK is sorted once, at the
    lowest voltage down to which its addresses are complete. A test lists its addresses from BLK 0
    up, so all BLKs before the last listed one are complete when the address output limit is reached.
    """
    kinds, limits = choice
    _, listed = vm.tally(steps, masks)
    last = [0] * len(listed)
    for address, mask in zip(addresses, masks):
        blk = unpack_address(address)[0]
        for index in range(len(last)):
            if mask >> index & 1 and blk > last[index]:
                last[index] = blk
    complete, until = [], BLOCK
    for _, tests in steps:
        for index, _, _ in tests:
            if counts[index] is None:
                until = 0
            elif counts[index] > listed[index]:
                until = min(until, last[index])
        complete.append(until)
    cells = [position(address, limits[-1]) for address in addresses]
    known = [cell for cell, first in zip(cells, first_steps(steps, masks)) if cell // BLOCK < complete[first]]
    chosen = {cell for kind, area, _ in sorted_types(known, limits, changes) if kind in kinds for cell in area}
    known = set(known)
    return [cell in chosen if cell in known else None for cell in cells]


def type_totals(steps, counts, masks, flags):
    """Like vm.bounds(), for the fail bits of the chosen types only: their lowest and highest possible number so far."""
    low = high = 0
    _, listed = vm.tally(steps, masks)
    chosen, unknown = ([0] * len(steps) for _ in range(2))
    for first, flag in zip(first_steps(steps, masks), flags):
        if flag is None:
            unknown[first] += 1
        elif flag:
            chosen[first] += 1
    for number, (_, tests) in enumerate(steps):
        if any(counts[index] is None for index, _, _ in tests):
            yield None
            continue
        low += chosen[number]
        high += unknown[number] + sum(max(0, counts[index] - listed[index]) for index, _, _ in tests)
        yield low, low + high


def voltage_steps(steps):
    return [[*pair, [tno for _, tno, _ in tests]] for pair, tests in steps]


# The tests that list the address of a fail bit. They are the default of the Item menu.
ADDRESS_TESTS = frozenset(tno for first, last in (
    (240, 240), (246, 250), (260, 260), (266, 270), (280, 290), (350, 360), (370, 380), (390, 390), (394, 394),
    (410, 418), (430, 433), (435, 437), (456, 462), (468, 471), (480, 482), (500, 505), (520, 522), (540, 542),
    (560, 562), (570, 572), (598, 598), (706, 711), (723, 728), (743, 748), (763, 768), (773, 778), (783, 788),
    (850, 850), (856, 860), (870, 870)) for tno in range(first, last + 1))

SINGLE = re.compile(r"TNO (\d+)")
NO_GROUP = "Not in the Test Flow"


def fail_tests(rows):
    """The rows that count fail bits at a voltage, without currents and the results made from other tests."""
    for row in rows:
        text = f"{row.get('type') or ''} {row['name']}"
        if (row.get("test_cat", "Fail Bit Count") == "Fail Bit Count" and None not in (row.get("vdd"), row.get("vddc"))
                and not vm.PASS_CAT.search(text) and not vm.VMIN_NAME.search(text) and not re.search(r"\bISB|\bLEAK", text, re.I)):
            yield row


def pattern_of(row):
    """The test name without the voltage it is tested at, such as WAS_0.72v at 0.72 V."""
    name = " ".join(row["name"].split())
    for found in re.finditer(r"[ _-]?(\d+\.\d+)v?", name):
        if float(found[1]) == row["vddc"]:
            return name[:found.start()] + name[found.end():]
    return name


def stage_of(row):
    """The Flow names the voltage in its groups, such as Function (Typ) and Function (-10%). It is not part of the stage."""
    return " ".join(re.sub(r"[(].*?[)]", "", row.get("type") or "").split()) or NO_GROUP


def reset_sections(rows):
    """Tests that share their fail addresses: they are kept from test to test until an AFM Reset. None if the Flow has no reset."""
    sections = [[]]
    if not any(row.get("afm_reset") for row in rows):
        return None
    counted = {row["tno"] for row in fail_tests(rows)}
    for row in rows:
        if row.get("afm_reset"):
            sections.append([])
        if row["tno"] in counted:
            sections[-1].append(row)
    return sections


def pattern_sweeps(rows):
    """Tests of one stage and pattern outside the Monitor sweeps, highest voltage first: {name: {(vdd, vddc): [(TNO, vddit)]}}.

    As in the Data Chain a sweep goes down: a test at a voltage that is not below all earlier ones, such as March at
    1.26 V, stays on its own.
    """
    monitors, result = vm.monitor_groups(rows), {}
    for row in fail_tests(rows):
        if row.get("type") in monitors:
            continue
        steps = result.setdefault(f"{stage_of(row)} · {pattern_of(row)}", {})
        if not steps or row["vddc"] < min(vddc for _, vddc in steps):
            steps[row["vdd"], row["vddc"]] = [(row["tno"], row.get("vddit"))]
    return {name: steps for name, steps in result.items() if len(steps) >= 2}


def joint_sweeps(rows):
    """Patterns tested in turn from an AFM Reset down the voltages, read together.

    Without a reset in between no pattern can be told from the ones before it, but all of them together can.
    """
    result = {}
    for tests in reset_sections(rows) or ():
        patterns, steps, lowest = [], {}, None
        for row in tests:
            name = pattern_of(row)
            if lowest is not None and (row["vddc"] > lowest or name not in patterns and len(steps) > 1 or name not in patterns and row["vddc"] < lowest):
                break
            if name not in patterns:
                patterns.append(name)
            steps.setdefault((row["vdd"], row["vddc"]), []).append((row["tno"], row.get("vddit")))
            lowest = row["vddc"]
        if len(patterns) >= 2 and len(steps) >= 2:
            result[f"{stage_of(tests[0])} · {' + '.join(patterns)}"] = steps
    return result


def sweep_kind(sections, stations):
    """reset: every test starts after an AFM Reset. own: some do not, but only fails of this sweep are kept.

    shared: also the fails of other patterns are kept. Empty: the Flow has no AFM Reset, so it does not tell.
    """
    if sections is None:
        return ""
    own, used = {tno for tests in stations.values() for tno, _ in tests}, 0
    for tests in sections:
        places = [place for place, row in enumerate(tests) if row["tno"] in own]
        used += bool(places)
        if places and any(row["tno"] not in own for row in tests[:places[-1]]):
            return "shared"
    return "reset" if used == len(own) else "own"


def fail_bit_sweeps(rows):
    """The sweeps with one test at each voltage, highest first: [name, Monitor or not, sweep_kind(), [[TNO, VDDC]]]."""
    monitors, sections = vm.monitor_groups(rows), reset_sections(rows)
    return [[name, name in monitors, sweep_kind(sections, stations),
             [[tests[0][0], vddc] for (_, vddc), tests in sorted(stations.items(), key=lambda step: step[0][::-1], reverse=True)]]
            for name, stations in (monitors | pattern_sweeps(rows)).items() if all(len(tests) == 1 for tests in stations.values())]


def counted_tests(conn, source):
    """Numbers of the tests of a wafer that have FCNTD or FBC by BLK."""
    return {tno for tno, in conn.execute("SELECT tno FROM series WHERE source=? AND kind IN ('FBC','FBC by BLK')", (source,))}


def single_tests(rows, tnos):
    """Tests with FCNTD outside the Monitor sweeps, in Flow order: {tno: (group, name, its one step)}."""
    swept = {tno for stations in vm.monitor_groups(rows).values() for tests in stations.values() for tno, _ in tests}
    flow = {row["tno"]: row for row in rows}
    left = tnos - swept
    result = {}
    for tno in [tno for tno in flow if tno in left] + sorted(left - flow.keys()):
        row = flow.get(tno, {})
        step = (row.get("vdd"), row.get("vddc")), ((0, tno, row.get("vddit")),)
        result[tno] = row.get("type") or NO_GROUP, row.get("name") or "", (step,)
    return result


def catalog(db, profiles):
    """The wafers with everything that can be sorted: sweeps per version, single tests per version and stage.

    A sweep is [name, Monitor or not, sweep_kind()]. A test of a sweep that is no Monitor is also a single test.
    The last value of a test tells whether it is an address test. "other" names the Monitors without one, and "absent" the address tests of the Flow that no wafer has. A Flow with other numbers has no address tests to
    go by, so everything in it counts as one.
    """
    result, found = vm.catalog(db, profiles) | {"sweeps": {}, "tests": {}, "absent": {}, "other": {}}, {}
    known = {version: ADDRESS_TESTS.intersection(row["tno"] for row in profile["rows"]) for version, profile in profiles.items()}
    for version, profile in profiles.items():
        monitors, others = vm.monitor_groups(profile["rows"]), joint_sweeps(profile["rows"]) | pattern_sweeps(profile["rows"])
        sections = reset_sections(profile["rows"])
        # Without an address there is nothing to add up from step to step.
        others = {name: stations for name, stations in others.items() if not known[version]
                  or all(tno in known[version] for tests in stations.values() for tno, _ in tests)}
        result["sweeps"][version] = [[name, name in monitors, sweep_kind(sections, stations)] for name, stations in (monitors | others).items()]
        result["other"][version] = [name for name, stations in monitors.items()
            if known[version] and not any(tno in known[version] for tests in stations.values() for tno, _ in tests)]
    if result["sources"]:
        with db.connection() as conn:
            for row in result["sources"]:
                found.setdefault((row["scope"], row["version"]), set()).update(counted_tests(conn, row["id"]))
    for (scope, version), tnos in found.items():
        rows, listed = profiles.get(version, {}).get("rows", []), known.get(version)
        items = [[tno, group, name, steps[0][0][1]] for tno, (group, name, steps) in single_tests(rows, tnos | (listed or set())).items()]
        result["tests"][scope] = [[*item, not listed or item[0] in listed] for item in items if item[0] in tnos]
        result["absent"][scope] = [item for item in items if item[0] not in tnos]
    return result


def selection(db, data, profiles):
    """Return the wafers, the voltage steps and, per wafer, all sweeps read together with the number of the chosen one."""
    name = data.get("monitor")
    single = SINGLE.fullmatch(name) if isinstance(name, str) else None
    if not single:
        rows = vm.wafer_rows(db, data)
        flow = profiles.get(rows[0]["version"], {}).get("rows", [])
        joint, patterns = joint_sweeps(flow), pattern_sweeps(flow)
        if name in joint or name in patterns:
            # One archive pass serves every sweep of one pattern. A joint sweep has the same tests, so it is read alone.
            sweeps = vm.ladders([name], joint) if name in joint else vm.ladders(patterns, patterns)
            return rows, sweeps[name], {row["id"]: (tuple(sweeps.values()), list(sweeps).index(name)) for row in rows}
        rows, selected, _, order, sweeps = vm.selection(db, {**data, "bits": 0, "monitors": [name]}, profiles)
        return rows, selected[name], {row["id"]: (sweeps, order[name]) for row in rows}
    rows, tno = vm.wafer_rows(db, data), int(single[1])
    flow, found = profiles.get(rows[0]["version"], {}).get("rows", []), {}
    with db.connection() as conn:
        for row in rows:
            found[row["id"]] = single_tests(flow, counted_tests(conn, row["id"]))
    chosen = next((tests[tno] for tests in found.values() if tno in tests), None)
    if chosen is None:
        raise ValueError(f"The selected wafers have no FCNTD for TNO {tno}.")
    reads = {}
    for source, tests in found.items():
        # One archive pass serves the whole Flow group. A wafer without this test has no number for it.
        group = {number: steps for number, (name, _, steps) in tests.items() if name == chosen[0]}
        reads[source] = tuple(group.values()), list(group).index(tno) if tno in group else -1
    return rows, chosen[2], reads


def report(db, data, profiles):
    """Count the failure types of every chip at every voltage step of one sweep, or of one other test."""
    limits = limits_of(data)
    rows, steps, reads = selection(db, data, profiles)
    tnos, result = vm.ladder_tnos(steps), []
    with db.connection() as conn:
        for row in rows:
            sweeps, number = reads[row["id"]]
            points, _ = vm.tallies(db, row["id"], row["sha256"], sweeps)
            dies = vm.wafer_addresses(db, row["id"], row["sha256"], sweeps, number) if number >= 0 else {}
            counts, changes = vm.die_counts(conn, row["id"], tnos, points), changes_of(db, row)
            result.append({"source": row["id"], "cells": [
                [x, y, chip_steps(steps, [counts.get((tno, x, y)) for tno in tnos], *dies.get((x, y), ((), ())), limits, changes.get((x, y), ()))]
                for x, y in sorted(points)]})
    return {"types": TYPES, "steps": voltage_steps(steps), "maps": result}


def read_chip(db, data, profiles):
    """The wafer, steps, FCNTD, addresses, masks, limits and voltage step of one chip."""
    limits, number = limits_of(data), data.get("step")
    rows, steps, reads = selection(db, data, profiles)
    point = data.get("x"), data.get("y")
    if len(rows) != 1 or type(number) is not int or not 0 <= number < len(steps):
        raise ValueError("Select one chip from a wafer map.")
    row, tnos = rows[0], vm.ladder_tnos(steps)
    sweeps, monitor = reads[row["id"]]
    points, _ = vm.tallies(db, row["id"], row["sha256"], sweeps)
    if point not in points:
        raise ValueError("The chip is outside the selected wafer.")
    addresses, masks = vm.die_addresses(db, row["id"], row["sha256"], sweeps, (monitor, *point))
    with db.connection() as conn:
        found = vm.die_counts(conn, row["id"], tnos, {point})
    return row, steps, [found.get((tno, *point)) for tno in tnos], addresses, masks, limits, number


def chip(db, data, profiles):
    """List the failures of one chip at one voltage step, largest first, with their addresses.

    A failure changed by hand also has its automatic types: [type, addresses, [[type, failures], ...]].
    """
    row, steps, counts, addresses, masks, limits, number = read_chip(db, data, profiles)
    tnos, changes = vm.ladder_tnos(steps), changes_of(db, row).get((data["x"], data["y"]), ())
    at = {position(address, limits[-1]): list(unpack_address(address))
          for address, first in zip(addresses, first_steps(steps, masks)) if first <= number}
    failures = sorted(([kind, sorted(area), was] for kind, area, was in sorted_types(at, limits, changes)),
                      key=lambda row: (row[0], -len(row[1]), row[1][0]))
    _, listed = vm.tally(steps, masks)
    return {"types": TYPES, "steps": voltage_steps(steps), "summary": chip_steps(steps, counts, addresses, masks, limits, changes),
            "total": len(failures), "failures": [[kind, [at[cell] for cell in area], *([sorted(was.items())] if was else [])]
                                                for kind, area, was in failures[:MOST_FAILURES]],
            "incomplete": [[tno, listed[index], counts[index]] for index, tno in enumerate(tnos)
                           if counts[index] is not None and counts[index] > listed[index]]}


def same_failure(bits, failures):
    """The whole failures of another voltage that are mostly these bits, if they hold at least half of them."""
    own = [area for area in failures if 2 * len(bits & area) >= len(area)]
    found = frozenset().union(*own)
    return found if found and 2 * len(bits & found) >= len(bits) else None


def change(db, data, profiles):
    """Give failures of one chip another type and return the chip as chip() does.

    type: a type, SPLIT to sort Huge-Bits, BL and WL again without their type, or None for the automatic types.
    failures: the fail bits [BLK, WL, BL, IO] of each. one: they are one failure. every: also at the other voltages.
    """
    kind, groups = data.get("type"), data.get("failures")
    if kind not in (None, SPLIT, *TYPES) or not isinstance(groups, list) or not groups or not all(groups):
        raise ValueError("Select a failure and its type from the lists.")
    row, steps, _, addresses, masks, limits, number = read_chip(db, data, profiles)
    groups = [frozenset(pack_address(*bit) for bit in group) for group in groups]
    if data.get("one"):
        groups = [frozenset().union(*groups)]
        if len({unpack_address(address)[0] for address in groups[0]}) > 1:
            raise ValueError("Only failures of the same BLK can be one failure.")
    firsts, add, drop, before = first_steps(steps, masks), {}, set(), None
    point = data["x"], data["y"]
    saved = fbm_changes.of_wafer(db.folder, row["sha256"]).get(point, {})
    splits, levels = {bits: own for bits, own in saved.items() if own in AGAIN}, {}
    for step in [number, *(range(len(steps)) if data.get("every") else ())]:
        at = {position(address, limits[-1]): address for address, first in zip(addresses, firsts) if first <= step}
        if len(at) == before:
            continue
        before = len(at)
        listed = lambda changes: [(own, frozenset(at[cell] for cell in area)) for own, area, _ in sorted_types(at, limits, ordered(changes))]
        automatic, parts = listed({}), listed(splits)
        whole = lambda bits, failures: sum(len(area) for _, area in failures if area <= bits) == len(bits)
        if step == number:
            if not all(whole(group, parts) for group in groups):
                raise ValueError("The failures have changed. Click the chip again.")
            if kind == SPLIT:
                now = {bits: own for own, bits in listed(saved)}
                if any(now.get(group, FOUR) >= FOUR for group in groups):
                    raise ValueError("Only Huge-Bits, BL and WL can be sorted again.")
                levels = {group: NO_HUGE if now[group] == HUGE else SPLIT for group in groups}
            if kind is None:  # A part only goes back together with all that was sorted again.
                groups = [group.union(*(line for line in splits if line & group and whole(line, automatic))) for group in groups]
        for group in groups:
            bits = group if step == number else same_failure(group, [area for _, area in (automatic if kind is None else parts)])
            if bits is None:
                continue
            if kind is None:
                drop.update(own for own in saved if own <= bits and whole(own, parts))
            elif kind == SPLIT:
                inside = lambda changes: {(own, area) for own, area in listed(changes) if area <= bits}
                rest = {own: level for own, level in splits.items() if own != bits}
                if inside({**rest, bits: levels[group]}) == inside(rest):
                    drop.add(bits)  # Sorted like this without a change.
                else:
                    add[bits] = levels[group]
            elif (TYPES.index(kind), bits) in automatic:
                drop.add(bits)  # This is its automatic type.
            elif (TYPES.index(kind), bits) not in parts:
                add[bits] = kind
            elif bits not in splits:
                drop.add(bits)
    fbm_changes.save(db.folder, row["sha256"], point, add, drop)
    return chip(db, data, profiles)
