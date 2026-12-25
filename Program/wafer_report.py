"""One PowerPoint report of the chosen wafers: yield, Fail Tree, Data Chain, Function to Monitor correlation, Vmin and Split Analysis.

Every number comes from the function behind the page of the same name, so the report and the pages agree.
Nothing is judged here again: a cause is a rule of the Logic, an effect is clear when Split Analysis calls it clear.
"""
from collections import Counter, defaultdict
from datetime import date
import re

import correlation_workspace as correlation
from engine import lot_key
import fail_chain
import fail_logic
import fail_tree
import fbm_workspace as fbm
import lot_splits
from ppt_book import BAND, HEAD, INK, MUTED, WIDE, Deck, png
import split_overview
import split_readings
import split_table
import vmin_workspace as vm

SECTIONS = {"yield": "Yield and loss", "maps": "Wafer maps", "tree": "Fail Tree", "chain": "Data chain and sweep check", "correlation": "Function and Monitor correlation",
            "vmin": "Vmin", "split": "Split table and recipe effects", "wafers": "Table of all wafers"}
GROUPS = {"hard": ("Hard Fail", "CF3B50"), "soft": ("Soft Fail", "D98A00"), "dc": ("DC / Other", "7A63AD")}
# The names and colors of Yield Table.
CATS = {10: "O/S", 11: "Leak", 15: "ISB VDDIT", 17: "ISB VDD", 16: "ISB VDDC", 14: "Reg./SWT", 9: "1.20v/1.035v", 8: "0.99 V", 7: "0.90 V",
        6: "0.81 V", 5: "0.765 V", 19: "Reten.", 18: "March", 13: "After FCN ISB", 12: "13.6 mA"}
COLORS = {1: "c7eee1", 2: "88d8c2", 3: "ffd6ab", 4: "ffb56d", 5: "ffebae", 6: "ffdd81", 7: "ffca66", 8: "ffb850", 9: "cf3b50", 10: "ac9bcc", 18: "ff9954", 0: "c7d0db"}
OTHER_CAT, NO_DIE = "ccd9f6", "eef1f6"
MATCHES = {"write": "Write side", "read": "Read side", "both": "Write + Read", "other": "Other Monitor", "none": "No Monitor", "nodata": "No Monitor data"}
STATES = {"unrecorded": "No test shows it", "passes": "Judge tests pass", "dc": "No fail bits"}
KINDS = (("Read Fail", "D9B23C"), ("Write Fail", "FF6600"), ("Write & Read Fail", "8A4B2A"), ("Neither", "9AA3B2"))
LOT_TONES = ("4C6FE0", "3FA48A", "D98A00", "7A63AD", "CF3B50", "4FA3C7")
RECIPES = ("DCE6FB", "FBE3C8", "D3F0E3", "F7D3DF", "E4DBF6", "FFF0B8", "D5ECF5", "E6E8EE")
WORSE, BETTER = ("FBE3DF", "B3261E"), ("E0EBFC", "1257C9")
MOST_LOTS, LEAVES, MAPS, TABLE, CHAINS = 6, 11, 28, 34, 9


def plural(count, word):
    return f"{count:,} {word}{'' if count == 1 else 's'}"


def volts(value):
    return "—" if value is None else step_text(value) + " V"


def step_text(value):
    """Two places, or three where the test has them: 0.765."""
    return f"{value:.3f}" if abs(value * 100 - round(value * 100)) > 1e-6 else f"{value:.2f}"


def signed(value, places=1):
    text = f"{value:+.{places}f}"
    return f"{0:.{places}f}" if not float(text) else text.replace("-", "−")


def short(text, most):
    return text if len(text) <= most else text[:most - 1].rstrip() + "…"


def share(count, of, places=1):
    return f"{100 * count / of:.{places}f}%" if of else "—"


def reached(values, part):
    """As on the pages: the value that this part of the sorted chips does not exceed."""
    return values[max(0, -int(-(len(values) * part - 1e-9) // 1) - 1)] if values else None


class Data:
    """The results of the pages for the chosen wafers."""

    def __init__(self, db, folder, profiles, data, names=None):
        self.db, self.folder, self.profiles = db, folder, profiles
        self.ids = {"ids": data["ids"]}
        self.stop = data.get("stop")  # The Stop Sign of Correlation.
        self.rows = vm.wafer_rows(db, self.ids)
        first = self.rows[0]
        self.scope, self.version = first["scope"], first["version"]
        self.flow = profiles.get(self.version, {}).get("rows", [])
        name = lot_splits.namer(folder)
        self.lot_of = {row["id"]: name(row["lot"], row["version"], row["wafer"]) for row in self.rows}
        self.rows.sort(key=lambda row: (self.lot_of[row["id"]], int(row["wafer"]), row["id"]))
        self.row_of = {row["id"]: row for row in self.rows}
        self.lots = list(dict.fromkeys(self.lot_of[row["id"]] for row in self.rows))
        self.names = {**CATS, **{int(cat): " ".join(str(text).split()) for cat, text in (names or {}).get(self.version, {}).items()}}
        self.bits = data.get("bits", 0)
        self.missing = []  # Parts that could not be made, with the reason.
        self.read_fails(data)

    def label(self, source):
        return f"{self.lot_of[source]} #{int(self.row_of[source]['wafer']):02}"

    def cat(self, cat):
        return f"C{cat} ({self.names[cat]})" if cat in self.names else f"C{cat}"

    def read_fails(self, data):
        wafers = fail_tree.report(self.db, {**self.ids, "limits": data.get("limits")}, self.profiles)["wafers"]
        order = {source: at for at, source in enumerate(self.row_of)}  # By Lot and wafer, not as they were chosen.
        wafers.sort(key=lambda own: order[own["source"]])
        self.wafers = {own["source"]: own for own in wafers if own["classified"]}
        self.unclassified = [own["source"] for own in wafers if not own["classified"]]
        self.chips = [{**chip, "source": own["source"]} for own in self.wafers.values() for chip in own["chips"]]
        key = lambda chip: [chip["cat"], chip["onset"], chip["match"], None if chip["main"] is None else fbm.TYPES[chip["main"]]]
        self.rules = {rule["id"]: rule for rule in fail_logic.load(self.folder)}
        for chip, rule in zip(self.chips, fail_logic.causes(self.folder, [key(chip) for chip in self.chips])):
            chip["rule"] = rule
        self.items = {int(tno): item for tno, item in fail_tree.branches(self.flow)["items"].items()}
        self.tested = sum(len(own["points"]) for own in self.wafers.values())

    def yield_of(self, lot=None):
        own = [wafer for source, wafer in self.wafers.items() if lot is None or self.lot_of[source] == lot]
        tested = sum(len(wafer["points"]) for wafer in own)
        return 100 * (tested - sum(len(wafer["chips"]) for wafer in own)) / tested if tested else None

    def loss(self, count):
        return 100 * count / self.tested if self.tested else 0

    def short_cause(self, rule):
        return short(self.cause(rule).split(":")[0], 70)

    def cause(self, rule):
        return self.rules[rule]["cause"] if rule in self.rules else "No rule fits"

    def read_vmin(self):
        """{Monitor: (voltages, {wafer run: places of its chips on the voltage ladder}, {wafer run: chips not judged})}, as in Split Analysis."""
        groups = list(vm.monitor_groups(self.flow))
        chosen = [name for name in split_overview.USUAL_MONITORS if name in groups] or groups[:2]
        result = {}
        if not chosen:
            return result
        for own in vm.report(self.db, {**self.ids, "monitors": chosen, "bits": self.bits}, self.profiles)["maps"]:
            voltages, places, unknown = own["voltages"], [], 0
            for _, _, status, voltage, *_ in own["cells"]:
                place = voltages.index(voltage) + 1 if status == "vmin" else {"no-fail": 0, "below": 0, "upper": len(voltages) + 1}.get(status)
                unknown += place is None
                if place is not None:
                    places.append(place)
            found = result.setdefault(own["monitor"], (voltages, {}, {}))
            found[1][own["source"]], found[2][own["source"]] = sorted(places), unknown
        return result

    def read_chain(self, data):
        """Data Chain of Fail Tree. Every failing chip gets its chain and the first link that is missing."""
        self.chain = fail_chain.report(self.db, {**self.ids, "limits": data.get("limits")}, self.profiles)
        found = {(own["source"], chip["x"], chip["y"]): chip for own in self.chain["wafers"] for chip in own["chips"]}
        for chip in self.chips:
            chip["chain"] = found[chip["source"], chip["x"], chip["y"]]
            chip["gap"] = chip["chain"]["gap"] or (None if chip["rule"] in self.rules else "cause")
        if not any(chip["gap"] != "dc" for chip in self.chips):
            self.chain = None
            raise ValueError("no failing chip has fail bits.")

    def read_correlation(self):
        """(tests, {Pattern: chips and addresses of the four kinds}, the same per wafer run, addresses explained by each Monitor)."""
        monitors = correlation.monitor_tests(self.flow)
        read, write = ([name for name in monitors if re.match(letter + r"[-_ ]*low[-_ ]*pbl", name, re.I)] for letter in "rw")
        if not read or not write:
            raise ValueError("The Test Flow has no R-Low pBL and W-Low pBL Monitor.")
        found = correlation.report(self.db, {**self.ids, "stop": self.stop, "sides": [read[:1], write[:1]]}, self.profiles)
        empty = lambda: {"tested": 0, "chips": [0] * 4, "bits": [0] * 4}
        total, wafers = {name: empty() for name in found["patterns"]}, {}
        for own in found["maps"]:
            wafers[own["source"]] = {name: empty() for name in found["patterns"]}
            for *_, states in own["cells"]:
                for at, name in enumerate(found["patterns"]):
                    state = states[at]
                    for side in (total[name], wafers[own["source"]][name]):
                        if state in ("excluded", "missing"):
                            continue
                        side["tested"] += 1
                        if isinstance(state, str):
                            continue
                        for kind, count in enumerate(state[0]):
                            side["bits"][kind] += count
                            side["chips"][kind] += count > 0
        return total, wafers, correlation.explained(self.db, {**self.ids, "stop": self.stop}, self.profiles)

    def read_split(self):
        """What All Readings shows for these wafers, led by the yield loss, and the effect of every recipe on the causes."""
        tables, kept = split_table.load(self.folder), split_table.parts(self.folder)
        out = {(lot, wafer) for kind in ("removed", "masked") for lot, wafers in kept[kind].items() for wafer in wafers}
        place, newest = lambda row: (lot_key(row["lot"]), int(row["wafer"])), {}
        for row in sorted(self.rows, key=lambda row: row["id"]):
            if place(row)[0] in tables and place(row) not in out and row["id"] in self.wafers:
                newest[place(row)] = row
        result = {"tables": tables, "kept": kept, "runs": newest, "left": sorted({place(row) for row in self.rows} & out)}
        lots = {lot_key(row["lot"]) for row in self.rows} & tables.keys()
        if not lots:
            raise ValueError("No split table is entered for these Lots.")
        result["lots"] = sorted(lots)
        if not newest:
            return result
        ids = [row["id"] for row in newest.values()]
        shares = lambda keep: {source: 100 * sum(keep(chip) for chip in self.wafers[source]["chips"]) / len(self.wafers[source]["points"]) for source in ids}
        columns = [("Yield loss", "points", shares(lambda chip: True)), ("Hard Fail", "points", shares(lambda chip: chip["group"] == "hard")),
                   ("Soft Fail", "points", shares(lambda chip: chip["group"] == "soft"))]
        for reading in split_overview.defaults(self.db, {"ids": ids}, self.profiles)["readings"]:
            columns.append(self.level(reading, ids))
        as_rows = lambda values, sources=ids: [{"lot": lot, "wafer": wafer, "level": values.get(row["id"])} for (lot, wafer), row in newest.items() if row["id"] in sources]
        result["columns"], result["effects"] = columns, split_overview.overview(tables, [as_rows(values) for _, _, values in columns])
        # Without Function data a cause is often unknown, and a zero would look like an improvement.
        function = [source for source in ids if self.wafers[source]["function"]] or ids
        result["followed"] = len(function)
        top = Counter(chip["rule"] for chip in followed(self) if chip["source"] in set(function)).most_common(6)
        by_rule = defaultdict(Counter)
        for chip in self.chips:
            by_rule[chip["rule"]][chip["source"]] += 1
        if top:
            result["causes"] = [rule for rule, _ in top]
            result["branches"] = split_overview.overview(tables, [as_rows({source: 100 * by_rule[rule][source] / len(self.wafers[source]["points"]) for source in function}, function)
                                                                  for rule, _ in top], together=True)
        return result

    def level(self, reading, ids):
        name = reading["text"].split(" · ")[0].removesuffix(" Monitor")
        if reading["measure"] == "vmin":
            places = self.vmin[reading["item"]][1]
            return f"Vmin {name}", "steps", {source: sum(places[source]) / len(places[source]) for source in ids if places.get(source)}
        found = split_readings.report(self.db, {"ids": ids, "measure": reading["measure"], "tno": int(reading["item"])}, self.profiles)["wafers"]
        if reading["measure"] == "isb":
            return "ISB VDDC" if "VDDC" in name.upper() else "ISB", "µA", {own["source"]: reached(own["values"], .5) for own in found if own["values"]}
        return name.replace(" end", " fails"), "points", {own["source"]: 100 * sum(value > 0 for value in own["values"]) / len(own["values"]) for own in found if own["values"]}


def prepare(db, folder, profiles, data):
    """Read some wafers once, so the report itself is quick and the page can show the progress."""
    found = Data(db, folder, profiles, data)
    found.vmin = found.read_vmin()
    for read in (lambda: found.read_chain(data), found.read_correlation):
        try:
            read()
        except ValueError:
            pass
    return {"ids": data["ids"]}


def build(db, folder, profiles, data, names=None):
    """Return the file, its number of slides and the findings of the summary."""
    sections = [name for name in SECTIONS if name in data.get("sections", SECTIONS)]
    own = Data(db, folder, profiles, data, names)
    if not own.tested:
        raise ValueError("The chosen wafers have no CATLST result, so there is no yield to report.")
    own.vmin = own.read_vmin()
    own.correlation = own.split = own.chain = None
    if "chain" in sections:
        try:
            own.read_chain(data)
        except ValueError as exc:
            own.missing.append(f"Data chain left out: {exc}")
    if "correlation" in sections:
        try:
            own.correlation = own.read_correlation()
            if not any(total["tested"] for total in own.correlation[0].values()):
                raise ValueError("The chosen wafers have no Function data.")
        except ValueError as exc:
            own.correlation = None
            own.missing.append(f"Correlation left out: {exc}")
    if "split" in sections:
        try:
            own.split = own.read_split()
        except ValueError as exc:
            own.missing.append(f"Split Analysis left out: {exc}")
    if "vmin" in sections and not own.vmin:
        own.missing.append("Vmin left out: the Test Flow has no Monitor.")
    title = " ".join(str(data.get("title") or "").split())[:90] or "SRAM Wafer Report"
    lots = ", ".join(own.lots[:MOST_LOTS]) + (f" and {len(own.lots) - MOST_LOTS} more" if len(own.lots) > MOST_LOTS else "")
    deck = Deck(title, f"{lots} · {plural(len(own.rows), 'wafer')} · {own.scope}")
    cover(deck, own, title, lots)
    found = findings(own)
    summary(deck, own, found)
    if "yield" in sections:
        yields(deck, own)
        losses(deck, own)
    if "maps" in sections:
        maps(deck, own)
    if "tree" in sections and own.chips:
        tree(deck, own)
        for group in ("hard", "soft"):
            details(deck, own, group)
    if own.chain:
        chain_steps(deck, own)
        chain_wafers(deck, own)
        sweep_check(deck, own)
        address_spread(deck, own)
    if own.correlation:
        correlated(deck, own)
        monitors(deck, own)
    if "vmin" in sections and own.vmin:
        vmins(deck, own)
    if own.split:
        split_tables(deck, own)
        effects(deck, own)
        branches(deck, own)
    if own.chips:
        actions(deck, own)
    if "wafers" in sections:
        wafer_table(deck, own)
    method(deck, own, sections)
    return deck.data(), len(deck.slides), [text for text, _ in found]


# ---- What the numbers say. Every sentence is made from them, so it can only repeat what the pages show.

def ranked(own, key, chips=None):
    return Counter(key(chip) for chip in (own.chips if chips is None else chips)).most_common()


def followed(own):
    return [chip for chip in own.chips if chip["state"] in ("judged", "monitor")]


def joint_yield(own):
    """The two recipes that change the yield loss together in another way than one by one."""
    pairs = own.split["effects"]["interactions"][0]
    return " and ".join(f"{side['layer']} {side['recipe']}" for side in pairs[0]["pair"]) if pairs else ""


def clear(cell):
    return cell["result"] in ("higher", "lower")


def findings(own):
    result, seen = [], followed(own)
    lots = [(own.yield_of(lot), lot) for lot in own.lots if own.yield_of(lot) is not None]
    detail = f"{plural(len(own.chips), 'failing chip')} of {own.tested:,} tested"
    if len(lots) > 1:
        detail += f". Best Lot {max(lots)[1]} {max(lots)[0]:.1f}%, lowest {min(lots)[1]} {min(lots)[0]:.1f}%"
    result.append((f"Yield is {own.yield_of():.1f}%", detail + "."))
    if not own.chips:
        return result
    cats = ranked(own, lambda chip: chip["cat"])
    names = " and ".join(own.cat(cat) for cat, _ in cats[:2])
    result.append((f"{names} {'cost' if len(cats) > 1 else 'costs'} the most: {own.loss(sum(count for _, count in cats[:2])):.1f} points",
                   "; ".join(f"{own.cat(cat)} {own.loss(count):.1f}" for cat, count in cats[:4]) + f" points of {own.loss(len(own.chips)):.1f} in total."))
    causes = ranked(own, lambda chip: chip["rule"], seen)
    if causes:
        rule, count = causes[0]
        result.append((f"Largest suspected cause: {own.short_cause(rule)}",
                       f"{short(own.cause(rule), 90)}. {plural(count, 'chip')}, {own.loss(count):.1f} points. Status: {own.rules[rule]['status'] if rule in own.rules else '—'}. {len(seen):,} of {len(own.chips):,} failing chips have a test to follow."))
    if own.correlation:
        name = next(iter(own.correlation[0]))
        bits = own.correlation[0][name]["bits"]
        if sum(bits):
            order = sorted(range(3), key=lambda kind: -bits[kind])
            result.append((f"The pBL Monitors repeat {share(sum(bits[:3]), sum(bits), 0)} of the {name} fail addresses",
                           ", ".join(f"{KINDS[kind][0]} {share(bits[kind], sum(bits), 0)}" for kind in (*order, 3)) + "."))
    if own.split and own.split.get("effects"):
        rows = own.split["effects"]["rows"]
        lead = max(((abs(row["cells"][0]["effect"]), row) for row in rows if clear(row["cells"][0])), key=lambda pair: pair[0], default=None)
        if lead:
            row = lead[1]
            result.append((f"{row['layer']} {row['recipe']} {'raises' if row['cells'][0]['effect'] > 0 else 'lowers'} the yield loss by {abs(row['cells'][0]['effect']):.1f} points",
                           f"Against {row['reference']}, with the Lot and all other key layers held constant."))
        else:
            count = sum(clear(cell) for row in rows for cell in row["cells"][1:])
            both = joint_yield(own)
            result.append(("No single recipe changes the yield loss clearly", (f"{both} act together, so judge them as a pair. " if both else "") + f"{plural(count, 'clear effect')} on the other readings. An unclear effect may need more wafers.") if rows else
                          ("The recipes cannot be compared", "Too few wafers, or no key layer with two recipes inside one Lot."))
    return result


# ---- The slides.

def cover(deck, own, title, lots):
    slide = deck.slide(title)
    slide.text([lots, f"{plural(len(own.lots), 'Lot')} · {plural(len(own.rows), 'wafer')} · {own.scope}"], .5, 1.3, 12.3, .9, size=18, color=MUTED, anchor="t", gap=4)
    boxes = [(f"{own.yield_of():.1f}%", "Yield (BL=1)", INK), *((f"{own.loss(sum(chip['group'] == key for chip in own.chips)):.1f} points", f"{name} loss", tone) for key, (name, tone) in GROUPS.items())]
    for at, (value, name, tone) in enumerate(boxes):
        slide.text([[(value, {"size": 32, "bold": True, "color": tone})], [(name, {"size": 15, "color": MUTED})]], .5 + at * 3.1, 2.75, 2.95, 1.35, fill=BAND, round_by=.08, inset=.2)
    slide.text(f"Made with EDM Studio on {date.today().isoformat()}", .5, 6.4, 8, .35, size=13, color=MUTED)


def summary(deck, own, found):
    slide = deck.slide("Summary: " + (found[1][0] if len(found) > 1 else found[0][0]), "Every statement repeats a result of the pages of EDM Studio. Suspected causes need failure analysis.")
    tall = min(1.0, 5.2 / len(found))
    for at, (head, detail) in enumerate(found):
        top = 1.65 + at * tall
        slide.text(str(at + 1), .5, top + .08, .45, .45, size=15, bold=True, color="FFFFFF", fill=HEAD, align="ctr", round_by=.25)
        slide.text([[(head, {"size": 17, "bold": True})], [(detail, {"size": 14, "color": MUTED})]], 1.15, top, 11.6, tall - .1, anchor="t", gap=2)


def yields(deck, own):
    lots = [lot for lot in own.lots if own.yield_of(lot) is not None]
    values = [own.yield_of(lot) for lot in lots]
    low = min(own.wafers.values(), key=lambda wafer: (len(wafer["points"]) - len(wafer["chips"])) / len(wafer["points"]))
    rate = lambda wafer: 100 * (1 - len(wafer["chips"]) / len(wafer["points"]))
    sources = list(own.wafers)
    each = len(sources) <= 60
    slide = deck.slide(f"Yield is {own.yield_of():.1f}%" + (f"; the lowest wafer is {own.label(low['source'])} with {rate(low):.1f}%" if own.chips else " on every wafer"),
                       f"Fail chips per {'wafer' if each else 'Lot'} in % of its tested chips")
    if each:
        names, groups = [own.label(source) if len(lots) > 1 else f"#{int(own.row_of[source]['wafer']):02}" for source in sources], [[own.wafers[source]] for source in sources]
    else:  # One bar per Lot, or no name could be read.
        names, groups = lots, [[wafer for source, wafer in own.wafers.items() if own.lot_of[source] == lot] for lot in lots]
    series = [(name, [100 * sum(chip["group"] == key for wafer in group for chip in wafer["chips"]) / max(1, sum(len(wafer["points"]) for wafer in group)) for group in groups], tone)
              for key, (name, tone) in GROUPS.items()]
    slide.chart(names, series, .5, 1.5, 12.33, 3.35, stacked=True, axis="% of tested chips", about="Fail chips of every wafer by Hard Fail, Soft Fail and DC", size=10 if len(names) > 30 else 11)
    rows = [["Lot", "Wafers", "Tested chips", "Yield", "Hard Fail", "Soft Fail", "DC / Other", "Lowest wafer"]]
    for lot, value in list(zip(lots, values))[:MOST_LOTS]:
        group = [wafer for source, wafer in own.wafers.items() if own.lot_of[source] == lot]
        tested, worst = sum(len(wafer["points"]) for wafer in group), min(group, key=rate)
        rows.append([{"v": lot, "bold": True}, len(group), f"{tested:,}", f"{value:.1f}%", *(share(sum(chip["group"] == key for wafer in group for chip in wafer["chips"]), tested) for key in GROUPS),
                     f"#{int(own.row_of[worst['source']]['wafer']):02} · {rate(worst):.1f}%"])
    slide.table(rows, .5, 4.95, [1.9, 1.1, 1.6, 1.3, 1.4, 1.4, 1.5, 2.13], size=12, row=.285)
    if len(lots) > MOST_LOTS:
        slide.text(f"The first {MOST_LOTS} of {len(lots)} Lots.", 9.2, 1.08, 3.6, .3, size=12, color=MUTED, align="r")


def losses(deck, own):
    if not own.chips:
        return
    cats, sum_, half = ranked(own, lambda chip: chip["cat"])[:12], 0, 0
    for _, count in cats:
        half += 1
        sum_ += count
        if sum_ >= .8 * len(own.chips):
            break
    slide = deck.slide(f"{half} of {plural(len({chip['cat'] for chip in own.chips}), 'fail Cat')} {'makes' if half == 1 else 'make'} up {share(sum_, len(own.chips), 0)} of the yield loss", f"Yield loss of {own.loss(len(own.chips)):.1f} points by fail Cat. Each failing chip counts once. Red: Hard Fail, orange: Soft Fail, purple: DC / Other.")
    slide.chart([own.cat(cat) for cat, _ in cats], [("Loss (points)", [round(own.loss(count), 3) for _, count in cats], [GROUPS[fail_logic.group_of(cat)][1] for cat, _ in cats])],
                .5, 1.5, 5.6, 5.3, across=True, labels=True, number="0.0", axis="Loss (points)", about="Yield loss by fail Cat")
    rows, running = [["Fail Cat", "Chips", "Loss (points)", "Running total", "Wafers", "Worst Lot (%)", "Yield if recovered"]], 0
    for cat, count in cats:
        running += count
        chips = [chip for chip in own.chips if chip["cat"] == cat]
        dies = {lot: sum(len(wafer["points"]) for source, wafer in own.wafers.items() if own.lot_of[source] == lot) for lot in own.lots}
        worst = max(((100 * number / dies[lot], lot) for lot, number in Counter(own.lot_of[chip["source"]] for chip in chips).items()))
        rows.append([{"v": own.cat(cat), "bold": True}, count, f"{own.loss(count):.2f}", share(running, len(own.chips), 0), f"{len({chip['source'] for chip in chips})} / {len(own.wafers)}",
                     f"{worst[1]} · {worst[0]:.1f}", f"≤ {own.yield_of() + own.loss(count):.1f}%"])
    bottom = slide.table(rows, 6.3, 1.65, [1.42, .52, .72, .72, .75, 1.2, 1.2], size=10.5, row=[.48] + [.34] * len(cats))
    slide.text("Yield if recovered: an upper limit. Testing stops at the first fail, so a recovered chip may still fail a later test.", 6.3, bottom + .1, 6.53, .5, size=12, color=MUTED, anchor="t")


def color_of(text):
    return tuple(bytes.fromhex(text))


def picture(points, tone, size=12, gap=2):
    """A map of square dies. tone: {(x, y): color}."""
    xs, ys = [x for x, _ in points], [y for _, y in points]
    if not points or max(xs) - min(xs) > 199 or max(ys) - min(ys) > 199:
        return None, 0, 0
    rows = []
    for y in range(min(ys), max(ys) + 1):
        line = []
        for x in range(min(xs), max(xs) + 1):
            color = color_of(tone.get((x, y), NO_DIE)) if (x, y) in points else None
            line += [color] * size + [None] * gap
        rows += [line] * size + [[None] * len(line)] * gap
    return png(rows), len(rows[0]), len(rows)


def fit(slide, image, x, y, w, h, about):
    data, wide, tall = image
    if not data:
        slide.text("No map to show.", x, y, w, .3, size=12, color=MUTED)
        return y + .3
    scale = min(w / wide, h / tall)
    slide.image(data, x + (w - wide * scale) / 2, y, wide * scale, tall * scale, about)
    return y + tall * scale


def maps(deck, own):
    sources, pages = list(own.wafers), -(-len(own.wafers) // MAPS)
    counts = Counter((chip["x"], chip["y"]) for chip in own.chips)
    tested = Counter(tuple(point) for wafer in own.wafers.values() for point in wafer["points"])
    if counts and len(sources) >= 5:  # Fewer wafers are read one by one.
        # Ten chances to be the largest are not a pattern, so the title says what the middle place has.
        (x, y), most = max(counts.items(), key=lambda pair: (pair[1] / tested[pair[0]], pair[0]))
        usual = sorted(100 * counts[point] / tested[point] for point in tested)[len(tested) // 2]
        slide = deck.slide(f"A position fails on up to {share(most, tested[x, y], 0)} of the wafers, half of them on {usual:.0f}% or less",
                           f"Fails per position over {plural(len(sources), 'wafer')}. Highest: X {x} · Y {y}. Among many positions one is always the highest.")
        for at, (key, name, tone) in enumerate(((None, "All fails", "4C6FE0"), ("hard", "Hard Fail", GROUPS["hard"][1]), ("soft", "Soft Fail", GROUPS["soft"][1]))):
            own_counts = Counter((chip["x"], chip["y"]) for chip in own.chips if key in (None, chip["group"]))
            high = max((own_counts[point] / tested[point] for point in own_counts), default=1)
            blend = lambda part: "".join(f"{round(238 - (238 - value) * part):02x}" for value in color_of(tone))
            left = .5 + at * 4.2
            slide.text(f"{name} · {plural(sum(own_counts.values()), 'chip')}", left, 1.65, 3.9, .35, size=15, bold=True)
            below = fit(slide, picture(set(tested), {point: blend(.12 + .88 * own_counts[point] / tested[point] / high) for point in own_counts}, 24, 3), left, 2.1, 3.9, 4.2, f"{name} per position")
            slide.text(f"Darkest: {100 * high if own_counts else 0:.0f}% of the wafers", left, below + .1, 3.9, .3, size=12, color=MUTED)
    for page in range(pages):
        part = sources[page * MAPS:(page + 1) * MAPS]
        across = 7 if len(sources) > 8 else 4
        slide = deck.slide("Fail Cat of every chip" + (f" ({page + 1} of {pages})" if pages > 1 else ""), "BL=1, colors as in Yield Table")
        shown = sorted({chip["cat"] for source in part for chip in own.wafers[source]["chips"]})
        left = .5
        for name, color in (("Pass", "D7F2E8"), *((f"C{cat} {own.names.get(cat, '')}", COLORS.get(cat, OTHER_CAT)) for cat in shown[:9])):
            slide.text("", left, 1.5, .18, .18, fill=color, line="C3CAD6")
            slide.text(name, left + .24, 1.44, 1.15, .3, size=11)
            left += .38 + .075 * len(name)
        lines = -(-len(part) // across)
        step, tall = 12.4 / across, 5.0 / max(lines, 3 if across > 4 else 2)
        for at, source in enumerate(part):
            wafer = own.wafers[source]
            x, y = .5 + at % across * step, 1.9 + at // across * tall
            slide.text([[(own.label(source), {"bold": True}), (f"  {100 * (1 - len(wafer['chips']) / len(wafer['points'])):.1f}%", {"color": MUTED})]], x, y, step - .07, .22, size=11)
            points = {tuple(point) for point in wafer["points"]}
            fit(slide, picture(points, {**dict.fromkeys(points, "d7f2e8"), **{(chip["x"], chip["y"]): COLORS.get(chip["cat"], OTHER_CAT) for chip in wafer["chips"]}}), x, y + .24, step - .17, tall - .34, own.label(source))


def path_of(own, chip):
    seen = chip["state"] in ("judged", "monitor")
    path = [("cat", chip["cat"])]
    if seen:
        path += [("volt", (chip["state"], chip["voltage"])), ("match", chip["match"]), ("type", chip["main"])]
    else:
        path.append(("volt", (chip["state"], chip["tno"] if chip["state"] == "dc" else None)))
    return tuple(path + [("cause", chip["rule"])])


def node_text(own, level, key):
    if level == "cat":
        return own.cat(key)
    if level == "volt":
        state, value = key
        return volts(value) + (" (Monitors)" if state == "monitor" else "") if state in ("judged", "monitor") else f"TNO {value}" if value else STATES[state]
    if level == "match":
        return MATCHES[key]
    if level == "type":
        return "No address" if key is None else fbm.TYPES[key]
    return own.cause(key)


def tree(deck, own):
    paths = ranked(own, lambda chip: path_of(own, chip))
    # Hard Fails are few but a different problem, so their three largest paths stay visible.
    is_hard = lambda pair: fail_logic.group_of(pair[0][0][1]) == "hard"
    hard = [pair for pair in paths if is_hard(pair)][:3]
    kept = hard + [pair for pair in paths if not is_hard(pair)][:LEAVES - len(hard)]
    covered = sum(count for _, count in kept)
    rule, count = ranked(own, lambda chip: chip["rule"], followed(own) or own.chips)[0]
    slide = deck.slide(f"Fail Tree: {own.short_cause(rule)} leads with {plural(count, 'chip')}",
                       f"From the fail Cat to a suspected cause. {plural(len(kept), 'path')} hold {share(covered, len(own.chips), 0)} of {plural(len(own.chips), 'failing chip')}. Red: the largest of Hard Fail, orange: Soft Fail.")
    columns = {"cat": (.5, 1.75, "Fail Cat"), "volt": (2.6, 1.7, "Fail voltage"), "match": (4.65, 1.6, "Monitors at this voltage"), "type": (6.6, 1.5, "Failure type"), "cause": (8.45, 4.38, "Suspected cause")}
    for x, w, name in columns.values():
        slide.text(name, x, 1.45, w + .2, .3, size=12.5, bold=True, color=MUTED)
    totals = Counter()
    for path, number in paths:
        for depth in range(1, len(path) + 1):
            totals[path[:depth]] += number
    # Paths with the same start stand together, the largest first.
    kept.sort(key=lambda pair: tuple((-totals[pair[0][:depth]], str(pair[0][:depth])) for depth in range(1, len(pair[0]) + 1)))
    step, places = 5.15 / max(len(kept), 6), defaultdict(list)
    for at, (path, _) in enumerate(kept):
        for depth in range(1, len(path) + 1):
            places[path[:depth]].append(1.85 + (at + .5) * step)
    middle, tall = {key: (min(own_) + max(own_)) / 2 for key, own_ in places.items()}, min(.42, step - .06)
    for key, y in middle.items():
        level, value = key[-1]
        tone = GROUPS[fail_logic.group_of(key[0][1])][1]
        if len(key) > 1:
            px, pw, _ = columns[key[-2][0]]
            x, bend = columns[level][0], columns[level][0] - .14
            width = 1 + 5 * totals[key] / len(own.chips)
            slide.line(px + pw, middle[key[:-1]], bend, middle[key[:-1]], tone, width)
            if abs(middle[key[:-1]] - y) > .001:
                slide.line(bend, middle[key[:-1]], bend, y, tone, width)
            slide.line(bend, y, x, y, tone, width)
    for key, y in middle.items():
        level, value = key[-1]
        x, w, _ = columns[level]
        tone = GROUPS[fail_logic.group_of(key[0][1])][1]
        slide.text([[(short(node_text(own, level, value), 92 if level == "cause" else 24), {"bold": level == "cat", "size": 10.5 if level == "cause" else 11}), (f"  {totals[key]}", {"bold": True, "color": tone, "size": 11})]],
                   x, y - tall / 2, w, tall, fill="FFFFFF", line=tone, round_by=.12, inset=.07)


def details(deck, own, group):
    chips = [chip for chip in own.chips if chip["group"] == group]
    seen = [chip for chip in chips if chip["state"] in ("judged", "monitor")]
    if not seen:
        return
    name, tone = GROUPS[group]
    types = [(kind, count) for kind, count in ranked(own, lambda chip: chip["main"], seen) if kind is not None]
    sides = ranked(own, lambda chip: chip["match"], seen)
    lead = ("no fail address was recorded" if not types else "no failure type leads" if len(types) > 1 and types[0][1] == types[1][1] else
            f"{fbm.TYPES[types[0][0]]} is the most common failure type ({share(types[0][1], len(seen), 0)})")
    slide = deck.slide(f"{name}: {lead}" if group == "hard" or sides[0][0] not in ("write", "read", "both") else f"{name}: {MATCHES[sides[0][0]]} leads with {share(sides[0][1], len(seen), 0)}; {lead}",
                       f"{plural(len(seen), 'chip')} with a failing test out of {len(chips):,} {name} chips")
    if types:
        slide.text("Address failure type (chips)", .5, 1.55, 4, .3, size=14, bold=True)
        slide.chart([fbm.TYPES[kind] for kind, _ in types[:9]], [("Chips", [count for _, count in types[:9]], tone)], .5, 1.85, 4.0, 2.55, across=True, labels=True, number="0", about="Chips by failure type")
    slide.text("Monitors that repeat the fail (chips)", .5, 4.45, 4, .3, size=14, bold=True)
    slide.chart([MATCHES[key] for key, _ in sides], [("Chips", [count for _, count in sides], "4C6FE0")], .5, 4.75, 4.0, 2.2, across=True, labels=True, number="0", about="Chips by Monitor side")
    slide.text("Suspected causes", 4.8, 1.55, 6, .3, size=14, bold=True)
    rows = [["Cause", "Chips", "Loss (points)", "Kind", "Status"]]
    for rule, count in ranked(own, lambda chip: chip["rule"], seen)[:7]:
        known = own.rules.get(rule, {})
        rows.append([{"v": short(own.cause(rule), 115), "align": "l"}, count, f"{own.loss(count):.2f}", known.get("nature", "—"), known.get("status", "—")])
    bottom = slide.table(rows, 4.8, 1.9, [4.35, .7, .95, 1.1, .93], size=11, row=[.32] + [.46] * (len(rows) - 1))
    top = [chip for chip in seen if chip["onset"]]
    high = sum(chip["onset"] == "top" for chip in top)
    if high:
        slide.text(f"{high:,} of {plural(len(top), 'chip')} also fail with the same addresses at the top voltage of the Monitors ({share(high, len(top), 0)}). More voltage does not help these.", 4.8, bottom + .12, 8.03, .5, size=13, anchor="t")
    lost = len(chips) - len(seen)
    if lost:
        slide.text(f"{plural(lost, 'further chip')} without a failing test in the raw data.", 4.8, bottom + .62, 8.03, .4, size=12, color=MUTED, anchor="t")


def correlated(deck, own):
    totals, wafers, _ = own.correlation
    name, whole = next(iter(totals.items()))
    bits = whole["bits"]
    order = sorted(range(3), key=lambda kind: -bits[kind])
    slide = deck.slide(f"The pBL Monitors repeat {share(sum(bits[:3]), sum(bits), 0)} of the {name} fail addresses, most on the {('read', 'write', 'write and read')[order[0]]} side" if sum(bits) else f"No {name} fail address was found",
                       "Function fail addresses that R-Low pBL, W-Low pBL, both or neither also list, on the same wafers")
    names = list(totals)
    slide.text("Share of the fail addresses (%)", .5, 1.55, 6, .3, size=14, bold=True)
    slide.chart(names, [(kind, [100 * total["bits"][at] / max(1, sum(total["bits"])) for total in totals.values()], tone) for at, (kind, tone) in enumerate(KINDS)], .5, 1.85, 6.0, 3.0,
                labels=True, number="0", about="Fail addresses by Monitor side", gap=60, most=100)
    slide.text("Share of the chips without DC fail (%)", 6.8, 1.55, 6, .3, size=14, bold=True)
    slide.chart(names, [(kind, [100 * total["chips"][at] / max(1, total["tested"]) for total in totals.values()], tone) for at, (kind, tone) in enumerate(KINDS)], 6.8, 1.85, 6.0, 3.0,
                labels=True, number="0.0", about="Chips by Monitor side", gap=60)
    rows = [["Lot", "Wafers", "Chips", *(kind for kind, _ in KINDS), "Fail addresses"]]
    for lot in own.lots:
        mine = [found[name] for source, found in wafers.items() if own.lot_of[source] == lot and found[name]["tested"]]
        if mine and len(rows) <= MOST_LOTS:
            tested = sum(item["tested"] for item in mine)
            rows.append([{"v": lot, "bold": True}, len(mine), f"{tested:,}", *(f"{sum(item['chips'][kind] for item in mine):,} ({share(sum(item['chips'][kind] for item in mine), tested)})" for kind in range(4)), f"{sum(sum(item['bits']) for item in mine):,}"])
    slide.table(rows, .5, 5.0, [1.6, .9, 1.1, 1.8, 1.8, 1.9, 1.8, 1.43], size=11, row=.27)
    if len(rows) <= 5:
        slide.text(f"Table: chips with such an address in {name}. A chip counts in every part it has.", .5, 6.72, 12, .28, size=12, color=MUTED)


def monitors(deck, own):
    found = {name: result for name, result in own.correlation[2].items() if result[0]}
    if not found:
        return
    also = lambda name, count: (lambda more: f" and {plural(more, 'other')}" if more else "")(sum(share(value, found[name][0], 0) == share(count, found[name][0], 0) for value in found[name][1].values()) - 1)
    best = {name: max(result[1].items(), key=lambda pair: pair[1]) for name, result in found.items()}
    slide = deck.slide("; ".join(f"{share(count, found[name][0], 0)} of the {name} fails are listed by {monitor.removesuffix(' Monitor')}{also(name, count)}" for name, (monitor, count) in best.items()),
                       "Share of the Function fail addresses that each Monitor lists at any of its voltages. An address can be listed by several.")
    order = sorted({monitor for result in found.values() for monitor, count in result[1].items()}, key=lambda monitor: -max(result[1][monitor] / result[0] for result in found.values()))[:12]
    slide.chart([monitor.removesuffix(" Monitor") for monitor in order], [(name, [100 * result[1][monitor] / result[0] for monitor in order], tone) for (name, result), tone in zip(found.items(), ("4C6FE0", "D98A00"))],
                .5, 1.5, 7.6, 5.4, across=True, labels=True, number="0", axis="% of the fail addresses", about="Function fail addresses listed by every Monitor", most=100)
    lines = [[(name, {"bold": True}), (f": {result[0]:,} fail addresses. {share(result[2], result[0], 0)} are listed by no Monitor.", {})] for name, result in found.items()]
    slide.text([*lines, "A Monitor that lists more addresses also lists more of these by itself, so compare it with its own number of fail bits before replacing a Function test."], 8.4, 1.7, 4.43, 3.2, size=15, anchor="t", gap=10)


def vmins(deck, own):
    names = [name.removesuffix(" Monitor") for name in own.vmin]
    lots = own.lots if len(own.lots) <= MOST_LOTS else ["All"]
    group = lambda lot, values: [values[source] for source in values if lot in ("All", own.lot_of[source])]
    text = lambda place, voltages: "—" if place is None else f"≤{step_text(voltages[0])}" if not place else f">{step_text(voltages[-1])}" if place > len(voltages) else step_text(voltages[place - 1])
    middle = {}
    for name, (voltages, places, _) in own.vmin.items():
        middle[name] = text(reached(sorted(place for own_ in places.values() for place in own_), .9), voltages)
    slide = deck.slide("90% of the chips have at most this Vmin: " + ", ".join(f"{label} {middle[name]} V" for name, label in zip(own.vmin, names)), f"{own.bits} bit Vmin, each Monitor on its own. Share of the judged chips at each voltage step.")
    width = 12.33 / len(own.vmin) - .15
    for at, (name, (voltages, places, _)) in enumerate(own.vmin.items()):
        left = .5 + at * (width + .3)
        slide.text(f"{names[at]} (% of chips)", left, 1.5, width, .3, size=14, bold=True)
        series = []
        for number, lot in enumerate(lots):
            chips = [place for own_ in group(lot, places) for place in own_]
            if chips:
                counts = Counter(chips)
                series.append((lot, [100 * counts[place] / len(chips) for place in range(len(voltages) + 2)], LOT_TONES[number % len(LOT_TONES)]))
        if series:
            slide.chart([text(place, voltages) for place in range(len(voltages) + 2)], series, left, 1.8, width, 3.1, axis="", about=f"Vmin of {names[at]}", size=9 if len(voltages) > 14 else 10)
    rows = [["Lot", *(part for name in names for part in (f"{name}: 50% of chips (V)", "90% of chips (V)", "Not judged"))]]
    for lot in lots:
        line = [{"v": lot, "bold": True}]
        for voltages, places, unknown in own.vmin.values():
            chips = sorted(place for own_ in group(lot, places) for place in own_)
            line += [text(reached(chips, .5), voltages), text(reached(chips, .9), voltages), f"{sum(group(lot, unknown)):,}"]
        rows.append(line)
    slide.table(rows, .5, 5.05, [1.5, *([10.83 / 3 / len(names)] * 3 * len(names))], size=11, row=.27)


# ---- Data Chain. The counting is that of web/chain.js.

LINKS = (("judge", "Judge test", "No judge test"), ("monitor", "Monitor repeats it", "No Monitor repeats it"), ("address", "Addresses complete", "Addresses missing"), ("cause", "Suspected cause", "No rule fits"))
SHADE = "9B2F3F"


def tint(part, color=SHADE):
    return "".join(f"{round(255 - (255 - value) * part):02X}" for value in color_of(color))


def brief(name):
    return name.removesuffix(" Monitor")


def listing(counts, most=3):
    """Lines "value ×count", largest first. What does not fit is summed up in the last line."""
    rows = counts.most_common()
    lines = [f"{name} ×{count}" for name, count in (rows if len(rows) <= most else rows[:most - 1])]
    if len(rows) > most:
        lines.append(f"{len(rows) - most + 1} others ×{sum(count for _, count in rows[most - 1:])}")
    return lines or ["—"]


def vmin_text(vmin):
    status, voltage = vmin
    return {"vmin": volts(voltage), "below": f"≤{volts(voltage)}", "no-fail": "No fail", "uncertain": "?"}.get(status, "—")


def bits_of(chips):
    return [chip for chip in chips if chip["gap"] != "dc"]


def chain_steps(deck, own):
    chips = bits_of(own.chips)
    done = sum(chip["gap"] is None for chip in chips)
    slide = deck.slide(f"{done:,} of {plural(len(chips), 'chip')} with fail bits have a complete data chain", "The fail addresses of the judge test, followed through every voltage of the Function tests and the Monitors")
    left, steps = len(chips), [("Chips with fail bits", len(chips), f"{plural(len(own.chips) - len(chips), 'chip')} without fail bits")]
    for gap, name, _ in LINKS:
        lost = sum(chip["gap"] == gap for chip in chips)
        left -= lost
        steps.append((name, left, f"−{lost:,} stop here" if lost else "None stops here"))
    for at, (name, count, note) in enumerate(steps):
        x = .5 + at * 2.5
        slide.text([[(name, {"size": 13, "color": MUTED})], [(f"{count:,}", {"size": 28, "bold": True})], [(note, {"size": 12.5, "color": MUTED})]], x, 1.65, 2.2, 1.3, fill=BAND, round_by=.08, inset=.14)
        if at:
            slide.text("›", x - .3, 2.0, .3, .5, size=22, color=MUTED, align="ctr")
    groups = Counter((chip["cat"], chip["voltage"]) for chip in chips)
    order = sorted(groups, key=lambda key: (-groups[key], key[0], -(key[1] or 0)))
    rows = [["Fail Cat", "Fail voltage", "Chips", *(stop for _, _, stop in LINKS), "Complete"]]
    for cat, voltage in order[:11]:
        part = [chip["gap"] for chip in chips if (chip["cat"], chip["voltage"]) == (cat, voltage)]
        rows.append([{"v": own.cat(cat), "bold": True}, volts(voltage), len(part), *(part.count(gap) or "" for gap, _, _ in LINKS), share(part.count(None), len(part), 0)])
    bottom = slide.table(rows, .5, 3.2, [2.1, 1.4, 1.1, 1.6, 1.9, 1.75, 1.3, 1.18], size=11, row=.285)
    note = "A chip stops at the first link that is missing. Nothing is filled in."
    if len(order) > 11:
        note += f" The {len(order) - 11} smallest groups are not shown."
    slide.text(note, .5, bottom + .08, 12.33, .3, size=12, color=MUTED)


def chain_wafers(deck, own):
    sources, by_wafer = list(own.wafers), defaultdict(list)
    for chip in own.chips:
        by_wafer[chip["source"]].append(chip)
    pages = -(-len(sources) // CHAINS)
    for page in range(pages):
        slide = deck.slide("Data chain of every wafer" + (f" ({page + 1} of {pages})" if pages > 1 else ""), "×: number of chips. Function and Monitors: they list at least half of the same fail addresses at the judge voltage. Vmin —: fails at the highest voltage.")
        rows = [["Wafer", "Fail chips", "Complete", "Judge test", "Function", "Monitors", "0 bit Vmin", "Failure type", "Fail address", "Suspected cause"]]
        for source in sources[page * CHAINS:(page + 1) * CHAINS]:
            every = by_wafer[source]
            chips = bits_of(every)
            patterns, repeated, lowest = Counter(), Counter(), Counter()
            for chip in chips:
                function, monitored, lead = chip["chain"]["function"], chip["chain"]["monitors"], chip["chain"]["lead"]
                patterns[" + ".join(name for name, line in function.items() if line["state"] == "same") or
                         ("None" if any(line["state"] != "nodata" for line in function.values()) else "No data")] += 1
                repeated.update(brief(name) for name, line in monitored.items() if line["state"] == "same")
                if lead:
                    lowest[vmin_text(monitored[lead]["vmin"])] += 1
            places = [(chip["x"], chip["y"], failure[1]) for chip in chips for failure in chip["chain"]["failures"]]
            small = lambda lines, **more: {"v": lines, "size": 9.5, "align": "l", **more}
            rows.append([{"v": own.label(source), "bold": True}, len(every), share(sum(chip["gap"] is None for chip in chips), len(chips), 0),
                         small(listing(Counter(f"C{chip['cat']}" + (f" {volts(chip['voltage'])}" if chip["voltage"] is not None else "") for chip in every))),
                         small(listing(patterns)), small(listing(repeated)), small(listing(lowest)),
                         small(listing(Counter(fbm.TYPES[chip["main"]] for chip in chips if chip["main"] is not None))),
                         small([plural(len(places), "failure"), f"in {plural(len(set(places)), 'BLK')}"] if places else ["—"]),
                         small(listing(Counter(short(own.short_cause(chip["rule"]), 50) for chip in every)))])
        slide.table(rows, .5, 1.55, [.95, .5, .75, 1.25, 1.3, 1.25, .95, 1.25, .95, 3.18], size=10.5, row=[.42] + [.54] * (len(rows) - 1))


def line_of(chip, name):
    return chip["chain"]["function"].get(name) or chip["chain"]["monitors"].get(name)


def sweep_rows(own):
    """{sweep: numbers}: the judged chips with a step at their judge voltage, and what the sweep says about their addresses and their Cat."""
    judged, result = [chip for chip in own.chips if chip["state"] == "judged"], {}
    for name in (*own.chain["functions"], *own.chain["monitors"]):
        near = fail_tree.NEAR if fail_tree.RETENTION.search(name) else 0
        states = Counter(line["state"] for chip in judged for line in [line_of(chip, name)]
                         if line and any(step[1] is not None and abs(step[0] - chip["voltage"]) <= near + fail_tree.SAME for step in line["steps"]))
        row = {"chips": sum(states.values()), "states": states, "monitor": name in own.chain["monitors"], "pairs": Counter()}
        for wafer in own.chain["wafers"]:
            for cat, found, count in wafer["foresee"].get(name, ()):
                row["pairs"][cat, found] += count
        count = lambda test: sum(number for pair, number in row["pairs"].items() if test(*pair))
        row["fails"], row["hit"], row["caught"] = count(lambda cat, found: cat and found >= 0), count(lambda cat, found: cat and cat == found), count(lambda cat, found: cat and found > 0)
        row["passes"], row["over"] = count(lambda cat, found: not cat and found >= 0), count(lambda cat, found: not cat and found > 0)
        result[name] = row
    return result


def grid(slide, heads, rows, agree, x, y, widths, tall):
    """rows: [name, counts]. The darker, the larger the part of the row. Bold: judge test and sweep agree."""
    table = [heads]
    for number, (name, counts) in enumerate(rows):
        total = sum(counts)
        table.append([{"v": name, "bold": True}, *({"v": f"{count:,}" if count else "", "fill": tint(.06 + .4 * count / total) if count else "EEF1F6" if agree(number, at) else "FFFFFF", "bold": agree(number, at)}
                                                   for at, count in enumerate(counts)), f"{total:,}"])
    return slide.table(table, x, y, widths, size=10.5, row=[.42] + [tall] * len(rows), band=False)


def sweep_check(deck, own):
    judged = [chip for chip in own.chips if chip["state"] == "judged"]
    if not judged:
        own.missing.append("Sweep check left out: the chosen wafers have no judged fail with Function data.")
        return
    found = sweep_rows(own)
    used = {name: row for name, row in found.items() if row["monitor"] and row["chips"]}
    rows = [["Sweep", "Kind", "Chips with a step at their judge voltage", "Same address at the judge voltage", "Only at lower voltage", "Not repeated", "Can't tell", "Foresees the Cat", "Fails when the judge fails", "Fails when the judge passes"]]
    for name, row in found.items():
        cat = [share(row["hit"], row["fails"]), share(row["caught"], row["fails"]), share(row["over"], row["passes"])] if row["monitor"] else ["—"] * 3
        rows.append([{"v": name, "bold": True, "align": "l"}, "Monitor" if row["monitor"] else "Function", f"{row['chips']:,}", *(share(row["states"][state], row["chips"]) for state in ("same", "lower", "never", "unknown")), *cat])
    # The most fails repeated, not the best share: a Monitor with few steps can only be right about few chips.
    best = max(used, key=lambda name: used[name]["states"]["same"], default=None)
    title = f"{best} repeats {share(used[best]['states']['same'], used[best]['chips'])} of the judged fails at the judge voltage" if best else "No Monitor has a step at the judge voltage of these fails"
    slide = deck.slide(title, f"{plural(len(judged), 'chip')} with a judge test. Every sweep is compared on its own.")
    bottom = slide.table(rows, .5, 1.6, [1.85, .9, 1.6, 1.4, 1.1, 1.05, .9, 1.13, 1.2, 1.2], size=11.5, row=[.68] + [min(.36, 4 / len(found))] * len(found))
    slide.text(["Same address: the sweep lists at least half of the fail addresses of the judge test. Can't tell: addresses are missing, so a pass is not proven.",
                "Foresees the Cat: no addresses are used. The first judge test of the Flow at whose voltage the Monitor fails gives the Cat."], .5, bottom + .12, 12.33, .7, size=12, color=MUTED, anchor="t", gap=3)
    if not best:
        return
    steps, columns = own.chain["monitors"][best], [*own.chain["monitors"][best], "never", "unknown"]
    chips = [(chip, line_of(chip, best)) for chip in judged if line_of(chip, best) and line_of(chip, best)["state"] != "nodata"]
    kinds = sorted({(chip["voltage"], chip["cat"]) for chip, _ in chips}, key=lambda pair: (-pair[0], -pair[1]))
    at_rows = [(f"C{cat} · {volts(voltage)}", [sum(line["state"] == at if isinstance(at, str) else line["at"] == at for chip, line in chips if (chip["voltage"], chip["cat"]) == (voltage, cat)) for at in columns])
               for voltage, cat in kinds]
    pairs = used[best]["pairs"]
    cats = [cat for cat in dict.fromkeys(cat for cat, *_ in own.chain["judges"]) if any(cat in pair for pair in pairs)]
    named = lambda cat: f"C{cat}" if cat > 0 else "Can't tell" if cat else "Pass"
    ends = [*cats, 0, -1]
    cat_rows = [(named(cat), [pairs[cat, own_] for own_ in ends]) for cat in [*cats, 0] if any(pair[0] == cat for pair in pairs)]
    slide = deck.slide(f"{best} foresees the Cat of {used[best]['hit']:,} of {plural(used[best]['fails'], 'failing chip')}" if used[best]["fails"] else f"Judge tests against {best}",
                       "Number of chips. Darker: a larger part of the row. Bold: the judge test and the Monitor agree.")
    slide.text(f"Highest voltage at which {best} lists the same addresses", .5, 1.55, 7.4, .32, size=14, bold=True)
    tall = min(.36, 4.5 / max(len(at_rows), len(cat_rows), 1))
    wide = 5.75 / len(columns)
    grid(slide, ["Judge test", *({"v": step_text(at), "size": 9.5} if not isinstance(at, str) else {"v": {"never": "Not", "unknown": "?"}[at], "size": 9.5} for at in columns), "Chips"], at_rows,
         lambda row, column: columns[column] == kinds[row][0], .5, 1.95, [1.2, *([wide] * len(columns)), .6], tall)
    if cat_rows:
        slide.text(f"Cat that {best} foresees", 8.4, 1.55, 4.4, .32, size=14, bold=True)
        order = [cat for cat in [*cats, 0] if any(pair[0] == cat for pair in pairs)]
        grid(slide, ["Cat", *({"v": {"Can't tell": "?"}.get(named(cat), named(cat)), "size": 9.5} for cat in ends), "Chips"], cat_rows, lambda row, column: ends[column] == order[row], 8.4, 1.95,
             [.6, *([2.6 / (len(ends) - 1)] * (len(ends) - 2)), .6, 2.6 / (len(ends) - 1), .63], tall)
    slide.text(f"Voltages in V, {len(steps)} steps. Not: no step lists the same addresses. ?: addresses are missing or a test has no data. Pass: Cat C1 to C4, or a Monitor without a fail at the judge voltages.", .5, 6.62, 12.33, .3, size=12, color=MUTED)


def address_spread(deck, own):
    chips = [chip for chip in own.chips if chip["chain"]["failures"]]
    used = [chip for chip in chips if not chip["cut"]]  # A cut list holds only the first BLKs.
    if not used:
        own.missing.append("Fail address distribution left out: no chip with complete fail addresses.")
        return
    found = fail_chain.spread({"chips": [chip["chain"]["failures"] for chip in used]})
    span = lambda axis, at: str(at) if axis["wide"] == 1 else f"{at * axis['wide']}–{(at + 1) * axis['wide'] - 1}"
    high = [(axis, at, count) for axis in found["axes"] for at, (count, chance) in enumerate(axis["bins"]) if chance < found["clear"]]
    title = (f"{high[0][0]['name']} {span(high[0][0], high[0][1])} fails in {plural(high[0][2], 'chip')}, {high[0][0]['expected']:.1f} expected" + (f"; {plural(len(high) - 1, 'more range')} stand out" if len(high) > 1 else "")
             if high else "No BLK, WL, BL or IO range fails more often than chance")
    left_out = f" {plural(len(chips) - len(used), 'chip')} with missing addresses left out." if len(chips) > len(used) else ""
    slide = deck.slide(title, f"Chips with a failure in each range, at the judge test. {plural(len(used), 'chip')}.{left_out}")
    for number, axis in enumerate(found["axes"]):
        x, y = .5 + number % 2 * 4.2, 1.55 + number // 2 * 2.65
        slide.text([[(axis["name"], {"bold": True}), (f"  {plural(axis['failures'], 'failure')} · even spread {axis['expected']:.1f}", {"size": 12, "color": MUTED})]], x, y, 4.05, .3, size=14)
        slide.chart([str(at * axis["wide"]) for at in range(len(axis["bins"]))], [("Chips", [count for count, _ in axis["bins"]], [SHADE if chance < found["clear"] else tint(.45) for _, chance in axis["bins"]])],
                    x, y + .28, 4.05, 2.3, number="0", about=f"Chips with a failure per {axis['name']} range", size=9.5, gap=20, every=2 if axis["wide"] > 1 else 1)
    x, types = 9.0, Counter(fbm.TYPES[failure[0]] for chip in used for failure in chip["chain"]["failures"])
    chip_types = Counter(kind for chip in used for kind in {fbm.TYPES[failure[0]] for failure in chip["chain"]["failures"]})
    bottom = slide.table([["Failure type", "Failures", "Chips"], *([{"v": name, "bold": True, "align": "l"}, f"{types[name]:,}", f"{chip_types[name]:,}"] for name in fbm.TYPES if types[name])], x, 1.6, [1.8, 1.05, .98], size=11, row=.26)
    lines = [f"{found['repeated']:,} fail address{'' if found['repeated'] == 1 else 'es'} occur{'s' if found['repeated'] == 1 else ''} in several chips. Expected by chance: {'less than 0.01' if found['expected'] < .01 else format(found['expected'], '.2f')} pairs."]
    for blk, wl, bl, io, where in found["repeats"][:3]:
        lines.append(" · ".join(f"{name} {value}" for name, value in (("BLK", blk), ("WL", wl), ("BL", bl), ("IO", io)) if value >= 0) + f": {plural(len(where), 'chip')}")
    lines.append("A bar is named by the first number of its range.")
    lines.append("Dark: more chips than chance gives, below 5% with one correction for all ranges.")
    slide.text(lines, x, bottom + .12, 3.83, 6.8 - bottom, size=12, color=MUTED, anchor="t", gap=3)


def split_tables(deck, own):
    kept, tables = own.split["kept"], own.split["tables"]
    recipes = list(dict.fromkeys(value.casefold() for lot in own.split["lots"] for layer in tables[lot] for value in layer["values"] if value))
    tone = {name: RECIPES[at % len(RECIPES)] for at, name in enumerate(recipes)}
    inside = {(lot_key(row["lot"]), int(row["wafer"])) for row in own.rows}
    slides, parts = [], []
    for lot in own.split["lots"]:
        layers = [layer for layer in tables[lot] if any(layer["values"])]
        parts += [(lot, len(layers), layers[at:at + 11]) for at in range(0, len(layers), 11)] or [(lot, 0, [])]
    for part in parts:  # Two short tables share a slide.
        if slides and len(slides[-1]) == 1 and max(len(slides[-1][0][2]), len(part[2])) <= 4:
            slides[-1].append(part)
        else:
            slides.append([part])
    for group in slides:
        names = [f"{kept['labels'].get(lot, lot)} ({plural(count, 'key layer')})" for lot, count, _ in group]
        slide, top = deck.slide("Split table of " + " and ".join(names), "Grey wafers are not in this report, or are excluded in Split Analysis."), 1.6
        for lot, _, layers in group:
            order = [wafer for wafer in kept["orders"].get(lot, range(1, 26)) if wafer not in kept["removed"].get(lot, ())]
            masked = set(kept["masked"].get(lot, ()))
            used = [(lot, wafer) in inside and wafer not in masked for wafer in order]
            slide.text([[(kept["labels"].get(lot, lot), {"bold": True}), (f"  {sum(used)} of {plural(len(order), 'wafer')} compared", {"color": MUTED, "size": 12})]], .5, top, 8, .3, size=15)
            if not layers or not order:
                slide.text("No recipe is entered yet.", .5, top + .35, 8, .35, size=13, color=MUTED)
                top += 1
                continue
            rows = [["Key layer", *({"v": f"{wafer:02}", "fill": HEAD if on else "B4BAC7", "size": 10} for wafer, on in zip(order, used))]]
            for layer in layers:
                line, at = [{"v": layer["name"], "bold": True, "align": "l"}], 0
                while at < len(order):
                    value, end = layer["values"][order[at] - 1], at + 1
                    while end < len(order) and layer["values"][order[end] - 1].casefold() == value.casefold():
                        end += 1
                    line.append({"v": value or "", "fill": tone.get(value.casefold(), "FFFFFF"), "across": end - at, "size": 9 if end - at < 3 else 11})
                    at = end
                rows.append(line)
            tall = .46 if len(group) > 1 else .5 if len(layers) < 9 else 4.7 / len(layers)
            top = slide.table(rows, .5, top + .35, [1.93, *([10.4 / len(order)] * len(order))], size=11, row=[.3] + [tall] * len(layers), band=False) + .2


def effect_cell(cell, unit):
    if "effect" not in cell:
        return {"v": {"no-data": "—", "not-separable": "not separable", "few-wafers": "few wafers"}.get(cell["result"], "—"), "ink": MUTED, "size": 9.5}
    fill, ink = {"higher": WORSE, "lower": BETTER}.get(cell["result"], (None, MUTED))
    return {"v": signed(cell["effect"], 2 if unit == "steps" else 1), "ink": ink, "bold": clear(cell), **({"fill": fill} if fill else {})}


def effect_table(slide, rows, heads, units, top, tall):
    wide = 7.4 / max(len(heads), 5)
    table = [["Key layer", "Recipe", "Compared with", "Wafers", *({"v": head, "size": 10} for head in heads)]]
    for row in rows:
        table.append([{"v": row["layer"], "bold": True, "align": "l"}, row["recipe"], row["reference"], row["wafers"], *(effect_cell(cell, unit) for cell, unit in zip(row["cells"], units))])
    return slide.table(table, .5, top, [1.75, 1.4, 1.08, .7, *([wide] * len(heads))], size=11.5, row=[tall] + [min(.52, 3.8 / len(rows))] * len(rows))


LEGEND = "Red: clearly worse. Blue: clearly better. Grey: not clear, which does not prove that there is no effect."


def effects(deck, own):
    found = own.split.get("effects")
    if not found or not found["rows"]:
        own.missing.append("Recipe effects left out: too few wafers, or no key layer with two recipes inside one Lot.")
        return
    heads, rows = [(name, unit) for name, unit, _ in own.split["columns"]], found["rows"]
    lead = [row for row in rows if clear(row["cells"][0])]
    if lead:
        best = max(lead, key=lambda row: abs(row["cells"][0]["effect"]))
        title = f"{best['layer']} {best['recipe']} changes the yield loss by {signed(best['cells'][0]['effect'])} points"
    else:
        count = sum(clear(cell) for row in rows for cell in row["cells"])
        both = joint_yield(own)
        title = f"No single recipe changes the yield loss clearly, but {both} act together" if both else "No recipe changes the yield loss clearly" + (f"; {plural(count, 'other effect')} {'is' if count == 1 else 'are'} clear" if count else "")
    joint = [(heads[at][0], entry) for at, entries in enumerate(found["interactions"]) for entry in entries]
    for page in range(0, len(rows), 11):
        slide = deck.slide(title, f"Change against the reference recipe, Lot and other key layers held constant. Lower is better. {plural(max(found['used']), 'wafer')} used.")
        bottom = effect_table(slide, rows[page:page + 11], [f"{name} ({unit})" for name, unit in heads], [unit for _, unit in heads], 1.6, .62)
        lines = [LEGEND]
        if page + 11 >= len(rows):
            for name, entry in joint[:3]:
                pair = " with ".join(f"{side['layer']} {side['recipe']}" for side in entry["pair"])
                lines.append(f"{name}: {pair} give {signed(entry['together'], 2)} together, not {signed(sum(entry['alone']), 2)} as the sum of the two. Judge them as a pair.")
        slide.text(lines, .5, bottom + .12, 12.33, 1.2, size=12, color=MUTED, anchor="t", gap=3)


def branches(deck, own):
    found = own.split.get("branches")
    if not found or not found["rows"]:
        return
    causes, best = own.split["causes"], None
    for row in found["rows"]:
        for cell, rule in zip(row["cells"], causes):
            if clear(cell) and (best is None or abs(cell["effect"]) > abs(best[1]["effect"])):
                best = row, cell, rule
    title = f"{best[0]['layer']} {best[0]['recipe']} {'raises' if best[1]['effect'] > 0 else 'lowers'} the fails of: {own.short_cause(best[2])}" if best else "No recipe is clearly behind one of the largest causes"
    for page in range(0, len(found["rows"]), 11):
        slide = deck.slide(title, "Change of the failing chips per wafer in points, for the largest suspected causes. "
                                  f"{plural(own.split['followed'], 'wafer')} with Function data. One correction for chance covers the whole table.")
        bottom = effect_table(slide, found["rows"][page:page + 11], [own.short_cause(rule) for rule in causes], ["points"] * len(causes), 1.6, .95)
        slide.text([LEGEND, "The causes are rules of the Logic. A clear effect ties the recipe to the fails, not to the cause itself."], .5, bottom + .12, 12.33, .7, size=12, color=MUTED, anchor="t", gap=3)


def actions(deck, own):
    chips = followed(own)
    if not chips:
        return
    rows = [["", "Suspected cause", "Loss (points)", "Chips", "Look at", "Next step", "Status"]]
    for at, (rule, count) in enumerate(ranked(own, lambda chip: chip["rule"], chips)[:7], 1):
        known = own.rules.get(rule, {})
        rows.append([at, {"v": short(own.cause(rule), 110), "align": "l", "bold": True}, f"{own.loss(count):.2f}", count, {"v": known.get("process") or "—", "align": "l"}, {"v": short(known.get("check") or "—", 150), "align": "l"}, known.get("status", "—")])
    slide = deck.slide(f"Next steps: the first {plural(len(rows) - 1, 'cause')} hold {own.loss(sum(row[3] for row in rows[1:])):.1f} points of the yield loss", "Ranked by yield loss. The causes and steps come from the Logic of Fail Tree and are suggestions until they are confirmed.")
    slide.table(rows, .5, 1.6, [.35, 3.7, .85, .65, 2.2, 3.63, .95], size=11, row=[.45] + [.66] * (len(rows) - 1))


def wafer_table(deck, own):
    sources = list(own.wafers)
    pages = -(-len(sources) // TABLE)
    for page in range(pages):
        slide = deck.slide("All wafers" + (f" ({page + 1} of {pages})" if pages > 1 else ""), "Fail chips in % of the tested chips")
        part = sources[page * TABLE:(page + 1) * TABLE]
        for side in range(2):
            rows = [["Wafer", "Tested", "Yield", "Hard", "Soft", "DC", "Largest Cat", "Function"]]
            for source in part[side * TABLE // 2:(side + 1) * TABLE // 2]:
                wafer = own.wafers[source]
                cats = Counter(chip["cat"] for chip in wafer["chips"]).most_common(1)
                rows.append([{"v": own.label(source), "bold": True}, len(wafer["points"]), share(len(wafer["points"]) - len(wafer["chips"]), len(wafer["points"])),
                             *(share(sum(chip["group"] == key for chip in wafer["chips"]), len(wafer["points"])) for key in GROUPS), f"C{cats[0][0]} · {cats[0][1]}" if cats else "—", "Yes" if wafer["function"] else "No"])
            if len(rows) > 1:
                slide.table(rows, .5 + side * 6.27, 1.55, [1.35, .65, .7, .65, .65, .55, .85, .66], size=10.5, row=.293)


def method(deck, own, sections):
    slide = deck.slide("Data and method", "What the numbers mean, and what they cannot tell")
    without = sum(not wafer["function"] for wafer in own.wafers.values())
    lost, cut = sum(chip["state"] == "unrecorded" for chip in own.chips), sum(chip["cut"] for chip in own.chips)
    data = [f"{plural(len(own.wafers), 'wafer')} with {own.tested:,} tested chips, {own.scope}. Points are percentage points of the tested chips."]
    if own.unclassified:
        data.append(f"{plural(len(own.unclassified), 'wafer')} without CATLST left out: " + ", ".join(map(own.label, own.unclassified[:6])) + ("…" if len(own.unclassified) > 6 else "."))
    if without:
        data.append(f"{plural(without, 'wafer')} without Function data. Their fails are followed by the Monitors only.")
    if lost:
        data.append(f"{plural(lost, 'failing chip')} without any failing test in the raw data, so no cause can be suggested.")
    if cut:
        data.append(f"{plural(cut, 'chip')} reached the address limit of a test, so some addresses are missing.")
    if own.split and own.split["left"]:
        data.append("Excluded in Split Analysis: " + short(", ".join(f"{lot} #{wafer:02}" for lot, wafer in own.split["left"]), 150) + ".")
    if own.split and any("(SIM)" in layer["name"].upper() for lot in own.split["lots"] for layer in own.split["tables"][lot]):
        data.append("Key layers marked (SIM) are simulated conditions, not process results.")
    data += own.missing
    rules = ["Yield: chips with Cat C1 to C4 (BL=1). Every failing chip counts once.",
             "Fail Tree: the first judge test that fails gives the voltage. A Monitor repeats the fail when it lists at least half of the same addresses."]
    if own.chain:
        rules.append("Data chain: complete when a judge test shows the fail, a Monitor lists the same addresses, no address is missing and a rule fits.")
    if own.correlation:
        hard = correlation.functions(own.flow, own.stop)[1]
        rules.append(f"Correlation: fail addresses of Scan and March, without DC fails{f', Hard Fails (TNO {hard[0]} to {hard[-1]})' if hard else ''} and BLKs of an earlier Pattern.")
    if own.vmin and ("vmin" in sections or own.split):
        rules.append(f"{own.bits} bit Vmin: the lowest voltage with at most {own.bits} fail bits. Each Monitor is judged on its own. Steps are voltage steps of the Monitor.")
    if own.split:
        rules.append("Recipe effects: linear model with the wafer as unit, inside the Lots, below 5% chance after Holm correction. Lots that were not split tell nothing.")
    rules.append("Suspected causes are rules of the Logic. Only failure analysis can confirm them.")
    for at, (name, lines) in enumerate((("Data", data), ("Method", rules))):
        slide.text(name, .5 + at * 6.3, 1.6, 5.9, .35, size=16, bold=True)
        slide.text(lines, .5 + at * 6.3, 2.05, 5.95, 4.8, size=13.5, anchor="t", gap=7, bullet=True)
