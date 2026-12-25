"""The English and the Chinese edition of the Guide must hold the same entries."""
from pathlib import Path
import json
import re
import shutil
import subprocess
import unittest

WEB = Path(__file__).resolve().parents[1] / "web"
read = lambda name: (WEB / name).read_text(encoding="utf-8")
names = lambda lines: sorted(name for line in lines for name in re.findall(r"\*\*(.+?)\*\*", line))


@unittest.skipUnless(shutil.which("node"), "Node.js reads the texts")
class TestGuide(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        guide = read("guide.js")
        script = (guide[:guide.index("const openGuide=")] + read("guide-zh.js")
                  + "\nconsole.log(JSON.stringify([guidePages,guideChinese,guideTerms]));")
        shown = subprocess.run(["node", "-"], input=script.encode(), capture_output=True, check=True)
        cls.pages, cls.chinese, cls.terms = json.loads(shown.stdout.decode())

    def test_both_editions_have_the_same_entries_and_control_names(self):
        self.assertEqual([page[0] for page in self.pages], list(self.chinese))
        for page, _, entries in self.pages:
            self.assertEqual(len(entries), len(self.chinese[page]), page)
            for (title, lines, *_), (translated, chinese) in zip(entries, self.chinese[page]):
                with self.subTest(page=page, title=title):
                    self.assertTrue(translated)
                    self.assertEqual(len(lines), len(chinese))
                    self.assertEqual(names(lines), names(chinese))
                    for line in chinese:
                        self.assertRegex(line, r"[\u3400-\u9fff]")

    def test_numbers_are_the_same(self):
        numbers = lambda lines: sorted(set(re.findall(r"\d[\d,.]*\d|\d", " ".join(lines))))
        for page, _, entries in self.pages:
            for (title, lines, *_), (_, chinese) in zip(entries, self.chinese[page]):
                with self.subTest(page=page, title=title):
                    self.assertLessEqual(set(n for n in numbers(lines) if len(n) > 1), set(numbers(chinese)))

    def test_every_text_of_the_pictures_is_translated(self):
        used = re.findall(r"\b(?:guideSay|say)\('([^']+)'", read("fbm.js") + read("guide.js"))
        self.assertGreater(len(used), 25)
        for text in used:
            with self.subTest(text=text):
                self.assertIn(text, self.terms)
                self.assertEqual(sorted(re.findall(r"\{\d\}", text)), sorted(re.findall(r"\{\d\}", self.terms[text])))


if __name__ == "__main__":
    unittest.main()
