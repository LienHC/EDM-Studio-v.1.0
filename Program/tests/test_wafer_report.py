"""The PowerPoint report repeats the pages, and PowerPoint can read its file."""
from io import BytesIO
from pathlib import Path
import posixpath
from random import Random
import re
import sys
from tempfile import TemporaryDirectory
from unittest import TestCase, main
from unittest.mock import patch
from xml.etree import ElementTree
from zipfile import ZipFile

from openpyxl import load_workbook

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1])]
import fail_chain
import known_lot
from lot_database import LotDatabase
from ppt_book import Deck, png
import split_table
import wafer_report
import yield_table

A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"


def slides_of(data):
    with ZipFile(BytesIO(data)) as pack:
        names = sorted((name for name in pack.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", name)), key=lambda name: int(re.search(r"\d+", name)[0]))
        return ["\n".join("".join(run.text or "" for run in line.iter(A + "t")) for line in ElementTree.fromstring(pack.read(name)).iter(A + "p")) for name in names]


def check_file(case, data):
    """Every part is XML that can be read, has a type, and every link leads to a part."""
    with ZipFile(BytesIO(data)) as pack:
        names = set(pack.namelist())
        case.assertEqual(len(names), len(pack.namelist()))
        types = ElementTree.fromstring(pack.read("[Content_Types].xml"))
        known = {node.get("PartName", "").lstrip("/") for node in types} | {name for name in names if name.rsplit(".", 1)[-1] in ("rels", "png", "xlsx")}
        for name in names - {"[Content_Types].xml"}:
            case.assertIn(name, known)
            if not name.endswith((".png", ".xlsx")):
                ElementTree.fromstring(pack.read(name))
            if name.endswith(".rels"):
                base = posixpath.dirname(posixpath.dirname(name))
                for link in ElementTree.fromstring(pack.read(name)):
                    case.assertIn(posixpath.normpath(posixpath.join(base, link.get("Target"))), names)
            if name.startswith("ppt/slides/slide"):
                numbers = re.findall(r'<p:cNvPr id="(\d+)"', pack.read(name).decode())
                case.assertEqual(len(numbers), len(set(numbers)), name)


class DeckTests(TestCase):
    def test_a_deck_with_everything(self):
        deck = Deck("A & B", "Foot <1>")
        slide = deck.slide("Title & \x01more", "Note")
        slide.text(["One", [("Two", {"bold": True}), (" 三", {})]], 1, 1, 3, 1, bullet=True, round_by=.1, fill="FFFFFF")
        slide.line(1, 3, 2, 2)
        slide.table([["A", "B"], [{"v": "both", "across": 2}]], 1, 3, [1, 2], row=[.3, .5])
        slide.image(png([[(255, 0, 0), None]]), 5, 1, 1, .5)
        slide.chart(["x", "y"], [("First", [1, None], "FF0000"), ("Second", [2.5, 3], ["00FF00", "0000FF"])], 5, 2, 4, 3, labels=True)
        data = deck.data()
        check_file(self, data)
        self.assertIn("Title & more", slides_of(data)[0])
        with ZipFile(BytesIO(data)) as pack:
            sheet = load_workbook(BytesIO(pack.read("ppt/embeddings/book1.xlsx"))).active
            self.assertEqual([[cell.value for cell in row] for row in sheet], [[None, "First", "Second"], ["x", 1, 2.5], ["y", None, 3]])

    def test_a_row_must_fill_the_table(self):
        with self.assertRaises(ValueError):
            Deck("x").slide("x").table([["only one"]], 1, 1, [1, 1])


class ReportTests(TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = TemporaryDirectory()
        cls.addClassCleanup(cls.temp.cleanup)
        cls.folder, draw = Path(cls.temp.name) / "Database", Random(5)
        cls.db, cls.ids, cls.failed = LotDatabase(cls.folder), [], {}
        for wafer in range(1, 9):
            path, truth = known_lot.make_wafer(cls.temp.name, draw, wafer, {"weak write": .02 + .2 * (wafer % 2 == 0), "cell short": .05})
            cls.ids.append(cls.db.import_file(path, lambda *_: None, profiles=known_lot.FLOW)["id"])
            cls.failed[wafer] = len(truth)
        cls.tables = {"FAX000": [{"name": "VT", "values": ["V1", "V2"] * 4 + [""] * 17}]}

    def build(self, tables=None, **more):
        with patch.object(split_table, "load", return_value=self.tables if tables is None else tables):
            return wafer_report.build(self.db, self.folder, known_lot.FLOW, {"ids": self.ids, "limits": known_lot.LIMITS, **more})

    def test_the_whole_report(self):
        data, count, findings = self.build(title="My report")
        check_file(self, data)
        slides = slides_of(data)
        self.assertEqual(len(slides), count)
        self.assertTrue(slides[0].startswith("My report"))
        total = sum(self.failed.values())
        self.assertEqual(findings[0], f"Yield is {100 * (512 - total) / 512:.1f}%")
        self.assertIn(f"{total} failing chips of 512 tested", slides[1])
        self.assertIn("VT V2 raises the yield loss", findings[-1])
        table = next(text for text in slides if text.startswith("All wafers")).split("\n")
        for wafer, fails in self.failed.items():
            at = table.index(f"FAX000 #{wafer:02}")
            self.assertEqual(table[at + 1:at + 3], ["64", f"{100 * (64 - fails) / 64:.1f}%"])
        self.assertIn("Write margin too small", "\n".join(slides))
        self.assertIn("Suggested", "\n".join(slides))

    def test_yield_table_names_the_judge_test_of_fail_tree(self):
        runs = yield_table.report(self.db, {"ids": self.ids}, known_lot.FLOW)["runs"]
        judges = {(run["id"], x, y): test for run in runs for x, y, test, _ in run["judges"]}
        chips = [chip for chip in wafer_report.Data(self.db, self.folder, known_lot.FLOW, {"ids": self.ids, "limits": known_lot.LIMITS}).chips if chip["state"] == "judged"]
        self.assertGreater(len(chips), 40)
        self.assertEqual([judges.get((chip["source"], chip["x"], chip["y"])) for chip in chips], [chip["tno"] for chip in chips])

    def test_the_parts_can_be_chosen(self):
        slides = slides_of(self.build(sections=["maps"])[0])
        self.assertTrue(any(text.startswith("Fail Cat of every chip") for text in slides))
        self.assertFalse([text for text in slides if text.startswith(("All wafers", "Split table", "Fail Tree", "90%"))])

    def test_a_part_without_data_says_why(self):
        slides = slides_of(self.build(tables={})[0])
        self.assertFalse([text for text in slides if text.startswith("Split table")])
        self.assertIn("Split Analysis left out: No split table is entered for these Lots.", slides[-1])

    def test_the_data_chain_repeats_its_page(self):
        own = wafer_report.Data(self.db, self.folder, known_lot.FLOW, {"ids": self.ids, "limits": known_lot.LIMITS})
        own.read_chain({"limits": known_lot.LIMITS})
        page = {wafer["source"]: wafer for wafer in fail_chain.report(self.db, {"ids": self.ids, "limits": known_lot.LIMITS}, known_lot.FLOW)["wafers"]}
        chips = [chip for wafer in page.values() for chip in wafer["chips"] if chip["gap"] != "dc"]
        gaps = [chip["gap"] or (None if chip["rule"] in own.rules else "cause") for chip in own.chips if chip["chain"]["gap"] != "dc"]
        slides = slides_of(self.build(sections=["chain"])[0])
        self.assertTrue(any(text.startswith(f"{gaps.count(None)} of {len(chips)} chips with fail bits have a complete data chain") for text in slides))
        self.assertEqual([len(chips), sum(chip["gap"] is None for chip in chips)], [len(gaps), gaps.count(None) + gaps.count("cause")])
        table = "\n".join(text for text in slides if text.startswith("Data chain of every wafer")).split("\n")
        for wafer, source in enumerate(self.ids, 1):
            at, fails = table.index(f"FAX000 #{wafer:02}"), [chip for chip in own.chips if chip["source"] == source]
            followed = [chip for chip in fails if chip["gap"] != "dc"]
            self.assertEqual(table[at + 1:at + 3], [str(self.failed[wafer]), wafer_report.share(sum(chip["gap"] is None for chip in followed), len(followed), 0)])
        rows = wafer_report.sweep_rows(own)
        judged = [chip for chip in own.chips if chip["state"] == "judged"]
        for name, row in rows.items():
            states = [wafer_report.line_of(chip, name)["state"] for chip in judged if any(step[1] is not None and abs(step[0] - chip["voltage"]) < 1e-6 for step in wafer_report.line_of(chip, name)["steps"])]
            self.assertEqual([row["chips"], row["states"]["same"]], [len(states), states.count("same")], name)
            if row["monitor"]:
                pairs = [entry for wafer in page.values() for entry in wafer["foresee"].get(name, ())]
                self.assertEqual(row["hit"], sum(count for cat, found, count in pairs if cat and cat == found))
                self.assertLessEqual(row["hit"], row["caught"])
                self.assertLessEqual(row["caught"], row["fails"])
        self.assertTrue(any(text.split("\n")[0].endswith("of the judged fails at the judge voltage") for text in slides))
        self.assertTrue(any("Failure type\nFailures\nChips" in text for text in slides))

    def test_the_data_chain_can_be_left_out(self):
        self.assertFalse([text for text in slides_of(self.build(sections=["tree"])[0]) if "data chain" in text.split("\n")[0].lower()])
        with patch.object(wafer_report.Data, "read_chain", side_effect=ValueError("no failing chip has fail bits.")):
            self.assertIn("Data chain left out: no failing chip has fail bits.", slides_of(self.build()[0])[-1])

    def test_a_long_list_keeps_its_sum(self):
        counts = wafer_report.Counter({"A": 5, "B": 3, "C": 2, "D": 1})
        self.assertEqual(wafer_report.listing(counts), ["A ×5", "B ×3", "2 others ×3"])
        self.assertEqual(wafer_report.listing(wafer_report.Counter()), ["—"])

    def test_the_page_offers_every_part(self):
        page = (Path(wafer_report.__file__).parent / "web" / "report.js").read_text(encoding="utf-8")
        self.assertEqual(dict(re.findall(r"\['(\w+)','([^']+)'\]", page.split("const sections=")[1].split("\n")[0])), wafer_report.SECTIONS)

    def test_the_wafers_stand_in_order(self):
        found = [re.findall(r"FAX000 #\d+", next(text for text in slides_of(self.build(ids=ids)[0]) if text.startswith("All wafers"))) for ids in (self.ids, self.ids[::-1])]
        self.assertEqual(found, [[f"FAX000 #{wafer:02}" for wafer in range(1, 9)]] * 2)

    def test_one_wafer(self):
        data, *_ = self.build(ids=self.ids[:1])
        check_file(self, data)
        self.assertIn("1 Lot · 1 wafer", slides_of(data)[0])

    def test_the_losses_add_up(self):
        own = wafer_report.Data(self.db, self.folder, known_lot.FLOW, {"ids": self.ids, "limits": known_lot.LIMITS})
        self.assertEqual(sum(count for _, count in wafer_report.ranked(own, lambda chip: chip["cat"])), sum(self.failed.values()))
        self.assertAlmostEqual(own.yield_of() + own.loss(len(own.chips)), 100)

    def test_a_removed_wafer_leaves_the_recipes_only(self):
        kept = split_table.parts(self.folder)
        with patch.object(split_table, "parts", return_value={**kept, "removed": {"FAX000": [1]}}):
            slides = slides_of(self.build()[0])
        self.assertIn("Excluded in Split Analysis: FAX000 #01.", slides[-1])
        self.assertIn("8 wafers with 512 tested chips", slides[-1])


class ValueTests(TestCase):
    def test_voltages_keep_their_third_place(self):
        self.assertEqual([wafer_report.step_text(value) for value in (.765, 1.035, .9, 1.2, .59)], ["0.765", "1.035", "0.90", "1.20", "0.59"])

    def test_signs(self):
        self.assertEqual([wafer_report.signed(value) for value in (1.26, -.44, -.04)], ["+1.3", "−0.4", "0.0"])


if __name__ == "__main__":
    main()
