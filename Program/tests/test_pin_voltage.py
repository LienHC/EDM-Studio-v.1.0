from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

from openpyxl import load_workbook

from lot_database import LotDatabase
from measurement import PIN_NAMES, MeasurementConfig, run_measurement


class PinVoltageTests(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.asc = self.root / "01.asc"
        self.db = LotDatabase(self.root / "Database")
        self.header = "LOT=FAX000 WNO=01 STEP=WTT1\nPROGRAM=SIM_VER_EA\n"
        self.pins = [f"-{400+i}.0MV" for i in range(45)]

    def test_flow_separates_isb_current_and_open_pins(self):
        profiles = {"EA": {"rows": [{"tno": 105, "name": "Power_Pin_Open"},
                                     {"tno": 172, "name": "ISB VDDC"}]}}
        vector = " ".join(self.pins)
        self.asc.write_text(self.header + f"TNO=105 X=1 Y=2 {vector}\n"
                            f"TNO=172 X=1 Y=2 {vector}\n"
                            "TNO=172 X=1 Y=2 CURRENT=500 NA\nX=2 Y=2 1.5 UA\n")
        src = self.db.import_file(self.asc, lambda _: None, profiles=profiles)
        series = self.db.catalog("FAX000")["series"]
        self.assertEqual({(r["tno"], r["kind"]) for r in series}, {(105, "PIN"), (172, "CURRENT")})
        data = self.db.wafer_map(dict(source=src["id"], tno=172, kind="CURRENT"))
        self.assertEqual(data["stats"]["median"], 1)
        self.assertEqual(data["stats"]["n"], 2)

    def test_wrapped_pins_and_scalar(self):
        self.pins[2] = "****"
        data = "TNO=105 X=1 Y=2 " + " ".join(self.pins[:10]) + "\n" + " ".join(self.pins[10:])
        self.asc.write_text(self.header + data + "\nTNO=170 X=1 Y=2 CURRENT=5 UA\n")
        src = self.db.import_file(self.asc, lambda _: None)
        for pin, i in [("Pin01", 0), ("Pin05", 4), ("Pin13", 12), ("Pin14", 13), ("Pin28", 27),
                       ("Pin29", 28), ("Pin30", 29), ("Pin45", 44)]:
            result = self.db.analyze(dict(sources=[src["id"]], tno=105, kind="PIN", pin=pin))
            self.assertEqual(result["unit"], "mV")
            self.assertEqual(result["stats"]["median"], -400-i)
        self.assertEqual(self.db.analyze(dict(lot="FAX000", tno=105, kind="PIN", pin="Pin03"))["excluded"],
                         {"Unavailable": 1})
        self.assertEqual({(r["tno"], r["kind"]) for r in self.db.catalog("FAX000")["series"]},
                         {(105, "PIN"), (170, "CURRENT")})

    def test_invalid_lengths_excluded(self):
        self.asc.write_text(self.header + "TNO=106\n" + "".join(
            f"X={i} Y=1 " + " ".join(pins) + "\n"
            for i, pins in enumerate([self.pins[:-1], self.pins + ["1MV"], self.pins])))
        self.db.import_file(self.asc, lambda _: None)
        result = self.db.analyze(dict(lot="FAX000", tno=106, kind="PIN", pin="Pin45"))
        self.assertEqual(result["stats"]["n"], 1)
        self.assertEqual(sum(result["excluded"].values()), 2)

    def test_pin_report(self):
        self.asc.write_text(self.header + "TNO=105 X=1 Y=2 " + " ".join(self.pins))
        config = MeasurementConfig.create([dict(tno=105, name="Open")], [])
        path, _ = run_measurement([str(self.asc)], self.root, config, lambda _: None, include_plots=False)
        book = load_workbook(path, read_only=True)
        self.addCleanup(book.close)
        self.assertEqual([c.value for c in book["#01"][2]][3:], [f"105 PIN {p} (mV)" for p in PIN_NAMES])
        self.assertEqual([c.value for c in book["#01"][3]][3:], list(range(-400, -445, -1)))
