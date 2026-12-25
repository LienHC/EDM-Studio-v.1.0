"""Native ASC measurement parser and per-LOT report data."""
from __future__ import annotations

from collections import defaultdict
from contextlib import closing
import csv
import json
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from math import isfinite
from pathlib import Path
import re
import sqlite3
from tempfile import TemporaryDirectory

from engine import PASS_CAT, marker_cats, first_category, identity, read_asc, filename_wt, lot_key, source_label, text_stream


PIN_NAMES = tuple(f"Pin{i:02}" for i in range(1, 46))
PIN_KINDS = tuple("PIN " + pin for pin in PIN_NAMES)
KINDS = ("CURRENT", "FBC", "VMIN", *PIN_KINDS)
OVER_RANGE = "CURRENT_OVER_RANGE"
NUMBER = r"[-+]?[0-9]*\.?[0-9]+(?:[Ee][-+]?[0-9]+)?"
DELIMITER = r"(?=[\s,;\]]|$)"
SECTION = re.compile(r"^\s*TNO\s*=\s*(\d+)(?:[\s,;]|$)", re.I)
SECTION_START = re.compile(r"^\s*TNO\s*=", re.I)
FIELDS = re.compile(r"\b(LOTID|LOT|WNO|STEP|TNO|X|Y|CATLST)\s*[:=]\s*([^\s,;\]]+)", re.I)
MEASUREMENT = re.compile(r"\b(CURRENT|FCNTD|VMIN)\s*[:=]\s*", re.I)
CURRENT = re.compile(rf"^({NUMBER})\s*(MA|UA|µA|NA|A){DELIMITER}", re.I)
VOLTAGE = re.compile(rf"^({NUMBER})(?:\s*(MV|UV|V))?{DELIMITER}", re.I)
COUNT = re.compile(rf"^(\d+){DELIMITER}")
SYMBOL = r"([*#?/\-]+)"
UNAVAILABLE = {
    "CURRENT": re.compile(rf"^{SYMBOL}(?:\s*(?:MA|UA|µA|NA|A))?{DELIMITER}", re.I),
    "VMIN": re.compile(rf"^{SYMBOL}(?:\s*(?:MV|UV|V))?{DELIMITER}", re.I),
    "FBC": re.compile(rf"^{SYMBOL}{DELIMITER}"),
}


def _tno(value):
    value = str(value).strip()
    if not re.fullmatch(r"\d+(?:\.0+)?", value):
        raise ValueError("TNO must be a whole number.")
    number = int(value.split(".")[0])
    if number > 2147483647:
        raise ValueError("TNO exceeds the supported integer range.")
    return number


RAILS = ("vdd", "vddc", "vddit")
# Column G of a Test Flow. The menus use Current and Fail Bit Count.
TEST_CATS = ("-", "Power pin", "Fail Bit Count", "Vmin", "Current")


def rail_voltage(value, label):
    if value is None or not str(value).strip():
        return None
    match = re.fullmatch(rf"({NUMBER})\s*(mV|V)?", str(value).strip(), re.I)
    if match:
        volts = float(Decimal(match[1]).scaleb(-3 if (match[2] or "").lower() == "mv" else 0))
        if isfinite(volts):
            return volts
    raise ValueError(f"{label}: invalid voltage. Use volts, mV or blank.")


@dataclass(frozen=True)
class GeneralTNO:
    """An ordered measurement list, independent of Extra BLK patterns and test flows."""
    rows: tuple

    @classmethod
    def create(cls, rows):
        result, seen = [], set()
        for i, row in enumerate(rows, 1):
            if not isinstance(row, dict) or set(row) - {"tno", "name", "voltage", "type", "fail_cat", "reject", "test_cat", "afm_reset", *RAILS}:
                raise ValueError("Unsupported General TNO fields. Use Extra BLK for Stop Sign.")
            tno, name, voltage = ("" if row.get(k) is None else str(row[k]).strip()
                                  for k in ("tno", "name", "voltage"))
            if not (tno or name or voltage or any(row.get(k) not in ("", None) for k in RAILS)):
                continue
            if not name or not tno:
                raise ValueError(f"Row {i}: enter TNO and Item Name.")
            number = _tno(tno)
            if number in seen:
                raise ValueError(f"Row {i}: duplicate TNO {number}.")
            seen.add(number)
            item = {"tno": number, "name": name}
            if any(k in row for k in RAILS):
                if voltage:
                    raise ValueError(f"Row {i}: use either Voltage or the three supplies.")
                for k in RAILS:
                    item[k] = rail_voltage(row.get(k), f"TNO {number} {k.upper()}")
                item["type"] = " ".join(str(row.get("type") or "").split())
                item["fail_cat"] = row.get("fail_cat")
            else:
                item["voltage"] = rail_voltage(voltage, f"TNO {number}")
            reject = row.get("reject")
            if reject is not None and str(reject).strip():
                value = str(reject).strip().lower()
                value = {"true": "yes", "false": "no", "1": "yes", "0": "no"}.get(value, value)
                if value not in ("yes", "no") or "vdd" not in item:
                    raise ValueError(f"TNO {number}: Reject must be Yes, No or blank in a three-rail flow.")
                item["reject"] = value.capitalize()
            cat = " ".join(str(row.get("test_cat") or "").split())
            if cat:
                item["test_cat"] = next((name for name in TEST_CATS if name.casefold() == cat.casefold()), None)
                if item["test_cat"] is None:
                    raise ValueError(f"TNO {number}: Test Cat. must be {', '.join(TEST_CATS)} or blank.")
            if row.get("afm_reset"):
                item["afm_reset"] = True
            result.append(item)
        if not result:
            raise ValueError("Add at least one General TNO item.")
        return cls(tuple(result))

    def json(self):
        return {"rows": list(self.rows)}

    @classmethod
    def from_table(cls, table):
        def trimmed(row):
            cells = list(row)
            while cells and (cells[-1] is None or not str(cells[-1]).strip()):
                cells.pop()
            return cells

        rows = (cells for cells in map(trimmed, table) if cells)
        header = [str(value).strip().lower() for value in next(rows, [])]
        compact = [re.sub(r"\s+", "", value) for value in header]
        flow_header = ["type", "testnumber", "failcat", "testname", "vdd/vddc/vddit"]
        if [cell.rstrip(".") for cell in compact[:5]] == flow_header:
            if len(compact) > 5 and compact[5].rstrip(".?") not in ("", "reject", "rejectitem"):
                raise ValueError("Column F must be Reject. Use the original A:E Test Flow layout.")
            sorted_tests = len(compact) > 6 and compact[6].rstrip(".") == "testcat"

            def flow_items():
                reset = False
                for line, cells in enumerate(rows, 2):
                    kind, tno, cat, name, voltage, reject, test_cat = (cells + [None]*7)[:7]
                    category = " ".join(str(kind or "").split())
                    if tno in (None, "") and str(name).strip().lower() == "afm reset":
                        reset = True  # The next test starts without the fail addresses of the tests before it.
                        continue
                    rails = str(voltage).split("/") if voltage not in (None, "") else [None]*3
                    if len(rails) != 3:
                        raise ValueError(f"Row {line}: expected VDD/VDDC/VDDIT.")
                    yield {"type":category, "tno":tno, "name":name, "fail_cat":cat, "reject":reject, "test_cat":test_cat if sorted_tests else None, "afm_reset":reset, **dict(zip(RAILS, rails))}
                    reset = False
            return cls.create(flow_items())
        if compact in (["tno","itemname","vdd","vddc","vddit"], ["tno","itemname","vdd/vddc/vddit"]):
            def supply_items():
                for line, cells in enumerate(rows, 2):
                    if len(cells) > len(header):
                        raise ValueError(f"Row {line}: extra voltage column.")
                    cells += [None]*(len(header)-len(cells))
                    rails = cells[2:] if len(header)==5 else (str(cells[2]).split("/") if cells[2] is not None else [None]*3)
                    if len(rails)!=3:
                        raise ValueError(f"Row {line}: expected three voltages.")
                    yield dict(zip(("tno","name",*RAILS), cells[:2]+rails))
            return cls.create(supply_items())
        if len(header) != 3 or header[:2] != ["tno", "item name"] or header[2] not in ("voltage", "voltage (v)", "test voltage"):
            raise ValueError("Expected headers: TNO, Item Name, Voltage. For Stop Sign files choose Extra BLK Analysis.")
        def items():
            for i, row in enumerate(rows, 2):
                if len(row) > 3:
                    raise ValueError(f"Row {i}: unexpected column after Voltage.")
                yield dict(zip(("tno", "name", "voltage"), row))
        return cls.create(items())

    @classmethod
    def from_csv(cls, path):
        with path.open(encoding="utf-8-sig", newline="") as stream:
            return cls.from_table(csv.reader(stream))


@dataclass(frozen=True)
class MeasurementConfig:
    items: dict
    wafer_order: tuple
    flow: tuple = ()

    @classmethod
    def create(cls, rows, wafer_order=()):
        if not isinstance(rows, list):
            raise ValueError("TNO settings must be provided as rows.")
        items = {}
        for position, row in enumerate(rows, 1):
            if not isinstance(row, dict):
                raise ValueError(f"Row {position}: expected TNO settings.")
            raw_tno, unit, name = (str(row.get(key, "") or "").strip() for key in ("tno", "unit", "name"))
            if row.get("tno") == 0:
                raw_tno = "0"
            if not (raw_tno or unit or name):
                continue
            if not raw_tno:
                raise ValueError(f"Row {position}: enter a TNO.")
            try:
                number = _tno(raw_tno)
            except ValueError as exc:
                raise ValueError(f"Row {position}: {exc}") from exc
            unit = unit.upper().replace("Μ", "U")
            if unit not in ("", "UA", "MA"):
                raise ValueError(f"Row {position}: current unit must be mA, uA or blank.")
            prior_unit, prior_name = items.get(number, ("", ""))
            if prior_unit and unit and prior_unit != unit:
                raise ValueError(f"TNO {number}: duplicate rows have conflicting current units.")
            items[number] = prior_unit or unit, prior_name or name
        if not items:
            raise ValueError("Enter at least one measurement TNO.")
        if isinstance(wafer_order, str):
            wafer_order = re.split(r"[\s,;]+", wafer_order.strip())
        order = []
        for number in wafer_order:
            text = str(number).strip().removeprefix("#")
            if not text:
                continue
            if not text.isdecimal() or not 1 <= int(text) <= 25 or int(text) in order:
                raise ValueError("Wafer order must contain unique wafer numbers #01 through #25.")
            order.append(int(text))
        flow = GeneralTNO.create(rows).rows if any("vdd" in r or "voltage" in r for r in rows) else ()
        items = {tno: info for tno, info in items.items() if not PASS_CAT.search(info[1])}
        return cls(items, tuple(order), flow)

    def json(self):
        return {
            "rows": [{"tno": number, "unit": {"UA": "uA", "MA": "mA", "": ""}[unit], "name": name}
                     for number, (unit, name) in self.items.items()],
            "wafer_order": list(self.wafer_order),
            **({"test_flow": list(self.flow)} if self.flow else {}),
        }

    def unit(self, number, kind):
        if kind in PIN_KINDS:
            return "mV"
        if kind == "CURRENT":
            return "mA" if self.items[number][0] == "MA" else "uA"
        return "V" if kind == "VMIN" else ""


@dataclass
class Source:
    path: Path
    lot: str = ""
    wafer: int = 0
    step: str = ""
    rank: int = 0
    wt: int = 0
    categories: dict = field(default_factory=dict)
    found: set = field(default_factory=set)
    pin_errors: list = field(default_factory=list)
    addresses: dict = field(default_factory=dict)
    blocks: dict = field(default_factory=dict)
    function_issues: list = field(default_factory=list)

    @property
    def lot_key(self):
        return lot_key(self.lot)

    @property
    def display_name(self):
        return source_label(self.lot, self.wafer, self.step) if self.lot else "ASC"


def _parse_value(kind, tail, unit):
    if kind == "CURRENT" and (match := CURRENT.match(tail)):
        number = Decimal(match[1])
        source_scale = {"A": 0, "MA": -3, "UA": -6, "ΜA": -6, "NA": -9}[match[2].upper()]
        return float(number.scaleb(source_scale + (3 if unit == "mA" else 6)))
    if kind == "FBC" and (match := COUNT.match(tail)):
        return int(match[1])
    if kind == "VMIN" and (match := VOLTAGE.match(tail)):
        scale = {"V": 0, "MV": -3, "UV": -6}[(match[2] or "V").upper()]
        return float(Decimal(match[1]).scaleb(scale))
    if match := UNAVAILABLE[kind].match(tail):
        return OVER_RANGE if kind == "CURRENT" and re.fullmatch(r"\*{2,}", match[1]) else "-"
    raise ValueError(f"Invalid {kind} value or unit.")


def _record_header(source, values):
    lot = values.get("LOTID") or values.get("LOT")
    if lot:
        if source.lot and source.lot != lot:
            raise ValueError("LOT changes within file.")
        source.lot = lot
    if wafer := values.get("WNO"):
        if not wafer.isdecimal() or not 1 <= int(wafer) <= 25 or source.wafer not in (0, int(wafer)):
            raise ValueError("Invalid or inconsistent WNO.")
        source.wafer = int(wafer)
    if step := values.get("STEP"):
        if source.step and step != source.step:
            raise ValueError("STEP changes within file.")
        source.step = step


PIN_MV = re.compile(rf"({NUMBER})\s*MV{DELIMITER}|{SYMBOL}(?:\s*MV)?{DELIMITER}", re.I)


def fail_class(item):
    if "retention" in item["name"].lower():
        return "Retention"
    for label in ("Hard Fail", "Soft Fail"):
        if label.lower() in item["type"].lower():
            return label
    return "Unclassified"


def function_stages(rows):
    """Ordered Go/No-Go items only. A checkpoint never identifies a failed TNO."""
    stages = {}
    for item in rows:
        name = item["name"]
        if (PASS_CAT.search(name) or not item.get("fail_cat") or
                not re.fullmatch(r"Function\s*\([^()]*\)", item.get("type", ""), re.I)):
            continue
        code = str(item["fail_cat"]).strip().upper().removeprefix("C")
        if not re.fullmatch(r"\d+(?:\.0+)?", code):
            continue
        cat = int(code.split(".")[0])
        if re.search(r"retention", name, re.I):
            family = "Retention"
        elif re.match(r"Scan", name, re.I):
            family = "Scan"
        elif re.match(r"March|Decoder Check|Walking Bit", name, re.I):
            family = "March"
        else:
            continue
        stages[item["tno"]] = (family, cat, item)
    return stages


def read_function_evidence(source, stages, ignored, progress):
    """Count address records and collect nonzero block evidence for this run."""
    def address(line, fields):
        _, tno, x, y, blk, wl, bl, io = fields
        key = tno, x, y
        source.addresses[key] = source.addresses.get(key, 0) + 1
        source.found.add(tno)

    def blocks(chip, tno, line, values):
        key = tno, *chip
        affected = {i:count for i, count in enumerate(values) if count}
        if source.blocks.setdefault(key, affected) != affected:
            raise ValueError(f"Conflicting BLK evidence for TNO {tno}, chip {chip}.")
        source.found.add(tno)

    phase = read_asc(identity(source.path), report=progress, selected_tnos=stages,
                     ignored_cats=ignored, address_sink=address, fbc_sink=blocks)
    source.function_issues.extend(phase.issues)
    if phase.invalid_addresses:
        source.function_issues.append(f"{phase.invalid_addresses} invalid address record(s) ignored.")


def pin_vector(parts):
    """Keep placeholders in place. Never map a partial or extra vector to pins."""
    text = " ".join(parts)
    values = []
    pos = 0
    for match in PIN_MV.finditer(text):
        if text[pos:match.start()].strip(" \t"):
            return "Invalid pin token"
        value = float(match[1]) if match[1] else None
        if value is not None and not isfinite(value):
            return "Invalid pin voltage"
        values.append(value)
        pos = match.end()
    if text[pos:].strip():
        return "Invalid pin token"
    if len(values) != len(PIN_NAMES):
        return f"Expected {len(PIN_NAMES)} pins, received {len(values)}"
    return json.dumps(values, separators=(",", ":"))


def is_pin_item(name):
    text = name.replace("_", " ")
    return bool(re.search(r"\b(?:OPEN|SHORT)\b", text, re.I) and not re.search(r"\bISB", text, re.I))


def read_source(source, file_id, config, db, progress, file_label, *, sink=None, flow=()):
    """Stream ASC lines and spool full records to disk in bounded batches."""
    if sink is None:
        def sink(rows):
            db.executemany("INSERT INTO records VALUES (?,?,?,?,?,?,?,?,?)", rows)

    number = None
    x = y = ""
    batch = []
    ignored = marker_cats(config.flow) if config else ()
    pin_items = {int(row["tno"]): is_pin_item(row.get("name") or "") for row in flow}
    if config:
        pin_items.update({num: is_pin_item(name) for num, (_, name) in config.items.items()})
    parts, lines = [], []

    def flush_pins():
        if not parts:
            return
        # Without a flow a single mV token is not evidence of a pin vector.
        if config is None and sum(1 for _ in PIN_MV.finditer(" ".join(parts))) < 2:
            parts.clear()
            lines.clear()
            return
        vector = pin_vector(parts)
        batch.append((file_id, first_line, number, int(x), int(y), "PIN", vector, "mV", "\n".join(lines)))
        source.found.add(number)
        parts.clear()
        lines.clear()

    try:
        with text_stream(source.path) as stream:
            for line_no, raw in enumerate(stream, 1):
                raw = raw.rstrip("\r\n")
                try:
                    header = SECTION.match(raw)
                    if parts and (header or FIELDS.search(raw) or MEASUREMENT.search(raw)):
                        flush_pins()
                    if header:
                        number = int(header[1])
                        x = y = ""
                        line = raw[header.end():]
                    elif SECTION_START.match(raw):
                        raise ValueError("Malformed section TNO.")
                    else:
                        line = raw
                    values = {match[1].upper(): match[2] for match in FIELDS.finditer(line)}
                    _record_header(source, values)
                    if number == 1000 and (bits := values.get("CATLST")):
                        x, y = values.get("X", x), values.get("Y", y)
                        if not re.fullmatch(r"[01]+", bits):
                            raise ValueError("Invalid CATLST.")
                        xy = int(x), int(y)
                        category = first_category(bits, ignored)
                        if category:
                            if source.categories.setdefault(xy, category) != category:
                                raise ValueError(f"Conflicting CATLST for chip {xy}.")
                        continue
                    if number is None or (config is not None and number not in config.items):
                        continue
                    if "TNO" in values and int(values["TNO"]) != number:
                        raise ValueError(f"Record TNO differs from section {number}.")
                    x, y = values.get("X", x), values.get("Y", y)
                    pin_item = pin_items.get(number)
                    # Some logs put a single unit-qualified current directly after X/Y.
                    if x and y and not pin_item and not parts and not MEASUREMENT.search(line):
                        scalar = FIELDS.sub(" ", line).strip()
                        match = CURRENT.match(scalar)
                        if match and match.end() == len(scalar):
                            line = "CURRENT=" + scalar
                    if parts or pin_item or (pin_item is None and "MV" in line.upper()):
                        tail = FIELDS.sub(" ", line).strip()
                        if x and y and tail and not MEASUREMENT.search(line) and (
                                parts or "MV" in tail.upper() or PIN_MV.match(tail)):
                            if not parts:
                                first_line = line_no
                            parts.append(tail)
                            lines.append(raw)
                    for label in MEASUREMENT.finditer(line):
                        kind = label[1].upper().replace("FCNTD", "FBC")
                        unit = config.unit(number, kind) if config is not None else {
                            "CURRENT": "uA", "VMIN": "V", "FBC": "",
                        }[kind]
                        value = _parse_value(kind, line[label.end():], unit)
                        if isinstance(value, int) and value >= 2**63 or isinstance(value, float) and not isfinite(value):
                            raise ValueError(f"{kind} value is outside the supported range.")
                        xy = int(x), int(y)
                        batch.append((file_id, line_no, number, *xy, kind, value, unit, raw))
                        source.found.add(number)
                    if len(batch) >= 2000:
                        sink(batch)
                        batch.clear()
                        progress(f"Reading ASC {file_label}: {line_no:,} lines · {source.display_name}")
                except (ValueError, ArithmeticError, OverflowError) as exc:
                    raise ValueError(f"{source.display_name}:{line_no} · TNO {number}: {exc}") from exc
            flush_pins()
    except OSError as exc:
        raise ValueError(f"Could not read {source.display_name}: {exc.strerror}") from exc
    if not (source.lot and source.wafer and source.step):
        raise ValueError(f"{source.display_name}: missing LOT/WNO/STEP.")
    step = re.fullmatch(r"[^\d]*(\d+)[^\d]*", source.step)
    if not step:
        raise ValueError(f"{source.display_name}: expected numeric STEP or a prefix plus number.")
    source.rank = int(step[1])
    if batch:
        sink(batch)


def assign_wt(sources):
    lots = defaultdict(lambda: defaultdict(list))
    for source in sources:
        lots[source.lot, source.wafer][source.rank].append(source)
    for (lot, wafer), stages in lots.items():
        if len(stages) > 3:
            raise ValueError(f"More than three distinct STEP values for LOT {lot_key(lot)}, wafer #{wafer:02}.")
        claims = {}
        for stage, members in sorted(stages.items()):
            labels = {label for item in members if (label := filename_wt(item.path)) is not None}
            if labels:
                if len(labels) > 1 or claims.keys() & labels:
                    raise ValueError(f"Conflicting WT labels for LOT {lot_key(lot)}, wafer #{wafer:02}.")
                claims[labels.pop()] = stage
        available = iter(wt for wt in range(1, 4) if wt not in claims)
        ranks = {stage: wt for wt, stage in claims.items()}
        for stage, members in sorted(stages.items()):
            if stage not in ranks:
                ranks[stage] = next(available)
            for source in members:
                source.wt = ranks[stage]


@dataclass
class LotData:
    sources: list
    records: sqlite3.Connection
    values: dict = field(default_factory=lambda: defaultdict(dict))
    coords: dict = field(default_factory=lambda: defaultdict(set))
    shape: dict = field(default_factory=lambda: defaultdict(set))
    categories: dict = field(default_factory=dict)

    def entries(self):
        for file_id, source in self.sources:
            for row in self.records.execute(
                "SELECT line,tno,x,y,kind,value,unit,raw FROM records WHERE file=? ORDER BY rowid", (file_id,),
            ):
                yield source, *row

    def collect(self):
        for source, line, tno, x, y, kind, value, _, _ in self.entries():
            chip = source.wafer, x, y
            if kind == "PIN":
                if not value.startswith("["):
                    source.pin_errors.append((tno, f"Line {line} ({x}, {y}) {value}"))
                    continue
                items = zip(PIN_KINDS, json.loads(value))
            else:
                items = [(kind, value)]
            for metric, reading in items:
                series = source.wt, tno, metric
                if self.values[series].setdefault(chip, reading) != reading:
                    raise ValueError(f"{source.display_name}:{line}: conflicting values for wafer #{source.wafer:02}, "
                                     f"chip ({x}, {y}), WT{source.wt}, TNO {tno} {metric}.")
            self.coords[source.wafer].add((x, y))
            self.shape[source.wafer].add((x, y))
        for _, source in self.sources:
            for _, x, y in source.addresses.keys() | source.blocks.keys():
                self.shape[source.wafer].add((x, y))
            for xy, cat in source.categories.items():
                self.shape[source.wafer].add(xy)
                key = source.wafer, source.wt, *xy
                if self.categories.setdefault(key, cat) != cat:
                    raise ValueError(f"{source.display_name}: conflicting CATLST for WT{source.wt}, chip {xy}.")


def _publish(parent, stem, workbook):
    pattern = re.compile(rf"{re.escape(stem)}_v(\d+)(?:\.xlsx)?$", re.I)
    versions = [int(match[1]) for item in parent.iterdir() if (match := pattern.fullmatch(item.name))]
    version = max(versions, default=0) + 1
    while True:
        folder = parent / f"{stem}_v{version:03}"
        try:
            folder.mkdir()
            break
        except FileExistsError:
            version += 1
    output = folder / (folder.name + ".xlsx")
    try:
        workbook.replace(output)
    except OSError:
        folder.rmdir()
        raise
    return output


def report_title(lot, wafers, wts, version=None):
    ids = sorted(set(wafers))
    prefix = lot_key(lot)
    wafer = f"#{ids[0]:02}" if len(ids) == 1 else f" · {len(ids)} wafers"
    stages = "-".join(f"WT{number}" for number in sorted(set(wts)))
    return " ".join(part for part in (prefix + wafer, stages,
                                      f"Ver.{version}" if version and version != "Unknown" else "") if part)


def run_measurement(paths, destination, config, progress, include_plots=False, version=None):
    from measurement_report import write_report

    if not isinstance(paths, list) or not paths or not all(isinstance(path, str) for path in paths):
        raise ValueError("Select Raw Data first.")
    sources = [Source(path) for path in dict.fromkeys(Path(path).resolve() for path in paths)]
    for source in sources:
        if source.path.suffix.lower() != ".asc" or not source.path.is_file():
            raise ValueError(f"Raw data file not found: {source.display_name}")
    parent = Path(destination).resolve() if destination else sources[0].path.parent
    if not parent.is_dir():
        raise ValueError("Select an existing measurement output folder.")
    with TemporaryDirectory(dir=parent, prefix=".sram-measurement-") as temporary:
        stage = Path(temporary)
        output = stage / "combined.xlsx"
        with closing(sqlite3.connect(stage / "asc.sqlite")) as db:
            db.execute("CREATE TABLE records(file,line,tno,x,y,kind,value,unit,raw)")
            stages = function_stages(config.flow)
            selected = set(stages)
            for idx, source in enumerate(sources, 1):
                label = f"{idx}/{len(sources)}"
                progress(f"Reading ASC {label}: {source.display_name}")
                read_source(source, idx, config, db, progress, label)
                if stages:
                    read_function_evidence(source, selected, marker_cats(config.flow), progress)
            db.execute("CREATE INDEX records_by_file ON records(file)")
            count = db.execute("SELECT COUNT(*) FROM records").fetchone()[0]
            assign_wt(sources)
            lots = {}
            for idx, source in enumerate(sources, 1):
                lots.setdefault(source.lot, LotData([], db)).sources.append((idx, source))
            pcs, skipped = write_report(output, lots, config, progress, include_plots, version=version)
        if pcs == 1:
            heading = report_title(sources[0].lot, (source.wafer for source in sources),
                                   (source.wt for source in sources), version)
            stem = f"{heading}_TNOdata_{date.today():%Y%m%d}"
        else:
            wt = "-".join(f"WT{number}" for number in sorted({source.wt for source in sources}))
            lot = sources[0].lot_key.upper()
            scope = f"_{len(lots)}lots" if len(lots) > 1 else ""
            test_ver = f"_Ver.{version}" if version and version != "Unknown" else ""
            stem = f"{lot}_{wt}{scope}{test_ver}_{pcs}pcs_TNOdata_{date.today():%Y%m%d}"
        stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", stem)
        progress("Saving the combined measurement report")
        path = _publish(parent, stem, output)
    summary = f"1 report / {len(sources)} files / {count} source records / {skipped} skipped file-TNO pairs"
    return path, summary
