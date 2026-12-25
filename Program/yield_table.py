"""Yield from lossless Lot Database sources. Never modify the measurement index."""
from array import array
from collections import Counter
from contextlib import closing
from functools import lru_cache
import json
import math
from pathlib import Path
import re
import sqlite3
from tempfile import TemporaryDirectory
from threading import Lock
import zlib

from engine import PASS_CAT, first_category, lot_key, text_stream
from lot_database import label_source_wts
from measurement import FIELDS, SECTION, SECTION_START

STORE_FILE = "Cache/vmin_cache.sqlite3"  # The same file as in vmin_workspace. It can be deleted at any time.
DIES_FORMAT = 1  # Increase it when parse() reads something else.
READING = Lock()


def catalog(db):
    if not db.path.exists():
        return {"sources": []}
    with db.connection() as conn:
        rows = [dict(row) for row in conn.execute(
            "SELECT id,lot,wafer,step,wt,version,sha256 FROM sources ORDER BY lot,wafer,step,id")]
    label_source_wts(rows)
    for row in rows:
        row["lot"] = lot_key(row["lot"])
        row["scope"] = "Ver.{} · {}".format(row["version"], "WT{}".format(row["wt"])
                                            if row["wt"] else "STEP {}".format(row["step"]))
    return {"sources": rows}


def parse(lines):
    starts, results = set(), {}
    tno = point = None
    for line in lines:
        if SECTION_START.match(line):
            match = SECTION.match(line)
            tno = int(match[1]) if match else None
            point = None
        if tno not in (0, 1000):
            continue
        fields = {m[1].upper(): m[2] for m in FIELDS.finditer(line)}
        if "X" in fields or "Y" in fields:
            try:
                point = int(fields["X"]), int(fields["Y"])
            except (ValueError, KeyError):
                point = None
            if tno == 0 and point is not None:
                starts.add(point)
        if tno == 1000 and point is not None and "CATLST" in fields:
            bits = fields["CATLST"]
            if re.fullmatch("[01]+", bits):
                results[point] = first_category(bits, ()) or 0
            point = None
    return starts, results


def die_store(db):
    path = db.folder / STORE_FILE
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise sqlite3.OperationalError("The cache folder is not available.") from exc
    store = sqlite3.connect(path, timeout=5)
    try:
        store.execute("CREATE TABLE IF NOT EXISTS dies(key TEXT PRIMARY KEY, data BLOB NOT NULL)")
    except sqlite3.Error:
        store.close()
        raise
    return store


@lru_cache(maxsize=1024)
def archived(db, file_id, digest):
    """Tested dies and their Cat. Kept after the first time: a file with this digest never changes."""
    key = f"{DIES_FORMAT}:{digest}"
    try:
        with closing(die_store(db)) as store:
            found = store.execute("SELECT data FROM dies WHERE key=?", (key,)).fetchone()
        if found:
            starts, results = json.loads(zlib.decompress(found[0]))
            return {tuple(point) for point in starts}, {(x, y): cat for x, y, cat in results}
    except (sqlite3.Error, zlib.error, ValueError, TypeError):
        pass  # An unreadable cache is only slower.
    with TemporaryDirectory() as folder:
        path = Path(folder) / "source.asc"
        db.export_original(file_id, path)
        with text_stream(path) as stream:
            starts, results = parse(stream)
    data = zlib.compress(json.dumps([sorted(starts), [(*point, cat) for point, cat in results.items()]]).encode())
    try:
        with closing(die_store(db)) as store, store:
            store.execute("INSERT OR REPLACE INTO dies VALUES(?,?)", (key, data))
    except sqlite3.Error:
        pass
    return starts, results


def bl0_cats(rows):
    """Keep classified tests in Flow order for the BL=0 first-fail lookup."""
    cats = {}
    for row in rows:
        if PASS_CAT.search(row.get("name") or ""):
            continue
        code = str(row.get("fail_cat") or "").strip().upper().removeprefix("C")
        cat = int(code.split(".")[0]) if re.fullmatch(r"\d+(?:\.0+)?", code) else 0
        if 5 <= cat <= 60:
            cats.setdefault(row["tno"], cat)
    return cats


def first_fails_in_flow(db, file_id, cats, tested_points, results=None):
    """{die: (TNO, FBC)} of the first failing test. With results ({die: Cat}), only the tests that judge that Cat."""
    # The measurement index stores scalar FCNTD as kind FBC.
    order = {tno: position for position, tno in enumerate(cats)}
    first = {}
    with db.connection() as conn:
        for tno, x, y, fcntd in conn.execute(
            "SELECT tno,x,y,value FROM readings WHERE source=? AND kind='FBC' AND value>0",
            (file_id,),
        ):
            point = x, y
            if point in tested_points and tno in order and (results is None or cats[tno] == results.get(point)):
                previous = first.get(point)
                if previous is None or order[tno] < order[previous[0]]:
                    first[point] = (tno, fcntd)
    return first


@lru_cache(maxsize=24)
def scope_footprint(db, sources):
    """Use the broadest measured footprint in the Flow and stage for every selection."""
    footprint = set()
    for file_id, digest in sources:
        points, _ = archived(db, file_id, digest)
        if len(points) > len(footprint):
            footprint = points
    return footprint


def report(db, data, profiles):
    sources = {row["id"]: row for row in catalog(db)["sources"]}
    ids = list(dict.fromkeys(data["ids"]))
    if not ids:
        raise ValueError("Select at least one wafer.")
    ref = sources[ids[0]]
    if any(sources[index]["scope"] != ref["scope"] for index in ids):
        raise ValueError("Select the same Test Flow version and stage.")
    scope_sources = tuple(sorted(
        (row["id"], row["sha256"]) for row in sources.values() if row["scope"] == ref["scope"]
    ))
    # Quick clicks ask several times. The first one reads the wafers, the others wait for its result.
    with READING:
        footprint = scope_footprint(db, scope_sources)
    if not footprint:
        raise ValueError("No TNO=0 coordinates in the selected Flow and stage.")
    flow = profiles.get(ref["version"], {}).get("rows", [])
    cats = bl0_cats(flow)
    runs = []
    alone = {cat: tno for tno, cat in cats.items() if list(cats.values()).count(cat) == 1}
    judging = set()
    fail_tno_counts = Counter()
    for index in ids:
        row = sources[index]
        starts, results = archived(db, index, row["sha256"])
        points = starts & footprint
        first_fails = first_fails_in_flow(db, index, cats, points) if cats and points else {}
        judged = first_fails_in_flow(db, index, cats, points, results) if cats and points else {}
        judges = []
        dies = []
        differing = []
        for point in sorted(points):
            bl1 = results.get(point, 0)
            original_cat = 0 if bl1 in (3, 4) else bl1
            first_tno, fcntd = first_fails.get(point, (None, None))
            bl0 = cats.get(first_tno, original_cat)
            if bl1 and bl1 != bl0 and first_tno is not None:
                fail_tno_counts[first_tno] += 1
                differing.append((*point, first_tno, fcntd))
            dies.append((*point, bl1, bl0))
            # The test behind the Cat. Without its result, a Cat with one test still names it.
            tests = [judged.get(point, (alone.get(bl1),))[0], first_tno if first_tno is not None else alone.get(bl0)]
            if any(tests):
                judges.append((*point, *tests))
                judging.update(tests)
        warnings = []
        if not starts:
            warnings.append("No TNO=0 coordinates")
        if starts - footprint:
            warnings.append("Outside reference: {}".format(len(starts - footprint)))
        if starts != results.keys():
            warnings.append("TNO=0 / CATLST mismatch")
        runs.append({"id": index, "dies": dies, "differing": differing, "judges": judges, "warning": " · ".join(warnings)})
    flow_items = {item["tno"]: item for item in flow}
    patterns = {}
    voltages = Counter()
    fail_items = {}
    for tno in cats:
        count = fail_tno_counts[tno]
        if not count:
            continue
        item = flow_items[tno]
        voltage = item.get("vddc")
        voltages[voltage] += count
        fail_items[tno] = {"name": item["name"], "voltage": voltage}
        name = " ".join(item["name"].split())
        pattern = patterns.setdefault(name.casefold(), {"name": name, "count": 0})
        pattern["count"] += count
    return {
        "footprint": sorted(footprint),
        "runs": runs,
        "fail_items": fail_items,
        "judge_items": {tno: {"name": " ".join(flow_items[tno]["name"].split()), "voltage": flow_items[tno].get("vddc")} for tno in cats if tno in judging},
        "first_fail": {
            "total": fail_tno_counts.total(),
            "patterns": sorted(patterns.values(), key=lambda row: -row["count"]),
            "voltages": [{"voltage": voltage, "count": count} for voltage, count in voltages.items()],
        },
    }


# A wafer is listed when chance alone would explain its concentration in less than 1 of 100 cases.
CHANCE = 0.01


@lru_cache(maxsize=4096)
def die_cats(db, file_id, digest, bl0):
    """x, y, Cat of every classified die. bl0 holds the (TNO, Cat) pairs of the Flow, or None for BL=1."""
    starts, results = archived(db, file_id, digest)
    flow = dict(bl0 or ())
    first = first_fails_in_flow(db, file_id, flow, starts) if flow else {}
    flat = array("i")
    for point in starts:
        cat = results.get(point, 0)
        if bl0 is not None:
            cat = flow[first[point][0]] if point in first else 0 if cat in (3, 4) else cat
        if cat:
            flat.extend((*point, cat))
    return flat


def chance(inside_fail, inside, outside_fail, outside):
    """One-sided Fisher exact test: probability of at least this many fails inside by chance."""
    total, fails = inside + outside, inside_fail + outside_fail

    def ways(n, k):
        return math.lgamma(n + 1) - math.lgamma(k + 1) - math.lgamma(n - k + 1)

    return min(1.0, sum(math.exp(ways(fails, k) + ways(total - fails, inside - k) - ways(total, inside))
                        for k in range(inside_fail, min(fails, inside) + 1) if inside - k <= total - fails))


def similar(db, data, profiles):
    """Compare the fail rate inside a drawn area with the rest of each wafer in the same Flow and stage."""
    rows = catalog(db)["sources"]
    ref = next((row for row in rows if row["id"] == data["source"]), None)
    if ref is None:
        raise ValueError("Select a wafer first.")
    rows = [row for row in rows if row["scope"] == ref["scope"]]
    with READING:
        footprint = scope_footprint(db, tuple(sorted((row["id"], row["sha256"]) for row in rows)))
    area = {(int(x), int(y)) for x, y in data["area"]} & footprint
    if not area:
        raise ValueError("Draw an area on the wafer first.")
    if len(area) == len(footprint):
        raise ValueError("Leave some dies outside the area to compare with.")
    wanted = set(data["cats"]) if data.get("cats") else None
    bl0 = tuple(bl0_cats(profiles.get(ref["version"], {}).get("rows", [])).items()) if data.get("bl") == 0 else None
    result = []
    for row in rows:
        flat = die_cats(db, row["id"], row["sha256"], bl0)
        tested, failed = [0, 0], [0, 0]
        for i in range(0, len(flat), 3):
            point, cat = (flat[i], flat[i + 1]), flat[i + 2]
            if point in footprint:
                side = point not in area
                tested[side] += 1
                failed[side] += cat in wanted if wanted else not 1 <= cat <= 4
        # Too few classified dies on either side say nothing about the pattern.
        enough = tested[0] * 2 >= len(area) and tested[1] * 2 >= len(footprint) - len(area)
        gap = failed[0] / tested[0] - failed[1] / tested[1] if enough else None
        result.append({"id": row["id"], "inside": [failed[0], tested[0]], "outside": [failed[1], tested[1]], "gap": gap,
                       "match": enough and gap > 0 and chance(failed[0], tested[0], failed[1], tested[1]) < CHANCE})
    result.sort(key=lambda row: (row["gap"] is None, -(row["gap"] or 0), -row["inside"][0], row["id"]))
    return {"source": ref["id"], "area": len(area), "wafers": result}
