"""The size tool only reads, and shows sizes without names."""
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import db_size
from lot_database import LotDatabase

BLOCKS = " ".join(["1", "1"] + ["0"] * 254)
ASC = "LOTID=FAX000 WNO=01 STEP=WTT1\nPROGRAM=X_VER_EA\n" + "".join(
    f"TNO={tno} DUT=1 X={x} Y=10 FCNTD: 2\nTNO={tno} DUT=1 X={x} Y=10 FBC BY BLK: {BLOCKS}\nTNO={tno} dbk=1 >\n"
    f"[2,{tno},{x},10,0,5,1,2,]\n[2,{tno},{x},10,1,6,1,2,]\n" for x in (10, 11) for tno in (280, 281, 282))


class DatabaseSize(unittest.TestCase):
    def test_sizes_without_names_or_changes(self):
        with TemporaryDirectory() as folder:
            data = Path(folder) / "Database"
            path = Path(folder) / "one.asc"
            path.write_text(ASC, encoding="ascii")
            LotDatabase(data).import_file(path, lambda _: None)
            state = lambda: {item: sha256(item.read_bytes()).hexdigest() for item in data.rglob("*") if item.is_file()}
            before = state()
            result = db_size.measure(data)
            text = db_size.report(result)
            self.assertEqual(state(), before)
        self.assertEqual(result["runs"], 1)
        self.assertEqual(*result["parts"]["Original ASC"])
        self.assertTrue(all(now > 0 and new > 0 for now, new in result["parts"].values()))
        for word in ("FAX", "280", str(folder)):
            self.assertNotIn(word, text)

    def test_missing_database(self):
        with TemporaryDirectory() as folder:
            with self.assertRaises(ValueError):
                db_size.measure(folder)
            self.assertEqual(list(Path(folder).iterdir()), [])


if __name__ == "__main__":
    unittest.main()
