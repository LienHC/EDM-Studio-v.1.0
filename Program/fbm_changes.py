"""Failure types changed by hand on FBM info.

A change belongs to exact fail bits of one chip, not to a voltage or a test: wherever the program finds the same
failure again, it has the type chosen here. The automatic types and the raw data are never altered, so every change
can be taken back. The file is kept beside the archive and names a wafer by the checksum of its raw data.
"""
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock
import json

FILE = "Settings/failure_types.json"  # Kept in Database, so it moves along to a new Studio version.
_LOCK = Lock()
_seen = {}  # {path: (its time and size, what it holds)}


def _read(folder):
    """{checksum: {(x, y): {fail addresses: type}}}. The result is shared and must not be altered."""
    path = Path(folder) / FILE
    try:
        stat = path.stat()
    except FileNotFoundError:
        return {}
    stamp = stat.st_mtime_ns, stat.st_size
    known = _seen.get(path)
    if known and known[0] == stamp:
        return known[1]
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        found = {digest: {tuple(map(int, point.split(","))): {frozenset(map(int, bits)): str(kind) for kind, bits in rows}
                          for point, rows in chips.items()} for digest, chips in data["wafers"].items()}
    except (ValueError, KeyError, TypeError, AttributeError) as exc:
        raise ValueError(f"Database/{FILE} could not be read. Move or repair the file first.") from exc
    _seen[path] = stamp, found
    return found


def of_wafer(folder, digest):
    """{(x, y): {fail addresses: type}} of the chips of one wafer with a changed type."""
    return _read(folder).get(digest, {})


def save(folder, digest, point, add, drop):
    """add: {fail addresses: type}. drop: the fail addresses that get their automatic type back."""
    folder = Path(folder)
    with _LOCK:
        wafers = dict(_read(folder))
        chips = dict(wafers.pop(digest, {}))
        own = {bits: kind for bits, kind in chips.pop(point, {}).items() if bits not in drop} | add
        if own:
            chips[point] = own
        if chips:
            wafers[digest] = chips
        (folder / FILE).parent.mkdir(parents=True, exist_ok=True)
        draft = None
        try:
            with NamedTemporaryFile(dir=folder, prefix=".types-", mode="w", encoding="utf-8", delete=False) as stream:
                draft = Path(stream.name)
                json.dump({"wafers": {name: {f"{x},{y}": [[kind, sorted(bits)] for bits, kind in rows.items()]
                                             for (x, y), rows in chips.items()} for name, chips in wafers.items()}},
                          stream, separators=(",", ":"))
            draft.replace(folder / FILE)
            _seen.pop(folder / FILE, None)
        finally:
            if draft is not None:
                draft.unlink(missing_ok=True)
