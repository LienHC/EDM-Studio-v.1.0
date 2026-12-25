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
        code = source[source.index("function shortLots("):source.index("// An OKLCH color as hex")] + """
const same=(lots,want)=>{const got=[...shortLots(lots).values()].join();if(got!==want)throw new Error(got);};
same(['FAX000','FAX006','FAX000'],'X000,X006');
same(['FAX000','FAX100','FAX006'],'X000,X100,X006');
same(['FAX000','FBX000'],'FAX000,FBX000');
same(['FAX000','X000','My split'],'FAX000,X000,My split');
if([...shortLots(['FAX000','ABC123'],new Set(['ABC123'])).values()].join()!=='X000,ABC123')throw new Error('typed');
"""
        subprocess.run(["node", "-e", code], check=True, capture_output=True, text=True)


@skipUnless(which("node"), "node is not installed")
class WaferColorTests(TestCase):
    def test_wafers_of_a_lot_are_easy_to_tell_apart(self):
        source = (Path(__file__).resolve().parents[1] / "web/lot.js").read_text(encoding="utf-8")
        code = source[source.index("function vividColor("):source.index("// Gaussian, ECDF and Sigma can show")] + """
const lab=hex=>{const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  const [l,m,s]=[.4122214708*r+.5363325363*g+.0514459929*b,.2119034982*r+.6806995451*g+.1073969566*b,.0883024619*r+.2817188376*g+.6299787005*b].map(Math.cbrt);
  return [.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s];};
const far=(a,b)=>Math.hypot(...lab(a).map((v,i)=>v-lab(b)[i]));
for(const [count,least,near] of [[2,.2,.2],[5,.11,.15],[8,.055,.15],[12,.06,.14],[25,.04,.13]]){
  const own=Array.from({length:count},(_,at)=>waferTone(at,count,0,1));
  for(const mark of ['#1565d8','#d32f2f'])if(own.some(color=>far(color,mark)<.07))throw new Error('too close to '+mark+' '+count);
  if(!own.every(color=>/^#[0-9a-f]{6}$/.test(color)))throw new Error(own.join());
  own.forEach((a,i)=>own.forEach((b,j)=>{if(i<j&&far(a,b)<(j===i+1?near:least))throw new Error([count,i,j,a,b,far(a,b)].join(' '));}));
}
const all=[0,1,2].flatMap(lot=>Array.from({length:25},(_,at)=>waferTone(at,25,lot,3)));
if(new Set(all).size!==75)throw new Error('three Lots');
"""
        done = subprocess.run(["node", "-e", code], capture_output=True, text=True, encoding="utf-8")
        self.assertEqual(done.returncode, 0, done.stderr)


@skipUnless(which("node"), "node is not installed")
class SeveralTypesTests(TestCase):
    def test_every_type_of_a_chip_gets_a_letter_up_to_three(self):
        source = (Path(__file__).resolve().parents[1] / "web/app.js").read_text(encoding="utf-8")
        code = source[source.index("const failureTypes="):source.index("function failureKey(")] + """
const same=(names,want)=>{
  const {parts,more}=typeParts(names.map(name=>failureTypes.findIndex(type=>type[0]===name))),got=parts.map(([letter])=>letter).join('')+(more?'+':'');
  if(got!==want)throw new Error(got+' '+want);
};
same(['1-Bit','2-Bits (V)'],'1V');same(['1-Bit','BL Whole','WL Partial'],'1BW');same(['1-Bit','BL Partial','Others'],'1BX');
same(['BL Whole','BL Scattered'],'B');same([],'');same(['1-Bit','2-Bits (V)','2-Bits (H)'],'1VH');
same(['1-Bit','2-Bits (V)','BL Whole','WL Whole'],'VBW+');same(['1-Bit','4-Bits','Huge-Bits','Others','WL Whole'],'4GW+');
if(typeParts([11,3,1]).parts[1][1]!==1)throw new Error('the first part of a line gives the color');
"""
        subprocess.run(["node", "-e", code], check=True, capture_output=True, text=True, encoding="utf-8")


@skipUnless(which("node"), "node is not installed")
class PickerStateTests(TestCase):
    def test_all_and_clear_show_none_some_and_all(self):
        source = (Path(__file__).resolve().parents[1] / "web/lot.js").read_text(encoding="utf-8")
        code = source[source.index("function markChoice("):source.index("// The 25 wafers of a Lot share one line")] + """
const button=name=>({kept:{'aria-label':name},setAttribute(key,value){this.kept[key]=value;},getAttribute(key){return this.kept[key];}});
const same=(chosen,total,want)=>{
  const all=button('Select all'),clear=button('Clear');
  markChoice(all,clear,chosen,total);
  const got=[all.kept['aria-pressed'],clear.kept['aria-pressed'],all.title].join();
  if(got!==want)throw new Error(got);
};
same(0,25,'false,true,Select all');same(3,25,'mixed,false,Select all · 3 of 25 chosen');same(25,25,'true,false,Select all');
same(1,1,'true,false,Select all');same(0,0,'false,false,Select all');
"""
        subprocess.run(["node", "-e", code], check=True, capture_output=True, text=True, encoding="utf-8")


@skipUnless(which("node"), "node is not installed")
class ItemMenuTests(TestCase):
    def test_every_page_lists_the_same_tests_under_an_index(self):
        source = (Path(__file__).resolve().parents[1] / "web/lot.js").read_text(encoding="utf-8")
        code = "const s={};" + source[source.index("const menuCats="):source.index("function fillItemMenu(")] + source[source.index("const itemMenuOrder="):source.index("function toggleCard(")] + """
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
same(itemMenuText(500,{name:'Scan0',vddc:1.2,type:'Function (Typ+10%)'},'FBC'),'TNO 500 · Scan0 · 1.20 V · Function (Typ+10%)');
const amp=(tno,name,volts,type='ISB Monitor')=>({tno,entry:{name,type,vdd:volts,vddc:volts,vddit:volts}});
const sweeps=currentSweeps([amp(1,'ISB VDDIT',.9),amp(2,'ISB VDD',.9),amp(3,'ISB VDDC',.9),amp(4,'ISB VDDC Scan0',.9),amp(5,'ISB VDDC Scan1',.9),amp(6,'ISB VDDC',1.035),amp(7,'ISB_VDDC',1.5,'ISB Monitor1'),
  amp(8,'ISB VDDC(Pre_2)',.99,'ISB Judge'),amp(9,'ISB VDDC',.81,'ISB Judge'),amp(10,'ISB VDDC',.81,'ISB Judge'),amp(11,'ISB VDDC+VDD',.99,'ISB Judge'),amp(12,'ISB VDDC (Post_2)-(Pre_2)',null,'Delta ISB'),{tno:13}]);
same(sweeps.map(({text,steps})=>[text,steps.map(step=>step.tno)]),[['ISB_VDDC · ISB Monitor · 1.50 to 0.90 V · 3 tests',[7,6,3]],['ISB_VDDC · ISB Judge · 0.99 to 0.81 V · 2 tests',[8,9]],
  ['ISB_VDDC · Patterns · ISB Monitor · 0.90 V · 3 tests',[3,4,5]]]);
same(sweeps[2].steps.map(step=>step.name),['No pattern','Scan0','Scan1']);
const bits=tno=>({tno,entry:{name:'Scan0'}}),fbc=failBitSweeps([['Function · Scan0',false,'shared',[[5,1.2],[6,.9],[7,.81]]],['Scan0 Monitor',true,'reset',[[1,1.2],[2,1.035]]],['Scan1 Monitor',true,'reset',[[3,1.2],[4,.9]]]],[1,2,3,5,7].map(bits));
same(fbc.map(({group,text,steps})=>[group,text,steps.map(step=>step.tno)]),[['Sweep · AFM Reset before every step','Scan0 · 1.20 to 1.035 V · 2 tests',[1,2]],
  ['Sweep · no AFM Reset, with fails of other patterns','Scan0 · 1.20 to 0.81 V · 2 tests',[5,7]]]);
const family=(kind,...names)=>names.map(name=>itemFamily(name,kind));
same(family('CURRENT','ISB VDDIT','ISB VDDIT(Pre_1)','ISB_VDD','ISB VDDC After Function','ISB VDDC Scan0','ISB VDDC+VDD','ISB VDD (Post_3)-(Pre_3)','[DC STR] ISB Stress time 10s'),
  ['ISB_VDDIT','ISB_VDDIT','ISB_VDD','ISB_VDDC','ISB_VDDC','Other','ISB_VDD','Other']);
same(family('FBC','Scan4N CKBD #0000','Scan4N CKBD#0000','Scan4N pBL W-0.56/R with RAS 1.035v','Scan0 pBL R with RAS 1.035v/W_1.035v','CKBD Retention test (20ms) drop to 0.58v','MarchC/March10N#55AA','[AC STR] Scan4N loop','Scan0 at 0.9V',''),
  ['Scan4N CKBD#0000','Scan4N CKBD#0000','pBL Write','pBL Read','Retention','MarchC/March10N#55AA','Stress','Scan0 at','Other tests']);
same(itemMenuRow(9,undefined,'FBC',undefined,false),{family:'Not in the Test Flow',group:'Not in the Test Flow',text:'TNO 9'});
const cat='Fail Bit Count',afm=afmSections({rows:[{tno:1,test_cat:cat},{tno:2,test_cat:cat,afm_reset:true},{tno:9,test_cat:'Vmin'},{tno:3,test_cat:cat,afm_reset:true},{tno:8,test_cat:'-'},{tno:7,test_cat:cat},{tno:5,test_cat:cat}]});
same([1,2,9,3,7,5,8].map(afm),['','','',...Array(3).fill(' · no AFM Reset, TNO 3 to 5'),'']);
same(afmSections({rows:[{tno:1,test_cat:cat},{tno:2,test_cat:cat}]})(1),'');same(afmSections(undefined)(1),'');
same(['FBC','CURRENT'].map(kind=>itemMenuRow(3,{name:kind==='FBC'?'Scan1':'ISB VDD'},kind,afm).group),['Scan1 · no AFM Reset, TNO 3 to 5','Current · ISB_VDD']);
same(groupedItems([{family:'a',n:1},{family:'b',n:2},{family:'a',n:3}]).map(row=>row.n),[1,3,2]);
"""
        subprocess.run(["node", "-e", code], check=True, capture_output=True, text=True, encoding="utf-8")


if __name__ == "__main__":
    main()
