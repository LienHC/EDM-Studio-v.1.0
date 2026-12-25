"""Guard English-owned UI text; source data and user names are not translated."""
from pathlib import Path
import re
import unittest

ROOT=Path(__file__).resolve().parents[1]


class TestEnglishInterface(unittest.TestCase):
    def test_owned_runtime_text_contains_no_chinese(self):
        for name in ('web/index.html','web/app.js','web/lot.js','web/yield.js','web/vmin.js','web/fbm.js','web/correlation.js','web/margin.js','margin_workspace.py','sram_margin.py','wat_data.py','web/chain.js','web/tree.js','web/report.js','wafer_report.py','web/recipe-tree.js','fail_chain.py','fail_tree.py','fail_logic.py','correlation_workspace.py','split_model.py','split_readings.py','split_overview.py','web/split.js','split_table.py','split_compare.py','fbm_workspace.py','fbm_changes.py','data_folder.py','app.py','engine.py',
                     'exports.py','vmin_workspace.py','vmin_excel.py','workbook_settings.py'):
            with self.subTest(name=name):
                self.assertIsNone(re.search(r'[\u3400-\u9fff]',(ROOT/name).read_text(encoding='utf-8')))
        self.assertIn('lang="en"',(ROOT/'web/index.html').read_text(encoding='utf-8'))

    def test_blk_maps_share_one_order(self):
        # BLK 0 at the top left, then down the column. Only app.js knows where a BLK stands.
        app=(ROOT/'web/app.js').read_text(encoding='utf-8')
        self.assertIn('blkColumn=blk=>blk>>4,blkRow=blk=>blk&15,blkAt=(column,row)=>column*16+row',app)
        for path in (ROOT/'web').glob('*.js'):
            if path.name!='app.js':
                with self.subTest(name=path.name):
                    self.assertIsNone(re.search(r'blk\s*(%\s*16|>>\s*4|&\s*15|/\s*16)',path.read_text(encoding='utf-8')))


if __name__=='__main__':
    unittest.main()
