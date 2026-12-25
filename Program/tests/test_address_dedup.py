from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import sqlite3
import unittest

from openpyxl import load_workbook

import address_dedup as dedup
from lot_database import LotDatabase, pack_address, unpack_address

HEADER = "LOTID=FAX000 WNO=01 STEP=WTT1\nPROGRAM=X_VER_EA\n"
FLOW = [["Type", "Test Number", "Fail Cat", "Test Name", "VDD/VDDC/VDDIT", "Reject"],
        ["Function", 500, 9, "Scan0", "1/1/1", None],
        ["Function", 501, 9, "Scan0", "1/1/1", None],
        [None, None, None, "AFM  Reset", None, None],
        ["Function", 502.0, 8, "Scan1", "1/1/1", None]]


def blocks(**counts):
    values = [0] * 256
    for blk, count in counts.items():
        values[int(blk[1:])] = count
    return " ".join(map(str, values))


class AddressDedupTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def run_compare(self, body, flow=FLOW):
        path = self.root / "01.asc"
        path.write_text(HEADER + body)
        db = LotDatabase(self.root / "Database")
        db.import_file(path, lambda _: None)
        before = hashlib.sha256(db.path.read_bytes()).digest()
        result = dedup.compare(db.path, self.root / "out", {"EA": dedup.flow_intervals(flow)} if flow else {})
        self.assertEqual(hashlib.sha256(db.path.read_bytes()).digest(), before)
        return result

    def query(self, result, sql, name="candidate"):
        with closing(sqlite3.connect(result["folder"] / f"{name}.sqlite3")) as conn:
            return conn.execute(sql).fetchall()

    def test_address_packing_is_reversible(self):
        for address in ((0, 0, 0, 0), (255, 1023, 15, 15), (3, 512, 1, 14)):
            self.assertEqual(unpack_address(pack_address(*address)), address)

    def test_repeats_merge_only_inside_a_reset_interval(self):
        result = self.run_compare("".join(
            f"TNO={tno} X=1 Y=1 FCNTD: 1\nTNO={tno} dbk=1 >\n[2,{tno},1,1,3,0,1,0,]\n" for tno in (500, 501, 502)))
        self.assertEqual(result["mismatches"], 0)
        self.assertEqual(self.query(result, "SELECT reset_interval,tno_set FROM fail_addresses ORDER BY 1"),
                         [(0, 1), (1, 2)])
        self.assertEqual(self.query(result, "SELECT id,tno FROM tno_sets ORDER BY 1,2"), [(1, 500), (1, 501), (2, 502)])
        self.assertEqual(result["statuses"], {"Match": 3})
        self.assertEqual(dict(result["summary"])["AFM Reset boundaries unverified"], "None")

    def test_same_address_on_another_die_and_repeated_records(self):
        result = self.run_compare("TNO=500 X=1 Y=1 FCNTD: 1\nTNO=500 X=2 Y=1 FCNTD: 1\n"
                                  "TNO=500 dbk=1 >\n[2,500,1,1,3,0,1,0,]\n[2,500,1,1,3,0,1,0,]\n[2,500,2,1,3,0,1,0,]\n")
        self.assertEqual(result["mismatches"], 0)
        self.assertEqual(self.query(result, "SELECT x,records FROM address_outputs_view ORDER BY x"), [(1, 2), (2, 1)])
        self.assertEqual(result["runs"][0][5:9], (3, 0, 2, 2))
        self.assertEqual(result["statuses"], {"Match": 2})

    def test_unlisted_tnos_are_never_merged(self):
        result = self.run_compare("TNO=900\n[2,900,1,1,3,0,1,0,]\nTNO=901\n[2,901,1,1,3,0,1,0,]\n", flow=None)
        self.assertEqual(result["mismatches"], 0)
        self.assertEqual(result["runs"][0][8], 2)
        self.assertEqual(result["runs"][0][11:13], ("No Flow", "900, 901"))
        self.assertEqual(result["statuses"], {"No FBC": 2})
        self.assertEqual(dict(result["summary"])["AFM Reset boundaries unverified"], "Ver.EA")

    def test_round_trip_detects_changed_candidate(self):
        result = self.run_compare("TNO=500\n[2,500,1,1,3,0,1,0,]\n[2,500,1,1,3,1,1,0,]\n")
        with closing(sqlite3.connect(result["folder"] / "candidate.sqlite3")) as conn:
            conn.execute("UPDATE fail_addresses SET address=999 WHERE address=(SELECT min(address) FROM fail_addresses)")
            conn.commit()
            changed = dedup.round_trip(conn, result["folder"] / "baseline.sqlite3", [{"id": 1}])
        self.assertEqual(changed, {1: {"missing": 1, "extra": 1}})

    def test_counts_are_checked_against_fcntd_and_blocks(self):
        limit = "".join(f"[2,502,1,1,3,{i % 1000},1,0,]\n" for i in range(1000))
        result = self.run_compare(
            "TNO=500 X=1 Y=1 FCNTD: 3\nTNO=500 X=2 Y=1 FCNTD: 0\nTNO=501 X=1 Y=1 FCNTD: 1\nTNO=502 X=1 Y=1 FCNTD: 1007\n"
            f"TNO=501 X=1 Y=1 FBC BY BLK= {blocks(b4=1)}\n"
            f"TNO=502 X=1 Y=1 FBC BY BLK= {blocks(b3=1007)}\n"
            "TNO=500 dbk=1 >\n[2,500,1,1,3,0,1,0,]\n[2,500,2,1,3,0,1,0,]\n[2,500,2,1,300,0,1,0,]\n"
            "TNO=501 dbk=1 >\n[2,501,1,1,3,0,1,0,]\nTNO=502 dbk=1 >\n" + limit)
        self.assertEqual(result["statuses"], {
            "Fewer addresses than FBC": 1, "Address exceeds FBC": 1,
            "Address exceeds FBC by BLK": 1, "Address limit, BLK counts complete": 1})
        self.assertEqual(result["runs"][0][6], 1)
        book = load_workbook(result["folder"] / "comparison.xlsx", read_only=True)
        self.addCleanup(book.close)
        self.assertEqual(book.sheetnames, ["Summary", "Runs", "TNO check", "Die differences"])
        self.assertEqual(sum(1 for _ in book["Die differences"].iter_rows()), 5)
        self.assertEqual(dedup.die_status(1000, 1007, None, {3: 1000}), "Address limit, location incomplete")

    def test_flow_file_name_and_headers(self):
        path = self.root / "General TNO Ver.EA.csv"
        path.write_text("\n".join(",".join("" if c is None else str(c) for c in row) for row in FLOW))
        self.assertEqual(dedup.flow_files([path]), {"EA": ({500: 0, 501: 0, 502: 1}, 1)})
        with self.assertRaisesRegex(ValueError, "version"):
            dedup.flow_files([self.root / "flow.csv"])
        with self.assertRaisesRegex(ValueError, "headers"):
            dedup.flow_intervals([["TNO", "Item Name", "Voltage"]])


if __name__ == "__main__":
    unittest.main()
