"""WAT of the 6T devices (PU, PG, PD: Vt, Idsat, Ioff) by wafer and site, kept in Database/WAT.

A file has one row per site, or one row per site and device. The columns are found by their names, in any order.
Nothing is guessed: without a unit Vt is V and Idsat is uA, and a value outside of the possible range stops the import
instead of being scaled. An Ioff without a unit is left out, because its unit spans many decades.
"""
import csv
import json
import math
from pathlib import Path
import re
from statistics import median
from tempfile import NamedTemporaryFile
from threading import Lock

from engine import lot_key
from lot_database import lot_component
from workbook_settings import flow_book

FOLDER = "WAT"
SITES_FILE, SPECS_FILE = "Settings/wat_sites.json", "Settings/wat_specs.json"
DEVICES, READINGS = ("PU", "PG", "PD"), ("vt", "idsat", "ioff")
POSSIBLE = {"vt": (.05, 1.5), "idsat": (.1, 1000), "idsat/um": (5, 5000)}  # V, uA, uA/um.
VOLTS = {"v": 1, "mv": 1e-3}
AMPERES = {"a": 1e6, "ma": 1e3, "ua": 1, "na": 1e-3, "pa": 1e-6, "fa": 1e-9}
PLACES = {"lot": r"LOT|LOTID|LOTNO|LOTNAME|LOTNUMBER", "wafer": r"WAFER|WAFERID|WAFERNO|WF|WFID|WFNO|WNO", "site": r"SITE|SITEID|SITENO|POINT",
          "x": r"X|CHIPX|DIEX|SITEX|XCOORD", "y": r"Y|CHIPY|DIEY|SITEY|YCOORD", "vdd": r"VDD|WATVDD", "device": r"DEVICE|MOS|TRANSISTOR"}
# The Vt in saturation belongs to Idsat and Ioff, so it is taken when a file has several.
KINDS = (("ioff", r"IOFF", 0), (None, r"IDLIN|IDL(?=P|$)", 0), ("idsat", r"IDSAT|IDSS|IDS", 0), ("idsat", r"ION", 3),
         ("vt", r"VTSAT|VTHSAT|VTS", 0), ("vt", r"VTLIN|VTHLIN|VTL", 2), ("vt", r"VTH|VT", 1))
LOCK = Lock()


def split_unit(text):
    text = str(text if text is not None else "").strip().replace("µ", "u").replace("μ", "u")
    found = re.search(r"[(\[]\s*([^)\]]*?)\s*[)\]]\s*$", text)
    return (text[:found.start()], found[1].casefold().replace(" ", "")) if found else (text, "")


def meaning(name):
    """What a column holds: a place name, (device, reading, turn), or None."""
    letters = re.sub(r"[^A-Z0-9]", "", name.upper())
    for place, pattern in PLACES.items():
        if re.fullmatch(pattern, letters):
            return place
    letters = re.sub(r"\d", "", letters)
    for kind, pattern, turn in KINDS:
        found = re.search(pattern, letters)
        if not found:
            continue
        if kind is None:
            return None
        rest = letters[:found.start()] + " " + letters[found.end():]
        device = re.search(r"P[UGD]", rest)
        if device and re.search(r"P[UGD][LR](?![A-Z])", rest):
            raise ValueError(f"Column {name.strip()} belongs to the left or right device. This page needs one PU, PG and PD for the cell.")
        if not device and rest.strip() and not re.fullmatch(r"\s*(MOS|SRAM)?\s*", rest):
            return None
        return device[0] if device else None, kind, turn
    return None


def scale(unit, kind, name):
    """Factor to V or uA, and whether the current is per um of width."""
    wide = bool(re.search(r"/(um|micron)$", unit))
    unit = re.sub(r"/(um|micron)$", "", unit)
    if not unit:
        return (None if kind == "ioff" else 1), wide
    factors = VOLTS if kind == "vt" else AMPERES
    if unit not in factors:
        raise ValueError(f"Column {name.strip()} has the unit {unit}. Use {'V or mV' if kind == 'vt' else 'A, mA, uA, nA or pA, each also per um'}.")
    return factors[unit], wide


def number(value):
    if isinstance(value, bool) or value is None:
        return None
    try:
        value = float(str(value).replace(",", "").strip())
    except ValueError:
        return None
    return value if math.isfinite(value) else None


def tables(path):
    path = Path(path)
    if path.suffix.lower() == ".csv":
        raw = path.read_bytes()
        for coding in ("utf-8-sig", "cp950", "latin-1"):
            try:
                text = raw.decode(coding)
                break
            except UnicodeDecodeError:
                continue
        yield path.name, list(csv.reader(text.splitlines()))
    elif path.suffix.lower() in (".xlsx", ".xlsm"):
        with flow_book(path) as book:
            for sheet in book.worksheets:
                yield sheet.title, [list(row) for row in sheet.iter_rows(values_only=True)]
    else:
        raise ValueError("Select an Excel or CSV file.")


def head_of(rows):
    """Row number and columns {index: (name, unit, meaning)} of the header, or None."""
    for index, row in enumerate(rows[:40]):
        columns = {i: (*split_unit(cell), None) for i, cell in enumerate(row) if isinstance(cell, str) and cell.strip()}
        columns = {i: (name, unit, meaning(name)) for i, (name, unit, _) in columns.items()}
        found = [what for _, _, what in columns.values()]
        if "wafer" in found and any(isinstance(what, tuple) for what in found):
            below = rows[index + 1] if index + 1 < len(rows) else []
            units = {i: str(cell).strip().strip("()[]").replace("µ", "u").replace("μ", "u").casefold().replace(" ", "") for i, cell in enumerate(below) if isinstance(cell, str)}
            known = lambda text: re.sub(r"/(um|micron)$", "", text) in {**VOLTS, **AMPERES}
            # A row of units may stand below the names.
            has_units = any(known(units.get(i, "")) for i, (_, _, what) in columns.items() if isinstance(what, tuple))
            if has_units:
                columns = {i: (name, unit or (units.get(i, "") if known(units.get(i, "")) else ""), what) for i, (name, unit, what) in columns.items()}
            return index + 1 + has_units, columns
    return None


def parse(path):
    """Rows {lot, wafer, site, x, y, vdd, pu, pg, pd}, each device as [Vt V, Idsat uA, Ioff uA], and notes."""
    sites, notes, wides, repeated = {}, [], {"idsat": set(), "ioff": set()}, 0
    for title, rows in tables(path):
        found = head_of(rows)
        if not found:
            continue
        first, columns = found
        place = {what: i for i, (_, _, what) in columns.items() if isinstance(what, str)}
        if "lot" not in place or "site" not in place and not {"x", "y"} <= place.keys():
            raise ValueError(f"{title}: add the columns Lot, Wafer and Site (or X and Y).")
        chosen, ignored = {}, []
        for i, (name, unit, what) in sorted(columns.items(), key=lambda item: item[1][2][2] if isinstance(item[1][2], tuple) else 0):
            if not isinstance(what, tuple) or what[:2] in chosen or what[0] is None and "device" not in place:
                continue
            factor, wide = scale(unit, what[1], name)
            if factor is None:
                ignored.append(name.strip())
                continue
            if what[1] != "vt":
                wides[what[1]].add(wide)
            if what[2] == 2:
                notes.append(f"{name.strip()} is the Vt in the linear region. Idsat and Ioff belong to the Vt in saturation, use it when you have it.")
            if what[2] == 3:
                notes.append("Ion is used as Idsat. Check the voltage under Ion at Vg = Vd.")
            chosen[what[:2]] = i, factor
        if ignored:
            notes.append("Ioff was left out, because its column has no unit: " + ", ".join(ignored) + ".")
        lot = wafer = None
        for row in rows[first:]:
            cell = lambda name: row[place[name]] if name in place and place[name] < len(row) else None
            if all(value in (None, "") for value in row):
                continue
            lot = str(cell("lot") or lot or "").strip().upper()  # Merged cells name the Lot once.
            text = re.search(r"(\d{1,2})(?:\.0+)?\s*$", str(cell("wafer") if cell("wafer") is not None else ""))
            wafer = int(text[1]) if text else None if cell("wafer") not in (None, "") else wafer
            if not lot or wafer is None or not 1 <= wafer <= 25:
                continue
            x, y = (None if number(cell(axis)) is None else int(number(cell(axis))) for axis in "xy")
            site = str(cell("site") if cell("site") not in (None, "") else f"X{x}Y{y}").strip().removesuffix(".0")
            if cell("site") in (None, "") and None in (x, y):
                continue
            device = None
            if "device" in place:
                match = re.search(r"P[UGD]", str(cell("device") or "").upper())
                if not match:
                    continue
                if re.search(r"P[UGD]_?[LR]\b", str(cell("device")).upper()):
                    raise ValueError("The file has left and right devices. This page needs one PU, PG and PD for the cell.")
                device = match[0]
            entry = sites.setdefault((lot, wafer, site), {"lot": lot, "wafer": wafer, "site": site, "x": x, "y": y, "vdd": number(cell("vdd")), "values": {}})
            own = {(name or device, kind): number(row[i]) for (name, kind), (i, _) in chosen.items() if i < len(row) and (name or device)}
            repeated += any(key in entry["values"] and value is not None for key, value in own.items())
            entry["values"].update({(name, kind): abs(value) * chosen[(name, kind) if (name, kind) in chosen else (None, kind)][1]
                                    for (name, kind), value in own.items() if value is not None})
    if not sites:
        raise ValueError("No WAT table was found. It needs the columns Lot, Wafer, Site and the Vt, Idsat and Ioff of PU, PG and PD.")
    if any(len(found) > 1 for found in wides.values()):
        raise ValueError("Some columns are per um of width and others are not. Use one kind for the same reading.")
    wide = {kind: True in found for kind, found in wides.items()}
    for kind in ("vt", "idsat"):
        low, high = POSSIBLE["idsat/um" if kind == "idsat" and wide["idsat"] else kind]
        for device in DEVICES:
            values = [entry["values"][device, kind] for entry in sites.values() if (device, kind) in entry["values"]]
            if not values:
                raise ValueError(f"The file has no {kind.capitalize()} of {device}.")
            if not low <= median(values) <= high:
                raise ValueError(f"{device} {kind.capitalize()} is {median(values):g} {'V' if kind == 'vt' else 'uA'} in the middle, which is not possible. Write its unit into the column name, such as {device} {kind.capitalize()} ({'mV' if kind == 'vt' else 'uA'}).")
    result, refused = [], 0
    for entry in sites.values():
        values = entry.pop("values")
        for device in DEVICES:
            own = [values.get((device, kind)) for kind in READINGS]
            for index, kind in enumerate(("vt", "idsat/um" if wide["idsat"] else "idsat")):
                if own[index] is not None and not POSSIBLE[kind][0] <= own[index] <= POSSIBLE[kind][1]:
                    own[index] = None
                    refused += 1
            entry[device.casefold()] = own[:2] + [own[2] or None]
        result.append(entry | {"wide": wide["idsat"], "ioff_wide": wide["ioff"]})
    if refused:
        notes.append(f"{refused} readings outside of the possible range were left out.")
    if repeated:
        notes.append(f"{repeated} rows measure a site again. The last one is used.")
    return result, list(dict.fromkeys(notes))


def _write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    draft = None
    try:
        with NamedTemporaryFile(dir=path.parent, prefix=".wat-", mode="w", encoding="utf-8", delete=False) as stream:
            draft = Path(stream.name)
            json.dump(value, stream, ensure_ascii=False)
        draft.replace(path)
    finally:
        if draft is not None:
            draft.unlink(missing_ok=True)


def _read(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (ValueError, OSError) as exc:
        raise ValueError(f"Database/{path.parent.name}/{path.name} could not be read. Move or repair the file first.") from exc


def load(folder, lots=None):
    """{Lot key: rows}"""
    place = Path(folder) / FOLDER
    names = None if lots is None else {lot_component(lot) + ".json" for lot in lots}
    result = {}
    for path in sorted(place.glob("*.json")) if place.is_dir() else ():
        if names is None or path.name in names:
            found = _read(path)
            result[found["lot"]] = found["rows"]
    return result


def store(folder, paths):
    """Import WAT files. A wafer that is measured again replaces its earlier sites."""
    parsed, notes = [], []
    for path in paths:  # All files are read before anything is written.
        try:
            rows, own = parse(path)
        except ValueError as exc:
            raise ValueError(f"{Path(path).name} · {exc}") from exc
        parsed += rows
        notes += own
    groups = {}
    for row in parsed:
        groups.setdefault(lot_key(row["lot"]), {})[row["lot"], row["wafer"], row["site"]] = row
    with LOCK:
        for lot, rows in groups.items():
            fresh = {key[:2] for key in rows}
            kept = [row for row in load(folder, [lot]).get(lot, []) if (row["lot"], row["wafer"]) not in fresh]
            _write(Path(folder) / FOLDER / (lot_component(lot) + ".json"), {"lot": lot, "rows": kept + list(rows.values())})
    return {"lots": sorted(groups), "wafers": len({(row["lot"], row["wafer"]) for row in parsed}),
            "sites": sum(map(len, groups.values())), "notes": list(dict.fromkeys(notes))}


def site_maps(folder):
    """{"sites": default or None, "lots": {Lot key: map}, "wafers": {"Lot key|wafer": map}}, each map as {site: [[x, y], ...]}.

    A map holds the chips around each test key, as marked by the user. None: the user has not set the default map yet.
    """
    path = Path(folder) / SITES_FILE
    return {"sites": None, "lots": {}, "wafers": {}} | (_read(path) if path.is_file() else {})


def save_site_map(folder, sites, lot=None, wafer=None):
    """Save the default map, or the one of a Lot or wafer. Without sites the saved map is removed."""
    clean = None if sites is None else {}
    for site, chips in (sites or {}).items():
        name = " ".join(str(site).split())[:24]
        chips = sorted({(x, y) for x, y in chips if type(x) is int and type(y) is int})
        if name and chips:
            clean[name] = [list(chip) for chip in chips]
    with LOCK:
        saved = site_maps(folder)
        if lot is None:
            saved["sites"] = clean
        else:
            group, key = (saved["lots"], lot_key(lot)) if wafer is None else (saved["wafers"], f"{lot_key(lot)}|{int(wafer)}")
            group.pop(key, None)
            if clean is not None:
                group[key] = clean
        _write(Path(folder) / SITES_FILE, saved)


def specs(folder):
    """{parameter: [LSL, target, USL]} in the units of the page, None where nothing was entered."""
    path = Path(folder) / SPECS_FILE
    return _read(path)["specs"] if path.is_file() else {}


def save_specs(folder, wanted, known):
    clean = {}
    for name, limits in wanted.items():
        if name not in known or len(limits) != 3 or any(value is not None and (isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value)) for value in limits):
            raise ValueError("Enter the limits as numbers.")
        low, target, high = limits
        given = [value for value in limits if value is not None]
        if given != sorted(given) or low is not None and low == high:
            raise ValueError("LSL, Target and USL must rise from the first to the last.")
        if given:
            clean[name] = list(limits)
    with LOCK:
        _write(Path(folder) / SPECS_FILE, {"specs": clean})
    return clean
