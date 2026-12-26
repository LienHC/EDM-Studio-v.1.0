"""Exercise chart interactions with synthetic elements, without opening a database."""
from pathlib import Path
import shutil
import subprocess
import unittest


WEB = Path(__file__).resolve().parents[1] / "web"


def section(file, start, end):
    text = (WEB / file).read_text(encoding="utf-8")
    first = text.index(start)
    return text[first:text.index(end, first)]


@unittest.skipUnless(shutil.which("node"), "Node.js runs the UI checks")
class ChartInteractions(unittest.TestCase):
    def test_database_map_jump(self):
        self.check_js(section("lot.js", "const mapKinds=", "$('lot-to-maps').onclick=") +
                      section("lot.js", "async function jumpToMaps(", "const mapVersion=") + """
        const lotStageLabel=row=>'WT'+row.wt,lotName=row=>row.lot;
        const rows=[1,2].map(id=>({id,lot:'FAX000',wt:1,version:'EA'}));
        const query={kind:'CURRENT',tno:702};
        assert.equal(mapJumpReason(query,rows),'');
        assert.equal(mapJumpReason({...query,kind:'FBC'},rows),'');
        for(const kind of ['PIN','VMIN','FBC by BLK'])assert.ok(mapJumpReason({...query,kind},rows));
        assert.ok(mapJumpReason({kind:'CURRENT',tnos:[701,702]},rows));
        assert.ok(mapJumpReason(query,[rows[0],{...rows[1],wt:2}]));
        assert.ok(mapJumpReason(query,[rows[0],{...rows[1],version:'EB'}]));
        const s={shown:new Map(),stamp:1},dbMap={lotKeys:new Set(),revision:0},lotUnits={CURRENT:'nA'};
        const fields={'db-version':{},'db-index':{},'lot-index':{value:'CURRENT'}},$=id=>fields[id];
        const navigate=(page,opts)=>{assert.ok(opts.own);s.page=page;};
        const linkedChoice={keep(page){assert.equal(page,'maps');}};
        const window={scrollTo(){}};
        function loadDbMap(level,jump){
          assert.equal(level,'lots');
          assert.equal(jump.item,JSON.stringify([702,'CURRENT']));
          assert.equal(jump.unit,'nA');
          assert.equal(jump.stage,'WT1');
          dbMap.revision++;
          dbMap.result={};
        }
        jumpToMaps(query,rows).then(()=>{
          assert.deepEqual([...dbMap.selected],[1,2]);
          assert.deepEqual([...dbMap.lotKeys],['FAX000']);
          assert.equal(fields['db-version'].value,'"EA"');
          assert.equal(fields['db-index'].value,'CURRENT');
        }).catch(error=>{console.error(error);process.exitCode=1;});
        """)

    def test_wafers_survive_leaving_a_page_that_is_still_reading(self):
        self.check_js(section("lot.js", "const linkedChoice=", "// Sub-lots: wafers of one") + """
        const pageStore={get:()=>null},numericOrder=(a,b)=>a.localeCompare(b),lotName=row=>row.lot,stageMenuText=v=>v;
        const lotStageLabel=row=>'WT'+row.wt,mapVersion=()=>'EA',lotCardId=(lot,version)=>lot+version;
        const fields={'db-stage':{value:'WT1'},'db-version':{}},$=id=>fields[id],lotOptions=(field,_,value)=>{field.value=value;};
        const run=(id,lot)=>({id,lot,wafer:id,version:'EA',wt:1}),all=[run(1,'FAX000'),run(2,'FAX000'),run(3,'FAX001'),run(4,'FAX002')];
        let done;
        // Both pages: the wafers are listed only after the Lots have been read.
        const dbMap={lots:[1],lotKeys:new Set(),selected:new Set(),sources:[],details:new Map()};
        const mapRuns=()=>dbMap.sources;
        function loadDbMap(){
          dbMap.sources=[];dbMap.readingLots=true;
          return new Promise(resolve=>{done=()=>{
            dbMap.sources=all.filter(row=>dbMap.lotKeys.has(row.lot));dbMap.readingLots=false;resolve();};});
        }
        const lotState={lots:['FAX000','FAX001','FAX002'].map(lot=>({lot,version:'EA'})),selected:new Set(),waferChoices:new Map(),catalogCache:new Map()};
        const selectedLotCards=()=>lotState.lots.filter(card=>lotState.selected.has(lotCardId(card.lot,card.version)));
        function loadLotSelection(){
          lotState.readingLots=true;
          return new Promise(resolve=>{done=()=>{
            lotState.selectedSources=all.filter(row=>lotState.waferChoices.get(lotCardId(row.lot,row.version))?.has(row.wafer));
            lotState.readingLots=false;resolve();};});
        }
        let vmin={lots:new Set(['FAX000','FAX001']),rows:all.slice(0,3)};
        const refreshVmin={chosen:()=>({...vmin,scope:'Ver.EA · WT1'}),choose:({lots,rows})=>{vmin={lots:new Set(lots),rows:all.filter(row=>rows.some(own=>own.id===row.id))};}};
        const ids=()=>vmin.rows.map(row=>row.id),turn=()=>new Promise(setImmediate);
        (async()=>{
          for(const page of ['maps','lot']){
            linkedChoice.leave('vmin');
            const entering=linkedChoice.enter(page);
            await turn();
            linkedChoice.leave(page);            // Left before the Lots are read.
            await linkedChoice.enter('vmin');
            assert.deepEqual(ids(),[1,2,3],page);
            assert.equal(vmin.lots.size,2);
            done();await entering;
            await linkedChoice.enter(page);      // Back again, now complete.
            linkedChoice.leave(page);
            await linkedChoice.enter('vmin');
            assert.deepEqual(ids(),[1,2,3],page);
          }
          // A wafer taken away and a Lot opened while Maps reads are still the choice of the user.
          linkedChoice.leave('vmin');
          await linkedChoice.enter('maps');
          dbMap.selected.delete(2);dbMap.lotKeys.add('FAX002');
          void loadDbMap();
          linkedChoice.leave('maps');
          await linkedChoice.enter('vmin');
          assert.deepEqual(ids(),[1,3]);
          assert.deepEqual([...vmin.lots],['FAX000','FAX001','FAX002']);
          // Clearing the page also clears the others.
          done();
          await linkedChoice.enter('maps').catch(()=>{});
          dbMap.lotKeys.clear();dbMap.selected.clear();dbMap.sources=[];
          linkedChoice.leave('maps');
          await linkedChoice.enter('vmin');
          assert.deepEqual(ids(),[]);
        })().catch(error=>{console.error(error);process.exitCode=1;});
        """)

    def test_map_zoom_reflows_without_changing_export_columns(self):
        self.check_js("""
        function el(){
          return {dataset:{},append(...children){this.children=children;},setAttribute(k,v){this[k]=v;}};
        }
        const nodes=new Map();
        function $(id){
          if(!nodes.has(id))nodes.set(id,{...el(),id});
          return nodes.get(id);
        }
        class ResizeObserver{
          constructor(fn){this.resize=fn;}
          observe(grid){grid.resize=width=>{
            const before=grid.dataset.mapColumns;
            this.resize([{contentRect:{width}}]);
            assert.equal(grid.dataset.mapColumns,before);  // Not while the grid is measured.
            for(const run of frames.splice(0))run();
          };}
        }
        const frames=[],requestAnimationFrame=run=>frames.push(run);
        """ + section("lot.js", "const mapColumnsByView=", "function mapSheetActions(") + """
        const grid=el(),control=mapZoom(grid,'maps'),slider=control.children[0];
        assert.equal(mapZoom(grid,'maps'),control);
        for(let i=0;i<5;i++){
          slider.value=String(i);
          slider.oninput();
          assert.equal(grid.dataset.mapColumns,String(5-i));
          assert.equal(slider['aria-valuetext'],(5-i)+' per row');
        }
        slider.value='1';
        slider.oninput();
        grid.resize(720);
        assert.equal(grid.dataset.mapColumns,'3');
        grid.resize(0);
        grid.resize(1200);
        assert.equal(grid.dataset.mapColumns,'4');
        const next=el();
        mapZoom(next,'maps');
        assert.equal(next.dataset.mapColumns,'4');
        assert.equal($('vm-maps').dataset.mapColumns,'5');
        assert.equal(withMapExportLayout(grid,()=>grid.dataset.mapColumns),undefined);
        assert.equal(grid.dataset.mapColumns,'4');
        assert.throws(()=>withMapExportLayout(grid,()=>{throw Error('export');}),/export/);
        assert.equal(grid.dataset.mapColumns,'4');
        """)

    def test_zone_toggle_keeps_base_map_and_updates_export_labels(self):
        self.check_js(section("lot.js", "function zoneBorders(", "async function mapZones(") +
                      section("lot.js", "function mapZoneOverlay(", "function drawDbMap(") + """
        const el=(tag,text)=>({tag,text,style:{},children:[],
          append(...nodes){this.children.push(...nodes);},
          prepend(node){this.children.unshift(node);},
          remove(){this.removed=true;}});
        const exportSvgNode=(tag,attrs)=>({...el(tag),attrs});
        const document={createDocumentFragment:()=>el('fragment')};
        const zoneColors=['red','blue'],fixedNumber=(n,p)=>n.toFixed(p);
        const card={mapInfo:{lot:'FAX000',chips:[[0,0,2],[1,0,4],[2,0,null]]}};
        const pane={after(node){this.summary=node;}},base=el('rect');
        const svg={children:[base],append(layer){this.children.push(...layer.children);}};
        const paint=mapZoneOverlay(card,pane,svg,{step:30,left:12,x0:0,y0:0,factor:1,level:1});
        const config={names:['A','B'],lots:{FAX000:new Map([['0,0',0],['1,0',0],['2,0',1]])}};
        const looks=[['white',6],['black',4]];
        paint(config,looks);
        const first=pane.summary,shapes=svg.children.slice(1);
        assert.equal(first.children[1].children[2].text,'3.0');
        assert.equal(first.children[2].children[2].text,'—');
        assert.equal(card.mapInfo.zoneOf([0,0]),'A');
        assert.equal(shapes.filter(n=>n.tag==='rect').length,3);
        assert.ok(shapes.some(n=>n.tag==='line'));
        paint({...config,names:['C','D']},looks);
        assert.ok(first.removed&&shapes.every(node=>node.removed));
        assert.equal(card.mapInfo.zoneOf([0,0]),'C');
        paint(null,null);
        assert.ok(pane.summary.removed);
        assert.equal(card.mapInfo.zoneOf,undefined);
        assert.deepEqual(svg.children.filter(n=>!n.removed),[base]);
        """)

    def test_map_reads_keep_order_and_ignore_obsolete_results(self):
        self.check_js(section("lot.js", "async function readSelectedMaps(", "async function compareMaps(") + """
        const selected=[1,2,3,4].map(id=>({id}));
        const dbMap={cache:new Map(),pending:new Map(),revision:1,
          series:[1,2,3].map(source=>({source,tno:701,kind:'CURRENT'}))};
        const loadingMaps=()=>{},requests=[];
        const api=(action,{source})=>new Promise((resolve,reject)=>{
          requests.push({source,resolve:()=>resolve({value:source}),reject});
        });
        const read=()=>readSelectedMaps(selected,701,'CURRENT',dbMap.revision);
        const deadline=setTimeout(()=>{throw Error('Unresolved map read');},3000);
        (async()=>{
          const old=read();
          dbMap.revision++;
          const next=read();
          assert.deepEqual(requests.map(r=>r.source),[1,2]);
          requests[1].resolve();
          await new Promise(setImmediate);
          assert.equal(requests[2].source,3);
          requests[2].resolve();
          requests[0].resolve();
          await old;
          assert.deepEqual((await next).map(r=>r.value),[1,2,3,undefined]);
          await read();
          assert.equal(requests.length,3);
          dbMap.cache.clear();
          const obsolete=read();
          dbMap.revision++;
          requests[3].resolve();
          requests[4].resolve();
          await obsolete;
          assert.equal(dbMap.cache.size,0);
          const retry=read();
          requests[5].reject(new Error('read failed'));
          await assert.rejects(retry,/read failed/);
          requests[6].resolve();
          await new Promise(setImmediate);
          assert.equal(dbMap.pending.size,0);
          const fresh=readSelectedMaps(selected.slice(0,1),701,'CURRENT',dbMap.revision);
          requests[7].resolve();
          assert.equal((await fresh)[0].value,1);
        })().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>clearTimeout(deadline));
        """)

    def check_js(self, script):
        result = subprocess.run(["node", "-"], input=("const assert=require('node:assert/strict');\n"+script).encode(),
                                capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr.decode())

    def test_hover_and_chart_replacement(self):
        self.check_js(section("lot.js", "const seriesFocus=", "const lotSets=") +
                      section("lot.js", "function swapChart(", "const lotTitleKey=") + """
        const group=i=>({dataset:{series:String(i)},classList:{toggle(k,on){this[k]=on;}}});
        let scans=0;
        const chart={...group(0),groups:[group(0),group(1)],
          querySelectorAll(){scans++;return this.groups;},replaceChildren(...nodes){this.groups=nodes;}};
        for(let i=0;i<1000;i++)focusSeries(chart,i%2?'0':0);
        assert.equal(scans,1);
        assert.equal(chart.groups[0].classList.hot,true);
        focusSeries(chart,1);
        assert.equal(chart.groups[0].classList.hot,false);
        swapChart(chart,{hasAttribute:()=>false,childNodes:[group(1)]});
        assert.equal(chart.classList['lot-focus'],false);
        focusSeries(chart,1);
        assert.equal(chart.groups[0].classList.hot,true);
        focusSeries(chart,null);
        assert.equal(chart.groups[0].classList.hot,false);
        """)

    def test_sweep_line_is_cut_at_the_axis_maximum(self):
        self.check_js(section("lot.js", "function linesBelow(", "function lotGroupPlot(") + """
        // Smaller y is higher; the axis ends at y 10.
        assert.deepEqual(linesBelow([[0,30],[10,20],[20,10]],10),[[[0,30],[10,20],[20,10]]]);
        assert.deepEqual(linesBelow([[0,30],[10,20]],-Infinity),[[[0,30],[10,20]]]);
        assert.deepEqual(linesBelow([[0,20],[10,0],[20,20]],10),[[[0,20],[5,10]],[[15,10],[20,20]]]);
        assert.deepEqual(linesBelow([[0,0],[10,5]],10),[]);
        assert.deepEqual(linesBelow([[0,20]],10),[]);
        """)

    def test_legend_widths_and_svg_updates(self):
        self.check_js(section("app.js", "function alignLegends(", "function chartLegend(") + """
        const row=(a,b)=>({offsetWidth:100,children:[a,b].map((width,i)=>({
          offsetTop:i*20,style:{},getBoundingClientRect:()=>({width})}))});
        const rows=[row(10,20),row(40,30)];
        const widths=()=>rows.map(row=>row.children.map(item=>item.style.minWidth));
        alignLegends(rows,false);
        assert.deepEqual(widths(),[['20px','20px'],['40px','40px']]);
        alignLegends(rows,true);
        assert.deepEqual(widths(),[['40px','30px'],['40px','30px']]);
        let changed,queries=0;
        class MutationObserver {constructor(fn){changed=fn;} observe(){}}
        class ResizeObserver {observe(){}}
        keepLegendsAligned({querySelectorAll(){queries++;return rows;}},false);
        changed([{target:{closest:()=>true}}]);
        assert.equal(queries,0);
        changed([{target:{closest:()=>null}}]);
        assert.equal(queries,1);
        """)
