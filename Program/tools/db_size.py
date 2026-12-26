"""Show what takes the room in a Lot Database: python tools/db_size.py [Database folder] [wafers]

Only reads: the file is opened read-only and nothing is written, not even a temporary file.
Only sizes are shown, no Lot, wafer, test or folder name. The original ASC files are company test data:
they stay as they are, so they are not opened and only their stored size is given.
"wafers" is how many runs are looked at in detail (default 12, 0 for all). They are spread over the
whole file, and the others are estimated from the size of their ASC.
"""
from array import array
from collections import defaultdict
from contextlib import closing
from pathlib import Path
import json
import sqlite3
import sys
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import data_folder
from lot_database import raw_vector

CELL = 4  # Pointer and length of one row in a page.


def row_size(values):
    """Bytes of one row in the SQLite record format."""
    size = CELL + 1 + len(values)
    for value in values:
        if isinstance(value, int):
            size += next((n for n in (1, 2, 3, 4, 6) if -(1 << 8 * n - 1) <= value < 1 << 8 * n - 1), 8) if value not in (0, 1) else 0
        elif isinstance(value, float):
            size += 8 if value != int(value) or abs(value) >= 1 << 47 else row_size([int(value)]) - CELL - 2
        elif value is not None:
            size += len(value if isinstance(value, bytes) else value.encode())
    return size


def look_at(db, source):
    """{part: [bytes now, bytes in another layout]} of one run."""
    parts = {}
    now = new = 0
    groups = defaultdict(list)
    for tno, kind, x, y, line, value in db.execute(
            "SELECT tno,kind,x,y,line,value FROM readings WHERE source=? ORDER BY tno,kind,x,y", (source,)):
        now += row_size((source, tno, kind, x, y, line, value))
        groups[tno, kind].append((x, y, line, value.hex() if isinstance(value, bytes) else value))
    for (tno, kind), rows in groups.items():
        new += row_size((source, tno, kind, zlib.compress(json.dumps(list(zip(*rows))).encode())))
    parts["Readings"] = [now, new]

    now = new = 0
    chips = defaultdict(list)
    for tno, x, y, line, data in db.execute("SELECT tno,x,y,line,data FROM vectors WHERE source=? ORDER BY tno", (source,)):
        now += row_size((source, tno, x, y, line, data))
        chips[x, y].append((tno, line, data))
    for (x, y), rows in chips.items():
        whole = b"".join(array("I", (tno, line)).tobytes() + raw_vector(data) for tno, line, data in rows)
        new += row_size((source, x, y, zlib.compress(whole)))
    parts["Fail bits by BLK"] = [now, new]

    return parts


def measure(folder, wafers=12, progress=lambda _: None):
    path = Path(folder).resolve() / "lot.sqlite3"
    if not path.is_file():
        raise ValueError("No lot.sqlite3 in this folder.")
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        db.execute("PRAGMA temp_store=MEMORY")
        page, pages, free = (db.execute("PRAGMA " + name).fetchone()[0] for name in ("page_size", "page_count", "freelist_count"))
        runs = db.execute("SELECT id,size FROM sources ORDER BY id").fetchall()
        if not runs:
            raise ValueError("The Database holds no Raw Data.")
        count = len(runs) if wafers <= 0 else min(wafers, len(runs))
        chosen = [runs[i * len(runs) // count] for i in range(count)]
        found = defaultdict(lambda: [0, 0])
        for number, (source, _) in enumerate(chosen, 1):
            progress(f"Looking at run {number} of {count}")
            for name, (now, new) in look_at(db, source).items():
                found[name][0] += now
                found[name][1] += new
        scale = sum(size for _, size in runs) / max(1, sum(size for _, size in chosen))
        # The stored size of the originals is known for every run.
        stored = db.execute("SELECT coalesce(sum(length(data)),0) FROM originals").fetchone()[0]
    parts = {name: [now * scale, new * scale] for name, (now, new) in found.items()}
    parts["Original ASC"] = [stored, stored]
    cache = Path(folder) / data_folder.CACHE
    return {"file": page * pages, "free": page * free, "runs": len(runs), "looked": count, "asc": sum(size for _, size in runs),
            "cache": sum(item.stat().st_size for item in cache.rglob("*") if item.is_file()) if cache.is_dir() else 0,
            "parts": parts}


def report(result):
    size, parts = result["file"], result["parts"]
    line = lambda name, now, new="", note="": f"{name:<24}{now:>12}{new:>14}  {note}".rstrip()
    mb = lambda value: f"{value / 1e6:,.2f} MB"
    rest = size - result["free"] - sum(now for now, _ in parts.values())
    saved = sum(max(0, now - new) for now, new in parts.values())
    return "\n".join((
        f"Runs: {result['runs']:,}, looked at: {result['looked']:,}" + ("" if result["looked"] == result["runs"] else " (the rest is estimated)"),
        f"ASC files before import: {mb(result['asc'])}",
        "",
        line("lot.sqlite3", "Now", "Other layout", "Share now"),
        *(line(name, mb(now), "unchanged" if new == now else mb(new), f"{100 * now / size:.0f}%") for name, (now, new) in sorted(parts.items(), key=lambda item: -item[1][0])),
        line("Page space and lists", mb(rest), "", f"{100 * rest / size:.0f}%"),
        line("Free pages", mb(result["free"]), "", f"{100 * result['free'] / size:.0f}%"),
        line("Whole file", mb(size), "", f"could save about {100 * saved / size:.0f}%"),
        "",
        f"Cache folder: {mb(result['cache'])}",
    ))


def main(argv):
    folder = Path(argv[0]) if argv else Path(__file__).resolve().parents[2] / data_folder.NAME
    try:
        print(report(measure(folder, int(argv[1]) if len(argv) > 1 else 12, lambda text: print(text, flush=True))))
    except (ValueError, OSError, sqlite3.Error) as error:
        print(f"Not measured: {error}" if isinstance(error, ValueError) else "Not measured: the Database could not be read. Close EDM Studio and try again.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
