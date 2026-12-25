"""ISB, Monitor fail bits and Function fail bits of the wafers in Split Analysis."""
from functools import lru_cache
import re

import vmin_workspace as vm
from correlation_workspace import EXCLUDED
from yield_table import archived

ISB = re.compile(r"\bISB", re.I)
KINDS = {"isb": "CURRENT", "monitor": "FBC", "function": "FBC"}


def kind_of(row, kind):
    """isb, monitor or function for a test of the Flow with this kind of reading."""
    group = row.get("type") or ""
    if kind == "CURRENT":
        return "isb" if ISB.search(f"{group} {row['name']}".replace("_", " ")) else None
    if kind == "FBC":
        return "function" if "function" in group.casefold() else "monitor"
    return None


def label(row):
    volts = [f"{row[rail]:g}" if row.get(rail) is not None else "—" for rail in ("vdd", "vddc", "vddit")]
    return f"TNO{row['tno']} {row['name']}" + (f" {'/'.join(volts)} V" if set(volts) != {"—"} else "")


def items(db, data, profiles):
    """{isb, monitor, function: [[Flow group, TNO, label]]} of the tests these wafer runs have."""
    rows = vm.wafer_rows(db, data)
    with db.connection() as conn:
        found = {(tno, kind) for row in rows for tno, kind in conn.execute("SELECT tno,kind FROM series WHERE source=?", (row["id"],))}
    result = {name: [] for name in KINDS}
    for row in profiles.get(rows[0]["version"], {}).get("rows", []):
        for kind in ("CURRENT", "FBC"):
            name = kind_of(row, kind) if (row["tno"], kind) in found else None
            if name:
                result[name].append([row.get("type") or "Other", row["tno"], label(row)])
    return result


@lru_cache(maxsize=4096)
def dc_fails(db, source, digest):
    return frozenset(point for point, cat in archived(db, source, digest)[1].items() if cat in EXCLUDED)


def report(db, data, profiles):
    """The readings of one test, sorted, for every wafer run.

    A DC fail breaks a whole chip and says nothing about its cells, so its fail bits are left out.
    Its current stays, because a high ISB can be the very reason of the fail.
    """
    rows, name, tno = vm.wafer_rows(db, data), data["measure"], data["tno"]
    if name not in KINDS or type(tno) is not int:
        raise ValueError("Select a test from the list.")
    result = []
    with db.connection() as conn:
        for row in rows:
            readings = [(point, value) for *point, value in conn.execute(
                "SELECT x,y,value FROM readings WHERE source=? AND tno=? AND kind=?", (row["id"], tno, KINDS[name]))
                if isinstance(value, (int, float)) and (name == "isb" or value >= 0)]
            out = () if name == "isb" else dc_fails(db, row["id"], row["sha256"])
            kept = sorted(value for point, value in readings if tuple(point) not in out)
            result.append({"source": row["id"], "values": kept, "left": len(readings) - len(kept)})
    return {"wafers": result}
