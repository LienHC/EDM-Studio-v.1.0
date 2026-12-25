"""Fail Tree on simulated chips whose defect is known. See known_lot.py."""
from pathlib import Path
from random import Random
import subprocess
import sys
from shutil import which
from unittest import TestCase, main, skipUnless

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1])]
import fail_tree
import known_lot
import split_overview


class KnownAnswerTests(TestCase):
    def test_every_defect_is_named(self):
        """The shares found with 48 wafers were 100 % for most defects and 81 to 93 % for a particle."""
        found = known_lot.score(known_lot.check(6, seed=21))
        self.assertEqual(found.keys(), known_lot.ANSWERS.keys())
        for kind, (chips, share, other) in found.items():
            with self.subTest(kind, chips=chips, other=other):
                self.assertGreaterEqual(share, .6 if kind == "particle" else .85)

    def test_the_recipe_behind_the_defect_is_found_and_no_other(self):
        """V2 makes writing weak. The recipes of CD and a second kind of defect have nothing to do with it."""
        wafers, volt, size = range(1, 17), ["V1", "V2"] * 8, ["C1", "C1", "C2", "C2"] * 4
        rows = known_lot.check(16, seed=5, rates=lambda wafer: {"weak write": .02 + .2 * (wafer % 2 == 0), "cell short": .05})
        share = lambda cause: [{"lot": "FAX000", "wafer": wafer, "level": 100 * sum(own == wafer and name == cause for own, _, name in rows) / 64} for wafer in wafers]
        tables = {"FAX000": [{"name": "VT", "values": volt + [""] * 9}, {"name": "CD", "values": size + [""] * 9}]}
        result = split_overview.overview(tables, [share("soft-write"), share("hard-single")], together=True)
        cells = {row["layer"]: [cell["result"] for cell in row["cells"]] for row in result["rows"]}
        self.assertEqual(cells, {"VT": ["higher", "unclear"], "CD": ["unclear", "unclear"]})
        effect = next(row for row in result["rows"] if row["layer"] == "VT")["cells"][0]
        self.assertTrue(effect["low"] < 20 < effect["high"], effect)


@skipUnless(which("node"), "node is not installed")
class YieldLossTests(TestCase):
    def test_every_chip_counts_once(self):
        source = (Path(__file__).resolve().parents[1] / "web/tree.js").read_text(encoding="utf-8")
        text = source[source.index("function lossOf("):source.index("// Fail Tree: every failing chip goes")]
        code = text + """
const chips=[8,8,8,9,9,10].map(cat=>({cat})),plain=lossOf(chips,200,chip=>chip.cat),better=lossOf(chips,200,chip=>chip.cat,new Map([[8,50],[9,100]]));
const near=(a,b)=>{if(Math.abs(a-b)>1e-9)throw new Error(a+' '+b);};
near(plain.now,97);near(plain.loss,3);near(plain.after,97);near(plain.rows.reduce((sum,row)=>sum+row.loss,0),3);near(plain.rows.at(-1).running,1);
if(plain.rows.map(row=>row.key).join()!=='8,9,10')throw new Error('order');
near(better.after,97+.75+1);near(lossOf(chips,200,chip=>chip.cat,new Map([[8,100],[9,100],[10,100]])).after,100);
"""
        subprocess.run(["node", "-e", code], check=True, capture_output=True, text=True)


@skipUnless(which("node"), "node is not installed")
class LegendTests(TestCase):
    def test_lots_get_short_names_that_differ(self):
        source = (Path(__file__).resolve().parents[1] / "web/lot.js").read_text(encoding="utf-8")
        code = source[source.index("function shortLots("):source.index("// Wafers of one Lot share its hue")] + """
const same=(lots,want)=>{const got=[...shortLots(lots).values()].join();if(got!==want)throw new Error(got);};
same(['FAX000','FAX006','FAX000'],'X00,X06');
same(['FAX000','FAX100','FAX006'],'X000,X100,X06');
same(['FAX000','FBX000'],'FAX000,FBX000');
same(['FAX000','X00','My split'],'X000,X00,My split');
"""
        subprocess.run(["node", "-e", code], check=True, capture_output=True, text=True)


@skipUnless(which("node"), "node is not installed")
class ItemMenuTests(TestCase):
    def test_every_page_lists_the_same_tests_under_an_index(self):
        source = (Path(__file__).resolve().parents[1] / "web/lot.js").read_text(encoding="utf-8")
        code = source[source.index("const menuCats="):source.index("function fillItemMenu(")] + source[source.index("const itemMenuOrder="):source.index("function toggleCard(")] + """
const same=(got,want)=>{if(JSON.stringify(got)!==JSON.stringify(want))throw new Error(JSON.stringify(got));};
const cats=['-','Power pin','Fail Bit Count','Vmin','Current'],listed=index=>cats.filter(cat=>['CURRENT','FBC','VMIN','PIN','FBC by BLK'].some(kind=>inItemIndex(index,kind,cat)));
same(listed('all'),['Fail Bit Count','Current']);same(listed('CURRENT'),['Current']);same(listed('FBC'),['Fail Bit Count']);
same([inItemIndex('all','FBC','Current'),inItemIndex('all','FBC','-')],[false,false]);
const fa={rows:[{tno:1,name:'Scan0',test_cat:'Fail Bit Count'},{tno:2,name:'Pass',test_cat:'-'},{tno:3,name:'ISB',test_cat:'Current'}]};
const ea={rows:[{tno:1,name:'scan0 '},{tno:2,name:'Pass'},{tno:3,name:'Other test'}]},of=testCats(ea,[ea,fa]);
same([of(1,'FBC'),of(2,'FBC'),of(3,'FBC'),of(9,'CURRENT'),testCats(undefined,[fa])(1,'CURRENT')],['Fail Bit Count','-','Fail Bit Count','Current','Current']);
same(testCats({rows:[{tno:1,name:'Scan0',test_cat:'-'}]},[fa])(1,'FBC'),'-');
same(itemMenuText(430,{name:'Scan4N',vdd:.9,vddc:.72,vddit:.9},'FBC'),'TNO 430 · Scan4N · 0.72 V');
same(itemMenuText(110,{name:'ISB',vdd:.9,vddc:.9,vddit:.9},'CURRENT'),'TNO 110 · ISB · 0.90 V');
same(itemMenuText(110,{name:'ISB',vdd:.9,vddc:1.035,vddit:null},'CURRENT'),'TNO 110 · ISB · 0.90 / 1.035 / — V');
same(itemMenuText(7,undefined,'FBC'),'TNO 7');
same([itemMenuGroup('ISB Judge','CURRENT'),itemMenuGroup('Scan0','FBC'),itemMenuGroup('Other','FBC',false)],['Current · ISB Judge','Scan0','Not in the Test Flow']);
same(groupedItems([{group:'a',n:1},{group:'b',n:2},{group:'a',n:3}]).map(row=>row.n),[1,3,2]);
"""
        subprocess.run(["node", "-e", code], check=True, capture_output=True, text=True, encoding="utf-8")


if __name__ == "__main__":
    main()
