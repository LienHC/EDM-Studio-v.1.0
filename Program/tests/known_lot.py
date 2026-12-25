"""Simulated Lots with a known answer, to check what Fail Tree finds.

A chip gets a physical defect or weak cells first. Every cell then has a lowest voltage at which it works for
writing and for reading, and the tests of the Flow follow from that. The rules of fail_logic.py are not used
to make the data. Only ANSWERS says which of its causes describe the same defect.

Run it to see how often each defect is found:  python tests/known_lot.py [wafers] [seed]
"""
from collections import Counter, defaultdict
from pathlib import Path
from random import Random
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fail_tree
from lot_database import LotDatabase

VOLTS = (1.2, 1.035, .99)
WLS, BLS, IOS, LISTED = 1024, 16, 16, 1000
NEVER = 9.0  # A broken cell works at no voltage.


def test(tno, group, name, vddc, cat=None):
    return {"tno": tno, "name": name, "type": group, "vdd": vddc, "vddc": vddc, "vddit": vddc, "fail_cat": cat}


FUNCTION = ((500, "Function (Typ+10%)", 1.2, 9), (503, "Function (Typ)", 1.035, 9), (520, "Function (0.99V)", .99, 8))
MONITORS = ((280, "Scan4N Monitor", "both"), (350, "W-Low pBL Monitor", "write"), (370, "R-Low pBL Monitor", "read"))
FLOW = {"EA": {"rows": [*(test(tno, group, "Scan0", volt, f"C{cat}") for tno, group, volt, cat in FUNCTION),
                        *(test(first + step, group, "Scan4N", volt) for first, group, _ in MONITORS for step, volt in enumerate(VOLTS)),
                        # The result line makes a sweep a Monitor.
                        *(test(first + 9, group, "Vmin", 1) for first, group, _ in MONITORS)]}}
TESTS = [*((tno, "both", volt) for tno, _, volt, _ in FUNCTION),
         *((first + step, side, volt) for first, _, side in MONITORS for step, volt in enumerate(VOLTS))]
LIMITS = {"wl": 8, "bl": 8, "huge": 16, "io": 1}

# The causes of the Logic that name the same thing as the defect that was put in.
ANSWERS = {
    "cell short": {"hard-single"}, "shared contact": {"hard-pairs"}, "bit line open": {"hard-bl-whole", "hard-bl-partial"},
    "word line open": {"hard-wl-whole", "hard-wl-partial"}, "leaky bit line": {"hard-bl-scattered"}, "particle": {"hard-huge"},
    "resistive contact": {"hard-below"}, "weak write": {"soft-write"}, "weak read": {"soft-read"}, "high Vt": {"soft-both"},
}


def line(draw, kind):
    blk, bl, io, wl = draw.randrange(256), draw.randrange(BLS), draw.randrange(IOS), draw.randrange(WLS)
    if kind == "bit line open":
        cut = draw.choice((0, draw.randrange(100, 900)))
        return [(blk, wl, bl, io) for wl in range(cut, WLS)]
    cut = draw.choice((0, draw.randrange(2, 12)))
    return [(blk, wl, bl, io) for io in range(cut, IOS) for bl in range(BLS)]


def defect(draw, kind):
    """{cell: (lowest voltage for writing, lowest voltage for reading)}"""
    blk, wl, bl, io = draw.randrange(256), draw.randrange(20, 1000), draw.randrange(BLS - 1), draw.randrange(IOS)
    if kind in ("bit line open", "word line open"):
        return dict.fromkeys(line(draw, kind), (NEVER, NEVER))
    if kind == "leaky bit line":  # Every cell of the line loses margin, the weak ones most.
        worst = draw.uniform(.95, 1.12)
        return {(blk, own, bl, io): (at, at) for own in range(WLS) for at in [worst + draw.gauss(0, .06)]}
    if kind == "particle":
        high, wide = draw.uniform(4, 9), draw.uniform(3, 6)
        return {(blk, wl + y, x, io): (NEVER, NEVER) for y in range(-9, 10) for x in range(BLS)
                if (y / high) ** 2 + ((x - 8) / wide) ** 2 < 1 and draw.random() < .9}
    if kind == "cell short":
        return {(blk, wl, bl, io): (NEVER, NEVER)}
    if kind == "shared contact":
        other = (blk, wl + 1, bl, io) if draw.random() < .5 else (blk, wl, bl + 1, io)
        return dict.fromkeys(((blk, wl, bl, io), other), (NEVER, NEVER))
    if kind == "resistive contact":
        return {(blk, wl, bl, io): (at, at) for at in [draw.uniform(1.06, 1.17)]}
    cells = {}
    for _ in range(draw.randint(1, 4)):  # Weak cells lie anywhere.
        at, fine = draw.uniform(.995, 1.03), draw.uniform(.6, .9)
        cells[draw.randrange(256), draw.randrange(WLS), draw.randrange(BLS), draw.randrange(IOS)] = {
            "weak write": (at, fine), "weak read": (fine, at), "high Vt": (at, at)}[kind]
    return cells


def failing(cells, side, volt, draw, noise):
    """The cells that fail one test. The same cell does not switch at exactly the same voltage every time."""
    found = []
    for cell, (write, read, *march) in cells.items():
        need = write if side == "write" else read if side == "read" else max(write, read, *(march if side == "march" else ()))
        if need == NEVER or need + draw.gauss(0, noise) > volt:
            found.append(cell)
    return sorted(found)


def make_wafer(folder, draw, wafer, rates, places=range(64), noise=.004, extra=.15, judges=FUNCTION, tests=TESTS, defects=defect):
    """One ASC file, and {(x, y): defect}. rates: {defect: share of the chips}."""
    text, truth = [f"LOTID=FAX000 WNO={wafer:02} STEP=WTT1", "PROGRAM=SIM_VER_EA"], {}
    for number in places:
        point = 10 + number % 8, 10 + number // 8
        kind = draw.choices([None, *rates], [1 - sum(rates.values()), *rates.values()])[0]
        cells = {}
        if draw.random() < extra:  # A cell that is only weak at the lowest step, also beside a defect.
            at = draw.uniform(.95, .985)
            cells[draw.randrange(256), draw.randrange(WLS), draw.randrange(BLS), draw.randrange(IOS)] = at, at
        cells |= defects(draw, kind) if kind else {}
        fails = {tno: failing(cells, side, volt, draw, noise) if cells else [] for tno, side, volt in tests}
        cat = next((cat for tno, _, _, cat in judges if fails[tno]), 1)
        if cat > 4:
            truth[point] = kind
        at = f"DUT=1 X={point[0]} Y={point[1]}"
        text.append(f"TNO=0 {at}")
        for tno, _, _ in tests:
            bits = fails[tno]
            text.append(f"TNO={tno} {at} FCNTD: {len(bits)}")
            if bits:
                blocks = Counter(bit[0] for bit in bits)
                text += [f"TNO={tno} {at} FBC BY BLK: " + " ".join(str(blocks[blk]) for blk in range(256)), f"TNO={tno} dbk=1 >",
                         *(f"[2,{tno},{point[0]},{point[1]},{b},{w},{l},{i},]" for b, w, l, i in bits[:LISTED])]
        text.append(f"TNO=1000 {at} CATLST: " + "".join("1" if cat == n else "0" for n in range(1, 61)))
    path = Path(folder) / f"FAX000_W{wafer:02}_WT1.asc"
    path.write_text("\n".join(text) + "\n", encoding="latin-1")
    return path, truth


def check(wafers, seed=1, rates=None):
    """[(wafer, defect put in, cause found)] of every failing chip, after the import and Fail Tree."""
    draw, rates, rows = Random(seed), rates or dict.fromkeys(ANSWERS, .05), []
    with TemporaryDirectory() as folder:
        db = LotDatabase(Path(folder) / "Database")
        made = {}
        for wafer in range(1, wafers + 1):
            path, truth = make_wafer(folder, draw, wafer, rates(wafer) if callable(rates) else rates)
            made[db.import_file(path, lambda *_: None, profiles=FLOW)["id"]] = wafer, truth
        found = fail_tree.report(db, {"ids": list(made), "limits": LIMITS}, FLOW)["wafers"]
        chips = [(made[own["source"]], chip) for own in found for chip in own["chips"]]
        types = fail_tree.fbm.TYPES
        causes = fail_tree.fail_logic.causes(folder, [[chip["cat"], chip["onset"], chip["match"], None if chip["main"] is None else types[chip["main"]]] for _, chip in chips])
        for ((wafer, truth), chip), cause in zip(chips, causes):
            rows.append((wafer, truth.pop((chip["x"], chip["y"])), cause))
        if any(truth for _, truth in made.values()):
            raise AssertionError("A failing chip is missing in Fail Tree.")
    return rows


def score(rows):
    """{defect: (chips, share named correctly, what the others were called)}"""
    groups = defaultdict(Counter)
    for _, kind, cause in rows:
        if kind:
            groups[kind][cause] += 1
    return {kind: (sum(found.values()), sum(found[cause] for cause in ANSWERS[kind]) / sum(found.values()),
                   {cause: count for cause, count in found.most_common() if cause not in ANSWERS[kind]}) for kind, found in groups.items()}


if __name__ == "__main__":
    result = score(check(int(sys.argv[1]) if len(sys.argv) > 1 else 10, int(sys.argv[2]) if len(sys.argv) > 2 else 1))
    for kind in ANSWERS:
        count, share, other = result.get(kind, (0, 0, {}))
        print(f"{kind:18} {count:4} chips  {share:6.1%} named correctly  {other or ''}")
