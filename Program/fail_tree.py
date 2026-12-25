"""Fail Tree: from the fail Cat of a chip to the test, the voltage, the Monitors and the failure type behind it.

The Test Flow gives the branches: the tests that judge a Cat, and for each of them the Monitor tests at the
same voltage. The raw data then send every failing chip down one path:

Cat         the Cat of CATLST (BL=1), as in Yield Table
judge test  the first test of the Flow with this Cat that has fail bits; its VDDC is the fail voltage
Monitors    which Monitor tests at this voltage list at least half of the same fail addresses
type        the failure types of FBM info. at the judge test. The first one in their order stands for the chip,
            unless its bits belong to a BL or WL that shows only at a lower voltage: a leaky line starts with few bits

A wafer without Function data can still be followed: the highest voltage of the Cat at which a Monitor fails
takes the place of the judge test, and this is marked. Nothing is guessed: a chip whose fail no test shows ends there.
"""
from array import array
import re

import fail_logic
import fbm_workspace as fbm
from engine import PASS_CAT, lot_key
from lot_database import unpack_address
import split_overview
from split_readings import ISB
import split_table
import vmin_workspace as vm
from yield_table import archived, bl0_cats

RAIL = re.compile(r"VDD(?:IT|C)?", re.I)
RETENTION = re.compile("retention", re.I)
ROLES = (("write", re.compile(r"\bW-?\s?Lo", re.I)), ("read", re.compile(r"\bR-?\s?Lo", re.I)), ("retention", RETENTION))
NEAR = 0.02  # V. A retention test is compared with the closest step of the Retention Monitor.
SAME = 1e-9
WORD = 64  # Tests per address mask.
nothing = array("I"), array("Q")


def role_of(row):
    return next((name for name, words in ROLES if words.search(row.get("type") or "")), "other")


def kind_of(row, listed):
    """bits: a test that lists fail addresses. isb: a standby current. dc: everything else."""
    text = f"{row.get('type') or ''} {row['name']}"
    if ISB.search(text.replace("_", " ")):
        return "isb"
    if row.get("vddc") is None or vm.VMIN_NAME.search(row["name"]):
        return "dc"
    if listed:
        return "bits" if row["tno"] in listed else "dc"
    return "bits" if re.search("monitor|function", row.get("type") or "", re.I) else "dc"


def branches(rows):
    """What the Test Flow alone tells: the judge tests of every fail Cat and the Monitor tests that belong to them."""
    cats, listed = bl0_cats(rows), fbm.ADDRESS_TESTS.intersection(row["tno"] for row in rows)
    flow = {}
    for row in rows:
        flow.setdefault(row["tno"], row)
    items = {tno: {"tno": tno, "name": row["name"], "type": row.get("type") or "", "voltage": row.get("vddc"),
                   "kind": kind_of(row, listed), "role": role_of(row)} for tno, row in flow.items()}
    monitors = [items[tno] for tno, row in flow.items() if tno not in cats and not PASS_CAT.search(row["name"])]
    plain = lambda item: re.sub(r"\s", "", item["name"]).casefold()
    result = {}
    for tno, cat in cats.items():
        judge = items[tno]
        found = [item for item in monitors if item["kind"] == judge["kind"] != "dc" and item["voltage"] is not None]
        if judge["kind"] == "isb":
            rails = {rail.upper() for rail in RAIL.findall(judge["name"])}
            found = [item for item in found if rails & {rail.upper() for rail in RAIL.findall(item["name"])}]
        # Retention lowers the voltage of a waiting cell, so it only compares with retention.
        holds = bool(RETENTION.search(judge["name"]))
        found = [item for item in found if (item["role"] == "retention") == holds]
        away = lambda item: abs(item["voltage"] - judge["voltage"]) if judge["voltage"] is not None else 1
        near = min((away(item) for item in found), default=1) if holds else 0
        found = [item for item in found if away(item) <= (near if near <= NEAR else 0) + SAME]
        # The same Pattern comes first.
        found.sort(key=lambda item: plain(item) != plain(judge))
        result.setdefault(cat, []).append({"tno": tno, "monitors": [item["tno"] for item in found]})
    used = {tno for tests in result.values() for test in tests for tno in (test["tno"], *test["monitors"])}
    order = [*(cat for cats in fail_logic.GROUPS.values() for cat in cats), *sorted(result)]
    return {"cats": [{"cat": cat, "group": fail_logic.group_of(cat), "tests": result[cat]} for cat in dict.fromkeys(order) if cat in result],
            "items": {str(tno): item for tno, item in items.items() if tno in used}}


def catalog(db, profiles, folder):
    return vm.catalog(db, profiles) | {"types": fbm.TYPES, "branches": {version: branches(profile["rows"]) for version, profile in profiles.items()},
                                 "logic": logic(fail_logic.load(folder))}


def logic(rules):
    return {"rules": rules, "natures": fail_logic.NATURES, "statuses": fail_logic.STATUSES, "matches": fail_logic.MATCHES}


def top_tests(rows):
    """The tests at the highest voltage of every Monitor sweep but Retention."""
    return [tno for name, stations in vm.monitor_groups(rows).items() if not RETENTION.search(name)
            for tno, _ in stations[max(stations, key=lambda pair: (pair[1], pair[0]))]]


def together(db, row, sweeps, points):
    """{chip: {address: mask over all tests of the sweeps}}."""
    result = {point: {} for point in points}
    for number in range(len(sweeps)):
        dies = vm.wafer_addresses(db, row["id"], row["sha256"], sweeps, number)
        for point in points:
            own = result[point]
            for address, mask in zip(*dies.get(point, nothing)):
                own[address] = own.get(address, 0) | mask << WORD * number
    return result


def match_of(tests, items, masks, evidence, place):
    """How the Monitors repeat the fail, and per test [TNO, fail bits, addresses it shares with the judge test]."""
    lines, sides = [], {"write": 0, "read": 0, "other": 0}
    for tno, count in tests:
        shared = sum(masks[address] >> place[tno] & 1 for address in evidence)
        lines.append([tno, count, shared])
        side = items[tno]["role"] if items[tno]["role"] in sides else "other"
        sides[side] |= 1 << place[tno] if count else 0
    if not lines:
        return "nodata", lines

    def half(mask):
        # Without addresses only the fail itself can be compared.
        return mask and (not evidence or 2 * sum(bool(masks[address] & mask) for address in evidence) >= len(evidence))

    write, read = half(sides["write"]), half(sides["read"])
    if write and read or not (write or read) and half(sides["write"] | sides["read"]):
        return "both", lines
    if write or read:
        return "write" if write else "read", lines
    return "other" if half(sides["other"] | sides["write"] | sides["read"]) else "none", lines


def grown(evidence, masks, limits, changes=()):
    """The line, if at least half of these addresses belong to one BL or WL once the lower voltages are added.

    A broken line fails as a whole at every voltage. One that only grows is scattered at the judge test.
    """
    own = {fbm.position(address, limits[-1]) for address in evidence}
    for kind, area, _ in sorted(fbm.sorted_types([fbm.position(address, limits[-1]) for address in masks], limits, changes), key=lambda found: found[0]):
        if fbm.HUGE < kind < fbm.FOUR and 2 * len(own.intersection(area)) >= len(own):
            return (fbm.BL if kind < fbm.WL else fbm.WL) + fbm.SCATTERED
    return None


def follow(cat, tests, items, counts, masks, place, tops, limits, changes=()):
    """The path of one chip. tests: the judge tests of its Cat. counts: {TNO: fail bits}. masks: {address: tests that list it}."""
    chip = {"state": "dc", "tno": None, "count": None, "voltage": None, "match": "nodata", "monitors": [], "onset": None,
            "types": {}, "main": None, "first": None, "listed": 0, "cut": False}
    judged = [test for test in tests if items[test["tno"]]["kind"] == "bits"]
    if not judged:
        if len(tests) == 1:  # Of several, the raw data do not tell which one was out of its limit.
            chip.update(tno=tests[0]["tno"], voltage=items[tests[0]["tno"]]["voltage"])
        return chip
    recorded = lambda test: [(tno, counts[tno]) for tno in test["monitors"] if counts.get(tno) is not None]
    found = next((test for test in judged if counts.get(test["tno"])), None)
    if found:
        chip.update(state="judged", tno=found["tno"], count=counts[found["tno"]])
        source = 1 << place[found["tno"]]
    elif all(counts.get(test["tno"]) is not None for test in judged):
        return chip | {"state": "passes"}
    else:
        for test in sorted(judged, key=lambda test: -(items[test["tno"]]["voltage"] or 0)):
            failing = [tno for tno, count in recorded(test) if count]
            if failing:
                found, source = test, sum({1 << place[tno] for tno in failing})
                break
        if not found:
            return chip | {"state": "unrecorded"}
        chip["state"] = "monitor"
    chip["voltage"] = items[found["tno"]]["voltage"]
    evidence = [address for address, mask in masks.items() if mask & source]
    chip["match"], chip["monitors"] = match_of(recorded(found), items, masks, evidence, place)
    if chip["state"] == "monitor":
        # A Monitor has one count for all its bits, and several Monitors share theirs.
        chip["count"] = max(len(evidence), *(count for _, count, _ in chip["monitors"]))
    chip["listed"], chip["cut"] = len(evidence), chip["count"] > len(evidence)
    high = sum({1 << place[tno] for tno in tops if counts.get(tno)})
    if evidence and any(counts.get(tno) is not None for tno in tops):
        chip["onset"] = "top" if 2 * sum(bool(masks[address] & high) for address in evidence) >= len(evidence) else "below"
    by_hand = set()
    for kind, area, was in fbm.sorted_types([fbm.position(address, limits[-1]) for address in evidence], limits, changes):
        if was:
            by_hand.add(kind)
        own = chip["types"].setdefault(kind, [0, 0])
        own[0] += 1
        own[1] += len(area)
    chip["main"] = min(chip["types"], default=None)
    # A type chosen by hand stays, also if its bits belong to a line at a lower voltage.
    if chip["main"] is not None and chip["main"] >= fbm.FOUR and chip["main"] not in by_hand and len(masks) > len(evidence):
        line = grown(evidence, masks, limits, changes)
        if line is not None:
            chip["first"], chip["main"] = chip["main"], line
    return chip


def evidence_of(chip, masks, place):
    """The fail addresses at the judge test, or those of the Monitors that take its place."""
    failing = [chip["tno"]] if chip["state"] == "judged" else [tno for tno, count, _ in chip["monitors"] if count]
    source = sum({1 << place[tno] for tno in failing})
    return [address for address, mask in masks.items() if mask & source]


def walk(db, data, profiles):
    """Yield (row, points, cats, place, masks, chips, function) for every wafer.

    masks: {chip: {fail address: tests that list it, as the bits of place}}.
    tests of data: further tests whose fail bits are wanted for each of these chips.
    """
    limits, rows = fbm.limits_of(data), vm.wafer_rows(db, data)
    flow = profiles.get(rows[0]["version"], {}).get("rows", [])
    base, tops = branches(flow), top_tests(flow)
    asked = {int(tno) for tno in data.get("tests", ())}
    judges = {test["tno"] for branch in base["cats"] for test in branch["tests"]}
    items, tests = {int(tno): item for tno, item in base["items"].items()}, {branch["cat"]: branch["tests"] for branch in base["cats"]}
    wanted = [*dict.fromkeys([*(tno for tno, item in items.items() if item["kind"] == "bits"), *tops])]
    place = {tno: number for number, tno in enumerate(wanted)}
    # One archive pass serves every test, also of the Cats this wafer does not have.
    sweeps = tuple(((None, tuple((index, tno, None) for index, tno in enumerate(wanted[start:start + WORD]))),)
                   for start in range(0, len(wanted), WORD))
    with db.connection() as conn:
        for row in rows:
            points, cats = archived(db, row["id"], row["sha256"])
            fails = {point: cat for point, cat in sorted(cats.items()) if cat > 4 and point in points}
            present, changes = fbm.counted_tests(conn, row["id"]), fbm.changes_of(db, row)
            measured, extra = present & place.keys(), present & asked
            counts = vm.die_counts(conn, row["id"], sorted(measured | extra), points) if fails else {}
            masks = together(db, row, sweeps, fails) if fails and measured else dict.fromkeys(fails, {})
            chips = []
            for (x, y), cat in fails.items():
                own = {tno: counts[tno, x, y] for tno in measured if (tno, x, y) in counts}
                chips.append({"x": x, "y": y, "cat": cat, "asked": {str(tno): counts[tno, x, y] for tno in extra if (tno, x, y) in counts},
                              "group": fail_logic.group_of(cat),
                              **follow(cat, tests.get(cat, []), items, own, masks[x, y], place, tops, limits, changes.get((x, y), ()))})
            yield row, points, cats, place, masks, chips, bool(judges & measured)


def report(db, data, profiles):
    """The path of every failing chip of the wafers, and the tested chips of each wafer."""
    return {"wafers": [{"source": row["id"], "points": sorted(points), "classified": bool(cats), "chips": chips, "function": function}
                       for row, points, cats, _, _, chips, function in walk(db, data, profiles)]}


def process(folder, data):
    """Split Analysis for the share of chips on some branches. Wafers excluded or removed there are left out here too."""
    kept, tables = split_table.parts(folder), split_table.load(folder)
    out = {(lot, wafer) for kind in ("removed", "masked") for lot, wafers in kept[kind].items() for wafer in wafers}
    place = lambda row: (lot_key(row["lot"]), int(row["wafer"]))
    readings = [[row for row in wafers if place(row) not in out] for wafers in data["readings"]]
    lots = sorted({place(row)[0] for row in readings[0]} & tables.keys()) if readings else []
    left = sorted({place(row) for wafers in data["readings"] for row in wafers} & out)
    if not lots:
        return {"lots": [], "left": left, "rows": []}
    return split_overview.overview(tables, readings, together=True) | {"lots": lots, "left": left}
