"""The logic of Fail Tree: which cause a fail points to, by its Cat, voltage, Monitors and failure type.

A rule holds conditions and what follows from them. The first rule that fits applies: own rules first,
the newest on top, then the built-in ones from special to general. The built-in rules are common SRAM
failure analysis, not results of this product, so each one starts as Suggested. A changed built-in rule keeps
its place. Own and changed rules are kept beside the archive.
"""
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock
import json

from fbm_workspace import TYPES

RULES_FILE = "Settings/fail_logic.json"  # Kept in Database, so it moves along to a new Studio version.
GROUPS = {"hard": (9,), "soft": (5, 6, 7, 8, 18, 19)}  # As in Yield Table. Every other fail Cat is DC / Other.
MATCHES = ("write", "read", "both", "other", "none", "nodata")
NATURES = ("Defect", "Cell margin", "Line / contact", "Circuit", "Leakage", "DC / current", "Open")
STATUSES = ("Suggested", "Confirmed", "Ruled out")
TEXTS = {"cause": 160, "process": 160, "check": 300, "note": 300}
MOST_RULES = 300
_LOCK = Lock()

BL, WL = ([name for name in TYPES if name.startswith(line)] for line in ("BL ", "WL "))
PAIRS = ["2-Bits (V)", "2-Bits (H)", "4-Bits"]


def _rule(key, group, nature, cause, process, check, cats=(), onset="", matches=(), types=()):
    return {"id": key, "group": group, "cats": list(cats), "onset": onset, "matches": list(matches), "types": list(types),
            "nature": nature, "cause": cause, "process": process, "check": check, "status": "Suggested", "note": ""}


BUILT_IN = (
    # Hard Fail: a higher voltage does not help, so something is broken.
    _rule("hard-below", "hard", "Line / contact", "Passes at the top voltage and fails just below it: high resistance contact or a very weak cell", "Contact, Silicide, Vt implant",
          "Compare the contact resistance of the wafer; a cut may show nothing.", onset="below", types=["1-Bit", *PAIRS]),
    _rule("hard-huge", "hard", "Defect", "One defect over many cells: particle, scratch or pattern collapse", "Any layer; compare with the inline defect map",
          "Overlay the position with the inline defect maps of the wafer, then cut at the center of the cluster.", types=["Huge-Bits"]),
    _rule("hard-bl-whole", "hard", "Defect", "Bit line open or shorted at its end, or its column circuit", "BL metal, Via, Contact",
          "Check whether the pair of this BL fails as well, then look at the BL end and its contact.", types=["BL Whole"]),
    _rule("hard-bl-partial", "hard", "Defect", "Bit line broken on its way: cells beyond the break fail", "BL metal, Via",
          "The WL where the section starts or ends gives the position of the break.", types=["BL Partial"]),
    _rule("hard-bl-scattered", "hard", "Defect", "Bit line with leakage or high resistance: only its weaker cells fail", "BL metal, Contact, Junction",
          "Compare the number of fail bits at the top voltage with the lower ones; it grows with a leak.", types=["BL Scattered"]),
    _rule("hard-wl-whole", "hard", "Defect", "Word line open or shorted at its driver", "Gate, WL Contact, WL metal",
          "Check the neighbouring WL for a short, then the driver side of this WL.", types=["WL Whole"]),
    _rule("hard-wl-partial", "hard", "Defect", "Word line broken on its way: cells beyond the break fail", "Gate, WL metal, WL Contact",
          "The IO where the section starts or ends gives the position of the break.", types=["WL Partial"]),
    _rule("hard-wl-scattered", "hard", "Defect", "Word line with high resistance or a leak: only its weaker cells fail", "Gate, WL Contact",
          "Compare the number of fail bits at the top voltage with the lower ones.", types=["WL Scattered"]),
    _rule("hard-pairs", "hard", "Defect", "Contact shared by neighbouring cells open or shorted", "Contact, M1",
          "2-Bits (V) share a contact along the BL, 2-Bits (H) along the WL, 4-Bits one corner. Confirm the layout, then cut there.", types=PAIRS),
    _rule("hard-single", "hard", "Defect", "Defect inside one cell: contact open, gate or node short", "Contact, Gate, M1",
          "Look at the address in the SEM. Many single bits at one place of the wafer point to a process step.", types=["1-Bit"]),
    _rule("hard-others", "hard", "Defect", "Defect with an irregular shape", "Any layer", "Open the chip in FBM info. and look at the shape.", types=["Others"]),
    _rule("hard-open", "hard", "Open", "Cat C9 without a fail address to look at", "", "Import the raw data with the Function tests, or test the chip again."),
    # A Soft Fail whose bits also fail at the top of the sweep is not a matter of voltage.
    _rule("soft-top", "soft", "Defect", "The same bits also fail at the top voltage of a Monitor: treat it like a Hard Fail", "Contact, M1, Gate",
          "Compare with the C9 chips of the same failure type.", onset="top"),
    _rule("soft-huge", "soft", "Line / contact", "A weak area: residue, local size or implant shadow", "Lithography, Etch, Implant", "Check whether the area lies at the same place on other chips.", types=["Huge-Bits"]),
    _rule("soft-bl", "soft", "Line / contact", "Bit line with high resistance or leakage: the signal is too small at low voltage", "BL metal, Via, Contact",
          "Compare R-Low and W-Low: both suffer from resistance, reading suffers from a leak.", types=BL),
    _rule("soft-wl", "soft", "Line / contact", "Word line with high resistance or a weak driver", "Gate, WL Contact, WL metal", "Look at the far end of the WL; it fails first.", types=WL),
    _rule("soft-pairs", "soft", "Line / contact", "Shared contact with high resistance", "Contact, Silicide", "Compare with the contact resistance of the wafer.", types=PAIRS),
    _rule("retention", "soft", "Leakage", "Cell loses its data at low voltage: leakage against a weak pull-up", "Vt implant, Junction, Gate oxide",
          "Compare with ISB VDDC and the Retention Monitor.", cats=[19]),
    _rule("soft-write", "soft", "Cell margin", "Write margin too small: pass gate weak against the pull-up", "PG / PU Vt implant, Gate CD, Contact",
          "Compare the W-Low pBL Vmin of the recipes in Split Analysis.", matches=["write"]),
    _rule("soft-read", "soft", "Cell margin", "Read margin or cell current too small: pull-down weak against the pass gate", "PD / PG Vt implant, Gate CD, Contact",
          "Compare the R-Low pBL Vmin of the recipes in Split Analysis.", matches=["read"]),
    _rule("soft-both", "soft", "Cell margin", "Reading and writing both weak: high Vt or resistance in the cell", "Vt implant, Gate CD, Contact, Silicide",
          "Compare both pBL Monitors with ISB: a high Vt lowers ISB, resistance does not.", matches=["both"]),
    _rule("march-only", "soft", "Circuit", "Fails with the March sequence only: neighbour cells, decoder or timing", "Design margin, WL / BL spacing",
          "Compare the March tests with each other: the Decoder and Walking tests separate the circuit from the cells.", cats=[18], matches=["other", "none"]),
    _rule("soft-scan", "soft", "Circuit", "Fails at low supply only, but reading and writing alone pass: sense amplifier or timing", "Periphery Vt, Gate CD",
          "Check whether the fails share an IO or a BLK.", matches=["other"]),
    _rule("soft-none", "soft", "Open", "No Monitor repeats the fail at this voltage: unstable bit or test condition", "", "Test the chip again before any analysis.", matches=["none"]),
    _rule("soft-open", "soft", "Open", "Not enough data to tell the cause", "", "Import the raw data with the Function and Monitor tests."),
    _rule("dc-open-short", "dc", "DC / current", "Pin or power net open or shorted", "Pad, Top metal, Probe", "Check the probe marks and the position on the wafer first.", cats=[10]),
    _rule("dc-leak", "dc", "Leakage", "Input or output leakage", "IO device, ESD, Pad", "Compare the leaking pins in Pin Voltage.", cats=[11]),
    _rule("dc-register", "dc", "Circuit", "Register or SWT fail: the logic around the array", "Periphery device, M1", "Find the highest voltage at which it fails.", cats=[14]),
    _rule("dc-isb", "dc", "Leakage", "Standby current too high before the Function tests", "Junction, Vt implant, Gate oxide", "The supply that fails tells the place: VDDC cells, VDD logic, VDDIT IO.", cats=[15, 16, 17]),
    _rule("dc-after", "dc", "Leakage", "Standby current rises during the Function tests", "Gate oxide, Contact", "Compare the ISB before and after Function.", cats=[12, 13]),
    _rule("dc-other", "dc", "Open", "Cat without a rule", "", "Add a rule once the cause is known."),
)


def group_of(cat):
    return next((name for name, cats in GROUPS.items() if cat in cats), "dc")


def _read(folder):
    path = Path(folder) / RULES_FILE
    if not path.is_file():
        return [], {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return [{**check(rule), "id": str(rule["id"])} for rule in data["own"]], {str(key): check(rule) for key, rule in data["changed"].items()}
    except (ValueError, KeyError, TypeError, AttributeError) as exc:
        raise ValueError(f"Database/{RULES_FILE} could not be read. Move or repair the file first.") from exc


def load(folder):
    """All rules in the order in which they are tried. kind: own, changed or built-in."""
    own, changed = _read(folder)
    return [{**rule, "kind": "own"} for rule in own] + [
        {**rule, **changed.get(rule["id"], {}), "kind": "changed" if rule["id"] in changed else "built-in"} for rule in BUILT_IN]


def check(rule):
    """The fields of a rule that a user can enter."""
    def several(name, allowed):
        values = list(dict.fromkeys(rule.get(name) or []))
        if any(value not in allowed for value in values):
            raise ValueError("Choose the conditions of the rule from the lists.")
        return values

    clean = {"group": rule["group"], "cats": several("cats", range(5, 61)), "onset": rule.get("onset") or "",
             "matches": several("matches", MATCHES), "types": several("types", TYPES), "nature": rule["nature"], "status": rule["status"]}
    if (clean["group"] not in ("", *GROUPS, "dc") or clean["onset"] not in ("", "top", "below")
            or clean["nature"] not in NATURES or clean["status"] not in STATUSES):
        raise ValueError("Choose the conditions of the rule from the lists.")
    for name, most in TEXTS.items():
        clean[name] = " ".join(str(rule.get(name) or "").split())
        if len(clean[name]) > most:
            raise ValueError(f"A rule text can have up to {most} characters.")
    if not clean["cause"]:
        raise ValueError("Enter the suspected cause.")
    return clean


def save(folder, rule):
    """Add a rule on top, or change the one with this id."""
    clean, key = check(rule), rule.get("id")
    with _LOCK:
        own, changed = _read(folder)
        if not key:
            if len(own) >= MOST_RULES:
                raise ValueError(f"Up to {MOST_RULES} own rules can be kept.")
            own.insert(0, {"id": f"own-{1 + max((int(entry['id'].split('-')[1]) for entry in own), default=0)}", **clean})
        elif any(entry["id"] == key for entry in own):
            own = [{"id": key, **clean} if entry["id"] == key else entry for entry in own]
        else:
            _built_in(key)
            changed[key] = clean
        _write(folder, own, changed)
    return load(folder)


def remove(folder, key):
    """Delete an own rule, or bring back the built-in text."""
    with _LOCK:
        own, changed = _read(folder)
        if key in changed:
            del changed[key]
        elif any(entry["id"] == key for entry in own):
            own = [entry for entry in own if entry["id"] != key]
        else:
            _built_in(key)
        _write(folder, own, changed)
    return load(folder)


def _built_in(key):
    if not any(entry["id"] == key for entry in BUILT_IN):
        raise ValueError("This rule was removed. Open the page again.")


def _write(folder, own, changed):
    folder = Path(folder)
    (folder / RULES_FILE).parent.mkdir(parents=True, exist_ok=True)
    draft = None
    try:
        with NamedTemporaryFile(dir=folder, prefix=".logic-", mode="w", encoding="utf-8", delete=False) as stream:
            draft = Path(stream.name)
            json.dump({"own": own, "changed": changed}, stream, ensure_ascii=False, indent=1)
        draft.replace(folder / RULES_FILE)
    finally:
        if draft is not None:
            draft.unlink(missing_ok=True)


def fits(rule, cat, onset, match, kind):
    """An empty condition fits everything. A condition on something that is not known does not fit."""
    return ((not rule["group"] or rule["group"] == group_of(cat)) and (not rule["cats"] or cat in rule["cats"])
            and (not rule["onset"] or rule["onset"] == onset) and (not rule["matches"] or match in rule["matches"])
            and (not rule["types"] or kind in rule["types"]))


def causes(folder, fails):
    """The id of the first rule that fits each [Cat, onset, Monitor match, failure type]. Rules that are ruled out are passed over."""
    rules = [rule for rule in load(folder) if rule["status"] != "Ruled out"]
    return [next((rule["id"] for rule in rules if fits(rule, *fail)), None) for fail in fails]
