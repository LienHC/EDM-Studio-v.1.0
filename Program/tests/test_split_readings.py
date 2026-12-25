"""ISB and fail bits per wafer from the archive."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from lot_database import LotDatabase
import split_readings as sr


def row(tno, group, name):
    return {"tno": tno, "name": name, "type": group, "vdd": .9, "vddc": .9, "vddit": .9, "fail_cat": None}


FLOW = {"EA": {"rows": [row(110, "ISB Monitor", "ISB VDDIT"), row(240, "Scan0 Monitor", "Scan0"), row(598, "Function (Typ)", "CKBD"), row(599, "Function (Typ)", "Not tested")]}}


class SplitReadingsTest(unittest.TestCase):
    def test_items_and_readings(self):
        with TemporaryDirectory() as folder:
            text = ["LOTID=FAX001 WNO=01 STEP=WTT1", "PROGRAM=SIM_VER_EA"]
            for number, (current, bits, cat) in enumerate(((30, 5, 1), (10, 0, 2), (900, 7, 15))):
                at = f"DUT=1 X={10 + number} Y=10"
                text += [f"TNO=0 {at}", f"TNO=110 {at} CURRENT: {current} uA", f"TNO=240 {at} FCNTD: {bits}", f"TNO=598 {at} FCNTD: {bits}",
                         f"TNO=1000 {at} CATLST: " + "".join("1" if cat == n else "0" for n in range(1, 61))]
            path = Path(folder) / "FAX001_W01_WT1.asc"
            path.write_text("\n".join(text) + "\n", encoding="latin-1")
            db = LotDatabase(Path(folder) / "Database")
            source = db.import_file(path, lambda *_: None, profiles=FLOW)["id"]
            found = sr.items(db, {"ids": [source]}, FLOW)
            self.assertEqual({name: [item[1] for item in rows] for name, rows in found.items()}, {"isb": [110], "monitor": [240], "function": [598]})
            self.assertEqual(found["isb"][0], ["ISB Monitor", 110, "TNO110 ISB VDDIT 0.9/0.9/0.9 V"])
            read = lambda measure, tno: sr.report(db, {"ids": [source], "measure": measure, "tno": tno}, FLOW)["wafers"]
            # The DC fail (C15) keeps its current, its fail bits say nothing.
            self.assertEqual(read("isb", 110), [{"source": source, "values": [10, 30, 900], "left": 0}])
            self.assertEqual(read("function", 598), [{"source": source, "values": [0, 5], "left": 1}])
            self.assertEqual(read("monitor", 598 + 1), [{"source": source, "values": [], "left": 0}])


if __name__ == "__main__":
    unittest.main()
