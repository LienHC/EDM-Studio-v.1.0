"""Sub-lots: wafers of one archived Lot shown and compared under typed Lot IDs. The archive itself is not changed."""
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock
import json

from engine import lot_key

SPLITS_FILE = "Settings/lot_splits.json"  # Kept in Database, so it moves along to a new Studio version.
PART_LIMIT = 12
NAME_LIMIT = 24
_LOCK = Lock()


def load(folder):
    """Entries of {lot, version, parts: [{name, wafers}]}. The first part holds every wafer not listed in another one.
    A part can have a label: its name in the charts of Database, the Lot ID stays."""
    path = Path(folder) / SPLITS_FILE
    if not path.is_file():
        return []
    try:
        return [{"lot": str(entry["lot"]), "version": entry["version"],
                 "parts": [{"name": str(part["name"]), "wafers": [int(wafer) for wafer in part["wafers"]],
                            **({"label": str(part["label"])} if part.get("label") else {})} for part in entry["parts"]]}
                for entry in json.loads(path.read_text(encoding="utf-8"))["lots"] if entry["parts"]]
    except (ValueError, KeyError, TypeError, AttributeError) as exc:
        raise ValueError(f"Database/{SPLITS_FILE} could not be read. Move or repair the file first.") from exc


def namer(folder):
    """A function giving the Lot ID shown for a wafer."""
    names = {}
    for entry in load(folder):
        key = entry["lot"], entry["version"]
        names[key] = entry["parts"][0]["name"]
        for part in entry["parts"][1:]:
            for wafer in part["wafers"]:
                names[(*key, wafer)] = part["name"]

    def name(lot, version, wafer):
        key = lot_key(lot), version
        return names.get((*key, int(wafer))) or names.get(key) or key[0]
    return name


def save(folder, lot, version, parts, lots):
    """Store the parts of one Lot. lots holds the (lot, version) pairs of the archive, whose IDs stay taken."""
    lot = lot_key(lot)
    if (lot, version) not in lots:
        raise ValueError("Select a Lot from the Database first.")
    clean, used = [], set()
    for i, part in enumerate(parts):
        wafers = sorted({int(wafer) for wafer in part.get("wafers") or ()}) if i else []
        if i and not wafers:
            continue
        name = " ".join(str(part.get("name") or "").split())
        if not name or len(name) > NAME_LIMIT:
            raise ValueError(f"Enter a Lot ID of 1 to {NAME_LIMIT} characters for every group.")
        if used.intersection(wafers) or not all(1 <= wafer <= 25 for wafer in wafers):
            raise ValueError("Each wafer can belong to one group only.")
        used.update(wafers)
        label = " ".join(str(part.get("label") or "").split())
        if len(label) > NAME_LIMIT:
            raise ValueError(f"Enter a label of up to {NAME_LIMIT} characters.")
        clean.append({"name": name, "wafers": wafers, **({"label": label} if label and label != name else {})})
    if not clean:
        raise ValueError("Keep at least one group.")
    if len(clean) > PART_LIMIT:
        raise ValueError(f"A Lot can be split into up to {PART_LIMIT} groups.")
    with _LOCK:
        entries = [entry for entry in load(folder) if (entry["lot"], entry["version"]) != (lot, version)]
        split = {(entry["lot"], entry["version"]) for entry in entries}
        # Wafers with one Lot ID are pooled, so an ID may stand for one group only.
        taken = {part["name"].casefold() for entry in entries if entry["version"] == version for part in entry["parts"]}
        taken |= {other.casefold() for other, release in lots if release == version and other != lot and (other, release) not in split}
        for part in clean:
            if part["name"].casefold() in taken:
                raise ValueError(f"Lot ID {part['name']} is already in use.")
            taken.add(part["name"].casefold())
        # Two Lots of one chart cannot read the same.
        shown = taken | {part["label"].casefold() for entry in entries if entry["version"] == version for part in entry["parts"] if part.get("label")}
        for part in clean:
            if part.get("label"):
                if part["label"].casefold() in shown - {part["name"].casefold()}:
                    raise ValueError(f"Lot ID {part['label']} is already in use.")
                shown.add(part["label"].casefold())
        if len(clean) > 1 or clean[0]["name"] != lot or clean[0].get("label"):
            entries.append({"lot": lot, "version": version, "parts": clean})
        _write(folder, sorted(entries, key=lambda entry: (entry["lot"], entry["version"] or "")))
        return load(folder)


def _write(folder, entries):
    folder = Path(folder)
    (folder / SPLITS_FILE).parent.mkdir(parents=True, exist_ok=True)
    draft = None
    try:
        with NamedTemporaryFile(dir=folder, prefix=".lots-", mode="w", encoding="utf-8", delete=False) as stream:
            draft = Path(stream.name)
            json.dump({"lots": entries}, stream, ensure_ascii=False, indent=1)
        draft.replace(folder / SPLITS_FILE)
    finally:
        if draft is not None:
            draft.unlink(missing_ok=True)
