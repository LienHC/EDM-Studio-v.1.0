
"""Streaming ASC reader and lot identity helpers."""
from __future__ import annotations

from array import array
from dataclasses import dataclass, field
from pathlib import Path
import re

BLKS = 256
TAG = re.compile(r"\b(TNO|X|Y)\s*=\s*([+-]?\d+)(?=\s|[,;]|$)", re.I)
META = re.compile(r"\b(LOTID|LOT|WNO|STEP|Program)[ \t]*=[ \t]*", re.I)
FBC = re.compile(r"\b(?:FBC|FAIL\s+BIT\s+COUNT)\s+BY\s+BLK\s*[:=]\s*", re.I)
SPLIT = re.compile(r"[\s,;]+")
CAT = re.compile(r"\bCATLST\s*[:=]\s*([01]+)(?=\s|$)", re.I)
PASS_CAT = re.compile(r"(?<![a-z0-9])pass[\s_-]*cat(?:egory)?(?![a-z])", re.I)


def marker_cats(rows):
    result = set()
    for row in rows:
        if PASS_CAT.search(row.get("name") or ""):
            cat = str(row.get("fail_cat") or "").strip().upper().removeprefix("C")
            if re.fullmatch(r"\d+(?:\.0+)?", cat):
                result.add(int(cat.split(".")[0]))
    return frozenset(result)


def first_category(bits, ignored):
    return next((pos for pos, flag in enumerate(bits, 1) if flag == "1" and pos not in ignored), None)

TOKENS = re.compile(r"\btno\s*=\s*[+-]?\d+|\[[^\]]*\]", re.I)
ADDRESS_FIELDS = re.compile(r"\s*[+-]?\d+(?:\s*,\s*[+-]?\d+){7}\s*,?\s*")
Chip = tuple[int, int]
Address = tuple[int, int, int, int]


def text_stream(path):
    with path.open("rb") as handle:
        sample = handle.read(32768)
    if sample.startswith((b"\xFF\xFE", b"\xFE\xFF")):
        encoding = "utf-16"
    elif sample[1:64:2].count(0) >= 12:
        encoding = "utf-16-le"
    elif sample[:64:2].count(0) >= 12:
        encoding = "utf-16-be"
    elif sample.startswith(b"\xEF\xBB\xBF"):
        encoding = "utf-8-sig"
    else:
        encoding = "utf-8"
    return path.open(encoding=encoding, errors="replace", buffering=256 * 1024)


@dataclass(frozen=True)
class Identity:
    path: Path
    lot: str
    wafer: int
    step: int
    version: str
    source_wt: int | None

    @property
    def key(self):
        return self.lot, self.wafer

    @property
    def label(self):
        return f"{lot_key(self.lot)}#{self.wafer:02}"


def lot_key(lot):
    key = lot.strip()[:6].upper()
    if not key:
        raise ValueError("A Lot ID is required.")
    return key


def source_label(lot, wafer, step):
    return f"{lot_key(lot)}#{wafer:02}_STEP{step}.asc"


def identity(path: Path):
    if path.suffix.lower() != ".asc" or not path.is_file():
        raise ValueError("ASC file not found.")
    fields = {}
    third = ""
    with text_stream(path) as stream:
        for n, line in enumerate(stream, 1):
            if n == 3:
                third = line
            for match, end in zip((hits := list(META.finditer(line))),
                                  [m.start() for m in hits[1:]] + [len(line)]):
                name = match[1].upper()
                val = line[match.end():end].strip()
                if name != "PROGRAM":
                    val = re.split(r"[\s,;]+", val.strip("\"'"))[0]
                fields.setdefault(name, val)
            if (len(fields) == 4 and n >= 3) or n >= 128:
                break
    lot = fields.get("LOTID") or fields.get("LOT", "")
    wafer = fields.get("WNO", "").lstrip("#")
    step = re.fullmatch(r"\D*(\d+)\D*", fields.get("STEP", ""))
    if not lot or not wafer.isdigit() or not step:
        raise ValueError("ASC header is missing a valid LOT, WNO or STEP.")
    program = fields.get("PROGRAM", third)
    version_pos = program.upper().find("VER_")
    version = program[version_pos + 4:version_pos + 6]
    version = version.upper() if version_pos >= 0 and re.fullmatch(r"[A-Za-z]{2}", version) else "Unknown"
    return Identity(path, lot, int(wafer), int(step[1]), version, filename_wt(path))


def filename_wt(path):
    labels = re.findall(r"(?:^|[^a-z0-9])WT([123])(?=$|[^a-z0-9])", path.stem, re.I)
    if len(labels) > 1:
        raise ValueError("ASC filename has ambiguous WT labels.")
    return int(labels[0]) if labels else None


@dataclass
class ChipData:
    cat: int | None = None
    fbc: dict[int, array] = field(default_factory=dict)
    masks: dict[int, int] = field(default_factory=dict)
    addresses: dict[int, dict[Address, set[int]]] = field(default_factory=dict)


@dataclass
class Phase:
    source: Identity
    chips: dict[Chip, ChipData] = field(default_factory=dict)
    seen: set[int] = field(default_factory=set)
    issues: list[str] = field(default_factory=list)
    invalid_addresses: int = 0
    duplicates: int = 0
    fbc_error: bool = False
    ignored_cats: frozenset = frozenset()

    def diagnostic(self, message):
        self.fbc_error = True
        if len(self.issues) < 20:
            self.issues.append(message)


def read_asc(source, *, addresses=True, fbc=True, report=lambda _: None, fbc_sink=None, address_sink=None, ignored_cats=(), selected_tnos=None):
    phase = Phase(source, ignored_cats=ignored_cats)
    selected = selected_tnos
    if addresses and selected is None and address_sink is None:
        raise ValueError("Fail Address parsing requires a TNO list.")
    pending = None
    record = []
    header = None
    carry = ""
    carry_start = 0
    fbc_total = 0

    def finish():
        nonlocal pending, record, fbc_total
        if pending is None:
            return
        chip, tno, start = pending
        if len(record) != BLKS:
            phase.diagnostic(f"Line {start}: TNO {tno} X{chip[0]} Y{chip[1]} has {len(record)} FBC columns; expected 256.")
        elif fbc_sink is not None:
            fbc_sink(chip, tno, start, record)
            fbc_total += 1
        else:
            die = phase.chips[chip]
            if tno in die.fbc:
                phase.duplicates += 1
            else:
                die.fbc[tno] = array("Q", record)
                die.masks[tno] = sum(1 << b for b, count in enumerate(record) if count)
                fbc_total += 1
        pending, record = None, []

    with text_stream(source.path) as stream:
        for n, line in enumerate(stream, 1):
            if n % 20000 == 0:
                report(f"{source.label} · {n:,} lines · {fbc_total:,} FBC records")
            match = FBC.search(line) if fbc and ("=" in line or ":" in line) else None
            is_cat = "catlst" in line.lower() if "=" in line else False
            tags = {}
            if "=" in line:
                tags = {m[1].upper(): int(m[2]) for m in TAG.finditer(line[:match.start()] if match else line)}
            chip = None
            if "X" in tags and "Y" in tags and all(-2**31 <= tags[k] < 2**31 for k in ("X", "Y")):
                chip = tags["X"], tags["Y"]
                die = phase.chips.setdefault(chip, ChipData())
                if is_cat and tags.get("TNO") == 1000:
                    cat = CAT.search(line)
                    if cat is None:
                        phase.diagnostic(f"Line {n}: invalid CATLST format.")
                    else:
                        category = first_category(cat[1], ignored_cats)
                        if category and die.cat and die.cat != category:
                            phase.diagnostic(f"Line {n}: conflicting CATLST for X{chip[0]} Y{chip[1]}.")
                        elif category:
                            die.cat = category
            if match:
                finish()
                if tags.get("TNO") is None:
                    phase.diagnostic(f"Line {n}: FBC header has no TNO.")
                elif selected is None or tags["TNO"] in selected:
                    if chip is None:
                        phase.diagnostic(f"Line {n}: FBC for TNO {tags['TNO']} has no valid X/Y.")
                    else:
                        pending = chip, tags["TNO"], n
                        payload = line[match.end():].strip()
            elif pending is not None:
                payload = line.strip()
                if payload and (len(record) == BLKS and payload[0] not in "0123456789,+-" or
                                len(record) < BLKS and payload[0] not in "0123456789,+-;"):
                    finish()
            if pending is not None and payload:
                tokens = [s for s in SPLIT.split(payload) if s]
                if any(not re.fullmatch(r"[0-9]{1,16}", s) or int(s) > 9_007_199_254_740_990 for s in tokens):
                    phase.diagnostic(f"Line {n}: FBC must be a nonnegative integer.")
                    pending, record = None, []
                else:
                    record.extend(map(int, tokens))
                    if len(record) > BLKS:
                        finish()
            if not addresses:
                if "TNO" in tags:
                    phase.seen.add(tags["TNO"])
                continue
            if ("[" not in line and "=" not in line and not carry):
                continue
            prior_length = len(carry)
            text = carry + line
            carry, end = "", 0
            for token in TOKENS.finditer(text):
                value = token[0]
                end = token.end()
                if value[0] != "[":
                    header = int(value.split("=")[1])
                    phase.seen.add(header)
                elif header is not None and (selected is None or header in selected):
                    payload_address = value[1:-1]
                    if not ADDRESS_FIELDS.fullmatch(payload_address):
                        phase.invalid_addresses += 1
                        continue
                    fields = tuple(int(s) for s in payload_address.strip().rstrip(",").split(","))
                    _, tno, x, y, blk, wl, bl, io = fields
                    if (tno != header or not 0 <= blk < BLKS or not 0 <= wl <= 1023 or
                            not 0 <= bl <= 15 or not 0 <= io <= 15 or
                            not all(-2**31 <= v < 2**31 for v in (x, y))):
                        phase.invalid_addresses += 1
                        continue
                    if address_sink is not None:
                        address_sink(carry_start if token.start() < prior_length else n, fields)
                        continue
                    die = phase.chips.setdefault((x, y), ChipData())
                    die.addresses.setdefault(blk, {}).setdefault((blk, wl, bl, io), set()).add(tno)
            start = text.find("[", end)
            if start >= 0:
                tail = text[start:]
                if len(tail) <= 16384:
                    if start >= prior_length:
                        carry_start = n
                    carry = tail
                elif header is not None and (selected is None or header in selected):
                    phase.invalid_addresses += 1
        finish()
    if carry and header is not None and (selected is None or header in selected):
        phase.invalid_addresses += 1
    return phase
