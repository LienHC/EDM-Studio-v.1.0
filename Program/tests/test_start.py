"""The start on Windows and macOS, and what differs between them."""
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from unittest import TestCase, skipUnless
from unittest.mock import patch
import shutil

import app
from week_one import raw_files

ROOT = Path(__file__).resolve().parents[2]


class TestStart(TestCase):
    def test_macos_opens_files_and_shows_them_in_finder(self):
        with patch("app.sys.platform", "darwin"), patch("app.subprocess.run") as run:
            app.open_file(Path("a b.xlsx"))
            app.show_in_folder(Path("a b.png"))
        self.assertEqual([call.args[0] for call in run.call_args_list], [["open", "a b.xlsx"], ["open", "-R", "a b.png"]])

    def test_a_message_on_macos_is_never_part_of_the_script(self):
        with patch("app.sys.platform", "darwin"), patch("app.subprocess.run") as run:
            app.show_message('" & (do shell script "x") & "', error=True)
        *script, text = run.call_args.args[0]
        self.assertEqual(text, '" & (do shell script "x") & "')
        self.assertNotIn("shell", "".join(script))

    def test_files_macos_adds_on_other_drives_are_left_out(self):
        with TemporaryDirectory() as tmp:
            for name in ("01.asc", "._01.asc", ".DS_Store"):
                Path(tmp, name).write_text("LOT=FAX000")
            self.assertEqual([Path(path).name for path in raw_files(tmp)], ["01.asc"])
            flow = Path(tmp, "._General TNO Ver.EA.xlsx")
            flow.write_bytes(b"x")
            self.assertIsNone(app.flow_file_version(flow))

    @skipUnless(shutil.which("git") and (ROOT / ".git").exists(), "Needs the project with git")
    def test_the_start_file_of_macos_can_be_run_and_is_packed(self):
        kept = subprocess.run(["git", "ls-files", "-s", "EDM Studio.command"], cwd=ROOT, capture_output=True, text=True).stdout
        self.assertTrue(kept.startswith("100755"), "A double click needs the right to run the file.")
        self.assertNotIn(b"\r", (ROOT / "EDM Studio.command").read_bytes())
        self.assertIn('"EDM Studio.command"', (ROOT / "Program/tools/package_release.py").read_text(encoding="utf-8"))

    def test_the_page_names_the_keys_of_a_mac(self):
        # Text with Ctrl on the page goes through keyNames.
        for name in ("fbm.js", "lot.js", "split.js"):
            for line in (ROOT / "Program/web" / name).read_text(encoding="utf-8").splitlines():
                if re.search(r"'[^']*\bCtrl\b[^']*'", line):
                    self.assertIn("keyNames(", line)
