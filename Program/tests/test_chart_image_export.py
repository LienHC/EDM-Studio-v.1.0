"""Managed chart saves preserve bytes and previous exports."""
import base64
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from openpyxl import load_workbook

from app import DesktopAPI, chart_image_bytes
from lot_database import LotDatabase, folder_name

SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><text x="1" y="20">≥1.20 V</text></svg>'
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV1sAAAAASUVORK5CYII=')


class TestChartImageExport(unittest.TestCase):
    def test_bytes_preserve_svg_unicode_and_png(self):
        self.assertEqual(chart_image_bytes(dict(format='svg', content=SVG)), SVG.encode())
        self.assertEqual(chart_image_bytes(dict(format='png', content=base64.b64encode(PNG).decode())), PNG)

    def test_rejects_invalid_formats_and_payloads(self):
        for data in (dict(format='pdf',content=SVG),dict(format='svg',content='<html/>'),
                     dict(format='svg',content='<svg'),dict(format='png',content='!'),
                     dict(format='png',content=base64.b64encode(b'not png').decode()),
                     dict(format='svg',content='<!DOCTYPE svg>'+SVG)):
            with self.subTest(data=data), self.assertRaises(ValueError):
                chart_image_bytes(data)

    def database(self, folder):
        source = Path(folder) / "FAX999XYZ_W07_WT1.asc"
        source.write_text("LOT=FAX999XYZ WNO=07 STEP=12\nProgram=TEST_VER_EA\nTNO=500 X=1 Y=2 FCNTD=2\n")
        db = LotDatabase(Path(folder) / "Database")
        db.import_file(source, lambda _: None)
        row = db.catalog(key="FAX999")["sources"][0]
        return db, {"lot_key": "FAX999", "version": row["version"], "wafers": [row["wafer"]]}

    def test_managed_save_registers_the_chart_and_avoids_overwrites(self):
        with tempfile.TemporaryDirectory() as folder:
            db, scope = self.database(folder)
            with patch("app.LOT_DB", db):
                api = DesktopAPI()
                for format, content, expected in (("svg", SVG, SVG.encode()), ("png", base64.b64encode(PNG).decode(), PNG)):
                    data = {"format": format, "content": content, "filename": "Chart." + format, **scope}
                    result = api.request("save-chart", data)
                    path = Path(result["path"])
                    self.assertEqual(path.parent, db.output_folder("FAX999", "lot-chart"))
                    self.assertEqual(path.read_bytes(), expected)
                    self.assertNotEqual(api.request("save-chart", data)["path"], str(path))
            outputs = db.catalog(key="FAX999")["outputs"]
            self.assertEqual(len(outputs), 4)
            self.assertEqual(outputs[0]["wafers"], [7])
            self.assertTrue(db.output_file(outputs[0]["id"]).is_file())

    def test_saving_opens_the_folder_once_and_never_fails_the_save(self):
        with tempfile.TemporaryDirectory() as folder:
            db, scope = self.database(folder)
            api = DesktopAPI()
            data = {"format": "svg", "content": SVG, "filename": "Chart", **scope}
            with patch("app.LOT_DB", db), patch("app.show_in_folder") as show:
                api.request("save-chart", data)
                show.assert_not_called()  # No desktop window.
                api._window = object()
                result = api.request("save-table", {"sheets": [{"name": "A", "rows": [[1]]}], **scope})
                show.assert_called_once_with(result["path"])
                show.side_effect = OSError("no shell")
                self.assertTrue(Path(api.request("save-chart", data)["path"]).is_file())
                show.reset_mock()
                self.assertIn("bridge_error", api.request("save-chart", {**data, "wafers": [8]}))
                show.assert_not_called()

    def test_a_file_deleted_in_explorer_can_be_exported_again(self):
        with tempfile.TemporaryDirectory() as folder:
            db, scope = self.database(folder)
            data = {"format": "svg", "content": SVG, "filename": "Chart", **scope}
            with patch("app.LOT_DB", db):
                first = DesktopAPI().request("save-chart", data)["path"]
                Path(first).unlink()
                self.assertEqual(DesktopAPI().request("save-chart", data)["path"], first)
            self.assertEqual(len(db.catalog(key="FAX999")["outputs"]), 1)

    def test_charts_go_to_lot_category_and_item_folders(self):
        with tempfile.TemporaryDirectory() as folder:
            db, scope = self.database(folder)
            with patch("app.LOT_DB", db):
                result = DesktopAPI().request("save-chart", {"format": "svg", "content": SVG, "filename": "TNO110 Box plot 0.9 V",
                    "category": "ISB", "item": "../ISB: VDD/VDDC ", **scope})
            path = Path(result["path"])
            self.assertEqual(path.relative_to(Path(folder) / "Database" / "Output").as_posix(),
                             "FAX999/ISB/_ISB_ VDD_VDDC/TNO110 Box plot 0.9 V.svg")
            self.assertFalse([path for path in Path(folder).rglob("*.svg") if not path.is_relative_to(db.charts)])
            self.assertEqual(db.output_file(db.catalog(key="FAX999")["outputs"][0]["id"]), path.resolve())

    def test_folder_names_are_safe_on_windows(self):
        self.assertEqual([folder_name(text) for text in ("..", "", "CON", "nul.txt", " a\n b. ", "x" * 99)],
                         ["Other", "Other", "_CON", "_nul.txt", "a b", "x" * 60])

    def test_table_export_keeps_values_colors_and_formats(self):
        sheets = [{"name": "Map/1", "title": "Map", "note": "µA", "decimal": True, "heads": 1, "rows": [
                      ["Lot", {"v": "X", "bold": True}], ["=1+1", 12.345], [None, {"v": .5, "percent": True}],
                      [{"v": .6, "places": 2, "fill": "#183766", "ink": "#ffffff"}, .0123]]},
                  {"name": "map_1", "rows": [[7]]}]
        with tempfile.TemporaryDirectory() as folder:
            db, scope = self.database(folder)
            with patch("app.LOT_DB", db):
                result = DesktopAPI().request("save-table", {"sheets": sheets, "filename": "Tables", "category": "FBC", "item": "Scan0", **scope})
            path = Path(result["path"])
            self.assertEqual(path.parent, db.output_folder("FAX999", "lot-chart", "FBC", "Scan0"))
            book = load_workbook(path)
            page = book["Map_1"]
            self.assertEqual([[cell.value for cell in row] for row in page["A4:B7"]],
                             [["Lot", "X"], ["=1+1", 12.345], [None, .5], [.6, .0123]])
            self.assertEqual(page["A5"].data_type, "s")
            self.assertEqual([page[cell].number_format for cell in ("B5", "B6", "A7", "B7")], ["#,##0.0", "0.00%", "#,##0.00", "General"])
            self.assertEqual(page["A7"].fill.fgColor.rgb, "FF183766")
            self.assertEqual(len(book.sheetnames), 2)
            book.close()

    def test_empty_or_unknown_table_exports_are_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            db, scope = self.database(folder)
            with patch("app.LOT_DB", db):
                self.assertIn("bridge_error", DesktopAPI().request("save-table", {"sheets": [], **scope}))
                self.assertIn("bridge_error", DesktopAPI().request("save-table", {"sheets": [{"name": "A", "rows": [[1]]}], **scope, "wafers": [8]}))
            self.assertFalse(db.charts.exists())

    def test_missing_scope_does_not_write(self):
        with patch("app.NamedTemporaryFile") as temporary:
            self.assertIn("bridge_error", DesktopAPI().request("save-chart", {"format": "svg", "content": SVG}))
            temporary.assert_not_called()

    def test_write_failure_preserves_existing_file_and_cleans_temp(self):
        with tempfile.TemporaryDirectory() as folder:
            db, scope = self.database(folder)
            path = db.output_folder("FAX999", "lot-chart") / "image.svg"
            path.parent.mkdir(parents=True)
            path.write_text("original")
            with patch("app.LOT_DB", db), patch("app.Path.replace", side_effect=OSError("disk error")):
                response = DesktopAPI().request("save-chart", {"format": "svg", "content": SVG, "filename": path.name, **scope})
            self.assertIn("disk error", response["bridge_error"])
            self.assertEqual(path.read_text(), "original")
            self.assertFalse(list(path.parent.glob(".sram-chart-*")))


if __name__=='__main__':
    unittest.main()
