import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import app


class YieldNameTests(unittest.TestCase):
    def test_names_are_kept_per_flow_and_blank_restores_default(self):
        with TemporaryDirectory() as folder, \
                patch.object(app, "PROFILES", Path(folder) / "settings.json"), \
                patch.object(app, "LOT_DB", app.LotDatabase(Path(folder) / "Database")):
            api = app.DesktopAPI()

            def rename(version, cat, name):
                return api.request("yield-rename", {"version": version, "cat": cat, "name": name})

            self.assertEqual(api.request("yield-catalog", {})["names"], {})
            extra = {"rows": [dict(tno=1, name="Other", voltage=1.0)]}
            app.PROFILES.write_text(json.dumps({"tno_versions": {"general": {"Ver.FA": extra}}}), encoding="utf-8")
            rename("EA", 10, "  Open /  Short \n\n 腳位 ")
            rename("EA", 7, "0.88 V")
            rename("FA", 7, "<b>0.90</b>")
            names = {"EA": {"10": "Open / Short\n腳位", "7": "0.88 V"}, "FA": {"7": "<b>0.90</b>"}}
            self.assertEqual(api.request("yield-catalog", {})["names"], names)
            for cat, name in ((0, "A"), ("7", "A"), (True, "A"), (7, None), (7, "A" * 61)):
                self.assertIn("bridge_error", rename("EA", cat, name))
            rename("EA", 10, " ")
            rename("EA", 7, "")
            self.assertEqual(rename("FA", 7, ""), {"names": {}})
            saved = json.loads(app.PROFILES.read_text(encoding="utf-8"))
            self.assertNotIn("yield_names", saved)
            self.assertEqual(saved["tno_versions"]["general"]["Ver.FA"], extra)


class BoxOptionTests(unittest.TestCase):
    def test_choices_are_kept_and_defaults_are_not_written(self):
        with TemporaryDirectory() as folder, patch.object(app, "PROFILES", Path(folder) / "settings.json"):
            api = app.DesktopAPI()

            def save(**data):
                return api.request("box-options", data)

            own = {"yield_names": {"EA": {"7": "A"}}}
            app.PROFILES.write_text(json.dumps(own), encoding="utf-8")
            self.assertEqual(save(), {"higher": [], "labels": True, "split": False})
            save(item="ISB / B", higher=True)
            save(labels=False)
            self.assertEqual(save(item="ISB / A", higher=True), {"higher": ["ISB / A", "ISB / B"], "labels": False, "split": False})
            self.assertEqual(save(), {"higher": ["ISB / A", "ISB / B"], "labels": False, "split": False})
            self.assertTrue(save(split=True)["split"])
            self.assertTrue(save()["split"])
            save(split=False)
            save(item="ISB / B", higher=False)
            save(item="ISB / A", higher=False)
            self.assertEqual(save(labels=True), {"higher": [], "labels": True, "split": False})
            self.assertEqual(json.loads(app.PROFILES.read_text(encoding="utf-8")), own)
            for item, higher in (("", True), (3, True), ("A", 1)):
                self.assertIn("bridge_error", save(item=item, higher=higher))


class PageSettingTests(unittest.TestCase):
    def test_page_choices_return_in_the_next_window(self):
        with TemporaryDirectory() as folder, patch.object(app, "PROFILES", Path(folder) / "settings.json"):
            api = app.DesktopAPI()
            zones = json.dumps({"rest": "</script><b>"})
            api.request("box-options", {"labels": False})
            api.request("page-settings", {"studio.lotSigma": "4"})
            self.assertEqual(api.request("page-settings", {"studio.zones": zones}), {})
            page = app.desktop_html()
            line = next(row for row in page.splitlines() if "const savedPage = " in row)
            self.assertNotIn("</script><b>", page)
            saved = json.loads(line.split("const savedPage = ")[1].rstrip(";"))
            self.assertEqual(saved, {"studio.lotSigma": "4", "studio.zones": zones})
            self.assertFalse(api.request("box-options", {})["labels"])
            for bad in ({"other": "1"}, {"studio.a": 1}):
                self.assertIn("bridge_error", api.request("page-settings", bad))


if __name__ == "__main__":
    unittest.main()
