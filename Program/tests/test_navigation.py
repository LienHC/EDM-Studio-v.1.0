"""The sidebar, the tabs of the title bar and the shared choice of wafers must know the same pages."""
from pathlib import Path
import re
import unittest

WEB = Path(__file__).resolve().parents[1] / "web"
read = lambda name: (WEB / name).read_text(encoding="utf-8")


class TestNavigation(unittest.TestCase):
    def setUp(self):
        self.html, self.app = read("index.html"), read("app.js")
        self.pages = set(re.findall(r'<section class="page[^"]*"[^>]*? id="page-(\w+)"', self.html))
        block = re.search(r"const workspaces=\{(.*?)\};", self.app)[1]
        self.groups = {key: re.findall(r"'([^']+)'", names)[1:] for key, names in re.findall(r"(\w+):\[(.*?)\]", block)}

    def test_every_page_is_reached_once(self):
        entries = re.findall(r'<button class="nav[^"]*" data-page="(\w+)"(?: data-group="(\w+)")?', self.html)
        reached = [page for start, key in entries for page in (self.groups[key] if key else [start])]
        self.assertEqual(sorted(reached), sorted(self.pages))
        for start, key in entries:
            if key:
                self.assertEqual(start, self.groups[key][0])

    def test_every_page_has_a_name_and_a_color(self):
        labels = set(re.findall(r"(\w+):'", re.search(r"const labels = \{(.*?)\};", self.app)[1]))
        self.assertEqual(labels, self.pages)
        self.assertEqual(set(re.findall(r"body\[data-page=(\w+)\] \{--film", read("theme.css"))), self.pages)

    def test_pages_with_a_picker_share_the_choice(self):
        linked = re.search(r"const linkedChoice=(.*?)\n\}\)\(\);", read("lot.js"), re.S)[1]
        for page in ("yield", "maps", "lot", "vmin", "fbm", "correlation", "margin", "tree", "report"):
            self.assertRegex(linked, rf"\b{page}:\(\)=>")
        for name in ("yield.js", "vmin.js", "fbm.js", "correlation.js", "margin.js", "tree.js", "report.js"):
            self.assertRegex(read(name), r"\bchosen:\(\)=>")
            self.assertRegex(read(name), r"\bchoose:\(\{lots")


if __name__ == "__main__":
    unittest.main()
