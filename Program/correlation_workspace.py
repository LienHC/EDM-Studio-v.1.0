"""Function to Monitor correlation: which Monitor also fails at the address of a Function fail.

A chip has four counts. Every Function fail address is looked up in the addresses of two sides, A and B.
Each side holds one or more Monitors of the same wafer run, at any of their voltages:

only A lists the address, only B lists it, both list it, neither lists it.

With R-Low pBL as A and W-Low pBL as B these are Read Fail, Write Fail, Write&Read Fail and
No monitor item Fail. An address is the same X, Y, BLK, WL, BL and IO. It counts once, however many tests list it.
Only the BLKs that the Pattern itself found are used: they fail at its last test, pass the Hard Fail tests
(those fails are defects; the Stop Sign says which test is the last of them) and pass the last test of every earlier Pattern. In WT2 and WT3 they also pass
every Hard Fail and Function test of the earlier WTs. So Scan and March never share a BLK, and Scan + March
is their sum.
"""
from lot_database import VECTOR, raw_vector, unpack_address
import vmin_workspace as vm
from yield_table import archived, catalog as source_catalog


ONLY_A, ONLY_B, BOTH, NONE = range(4)
HARD = frozenset((500, 501, 502))  # Without another Stop Sign.
PATTERNS = {  # In Flow order the last test of a Pattern is the one that counts its BLKs.
    "Scan": frozenset((503, 504, 505, 520, 521, 522, 540, 541, 542, 560, 561, 562, 570, 571, 572, 598)),
    "March": frozenset((*range(706, 712), *range(723, 729), *range(743, 749), *range(763, 769),
                        *range(773, 779), *range(783, 789))),
}
ALL = "Scan + March"
EXCLUDED = frozenset((10, 11, 14, 15, 16, 17, 20))  # DC fails: the Function result says nothing about the bits.
AFTER_FUNCTION = frozenset((12, 13))
MOST_ADDRESSES = 20000  # Listed for one chip.


def stops(rows):
    """The tests that can be the last Hard Fail test, in Flow order. Scan keeps at least its last test."""
    return [row for row in rows if row["tno"] in HARD or row["tno"] in PATTERNS["Scan"]][:-1]


def functions(rows, stop=None):
    """Return the tests of the Patterns and the Hard Fail tests, in Flow order.

    stop: the last Hard Fail test, 0 for no Hard Fail test. Scan starts after it. A Flow without this test keeps the usual ones.
    """
    patterns = {name: [row["tno"] for row in rows if row["tno"] in tnos] for name, tnos in PATTERNS.items()}
    patterns = {name: tnos for name, tnos in patterns.items() if tnos}
    if not patterns:
        raise ValueError("The Test Flow has no Scan or March Function tests.")
    hard, ends = [row["tno"] for row in rows if row["tno"] in HARD], [row["tno"] for row in stops(rows)]
    if stop is not None and "Scan" in patterns and (stop == 0 or stop in ends):
        scan = [row["tno"] for row in rows if row["tno"] in HARD or row["tno"] in PATTERNS["Scan"]]
        first = scan.index(stop) + 1 if stop else 0
        hard, patterns["Scan"] = scan[:first], scan[first:]
    return patterns, hard


def catalog(db, profiles):
    """As in Vmin info., with the tests where the Hard Fail can end: [TNO, name, voltage], and the usual one."""
    found = {version: profile["rows"] for version, profile in profiles.items()}
    return vm.catalog(db, profiles) | {
        "stops": {version: [[row["tno"], row["name"], row["vdd"]] for row in stops(rows)] for version, rows in found.items()},
        "usual_stop": {version: max((row["tno"] for row in rows if row["tno"] in HARD), default=0) for version, rows in found.items()}}


def monitor_tests(rows):
    """{Monitor: its tests}, the same Monitors as in Vmin info."""
    return {name: [tno for tests in stations.values() for tno, _ in tests] for name, stations in vm.monitor_groups(rows).items()}


def one_step(tnos):
    # Voltages do not matter here, so all tests form one step.
    return ((None, tuple((index, tno, None) for index, tno in enumerate(tnos))),)


def fail_blocks(conn, source, tnos):
    """{(tno, x, y): FBC of every BLK} of the chips that have it. A test without fails has only its FCNTD."""
    marks = ",".join("?" * len(tnos))
    counts = {(tno, x, y): VECTOR.unpack(raw_vector(data)) for tno, x, y, data in conn.execute(
        f"SELECT tno,x,y,data FROM vectors WHERE source=? AND tno IN ({marks})", (source, *tnos))}
    for tno, x, y in conn.execute(
            f"SELECT tno,x,y FROM readings WHERE source=? AND kind='FBC' AND value=0 AND tno IN ({marks})", (source, *tnos)):
        counts.setdefault((tno, x, y), ())
    return counts


def earlier_runs(db, row):
    """The runs of the same wafer in the WTs before this one, and the WTs that are not archived."""
    wt = row.get("wt") or 1
    runs = [other for other in source_catalog(db)["sources"] if (other["lot"], other["wafer"]) == (row["lot"], row["wafer"])]
    found, needs = [], []
    for before in range(1, wt):
        same = [other for other in runs if other.get("wt") == before]
        if same:
            found.append(max(same, key=lambda other: (other["version"] == row["version"], other["step"])))
        else:
            needs.append(before)
    return found, needs


def earlier_fails(db, conn, row, profiles, points):
    """Per chip the BLKs that failed in an earlier WT, or None without data. Then DC fails and missing WTs."""
    runs, needs = earlier_runs(db, row)
    failed, excluded = {point: None if needs else set() for point in points}, set()
    for run in () if needs else runs:
        patterns, hard = functions(profiles.get(run["version"], {}).get("rows", []))
        tnos = [*hard, *(tno for own in patterns.values() for tno in own)]
        blocks, (_, cats) = fail_blocks(conn, run["id"], tnos), archived(db, run["id"], run["sha256"])
        excluded |= {point for point, cat in cats.items() if cat in EXCLUDED}
        for point in points:
            tests = [blocks.get((tno, *point)) for tno in tnos]
            if None in tests:
                failed[point] = None
            elif failed[point] is not None:
                failed[point].update(blk for counts in tests for blk, count in enumerate(counts) if count)
    return failed, excluded, needs


def found_blocks(blocks, point, patterns, hard, earlier=frozenset()):
    """Per Pattern the BLKs it found with their FBC, or None without data."""
    if earlier is None:
        return dict.fromkeys(patterns)
    result, before = {}, set(earlier)
    for tno in hard:
        counts = blocks.get((tno, *point))
        if counts is None:
            return dict.fromkeys(patterns)
        before.update(blk for blk, count in enumerate(counts) if count)
    for name, tnos in patterns.items():
        counts = blocks.get((tnos[-1], *point)) if before is not None else None
        if counts is None:
            result[name] = before = None  # A later Pattern needs the result of this one.
            continue
        failed = {blk: count for blk, count in enumerate(counts) if count}
        result[name] = {blk: count for blk, count in failed.items() if blk not in before}, bool(failed)
        before |= failed.keys()
    return result


def pattern_masks(patterns, hard):
    # The Hard Fail tests are read too, so another Stop Sign needs no new reading.
    masks, first = {}, len(hard)
    for name, tnos in patterns.items():
        masks[name] = first, (1 << len(tnos)) - 1
        first += len(tnos)
    return masks


def matched(function, sides, place, blocks):
    """Yield address, kind and Function mask of every fail address of a Pattern. sides: the addresses of A and of B."""
    first, wide = place
    one, other = sides
    for address, mask in zip(*function):
        own = mask >> first & wide
        if own and unpack_address(address)[0] in blocks:
            yield address, (BOTH if address in other else ONLY_A) if address in one else ONLY_B if address in other else NONE, own


def chosen(db, data, profiles):
    """The wafer runs, the Function tests, the Monitors of side A and of side B, and what to read of every wafer."""
    rows = vm.wafer_rows(db, data)
    flow = profiles.get(rows[0]["version"], {}).get("rows", [])
    (patterns, hard), monitors = functions(flow, data.get("stop")), monitor_tests(flow)
    sides = [list(dict.fromkeys(names)) for names in data["sides"]]
    picked = [name for names in sides for name in names]
    if len(sides) != 2 or not picked or len(set(picked)) != len(picked) or any(name not in monitors for name in picked):
        raise ValueError("Select Monitors from the recorded Test Flow. A Monitor can be on one side only.")
    # All Monitors are read at once, so another choice is quick.
    sweeps = tuple(one_step(tnos) for tnos in ([*hard, *(tno for own in patterns.values() for tno in own)], *monitors.values()))
    numbers = {name: number for number, name in enumerate(monitors, 1)}
    return rows, patterns, hard, monitors, sides, sweeps, numbers


def together(states):
    """The Patterns of one chip as one. They never share a BLK."""
    lists = [state for state in states if not isinstance(state, str)]
    if lists:
        return [[sum(counts) for counts in zip(*(state[0] for state in lists))], sum(state[1] for state in lists),
                sum(state[2] for state in lists), any(state[3] for state in lists) or "missing" in states]
    return next((state for state in ("excluded", "missing", "none") if state in states), "pass")


def names_of(patterns):
    return [*([ALL] if len(patterns) > 1 else []), *patterns]


def chip_cell(point, cat, excluded, found, function, sides, places, cut):
    """[x, y, Cat, per Pattern: state or [four counts, fail BLKs, BLKs without address, incomplete]]."""
    result = []
    for name, own in found.items():
        if excluded or cat in EXCLUDED:
            result.append("excluded")
        elif own is None:
            result.append("missing")
        else:
            blocks, failed = own
            if not blocks:
                result.append("pass" if not failed and cat not in AFTER_FUNCTION and 1 <= (cat or 0) <= 4 else "none")
                continue
            counts, listed = [0] * 4, set()
            last = places[name][1].bit_length() - 1
            at_end = 0
            for address, kind, mask in matched(function, sides, places[name], blocks):
                counts[kind] += 1
                listed.add(unpack_address(address)[0])
                at_end += mask >> last & 1
            result.append([counts, len(blocks), len(blocks.keys() - listed), cut or at_end < sum(blocks.values())])
    return [*point, cat, [together(result), *result] if len(result) > 1 else result]


def report(db, data, profiles):
    """The four counts of every chip of the wafers, for every Pattern of the Flow."""
    rows, patterns, hard, monitors, sides, sweeps, numbers = chosen(db, data, profiles)
    places, result, nothing = pattern_masks(patterns, hard), [], ((), ())
    ends = [*hard, *(tnos[-1] for tnos in patterns.values())]
    picked = [name for names in sides for name in names]
    swept = [tno for name in picked for tno in monitors[name]]
    with db.connection() as conn:
        for row in rows:
            points, cats = archived(db, row["id"], row["sha256"])
            found, monitored = vm.wafer_addresses(db, row["id"], row["sha256"], sweeps, 0), {
                name: vm.wafer_addresses(db, row["id"], row["sha256"], sweeps, numbers[name]) for name in picked}
            blocks, counts = fail_blocks(conn, row["id"], ends), vm.die_counts(conn, row["id"], swept, points)
            earlier, dropped, needs = earlier_fails(db, conn, row, profiles, points)
            cells = []
            for point in sorted(points):
                own = {name: monitored[name].get(point, nothing) for name in picked}
                # A Monitor that reached its address limit may have failed at an address it does not list.
                cut = any(counts.get((tno, *point), 0) > have for name in picked
                          for tno, have in zip(monitors[name], vm.tally(sweeps[numbers[name]], own[name][1])[1]))
                cells.append(chip_cell(point, cats.get(point), point in dropped, found_blocks(blocks, point, patterns, hard, earlier[point]),
                                       found.get(point, nothing), [set().union(*(own[name][0] for name in names)) for names in sides], places, cut))
            result.append({"source": row["id"], "cells": cells, "needs": needs, "tested": any((tno, *point) in blocks for tno in ends for point in points)})
    return {"patterns": names_of(patterns), "tests": {name: [tnos[0], tnos[-1]] for name, tnos in (("Hard Fail", hard), *patterns.items()) if tnos}, "maps": result}


def explained(db, data, profiles):
    """Per Pattern the Function fail addresses, and how many of them every Monitor lists: [addresses, {Monitor: addresses}, listed by none]."""
    flow = profiles.get(vm.wafer_rows(db, data)[0]["version"], {}).get("rows", [])
    # The sides do not matter here, every Monitor is looked up on its own.
    rows, patterns, hard, monitors, _, sweeps, numbers = chosen(db, {**data, "sides": [list(monitor_tests(flow))[:1], []]}, profiles)
    places, ends = pattern_masks(patterns, hard), [*hard, *(tnos[-1] for tnos in patterns.values())]
    result = {name: [0, dict.fromkeys(monitors, 0), 0] for name in patterns}
    with db.connection() as conn:
        for row in rows:
            points, cats = archived(db, row["id"], row["sha256"])
            wafer = [vm.wafer_addresses(db, row["id"], row["sha256"], sweeps, number) for number in range(len(sweeps))]
            blocks = fail_blocks(conn, row["id"], ends)
            earlier, dropped, _ = earlier_fails(db, conn, row, profiles, points)
            for point in sorted(points):
                if point in dropped or cats.get(point) in EXCLUDED or point not in wafer[0]:
                    continue
                listed = {name: set(wafer[number].get(point, ((), ()))[0]) for name, number in numbers.items()}
                for name, own in found_blocks(blocks, point, patterns, hard, earlier[point]).items():
                    for address, _, _ in matched(wafer[0][point], ((), ()), places[name], own[0] if own else ()):
                        result[name][0] += 1
                        found = [monitor for monitor, addresses in listed.items() if address in addresses]
                        for monitor in found:
                            result[name][1][monitor] += 1
                        result[name][2] += not found
    return result


def chip(db, data, profiles):
    """List the fail addresses of one Pattern, or of both, of one chip with the tests that list them."""
    rows, patterns, hard, monitors, sides, sweeps, numbers = chosen(db, data, profiles)
    name, point = data.get("pattern"), (data.get("x"), data.get("y"))
    if len(rows) != 1 or name not in names_of(patterns):
        raise ValueError("Select one chip from a wafer map.")
    row = rows[0]
    points, cats = archived(db, row["id"], row["sha256"])
    if point not in points:
        raise ValueError("The chip is outside the selected wafer.")
    with db.connection() as conn:
        blocks = fail_blocks(conn, row["id"], [*hard, *(tnos[-1] for tnos in patterns.values())])
        earlier, dropped, _ = earlier_fails(db, conn, row, profiles, points)
    tests = lambda mask, tnos: [tno for index, tno in enumerate(tnos) if mask >> index & 1]
    function, *monitored = (vm.die_addresses(db, row["id"], row["sha256"], sweeps, (number, *point))
                            for number in (0, *(numbers[name] for names in sides for name in names)))
    monitored, seen = iter(monitored), ({}, {})
    for own, names in zip(seen, sides):
        for monitor in names:
            for address, mask in zip(*next(monitored)):
                own.setdefault(address, []).extend(tests(mask, monitors[monitor]))
    out = point in dropped or cats.get(point) in EXCLUDED
    found = {} if out else {pattern: own[0] for pattern, own in found_blocks(blocks, point, patterns, hard, earlier[point]).items()
                            if own and name in (pattern, ALL)}
    lines = sorted([kind, *unpack_address(address), tests(mask, patterns[pattern]), *(own.get(address, []) for own in seen)]
                   for pattern, own in found.items()
                   for address, kind, mask in matched(function, seen, pattern_masks(patterns, hard)[pattern], own))
    listed = {line[1] for line in lines}
    return {"total": len(lines), "addresses": lines[:MOST_ADDRESSES],
            "lost": [[blk, count] for own in found.values() for blk, count in own.items() if blk not in listed]}
