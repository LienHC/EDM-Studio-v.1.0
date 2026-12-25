"""Simulated wafers with a known answer for the Data Chain of Fail Tree.

Every weak cell has a lowest voltage for writing, for reading and for the March sequence. The Function tests and
the Monitor sweeps of the raw file follow from these numbers alone. So it is known at which voltage every sweep
has to repeat the fail, which Vmin a Monitor has to show and where the fail bits are.

Run it to see how often each kind is recognised:  python tests/known_chain.py [wafers] [seed]
"""
from collections import Counter, defaultdict
from pathlib import Path
from random import Random
import sys
from tempfile import TemporaryDirectory

sys.path[:0] = [str(Path(__file__).resolve().parents[1]), str(Path(__file__).resolve().parent)]
import fail_chain
import fail_tree
import known_lot
from lot_database import LotDatabase

SOFT = (1.2, 1.035, .99, .9, .81, .765)
CATS = (9, 9, 8, 7, 6, 5)
SWEPT = (1.2, 1.035, .99, .9, .81, .765, .72, .68, .64)
SCAN = tuple(zip((500, 503, 520, 540, 560, 570), SOFT, CATS))
MARCH = tuple(zip((706, 723, 743, 763, 773, 783), (1.035, .99, .9, .81, .765, 1.26)))  # 1.26 V comes last.
MONITORS = (("Scan4N Monitor", 280, "both"), ("W-Low pBL Monitor", 350, "write"), ("R-Low pBL Monitor", 370, "read"))
JUDGES = [*((tno, "Function", volt, cat) for tno, volt, cat in SCAN), *((tno, "Function", volt, 18) for tno, volt in MARCH)]
FLOW = {"EA": {"rows": [*(known_lot.test(tno, "Function", "Scan0", volt, f"C{cat}") for tno, volt, cat in SCAN),
                        *(known_lot.test(tno, "Function", "March7N", volt, "C18") for tno, volt in MARCH),
                        *(known_lot.test(first + step, name, "Scan4N", volt) for name, first, _ in MONITORS for step, volt in enumerate(SWEPT)),
                        *(known_lot.test(first + 19, name, "Vmin", 1) for name, first, _ in MONITORS)]}}
TESTS = [*((tno, "both", volt) for tno, volt, _ in SCAN), *((tno, "march", volt) for tno, volt in MARCH),
         *((first + step, side, volt) for _, first, side in MONITORS for step, volt in enumerate(SWEPT))]
KINDS = ("write", "read", "both", "march", "bit line open")


def weak(places):
    """Defects of 1 to 3 weak cells. places: the made cells are kept here, in the order of the chips."""
    def defects(draw, kind):
        cells = known_lot.defect(draw, kind) if kind == "bit line open" else {}
        for _ in range(0 if cells else draw.randint(1, 3)):
            at, fine = draw.uniform(.78, 1.19), draw.uniform(.5, .74)
            cells[draw.randrange(256), draw.randrange(1024), draw.randrange(16), draw.randrange(16)] = {
                "write": (at, fine), "read": (fine, at), "both": (at, at), "march": (fine, fine, at)}[kind]
        places.append(cells)
        return cells
    return defects


def need(cell, side):
    write, read, *march = cell
    return {"write": write, "read": read, "both": max(write, read), "march": max(cell)}[side]


def simulate(wafers, seed=1, noise=0.0, rates=None):
    """Yield (defect, its cells, chip of Fail Tree, its chain, Fail Tree's flow) of every failing chip, then the wafers of the chain."""
    draw, rows = Random(seed), []
    with TemporaryDirectory() as folder:
        db, made = LotDatabase(Path(folder) / "Database"), {}
        for wafer in range(1, wafers + 1):
            cells = []
            path, truth = known_lot.make_wafer(folder, draw, wafer, rates or dict.fromkeys(KINDS, .1), noise=noise, extra=0,
                                               judges=JUDGES, tests=TESTS, defects=weak(cells))
            made[db.import_file(path, lambda *_: None, profiles=FLOW)["id"]] = truth, cells
        data = {"ids": list(made), "limits": known_lot.LIMITS}
        tree, chain = fail_tree.report(db, data, FLOW)["wafers"], fail_chain.report(db, data, FLOW)
    for paths, own in zip(tree, chain["wafers"]):
        truth, cells = made[own["source"]]
        # Every defect lies above 0.765 V, so all of them fail and the cells follow the order of the chips.
        order = dict(zip(truth, cells))
        for path, chip in zip(paths["chips"], own["chips"]):
            point = chip["x"], chip["y"]
            rows.append((truth[point], order[point], path, chip))
    return rows, chain


def expected_at(cells, side, voltages):
    """The highest voltage down to which half of these cells have failed."""
    first = [next((volt for volt in voltages if need(cell, side) > volt), None) for cell in cells]
    return next((volt for volt in voltages if 2 * sum(own is not None and own >= volt for own in first) >= len(cells)), None)


def side_of(chip):
    """What the sweeps say about the kind of the fail, at the judge voltage only."""
    same = {name for name, line in {**chip["function"], **chip["monitors"]}.items() if line["state"] == "same"}
    if "Scan" not in same:
        return "march" if "March" in same else "unclear"
    write, read = "W-Low pBL Monitor" in same, "R-Low pBL Monitor" in same
    return "both" if write and read else "write" if write else "read" if read else "unclear"


if __name__ == "__main__":
    count = int(sys.argv[1]) if len(sys.argv) > 1 else 8
    rows, chain = simulate(count, int(sys.argv[2]) if len(sys.argv) > 2 else 1, noise=.004)
    found = defaultdict(Counter)
    for kind, _, _, chip in rows:
        found[kind][side_of(chip)] += 1
    for kind in KINDS:
        want, all_ = "both" if kind == "bit line open" else kind, sum(found[kind].values())
        print(f"{kind:14} {all_:4} chips  {found[kind][want] / all_:6.1%} recognised  {dict(found[kind])}")
    for name, _, _ in MONITORS:
        pairs = Counter()
        for wafer in chain["wafers"]:
            for cat, own, number in wafer["foresee"][name]:
                pairs["same" if cat == own else "missed" if cat and not own else "only the Monitor" if not cat else "other Cat"] += number
        print(f"{name:18} {dict(pairs)}")
