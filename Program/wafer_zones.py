"""Wafer zones: Center / Middle ring / Edge by chip count, two to four rotatable quadrants, or drawn areas."""
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock
import json
import math

RINGS = ("Center", "Middle ring", "Edge")
# Positions are named only while the axes are not rotated.
QUADRANTS = {2: ("Q1 right", "Q2 left"), 4: ("Q1 upper right", "Q2 upper left", "Q3 lower left", "Q4 lower right")}
AREA_LIMIT = 6
SETS_FILE = "Settings/wafer_zones.json"  # Kept in Database, so it moves along to a new Studio version.
_LOCK = Lock()


def _number(value, label):
    if value in (None, ""):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        number = math.nan
    if not math.isfinite(number):
        raise ValueError(f"{label} must be a number.")
    return number


def _name(value, limit=24):
    return " ".join(str(value or "").split())[:limit]


def names(config):
    if config is None:
        return ()
    if config[0] == "ring":
        return RINGS
    if config[0] == "quadrant":
        _, parts, angle = config
        return QUADRANTS.get(parts) if not angle and parts in QUADRANTS else tuple(f"Q{i + 1}" for i in range(parts))
    letters = "ABCDEFG"[:len(config[1]) + 1]
    # The letter stays in front, because charts label the boxes with it.
    return tuple(f"{letter}: {name}" if name else letter + (" (rest)" if i == len(config[1]) else "")
                 for i, (letter, name) in enumerate(zip(letters, config[2])))


def settings(data):
    """("ring", center share, edge share, center X, center Y), ("quadrant", parts, clockwise degrees),
    ("custom", areas, names), or None when zones are off."""
    if data and data.get("mode") == "custom":
        given = [_name(name) for name in data.get("names") or ()] + [""] * (AREA_LIMIT + 1)
        drawn = [(frozenset((int(x), int(y)) for x, y in area), name) for area, name in zip(data.get("areas") or (), given) if area]
        areas = tuple(area for area, _ in drawn)
        if len(areas) > AREA_LIMIT:
            raise ValueError(f"Draw up to {AREA_LIMIT} areas.")
        return ("custom", areas, (*(name for _, name in drawn), _name(data.get("rest")))) if areas else None
    if data and data.get("mode") == "quadrant":
        parts, angle = _number(data.get("parts"), "Number of quadrants"), _number(data.get("angle"), "Rotation")
        parts = 4 if parts is None else parts
        if parts not in (2, 3, 4):
            raise ValueError("Choose two to four quadrants.")
        return "quadrant", int(parts), round(angle or 0, 1) % 360
    if not data or data.get("mode") != "ring":
        return None
    third = 100 / 3
    center, edge = (_number(data.get(key), label) for key, label in (("center", "Center %"), ("edge", "Edge %")))
    center, edge = third if center is None else center, third if edge is None else edge
    if not (center > 0 and edge > 0 and center + edge < 100):
        raise ValueError("Center % and Edge % must be above 0 and add up to less than 100.")
    return "ring", center / 100, edge / 100, _number(data.get("cx"), "Center X"), _number(data.get("cy"), "Center Y")


def assign(chips, config):
    """Zone index of each (x, y). Y grows downward, as on the Wafer Map."""
    chips = set(chips)
    if not chips:
        return {}
    if config[0] == "custom":
        # Dies outside every drawn area form the last zone.
        areas = config[1]
        return {chip: next((i for i, area in enumerate(areas) if chip in area), len(areas)) for chip in chips}
    x0, x1 = min(x for x, _ in chips), max(x for x, _ in chips)
    y0, y1 = min(y for _, y in chips), max(y for _, y in chips)
    # Dies are rarely square, so X and Y are scaled by the wafer's own width and height.
    width, height = x1 - x0 + 1, y1 - y0 + 1
    if config[0] == "quadrant":
        _, parts, angle = config
        share, zones = 360 / parts, {}
        for x, y in chips:
            right, up = (2 * x - x0 - x1) * height, (y0 + y1 - 2 * y) * width
            # Q1 ends at the axis that points up before the rotation. The others follow counterclockwise.
            turn = math.degrees(math.atan2(up, right)) + angle - 90 + share
            # A die on an axis goes to the quadrant after it, so the quadrants stay balanced.
            zones[x, y] = int(round(turn % 360, 6) % 360 / share + 1e-9) if right or up else 0
        return zones
    _, center, edge, cx, cy = config
    # Doubled coordinates keep an automatic center exact between two dies.
    mx, my = x0 + x1 if cx is None else 2 * cx, y0 + y1 if cy is None else 2 * cy
    radius = {(x, y): round(((2 * x - mx) * height) ** 2 + ((2 * y - my) * width) ** 2, 6) for x, y in chips}
    totals, count = [], 0
    ordered = sorted(radius.values())
    for i, value in enumerate(ordered, 1):
        count = i
        if i == len(ordered) or ordered[i] != value:
            totals.append((value, count))
    # Dies at the same distance stay in one zone; each border takes the nearest chip count.
    def cut(share, choices):
        return min(choices, key=lambda i: (abs(totals[i][1] - share * count), i))
    if len(totals) < 3:
        return {chip: 0 if value == totals[0][0] else 2 for chip, value in radius.items()}
    first = cut(center, range(len(totals) - 2))
    last = cut(1 - edge, range(first + 1, len(totals) - 1))
    return {chip: 0 if value <= totals[first][0] else 1 if value <= totals[last][0] else 2
            for chip, value in radius.items()}


def load_sets(folder):
    """Saved zone settings, by name."""
    path = Path(folder) / SETS_FILE
    if not path.is_file():
        return []
    try:
        sets = json.loads(path.read_text(encoding="utf-8"))["sets"]
        return sorted((dict(entry) for entry in sets), key=lambda entry: entry["name"].casefold())
    except (ValueError, KeyError, TypeError, AttributeError) as exc:
        raise ValueError(f"Database/{SETS_FILE} could not be read. Move or repair the file first.") from exc


def _write(folder, sets):
    folder = Path(folder)
    (folder / SETS_FILE).parent.mkdir(parents=True, exist_ok=True)
    draft = None
    try:
        with NamedTemporaryFile(dir=folder, prefix=".zones-", mode="w", encoding="utf-8", delete=False) as stream:
            draft = Path(stream.name)
            json.dump({"sets": sets}, stream, ensure_ascii=False, indent=1)
        draft.replace(folder / SETS_FILE)
    finally:
        if draft is not None:
            draft.unlink(missing_ok=True)


def save_set(folder, name, data):
    """Add a set, or replace the one with the same name."""
    name = _name(name, 40)
    if not name:
        raise ValueError("Enter a name for these zones.")
    config = settings(data)
    if config is None:
        raise ValueError("Define at least one area first.")
    entry = {"name": name, "mode": config[0]}
    if config[0] == "custom":
        entry.update(areas=[sorted(map(list, area)) for area in config[1]], names=list(config[2][:-1]), rest=config[2][-1])
    elif config[0] == "quadrant":
        entry.update(parts=config[1], angle=config[2])
    else:
        entry.update({key: _number(data.get(key), key) for key in ("center", "edge", "cx", "cy")})
    with _LOCK:
        kept = [other for other in load_sets(folder) if other["name"].casefold() != name.casefold()]
        _write(folder, kept + [entry])
        return load_sets(folder)


def delete_set(folder, name):
    with _LOCK:
        _write(folder, [other for other in load_sets(folder) if other["name"] != name])
        return load_sets(folder)
