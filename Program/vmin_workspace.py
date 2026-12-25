"""Vmin per Monitor from the number of distinct Fail Addresses down the voltage sweep.

n bit Vmin allows up to n fail bits. Count the distinct bits that have failed at
each voltage, highest voltage first. The first voltage with exactly n is the n bit
Vmin. If the count passes n without being equal to it, the Vmin is one step above
the voltage where it does, so 0 bit Vmin is one step above the first fail. Several
addresses can first fail at the same voltage, so they are counted together.

With "only" just the fail bits of the chosen Address Failure Types count.
"""
from array import array
from collections import Counter, OrderedDict, defaultdict
from contextlib import closing
import hashlib
import json
from pathlib import Path
import re
import sqlite3
from tempfile import TemporaryDirectory
from threading import Lock
import zlib

import fbm_workspace as fbm
from engine import PASS_CAT, identity, read_asc
from lot_database import VECTOR, pack_address, raw_vector, unpack_address
from yield_table import archived, catalog as source_catalog


VMIN_NAME = re.compile(r"\b(?:vmin|min\s*vdd)\b", re.I)
ADDRESS_ROWS = 1000
DEFAULT_ROWS = 10  # The check tables list 0 to 10 bit even with fewer addresses.
CACHE_BYTES = 256 * 1024 ** 2
CACHE, CACHE_LOCK = OrderedDict(), Lock()
TALLY_FILE = "Cache/vmin_cache.sqlite3"  # In the data folder. It can be deleted at any time.
TALLY_FORMAT = 1  # Increase it when the tallies are calculated in another way.


def monitor_groups(rows):
    """Use Flow groups that contain a Vmin result and indexed sweep stations."""
    monitors = {}
    for row in rows:
        name = row["name"]
        group = row.get("type") or ""
        if "monitor" not in group.casefold() or PASS_CAT.search(name):
            continue
        if group not in monitors:
            monitors[group] = {"result": False, "stations": {}}
        item = monitors[group]
        if VMIN_NAME.search(name):
            item["result"] = True
            continue
        vdd, vddc, vddit = (row.get(rail) for rail in ("vdd", "vddc", "vddit"))
        if vdd is not None and vddc is not None:
            item["stations"].setdefault((vdd, vddc), []).append((row["tno"], vddit))
    return {key: value["stations"] for key, value in monitors.items()
            if value["result"] and len(value["stations"]) >= 2}


def catalog(db, profiles):
    return source_catalog(db) | {
        "monitors": {version: list(monitor_groups(profile["rows"]))
                     for version, profile in profiles.items()},
    }


def ladders(selected, monitors):
    """Each Monitor keeps its own tested voltages, highest first."""
    result = {}
    for name in dict.fromkeys(selected):
        if name not in monitors:
            raise ValueError("Select Monitor groups from the recorded Test Flow.")
        steps, index = [], 0
        for pair in sorted(monitors[name], key=lambda pair: (pair[1], pair[0]), reverse=True):
            tests = []
            for tno, vddit in monitors[name][pair]:
                tests.append((index, tno, vddit))
                index += 1
            steps.append((pair, tuple(tests)))
        result[name] = tuple(steps)
    return result


def ladder_tnos(steps):
    return tuple(tno for _, tests in steps for _, tno, _ in tests)


def fail_addresses(db, file_id, digest, sweeps):
    """Keep recent wafers in memory by size, so many wafers can be compared quickly."""
    key = db, file_id, digest, sweeps
    with CACHE_LOCK:
        if key in CACHE:
            CACHE.move_to_end(key)
            return CACHE[key][0]
    result = read_fail_addresses(db, file_id, digest, sweeps)
    size = sum(500 + 4 * len(addresses) + 8 * len(masks) for addresses, masks in result.values())
    with CACHE_LOCK:
        CACHE[key] = result, size
        total = sum(item[1] for item in CACHE.values())
        while total > CACHE_BYTES and len(CACHE) > 1:
            total -= CACHE.popitem(last=False)[1][1]
    return result


def read_fail_addresses(db, file_id, digest, sweeps):
    """Order distinct addresses by first failing step for every Monitor and die.

    Each die has two aligned arrays: the packed address and a bit mask of the
    tests that output it. Test 0 is at the highest voltage. Within one voltage
    step the addresses follow BLK, WL, BL and IO order.
    """
    tests, step_of = {}, []
    for number, steps in enumerate(sweeps):
        step_of.append([step for step, (_, items) in enumerate(steps) for _ in items])
        if len(step_of[-1]) > 64:
            raise ValueError("A Monitor supports up to 64 tests.")
        tests.update({tno: (number, 1 << index) for _, items in steps for index, tno, _ in items})
    dies = defaultdict(dict)

    def address(_, fields):
        _, tno, x, y, *location = fields
        number, bit = tests[tno]
        die, key = dies[number, x, y], pack_address(*location)
        die[key] = die.get(key, 0) | bit

    with TemporaryDirectory() as folder:
        path = Path(folder) / "source.asc"
        db.export_original(file_id, path)
        read_asc(identity(path), fbc=False, address_sink=address, selected_tnos=tests.keys())
    result = {}
    for key in list(dies):
        steps = step_of[key[0]]
        ordered = sorted(dies.pop(key).items(), key=lambda row: (steps[(row[1] & -row[1]).bit_length() - 1], row[0]))
        result[key] = array("L", (row[0] for row in ordered)), array("Q", (row[1] for row in ordered))
    return result


def tally(steps, masks):
    """Return new distinct addresses per step and listed addresses per test."""
    step_of = [step for step, (_, tests) in enumerate(steps) for _ in tests]
    new, listed = [0] * len(steps), [0] * len(step_of)
    for mask, count in Counter(masks).items():
        new[step_of[(mask & -mask).bit_length() - 1]] += count
        for index in range(len(listed)):
            if mask >> index & 1:
                listed[index] += count
    return new, listed


def tally_key(digest, sweeps):
    return hashlib.sha256(repr((TALLY_FORMAT, digest, sweeps)).encode()).hexdigest()


def tally_store(db):
    path = db.folder / TALLY_FILE
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise sqlite3.OperationalError("The cache folder is not available.") from exc
    store = sqlite3.connect(path, timeout=5)
    try:
        store.execute("CREATE TABLE IF NOT EXISTS tallies(key TEXT PRIMARY KEY, data BLOB NOT NULL)")
        # The Fail Addresses of each die, so one chip opens without reading its whole ASC again.
        # A row with monitor -1 marks a wafer whose dies are all saved. A die without fails has no row.
        store.execute("CREATE TABLE IF NOT EXISTS addresses(key TEXT, monitor INTEGER, x INTEGER, y INTEGER, "
                      "data BLOB NOT NULL, PRIMARY KEY(key,monitor,x,y)) WITHOUT ROWID")
    except sqlite3.Error:
        store.close()
        raise
    return store


def saved_tallies(db):
    """Keys of the wafers whose Fail Addresses were counted before."""
    try:
        with closing(tally_store(db)) as store:
            return {key for key, in store.execute("SELECT key FROM tallies")}
    except sqlite3.Error:
        return set()


def save_addresses(store, key, dies):
    store.executemany("INSERT OR REPLACE INTO addresses VALUES(?,?,?,?,?)", [
        *((key, *die, zlib.compress(array("Q", masks).tobytes() + array("I", addresses).tobytes()))
          for die, (addresses, masks) in dies.items()),
        (key, -1, 0, 0, b""),
    ])


def unpack_die(blob):
    addresses, masks = array("I"), array("Q")
    data = zlib.decompress(blob)
    split = len(data) // (masks.itemsize + addresses.itemsize) * masks.itemsize
    masks.frombytes(data[:split])
    addresses.frombytes(data[split:])
    return addresses, masks


def read_store(db, file_id, digest, sweeps, query, values):
    """Read saved dies of a wafer with a query that includes its marker row, or read its ASC and save them."""
    key = tally_key(digest, sweeps)
    try:
        with closing(tally_store(db)) as store:
            rows = {(monitor, x, y): data for monitor, x, y, data in store.execute(
                "SELECT monitor,x,y,data FROM addresses WHERE key=? AND (monitor=-1 OR (" + query + "))", (key, *values))}
        if rows.pop((-1, 0, 0), None) is not None:
            return {die: unpack_die(data) for die, data in rows.items()}
    except (sqlite3.Error, zlib.error, ValueError):
        pass  # An unreadable cache is only slower.
    dies = fail_addresses(db, file_id, digest, sweeps)
    try:
        with closing(tally_store(db)) as store, store:
            save_addresses(store, key, dies)
    except sqlite3.Error:
        pass
    return dies


def wafer_addresses(db, file_id, digest, sweeps, number):
    """Return {(x, y): (addresses, test masks)} of one Monitor number. A die without fails is left out."""
    return {die[1:]: found for die, found in read_store(db, file_id, digest, sweeps, "monitor=?", (number,)).items()
            if die[0] == number}


def die_addresses(db, file_id, digest, sweeps, die):
    """Return the ordered addresses and test masks of one (Monitor number, x, y)."""
    dies = read_store(db, file_id, digest, sweeps, "monitor=? AND x=? AND y=?", die)
    return dies.get(die, (array("I"), array("Q")))


def tallies(db, file_id, digest, sweeps):
    """Return every die of a wafer and, per Monitor and die, the result of tally().

    Reading the Fail Addresses of a wafer is slow, but these counts are small and
    never change for a file, so they are kept for later comparisons.
    """
    key = tally_key(digest, sweeps)
    try:
        with closing(tally_store(db)) as store:
            found = store.execute("SELECT data FROM tallies WHERE key=?", (key,)).fetchone()
        if found:
            points, rows = json.loads(zlib.decompress(found[0]))
            return {tuple(point) for point in points}, {tuple(row[:3]): (row[3], row[4]) for row in rows}
    except (sqlite3.Error, zlib.error, ValueError):
        pass  # An unreadable cache is only slower.
    points, _ = archived(db, file_id, digest)
    dies = fail_addresses(db, file_id, digest, sweeps)
    result = {die: tally(sweeps[die[0]], masks) for die, (_, masks) in dies.items()}
    data = json.dumps([sorted(points), [[*die, *counts] for die, counts in result.items()]], separators=(",", ":"))
    try:
        with closing(tally_store(db)) as store, store:
            store.execute("INSERT OR REPLACE INTO tallies VALUES(?,?)", (key, zlib.compress(data.encode())))
            save_addresses(store, key, dies)
    except sqlite3.Error:
        pass
    return points, result


def bounds(steps, counts, new, listed, recorded=False):
    """Yield the lowest and highest possible number of distinct fail bits so far.

    A test lists at most 1,000 addresses, so FCNTD also proves how many distinct
    bits have failed. With recorded=True only listed addresses prove a fail. The
    result is None for a step without data.
    """
    distinct = peak = unlisted = 0
    for number, (_, tests) in enumerate(steps):
        if any(counts[index] is None for index, _, _ in tests):
            yield None
            continue
        extra = sum(max(0, counts[index] - listed[index]) for index, _, _ in tests)
        distinct += new[number]
        unlisted += extra
        if not recorded:
            peak = max(peak, *(counts[index] for index, _, _ in tests))
        yield max(distinct, peak), distinct + unlisted


def evaluate(steps, counts, new, listed, bits, recorded=False):
    """Return [status, voltage, step, readings] for one die or BLK.

    The step is where the n-th bit fails (the first one for 0 bit), or the lowest
    tested step if fewer bits fail. "uncertain" means unlisted addresses could
    change the voltage. With recorded=True only listed addresses can set the
    voltage (BLK Vmin).
    """
    return judge(steps, bounds(steps, counts, new, listed, recorded), listed if recorded else counts, bits)


def judge(steps, totals, values, bits):
    """evaluate() for the lowest and highest possible number of fail bits at each step."""
    def result(status, voltage, number):
        pair, tests = steps[number]
        return [status, voltage, list(pair), [[tno, values[index], vddit] for index, tno, vddit in tests]]

    wanted = max(bits, 1)
    for number, total in enumerate(totals):
        if total is None:
            return ["missing", None, list(steps[number][0]), []]
        low, high = total
        if low >= wanted:
            if low > bits:
                return result("vmin", steps[number - 1][0][1], number) if number else result("upper", None, number)
            if high > bits:
                return result("uncertain", None, number)
            return result("vmin", steps[number][0][1], number)
        if high >= wanted:
            return result("uncertain", None, number)
    return result("below", steps[number][0][1], number) if high else ["no-fail", None, None, []]


def wafer_rows(db, data):
    """The selected wafer runs. They share one Flow version and stage."""
    sources = {row["id"]: row for row in source_catalog(db)["sources"]}
    ids = list(dict.fromkeys(data["ids"]))
    if not ids or any(index not in sources for index in ids):
        raise ValueError("Select archived wafer runs.")
    rows = [sources[index] for index in ids]
    first = rows[0]
    if any(row["scope"] != first["scope"] for row in rows):
        raise ValueError("Select one Flow version and stage.")
    return rows


def selection(db, data, profiles):
    rows = wafer_rows(db, data)
    limit = data.get("bits", 0)
    if type(limit) is not int or not 0 <= limit <= 1000000:
        raise ValueError("Vmin bit threshold must be a non-negative whole number.")
    flow = profiles.get(rows[0]["version"], {}).get("rows", [])
    monitors = monitor_groups(flow)
    selected = ladders(data.get("monitors", []), monitors)
    if not selected:
        raise ValueError("Select at least one Monitor group.")
    # One archive pass serves every Monitor, so changing the selection stays fast.
    everything = ladders(monitors, monitors)
    order = {name: number for number, name in enumerate(everything)}
    return rows, selected, limit, order, tuple(everything.values())


def die_counts(conn, source, tnos, points):
    counts = {}
    filters = "source=? AND tno IN (SELECT value FROM json_each(?))"
    args = (source, json.dumps(tnos))
    for tno, x, y, value in conn.execute(
        "SELECT tno,x,y,value FROM readings WHERE kind='FBC' AND " + filters, args
    ):
        if (x, y) in points and type(value) is int and value >= 0:
            counts[tno, x, y] = value
    for tno, x, y, data in conn.execute("SELECT tno,x,y,data FROM vectors WHERE " + filters, args):
        if (x, y) in points and (tno, x, y) not in counts:
            counts[tno, x, y] = sum(VECTOR.unpack(raw_vector(data)))
    return counts


def wafer_dies(db, conn, row, wafer, sweeps, number, steps, choice=None):
    """Yield x, y, the count of every test and the bounds of the fail bits per step, for every die."""
    points, counted = wafer
    tnos = ladder_tnos(steps)
    counts, nothing = die_counts(conn, row["id"], tnos, points), tally(steps, ())
    dies, changes = (wafer_addresses(db, row["id"], row["sha256"], sweeps, number), fbm.changes_of(db, row)) if choice else ({}, {})
    for x, y in sorted(points):
        values = [counts.get((tno, x, y)) for tno in tnos]
        if choice:
            addresses, masks = dies.get((x, y), ((), ()))
            totals = fbm.type_totals(steps, values, masks, fbm.type_bits(steps, values, addresses, masks, choice, changes.get((x, y), ())))
        else:
            totals = bounds(steps, values, *counted.get((number, x, y), nothing))
        yield x, y, values, list(totals)


def die_cells(db, conn, row, wafer, sweeps, number, steps, bits, choice=None):
    """Return [x, y, status, voltage, step, readings] for every die of a wafer."""
    return [[x, y, *judge(steps, totals, values, bits)]
            for x, y, values, totals in wafer_dies(db, conn, row, wafer, sweeps, number, steps, choice)]


def make_hist(bins):
    return [[voltage, count] for voltage, count in sorted(bins.items())]


def report(db, data, profiles):
    rows, selected, bits, order, sweeps = selection(db, data, profiles)
    result = []
    with db.connection() as conn:
        for row in rows:
            wafer = tallies(db, row["id"], row["sha256"], sweeps)
            for name, steps in selected.items():
                cells = die_cells(db, conn, row, wafer, sweeps, order[name], steps, bits, fbm.choice_of(data))
                hist = Counter(cell[3] for cell in cells if cell[2] == "vmin")
                result.append({"source": row["id"], "monitor": name,
                               "family": "retention" if "retention" in name.casefold() else "standard",
                               "cells": cells, "hist": {name: make_hist(hist)},
                               "voltages": sorted({pair[1] for pair, _ in steps})})
    return {"maps": result}


def bit_points(limit):
    """Bit numbers compared from 0 to n: all of them up to 20, every fifth up to 100, else 21 evenly spaced. 0 alone is no range, so it gives 0 to 10."""
    limit = limit or DEFAULT_ROWS
    if limit <= 100:
        return [*range(0, limit, 1 if limit <= 20 else 5), limit]
    return [round(limit * i / 20) for i in range(21)]


def bit_ranks(db, data, profiles):
    """Vmin of every die for each of bit_points(n) as a place on the voltage ladder of its Monitor.

    0 is below the lowest tested voltage (or no fail), 1 the lowest voltage, and one
    more than the number of voltages a fail at the highest one. None cannot be judged.
    """
    rows, selected, limit, order, sweeps = selection(db, data, profiles)
    result, numbers = [], bit_points(limit)
    with db.connection() as conn:
        for row in rows:
            wafer = tallies(db, row["id"], row["sha256"], sweeps)
            for name, steps in selected.items():
                voltages = sorted({pair[1] for pair, _ in steps})
                place = {voltage: number for number, voltage in enumerate(voltages, 1)}
                chips = []
                for x, y, values, totals in wafer_dies(db, conn, row, wafer, sweeps, order[name], steps, fbm.choice_of(data)):
                    ranks = []
                    for bits in numbers:
                        status, voltage, *_ = judge(steps, totals, values, bits)
                        ranks.append(place[voltage] if status == "vmin" else
                                     {"no-fail": 0, "below": 0, "upper": len(voltages) + 1}.get(status))
                    chips.append([x, y, ranks])
                result.append({"source": row["id"], "monitor": name, "voltages": voltages, "chips": chips})
    return {"bits": numbers, "wafers": result}


def fail_bits(db, data, profiles):
    """Distinct fail bits of every die down to each voltage, lowest voltage first.

    These are the proven counts behind the F column of the check table, so they do not
    depend on n. A die with a step without data has None instead of counts.
    """
    rows, selected, _, order, sweeps = selection(db, data, profiles)
    result = []
    with db.connection() as conn:
        for row in rows:
            wafer = tallies(db, row["id"], row["sha256"], sweeps)
            for name, steps in selected.items():
                chips, voltages = [], sorted({pair[1] for pair, _ in steps})
                for x, y, _, totals in wafer_dies(db, conn, row, wafer, sweeps, order[name], steps, fbm.choice_of(data)):
                    # Steps go down, so the last one of a voltage holds all of its fails.
                    found = None if None in totals else {pair[1]: total[0] for (pair, _), total in zip(steps, totals)}
                    chips.append([x, y, found and [found[voltage] for voltage in voltages]])
                result.append({"source": row["id"], "monitor": name, "voltages": voltages, "chips": chips})
    return {"wafers": result}


def sweeps_by_version(profiles, monitor):
    """Every Monitor of the Flow versions that have this one: {version: (its number, its steps, all sweeps)}."""
    result = {}
    for version, profile in profiles.items():
        monitors = monitor_groups(profile["rows"])
        if monitor in monitors:
            everything = ladders(monitors, monitors)
            result[version] = list(everything).index(monitor), everything[monitor], tuple(everything.values())
    return result


def prepare(db, data, profiles):
    """Count the Fail Addresses of the given wafers, or list the wafers that still need it."""
    known, ids = sweeps_by_version(profiles, data["monitor"]), data.get("ids")
    rows = [row for row in source_catalog(db)["sources"] if row["version"] in known]
    if ids is None:
        saved = saved_tallies(db)
        return {"ids": [row["id"] for row in rows if tally_key(row["sha256"], known[row["version"]][2]) not in saved]}
    for row in rows:
        if row["id"] in ids:
            tallies(db, row["id"], row["sha256"], known[row["version"]][2])
    return {"ids": []}


def bit_rows(steps, addresses, masks, totals, bits, everything=False):
    """Audit rows for 0 to 10 bit and n bit, or for every address.

    Each row has the bit number, its Vmin status and voltage, the address with
    that rank, and one fail flag per voltage step.
    """
    step_masks = [sum(1 << index for index, _, _ in tests) for _, tests in steps]
    last = min(max(len(addresses) if everything else 0, bits, DEFAULT_ROWS), ADDRESS_ROWS)
    rows = []
    for number in dict.fromkeys((*range(last + 1), bits)):
        status, voltage, _, _ = judge(steps, totals, [None] * len(ladder_tnos(steps)), number)
        known = 0 < number <= len(addresses)
        rows.append([number, status, voltage, list(unpack_address(addresses[number - 1])) if known else None,
                     [bool(masks[number - 1] & mask) for mask in step_masks] if known else []])
    return rows


def chip(db, data, profiles):
    monitor = data.get("monitor")
    rows, selected, bits, order, sweeps = selection(db, {**data, "monitors": [monitor]}, profiles)
    if len(rows) != 1:
        raise ValueError("Select one chip from a Vmin map.")
    row, steps = rows[0], selected[monitor]
    point = data.get("x"), data.get("y")
    everything = bool(data.get("all"))
    footprint, _ = tallies(db, row["id"], row["sha256"], sweeps)
    if point not in footprint:
        raise ValueError("The chip is outside the selected wafer.")
    tnos = ladder_tnos(steps)
    addresses, masks = die_addresses(db, row["id"], row["sha256"], sweeps, (order[monitor], *point))
    with db.connection() as conn:
        totals = die_counts(conn, row["id"], tnos, {point})
        vectors = {tno: VECTOR.unpack(raw_vector(blob)) for tno, blob in conn.execute(
            "SELECT tno,data FROM vectors WHERE source=? AND x=? AND y=? "
            "AND tno IN (SELECT value FROM json_each(?))",
            (row["id"], *point, json.dumps(tnos)),
        )}
    totals = [totals.get((tno, *point)) for tno in tnos]

    new, listed = tally(steps, masks)
    choice = fbm.choice_of(data)
    flags = fbm.type_bits(steps, totals, addresses, masks, choice, fbm.changes_of(db, row).get(point, ())) if choice else [True] * len(addresses)
    fails = [row for row, flag in zip(zip(addresses, masks), flags) if flag]
    found = list(fbm.type_totals(steps, totals, masks, flags) if choice else bounds(steps, totals, new, listed))
    by_block = defaultdict(list)
    for address, mask, flag in zip(addresses, masks, flags):
        by_block[unpack_address(address)[0]].append((address, mask, flag))
    # FBC by BLK is the FCNTD of each BLK, so beyond the address limit it tells which
    # BLKs hold unlisted bits. If it does not add up to FCNTD, any BLK may hold them.
    unlisted = [None if total is None else max(0, total - count) for total, count in zip(totals, listed)]
    vectors = {tno: vectors[tno] for index, tno in enumerate(tnos)
               if tno in vectors and sum(vectors[tno]) == totals[index]}
    blocks, hist, detail = [], Counter(), None
    for blk in range(VECTOR.size // 8):
        pairs = by_block.get(blk, ())
        block_masks = [mask for _, mask, _ in pairs]
        block_new, block_listed = tally(steps, block_masks)
        counts = [None if extra is None else block_listed[index] if not extra else
                  vectors[tno][blk] if tno in vectors else block_listed[index] + extra
                  for index, (tno, extra) in enumerate(zip(tnos, unlisted))]
        block_totals = list(fbm.type_totals(steps, counts, block_masks, [flag for *_, flag in pairs]) if choice else
                            bounds(steps, counts, block_new, block_listed, recorded=True))
        cell = judge(steps, block_totals, block_listed, bits)
        if cell[0] == "vmin":
            hist[cell[1]] += 1
        blocks.append(cell)
        if blk == data.get("blk"):
            pairs = [(address, mask) for address, mask, flag in pairs if flag]
            # Without a usable FBC by BLK the count of this BLK is only an upper bound, so it is not shown.
            known = [None if extra and tno not in vectors else count
                     for count, tno, extra in zip(counts, tnos, unlisted)]
            detail = {"blk": blk, "result": cell, "address_total": len(pairs),
                      "recorded": len(block_masks), "totals": block_totals,
                      "steps": [[*pair, [[tno, known[index], vddit, block_listed[index]] for index, tno, vddit in tests]]
                                for pair, tests in steps],
                      "bits": bit_rows(steps, [row[0] for row in pairs], [row[1] for row in pairs],
                                       block_totals, bits, everything=everything)}
    return {"block": detail, "blocks": blocks, "hist": {monitor: make_hist(hist)},
            "available": any(cell[0] != "missing" for cell in blocks),
            "result": judge(steps, found, totals, bits), "totals": found,
            "steps": [[*pair, [[tno, totals[index], vddit] for index, tno, vddit in tests]] for pair, tests in steps],
            "bits": bit_rows(steps, [row[0] for row in fails], [row[1] for row in fails], found, bits, everything=everything),
            "address_total": len(fails), "recorded": len(addresses),
            "incomplete": [[tno, listed[index], totals[index]] for index, tno in enumerate(tnos)
                           if totals[index] is not None and totals[index] > listed[index]]}
