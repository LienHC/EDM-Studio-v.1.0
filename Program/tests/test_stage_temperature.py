"""High or low temperature of a test stage, chosen in Setting."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import app


class StageTemperatureTests(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.enterContext(patch.object(app, "LOT_DB", app.LotDatabase(self.root / "Database")))
        self.enterContext(patch.object(app, "PROFILES", self.root / "settings.json"))

    def ask(self, **change):
        return app.DesktopAPI().request("stage-temperatures", change)

    def test_choice_is_kept_and_taken_away(self):
        self.assertEqual(self.ask()["temperatures"], {})
        app.write_profiles({"median_labels": False})
        self.ask(stage="WT2", temperature="high")
        self.assertEqual(self.ask(stage="FT3", temperature="low")["temperatures"], {"WT2": "high", "FT3": "low"})
        self.assertEqual(app.DesktopAPI().request("flows", {})["temperatures"], {"WT2": "high", "FT3": "low"})
        self.ask(stage="WT2", temperature=None)
        self.assertEqual(self.ask(stage="FT3", temperature=None)["temperatures"], {})
        self.assertEqual(json.loads(app.PROFILES.read_text(encoding="utf-8")), {"median_labels": False})

    def test_wrong_choices_change_nothing(self):
        self.ask(stage="WT3", temperature="low")
        for change in ({"stage": "WT1", "temperature": "high"}, {"stage": "WT2", "temperature": "hot"}, {"temperature": "high"}):
            with self.subTest(change=change):
                self.assertIn("bridge_error", self.ask(**change))
        self.assertEqual(self.ask()["temperatures"], {"WT3": "low"})

    def test_stages_are_compared_with_the_database(self):
        for wafer, stage in (("01", "WTT1"), ("01", "WTT2"), ("02", "WTT1"), ("02", "WTT2"), ("03", "WTT1")):
            path = self.root / f"W{wafer}_{stage}.asc"
            path.write_text(f"LOT=FAX000 WNO={wafer} STEP={stage}\nPROGRAM=SIM_VER_XX\nTNO=801 X=1 Y=1 FCNTD=0\n")
            app.LOT_DB.import_file(path, lambda _: None)
        self.assertEqual(self.ask()["wafers"], {"WT1": 3, "WT2": 2})
        self.assertEqual(self.ask()["unknown"], {})
