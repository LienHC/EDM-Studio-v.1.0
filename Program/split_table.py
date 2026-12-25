"""Split table: the condition of every wafer at each key layer, entered by hand and kept beside the archive."""
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock
import hashlib
import json

from engine import lot_key

TABLES_FILE = "Settings/split_tables.json"  # Kept in Database, so it moves along to a new Studio version.
WAFERS = 25
LAYER_LIMIT = 60
PART_LIMIT = 500
NAME_LIMIT = 40
LOT_NAME_LIMIT = 24
_LOCK = Lock()


def _text(value):
    return " ".join(str(value or "").split())


class Changed(ValueError):
    """The file is not the one the page has read."""


def mark(folder):
    """Changes with the content of the file."""
    path = Path(folder) / TABLES_FILE
    return hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else ""


def _check(folder, seen):
    # Two open windows, or one that was left open, would otherwise put back what the other one replaced.
    if seen is not None and seen != mark(folder):
        raise Changed("The split tables were changed in another window. This page now shows the saved ones, so please repeat your last change.")


def _read(folder):
    path = Path(folder) / TABLES_FILE
    if not path.is_file():
        return {}, {"recipes": [], "layers": [], "labels": {}, "orders": {}, "branches": {}, "removed": {}, "masked": {}}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return ({str(entry["lot"]): [{"name": str(layer["name"]), "values": _values(layer["values"])} for layer in entry["layers"]]
                 for entry in data["lots"]},
                {**{kind: [str(name) for name in data.get(kind, [])] for kind in ("recipes", "layers")},
                 "labels": {str(lot): str(name) for lot, name in data.get("labels", {}).items()},
                 "orders": {str(lot): _order(order) for lot, order in data.get("orders", {}).items()},
                 "branches": {str(layer): [str(name) for name in names] for layer, names in data.get("branches", {}).items()},
                 **{kind: {str(lot): _wafer_list(list_) for lot, list_ in data.get(kind, {}).items()} for kind in ("removed", "masked")}})
    except (ValueError, KeyError, TypeError, AttributeError) as exc:
        raise ValueError(f"Database/{TABLES_FILE} could not be read. Move or repair the file first.") from exc


def load(folder):
    """{lot: [{name, values}]}. values holds one recipe per wafer, "" where none was entered."""
    return _read(folder)[0]


def parts(folder):
    """Recipes and key layers offered for dragging, also those no wafer uses yet, {lot: name shown
    instead of the Lot ID} {lot: wafer numbers in the order of the columns}
    and {layer: its recipes}. removed holds the wafers a Lot does not have, masked those that stay in
    the table but are not compared, both as {lot: wafer numbers}."""
    return _read(folder)[1]


def _names(kind, names):
    names = [_text(name) for name in names]
    if len(names) > PART_LIMIT or any(not name or len(name) > NAME_LIMIT for name in names):
        raise ValueError(f"Up to {PART_LIMIT} {kind} of 1 to {NAME_LIMIT} characters can be kept.")
    return names


def save_parts(folder, data, seen=None):
    """data holds what parts returns."""
    kept = {kind: _names(kind, data[kind]) for kind in ("recipes", "layers")}
    kept["labels"] = {lot_key(str(lot)): _text(name) for lot, name in data["labels"].items()}
    if any(not name or len(name) > LOT_NAME_LIMIT for name in kept["labels"].values()):
        raise ValueError(f"A Lot name needs 1 to {LOT_NAME_LIMIT} characters.")
    kept["orders"] = {lot_key(str(lot)): _order(order) for lot, order in data["orders"].items()}
    layers = _names("layers", data["branches"])
    kept["branches"] = {layer: _names("recipes", names) for layer, names in zip(layers, data["branches"].values())}
    for kind in ("removed", "masked"):
        lists = {lot_key(str(lot)): _wafer_list(list_) for lot, list_ in data.get(kind, {}).items()}
        kept[kind] = {lot: list_ for lot, list_ in lists.items() if list_}
    if any(len(list_) == WAFERS for list_ in kept["removed"].values()):
        raise ValueError("A Lot keeps at least one wafer.")
    with _LOCK:
        _check(folder, seen)
        _write(folder, load(folder), kept)
        return {"mark": mark(folder)}


def _order(order):
    order = [int(wafer) for wafer in order]
    if sorted(order) != list(range(1, WAFERS + 1)):
        raise ValueError(f"A wafer order needs every wafer from 1 to {WAFERS} once.")
    return order


def _wafer_list(wafers):
    wafers = sorted({int(wafer) for wafer in wafers})
    if wafers and not 1 <= wafers[0] <= wafers[-1] <= WAFERS:
        raise ValueError(f"Wafers have the numbers 1 to {WAFERS}.")
    return wafers


def _values(values):
    values = [_text(value) for value in values]
    if len(values) != WAFERS:
        raise ValueError(f"A key layer needs {WAFERS} wafers.")
    if any(len(value) > NAME_LIMIT for value in values):
        raise ValueError(f"A recipe can have up to {NAME_LIMIT} characters.")
    return values


def save(folder, lot, layers, seen=None):
    """Replace the table of one Lot. A table without key layers is removed."""
    lot, clean, used = lot_key(str(lot)), [], set()
    if len(layers) > LAYER_LIMIT:
        raise ValueError(f"A split table can have up to {LAYER_LIMIT} key layers.")
    for layer in layers:
        name = _text(layer.get("name"))
        if not name or len(name) > NAME_LIMIT:
            raise ValueError(f"Enter a key layer name of 1 to {NAME_LIMIT} characters.")
        if name.casefold() in used:
            raise ValueError(f"Key layer {name} is already in this table.")
        used.add(name.casefold())
        clean.append({"name": name, "values": _values(layer["values"])})
    with _LOCK:
        _check(folder, seen)
        tables, kept = _read(folder)
        tables.pop(lot, None)
        if clean:
            tables[lot] = clean
        _write(folder, tables, kept)
        return {"lot": lot, "mark": mark(folder)}


def archived(library):
    """Wafers with data in the archive: {lot: {version: [wafers]}}."""
    lots = list(dict.fromkeys(row["lot"] for row in library.catalog()["lots"]))
    result = {lot: {} for lot in lots}
    if lots:
        for row in library.catalog(keys=lots, details_only=True)["sources"]:
            wafers = result[lot_key(row["lot"])].setdefault(row["version"] or "", set())
            wafers.add(int(row["wafer"]))
    return {lot: {version: sorted(wafers) for version, wafers in versions.items()} for lot, versions in result.items()}


def _write(folder, tables, kept):
    folder = Path(folder)
    (folder / TABLES_FILE).parent.mkdir(parents=True, exist_ok=True)
    draft = None
    try:
        with NamedTemporaryFile(dir=folder, prefix=".splits-", mode="w", encoding="utf-8", delete=False) as stream:
            draft = Path(stream.name)
            json.dump({"lots": [{"lot": lot, "layers": layers} for lot, layers in sorted(tables.items())], **kept},
                      stream, ensure_ascii=False, indent=1)
        draft.replace(folder / TABLES_FILE)
    finally:
        if draft is not None:
            draft.unlink(missing_ok=True)
