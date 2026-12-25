"""Compare per-TNO Fail Address storage with a deduplicated candidate.

The source Lot Database is only read. Two complete copies are written to a new
folder: a baseline with one row per output (TNO, die, address), and a candidate
that stores each address once per run, die and AFM Reset interval with its TNOs.
"""
from argparse import ArgumentParser
from collections import Counter, defaultdict
from contextlib import closing
from datetime import datetime
from itertools import groupby
from pathlib import Path
from tempfile import TemporaryDirectory
import csv
import re
import shutil
import sqlite3
import sys

from openpyxl import load_workbook

from excel_book import Book
from engine import identity, lot_key, read_asc
from lot_database import VECTOR, LotDatabase, pack_address, raw_vector

ADDRESS_LIMIT = 1000  # Function Go/No-Go address records per item
DETAIL_ROWS = 100_000

BASELINE_SCHEMA = """CREATE TABLE address_outputs (
    source INTEGER, tno INTEGER, x INTEGER, y INTEGER, address INTEGER, records INTEGER NOT NULL,
    PRIMARY KEY (source, tno, x, y, address)
) WITHOUT ROWID"""
CANDIDATE_SCHEMA = """
CREATE TABLE tno_sets (
    id INTEGER, tno INTEGER, records INTEGER NOT NULL, PRIMARY KEY (id, tno)
) WITHOUT ROWID;
CREATE TABLE fail_addresses (
    source INTEGER, reset_interval INTEGER, x INTEGER, y INTEGER, address INTEGER, tno_set INTEGER NOT NULL,
    PRIMARY KEY (source, reset_interval, x, y, address)
) WITHOUT ROWID;
CREATE VIEW address_outputs_view AS
    SELECT a.source, s.tno, a.x, a.y, a.address, s.records
    FROM fail_addresses a JOIN tno_sets s ON s.id = a.tno_set;
"""


def flow_intervals(rows):
    """Return ({tno: interval}, number of AFM Reset rows) in Flow order."""
    rows = iter(rows)
    header = [re.sub(r"\s+", "", str(cell or "")).lower().rstrip(".") for cell in next(rows, ())]
    if header[:4] != ["type", "testnumber", "failcat", "testname"]:
        raise ValueError("Expected the Test Flow headers: Type, Test Number, Fail Cat, Test Name.")
    intervals, resets = {}, 0
    for row in rows:
        cells = [str("" if cell is None else cell).strip() for cell in (*row, *(None,) * 4)[:4]]
        if " ".join(cells[3].lower().split()) == "afm reset":
            resets += 1
        elif re.fullmatch(r"\d+(?:\.0+)?", cells[1]):
            intervals[int(cells[1].split(".")[0])] = resets
    return intervals, resets


def read_flow(path):
    if path.suffix.lower() == ".csv":
        with path.open(encoding="utf-8-sig", newline="") as stream:
            return flow_intervals(csv.reader(stream))
    with closing(load_workbook(path, read_only=True, data_only=True)) as book:
        return flow_intervals(book.worksheets[0].iter_rows(values_only=True))


def flow_files(paths):
    flows = {}
    for path in paths:
        match = re.search(r"Ver\.\s*([A-Z]{2})$", path.stem, re.I)
        if not match:
            raise ValueError(f"{path.name}: the file name must end with the version, for example Ver.EA.")
        version = match[1].upper()
        if version in flows:
            raise ValueError(f"More than one Flow file for Ver.{version}.")
        flows[version] = read_flow(path)
    return flows


def fill_baseline(archive, conn, sources, progress):
    """Index every address record from the archived ASC files, including repeats."""
    audits = {}
    for source in sources:
        rows, total, prefixes = [], 0, Counter()

        def flush():
            conn.executemany("INSERT INTO address_outputs VALUES (?,?,?,?,?,1) "
                             "ON CONFLICT DO UPDATE SET records=records+1", rows)
            rows.clear()

        def address(_, fields):
            nonlocal total
            prefix, tno, x, y, *location = fields
            rows.append((source["id"], tno, x, y, pack_address(*location)))
            prefixes[prefix] += 1
            total += 1
            if len(rows) >= 20_000:
                flush()

        with TemporaryDirectory() as folder:
            path = Path(folder) / "source.asc"
            archive.export_original(source["id"], path)
            phase = read_asc(identity(path), fbc=False, report=progress, address_sink=address)
        flush()
        audits[source["id"]] = {"records": total, "invalid": phase.invalid_addresses, "prefixes": dict(prefixes)}
    conn.commit()
    return audits


def fill_candidate(baseline, conn, sources, flows):
    """Merge equal addresses inside one interval. Never merge a TNO the Flow does not list."""
    baseline.execute("CREATE TEMP TABLE intervals (source, tno, reset_interval, PRIMARY KEY (source, tno))")
    unlisted = {}
    for source in sources:
        known, _ = flows.get(source["version"], ({}, 0))
        tnos = [row[0] for row in baseline.execute(
            "SELECT DISTINCT tno FROM address_outputs WHERE source=?", (source["id"],))]
        unlisted[source["id"]] = sorted(tno for tno in tnos if tno not in known)
        baseline.executemany("INSERT INTO intervals VALUES (?,?,?)",
                             ((source["id"], tno, known.get(tno, -1 - tno)) for tno in tnos))
    ordered = baseline.execute(
        "SELECT a.source, i.reset_interval, a.x, a.y, a.address, a.tno, a.records FROM address_outputs a "
        "JOIN intervals i ON i.source=a.source AND i.tno=a.tno ORDER BY 1,2,3,4,5,6")
    sets = {}

    def merged():
        for key, group in groupby(ordered, lambda row: row[:5]):
            tnos = tuple(row[5:] for row in group)
            yield (*key, sets.setdefault(tnos, len(sets) + 1))

    conn.executemany("INSERT INTO fail_addresses VALUES (?,?,?,?,?,?)", merged())
    conn.executemany("INSERT INTO tno_sets VALUES (?,?,?)",
                     ((number, tno, records) for tnos, number in sets.items() for tno, records in tnos))
    conn.commit()
    baseline.commit()
    return unlisted


def round_trip(candidate, baseline_path, sources):
    """Expand the candidate and compare it with the baseline in both directions."""
    candidate.execute("ATTACH ? AS base", (str(baseline_path),))
    columns = "source,tno,x,y,address,records"
    result = {source["id"]: {"missing": 0, "extra": 0} for source in sources}
    expanded, stored = f"SELECT {columns} FROM address_outputs_view", f"SELECT {columns} FROM base.address_outputs"
    for label, first, second in (("missing", stored, expanded), ("extra", expanded, stored)):
        for source, count in candidate.execute(
                f"SELECT source, count(*) FROM ({first} EXCEPT {second}) GROUP BY source"):
            result[source][label] = count
    candidate.commit()
    candidate.execute("DETACH base")
    return result


def die_status(total, fcntd, blocks, counts):
    """Address and BLK records describe FCNTD. They are never added to it."""
    if blocks is not None and any(count > blocks[blk] for blk, count in counts.items()):
        return "Address exceeds FBC by BLK"
    if blocks is not None and type(fcntd) is int and sum(blocks) != fcntd:
        return "FBC by BLK total differs from FBC"
    if type(fcntd) is not int:
        return "No FBC"
    if total > fcntd:
        return "Address exceeds FBC"
    if total == fcntd:
        return "Match"
    if total >= ADDRESS_LIMIT:
        return "Address limit, BLK counts complete" if blocks is not None else "Address limit, location incomplete"
    return "Fewer addresses than FBC"


def reconcile(candidate, source):
    """Check each die and TNO that output addresses, using the candidate's expanded lists."""
    statuses, details = defaultdict(Counter), []
    rows = candidate.execute(
        "SELECT tno,x,y,address>>18 AS blk,count(*) FROM address_outputs_view WHERE source=? "
        "GROUP BY 1,2,3,4 ORDER BY 1,2,3,4", (source,))
    for (tno, x, y), group in groupby(rows, lambda row: row[:3]):
        counts = {row[3]: row[4] for row in group}
        key = source, tno, x, y
        fcntd = candidate.execute(
            "SELECT value FROM readings WHERE source=? AND tno=? AND kind='FBC' AND x=? AND y=?", key).fetchone()
        vector = candidate.execute("SELECT data FROM vectors WHERE source=? AND tno=? AND x=? AND y=?", key).fetchone()
        fcntd = fcntd[0] if fcntd else None
        blocks = VECTOR.unpack(raw_vector(vector[0])) if vector else None
        total = sum(counts.values())
        status = die_status(total, fcntd, blocks, counts)
        statuses[tno][status] += 1
        if status != "Match" and len(details) < DETAIL_ROWS:
            details.append((tno, x, y, total, fcntd, sum(blocks) if blocks else None, status))
    return statuses, details


def compact_size(path):
    with closing(sqlite3.connect(path)) as conn:
        conn.execute("VACUUM")
    return path.stat().st_size


def write_report(path, result):
    with Book(path, {"strings_to_formulas": False, "strings_to_urls": False}) as book:
        heading = book.add_format({"bold": True, "bg_color": "#164356", "font_color": "#FFFFFF"})

        def sheet(name, columns, rows):
            page = book.add_worksheet(name)
            page.freeze_panes(1, 0)
            page.write_row(0, 0, columns, heading)
            for index, row in enumerate(rows, 1):
                page.write_row(index, 0, row)

        sheet("Summary", ("Item", "Value"), result["summary"])
        sheet("Runs", ("Source", "Lot", "Wafer", "STEP", "Version", "ASC records", "Invalid records",
                       "TNO outputs", "Stored addresses", "Missing outputs", "Extra outputs",
                       "AFM Reset rows", "TNOs not in Flow", "First field values"), result["runs"])
        sheet("TNO check", ("Source", "TNO", "Status", "Dies"), result["checks"])
        sheet("Die differences", ("Source", "TNO", "X", "Y", "Unique addresses", "FBC",
                                  "FBC by BLK total", "Status"), result["details"][:DETAIL_ROWS])


def compare(database, destination, flows, ids=None, progress=lambda _: None):
    """Create both versions and the comparison workbook in a new folder."""
    database = Path(database).resolve()
    if not database.is_file():
        raise ValueError("Lot Database not found.")
    archive = LotDatabase(database.parent)
    if database != archive.path.resolve():
        raise ValueError("Select a Database/lot.sqlite3 file.")
    with archive.connection() as conn:
        sources = [dict(row) for row in conn.execute("SELECT id,lot,wafer,step,version FROM sources ORDER BY id")]
    if ids:
        if unknown := set(ids) - {row["id"] for row in sources}:
            raise ValueError(f"Unknown source IDs: {sorted(unknown)}")
        sources = [row for row in sources if row["id"] in set(ids)]
    if not sources:
        raise ValueError("The Lot Database has no archived ASC.")
    folder = Path(destination) / f"Address_Dedup_{datetime.now():%Y%m%d_%H%M%S_%f}"
    folder.mkdir(parents=True)
    baseline_path, candidate_path = folder / "baseline.sqlite3", folder / "candidate.sqlite3"
    progress("Copying the Lot Database")
    with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)) as conn:
        conn.execute("VACUUM INTO ?", (str(baseline_path),))
    shutil.copyfile(baseline_path, candidate_path)
    base_size = compact_size(candidate_path)

    with closing(sqlite3.connect(baseline_path)) as baseline, closing(sqlite3.connect(candidate_path)) as candidate:
        baseline.execute(BASELINE_SCHEMA)
        candidate.executescript(CANDIDATE_SCHEMA)
        audits = fill_baseline(archive, baseline, sources, progress)
        progress("Building the deduplicated candidate")
        unlisted = fill_candidate(baseline, candidate, sources, flows)
        progress("Comparing both versions")
        trips = round_trip(candidate, baseline_path, sources)
        runs, checks, details, statuses = [], [], [], Counter()
        for source in sources:
            index = source["id"]
            audit, trip = audits[index], trips[index]
            outputs, records = baseline.execute(
                "SELECT count(*), coalesce(sum(records),0) FROM address_outputs WHERE source=?", (index,)).fetchone()
            stored = candidate.execute("SELECT count(*) FROM fail_addresses WHERE source=?", (index,)).fetchone()[0]
            if records != audit["records"]:
                raise ValueError(f"Source {index}: baseline has {records} of {audit['records']} ASC address records.")
            flow = flows.get(source["version"])
            runs.append((index, lot_key(source["lot"]), source["wafer"], source["step"], source["version"],
                         audit["records"], audit["invalid"], outputs, stored, trip["missing"], trip["extra"],
                         flow[1] if flow else "No Flow", ", ".join(map(str, unlisted[index])),
                         ", ".join(f"{value}: {count}" for value, count in sorted(audit["prefixes"].items()))))
            by_tno, differences = reconcile(candidate, index)
            for tno, counts in by_tno.items():
                statuses.update(counts)
                checks.extend((index, tno, status, count) for status, count in counts.items())
            details.extend((index, *row) for row in differences)
    baseline_size, candidate_size = compact_size(baseline_path), compact_size(candidate_path)
    baseline_data, candidate_data = baseline_size - base_size, candidate_size - base_size
    mismatches = sum(row["missing"] + row["extra"] for row in trips.values())
    versions = {row["version"] for row in sources}
    unverified = sorted(version for version in versions if not flows.get(version, ({}, 0))[1])
    summary = [
        ("Per-TNO address lists", "Identical" if not mismatches else f"{mismatches} mismatches"),
        ("Runs", len(sources)),
        ("TNO outputs in baseline", sum(row[7] for row in runs)),
        ("Addresses stored in candidate", sum(row[8] for row in runs)),
        ("Invalid address records", sum(row[6] for row in runs)),
        ("Baseline file (bytes)", baseline_size),
        ("Candidate file (bytes)", candidate_size),
        ("Baseline address data (bytes)", baseline_data),
        ("Candidate address data (bytes)", candidate_data),
        ("Address data saved (%)", round(100 * (1 - candidate_data / baseline_data), 2) if baseline_data > 0 else 0),
        ("Full file saved (%)", round(100 * (1 - candidate_size / baseline_size), 2)),
        ("AFM Reset boundaries unverified", ", ".join(f"Ver.{version}" for version in unverified) or "None"),
        *((f"Dies and TNOs: {status}", count) for status, count in sorted(statuses.items())),
        ("Meaning of a TNO list", "TNOs that output the address. Not proof of a new failure at each TNO."),
    ]
    result = {"folder": folder, "mismatches": mismatches, "statuses": dict(statuses),
              "summary": summary, "runs": runs, "checks": checks, "details": details}
    write_report(folder / "comparison.xlsx", result)
    return result


def main(argv=None):
    root = Path(__file__).resolve().parent.parent
    parser = ArgumentParser(description="Compare current and deduplicated Fail Address storage.")
    parser.add_argument("--database", type=Path, default=root / "Database" / "lot.sqlite3")
    parser.add_argument("--output", type=Path, help="Default: Output/Address_Dedup in the data folder")
    parser.add_argument("--flow", type=Path, action="append", default=[],
                        help="Test Flow Excel or CSV named ... Ver.XX, including its AFM Reset rows. Repeat per version.")
    parser.add_argument("--source", type=int, action="append", help="Source ID. Repeat to select several. Default: all")
    args = parser.parse_args(argv)
    try:
        result = compare(args.database, args.output or args.database.resolve().parent / "Output" / "Address_Dedup",
                         flow_files(args.flow), args.source, lambda text: print(text, flush=True))
    except (OSError, ValueError, sqlite3.Error) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 2
    for name, value in result["summary"]:
        print(f"{name}: {value}")
    print(result["folder"])
    return 1 if result["mismatches"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
