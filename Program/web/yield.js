const refreshYield = (() => {
'use strict';
const $=id=>document.getElementById('yt-'+id), fmt=n=>String(n).padStart(2,'0');
const pct=(n,d)=>!d?"—":(100*n/d).toFixed(1)+'%';
// Excel cells keep the full ratio behind the one decimal on screen.
const exact=(n,d)=>d?' data-value="'+n/d+'"':'';
const escapeLot=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const voltage=v=>v==null?'—':v.toLocaleString('en-US',{minimumFractionDigits:3,maximumFractionDigits:12,useGrouping:false});
const failColumns=[
 [10,'O/S'],[11,'Leak'],[15,'ISB\nVDDIT'],[17,'ISB\nVDD'],[16,'ISB\nVDDC'],
 [14,'Reg./SWT'],[9,'1.20v/1.035v'],[8,'0.99 V'],[7,'0.90 V'],[6,'0.81 V'],[5,'0.765 V'],
 [19,'Reten.'],[18,'March'],[13,'After FCN ISB'],[12,'13.6 mA'],
];
const naturalColumns=[[1,'≤ 3.4 mA'],[2,'> 3.4 mA']];
const repairColumns=[[3,'≤ 3.4 mA'],[4,'> 3.4 mA']];
const colors={1:'#c7eee1',2:'#88d8c2',3:'#ffd6ab',4:'#ffb56d',5:'#ffebae',6:'#ffdd81',7:'#ffca66',8:'#ffb850',9:'#cf3b50',10:'#ac9bcc',18:'#ff9954',0:'#c7d0db'};

const accent=i=>'style="--accent:'+lotTone(i)+'"';
const active=new Set(), chosen=new Set();
// Lot IDs typed by the user are escaped in the tables of this page, but not in its buttons.
const lotText=value=>value.replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');
let names={};
let sources=[], lots=[], group=[], mode='a', revision=0, report=null;
function draw(r){
 const xs=footprint.map(p=>p[0]), ys=footprint.map(p=>p[1]);
 const x0=Math.min(...xs), y0=Math.min(...ys);
 const width=54+42*(Math.max(...xs)-x0+1), height=38+42*(Math.max(...ys)-y0+1);
 const label=(x,y,v,fill='#254057',size=15)=>'<text text-anchor="middle" x="'+x+'" y="'+y+'" fill="'+fill+'" font-size="'+size+'">'+v+'</text>';
 let svg='<svg class="yt-map" font-family="Arial" font-size="15" font-weight="700" viewBox="0 0 '+width+' '+height+'">';
 for(const x of new Set(xs))svg+=label(65+(x-x0)*42,21,x);
 for(const y of new Set(ys))svg+=label(21,58+(y-y0)*42,y);
 const cells=new Map(r.dies.map(d=>[d.slice(0,2).join(),d[mode==='a'?2:3]]));
 const different=new Map(r.differing.map(([x,y,tno,fcntd])=>[x+','+y,[tno,fcntd]]));
 for(const [x,y] of footprint){
  const key=x+','+y, c=cells.get(key), blank=c===undefined;
  const fail=different.get(key);
  svg+='<g data-key="'+key+'"'+(fail?' data-fail-tno="'+fail[0]+'" data-fcntd="'+fail[1]+'"':'')+' transform="translate('+(45+(x-x0)*42)+' '+(32+(y-y0)*42)+')">'+
   '<rect width="40" height="40" rx="4" fill="'+(blank?'#f4f7fa':colors[c]||'#ccd9f6')+'"'+
   (blank?' stroke="#b5c6d6" stroke-dasharray="4 3"':'')+'/>'+
   (blank?'':label(20,28,c||'—',c===9?'white':'#102e43',23))+'</g>';
 }
 return svg+'</svg>';
}
let footprint=[];
const hardCats=[9], softCats=[5,6,7,8,18,19];
function stats(r){
 const counts=Array(61).fill(0), total=footprint.length;
 let pass=0,fail=0;
 for(const d of r.dies){
  const c=d[mode==='a'?2:3];
  counts[c]=(counts[c]||0)+1;
  if(c>=1&&c<=4)pass++;
  else if(c)fail++;
 }
 const base=r.dies.length?total:0;
 const sum=cats=>cats.reduce((n,cat)=>n+counts[cat],0);
 return {counts,total:base,pass,fail,hard:sum(hardCats),soft:sum(softCats),y:pct(pass,base)};
}
function summaryTable(id, title, headers, rows){
 const table=$(id);
 const caption=document.createElement('caption');
 caption.textContent=title;
 table.replaceChildren(caption);
 const head=table.createTHead().insertRow();
 for(const label of headers){
  const column=document.createElement('th');
  column.scope='col';
  column.textContent=label;
  head.append(column);
 }
 const body=table.createTBody();
 for(const cells of rows){
  const row=body.insertRow();
  for(const cell of cells){
   const node=row.insertCell();
   node.textContent=cell.text??cell;
   if(cell.text)node.dataset.value=cell.value;
  }
 }
 if(!rows.length){
  const empty=body.insertRow().insertCell();
  empty.colSpan=headers.length;
  empty.textContent='No qualifying dies';
 }
}
function countChart(id, groups){
 const chart=$(id);
 chart.replaceChildren();
 if(!groups.length){
  chart.textContent='No qualifying dies';
  return;
 }
 const maxCount=Math.max(...groups.map(g=>g.count));
 const axisTop=Math.ceil(maxCount/4)*4;
 const plot=document.createElement('div');
 plot.className='yt-bar-plot';
 const axis=document.createElement('div');
 axis.className='yt-bar-axis';
 for(let tick=4;tick>=0;tick--){
  const value=document.createElement('span');
  value.textContent=(axisTop*tick/4).toLocaleString();
  value.style.top=(100-25*tick)+"%";
  axis.append(value);
 }
 plot.append(axis);
 for(const group of groups){
  const column=document.createElement('div');
  column.className='yt-bar-column';
  column.setAttribute('aria-label',group.label+': '+group.count+' dies');
  const plotArea=document.createElement('div');
  plotArea.className='yt-bar-area';
  const bar=document.createElement('div');
  bar.className='yt-count-bar';
  bar.style.height=(100*group.count/axisTop)+'%';
  bar.title=group.label+' · '+group.count.toLocaleString()+' dies';
  const count=document.createElement('span');
  count.textContent=group.count.toLocaleString();
  bar.append(count);
  plotArea.append(bar);
  const label=document.createElement('span');
  label.className='yt-bar-label';
  label.textContent=group.label;
  column.append(plotArea,label);
  plot.append(column);
 }
 chart.append(plot);
}
function renderFirstFail(){
 const {total,patterns,voltages}=report.first_fail;
 const wafers=report.runs.length;
 $('first-fail-count').textContent=total.toLocaleString()+' dies with different BL=1 and BL=0 Cats and a confirmed first fail · '+wafers+' selected wafer runs';
 const counts=n=>[n.toLocaleString(),{text:pct(n,total),value:n/total}];
 summaryTable('fail-items','By Pattern',['Item Name','Dies','Share'],
  patterns.map(item=>[item.name,...counts(item.count)]));
 summaryTable('fail-voltages','By Test Voltage',['Voltage (V)','Dies','Share'],
  voltages.map(group=>[voltage(group.voltage),...counts(group.count)]));
 countChart('pattern-chart',patterns.map(({name,count})=>({label:name,count})));
 countChart('voltage-chart',voltages.map(group=>({label:voltage(group.voltage),count:group.count})));
}
// The yield table is sorted by the ratio of one column. The maps keep their own order.
const sorted={key:null,up:false};
let paintRows=()=>{};
const sortValue=(m,key)=>key==='fail'?m.fail:key==='pass'?m.pass:m.counts[key]??0;
function sortRows(rows,columns){
 if(!columns.includes(sorted.key))return rows;
 const share=r=>r.m.total?sortValue(r.m,sorted.key)/r.m.total:null;
 // Wafers without tested dies stay at the end. Equal ratios keep the wafer order.
 return [...rows].sort((a,b)=>{
  const x=share(a),z=share(b);
  return x===null||z===null?(x===null)-(z===null):sorted.up?x-z:z-x;
 });
}
const sortHead=(key,text)=>'<button type="button" class="yt-sort" data-sort="'+key+'">'+text+'</button>';
function render(){
 $('bl1').setAttribute('aria-pressed',mode==='a');
 $('bl0').setAttribute('aria-pressed',mode==='b');
 if(!report)return;
 $('map-tip').hidden=true;
 footprint=report.footprint;
 renderFirstFail();
 const rows=report.runs.map(r=>({...group.find(s=>s.id===r.id),...r,m:stats(r)}));
 const missing=rows.some(r=>r.m.counts[0]);
 const cls=cat=>cat<=2?'nat':cat<=4?'rep':'';
 // The highest fail ratio of each wafer is red, ties included.
 const look=(r,cat)=>cat<=4?'':!r.m.counts[cat]?' zero':r.m.counts[cat]===Math.max(...failColumns.map(([id])=>r.m.counts[id]))?' yt-top':'';
 const showRepair=mode==='a';
 const visibleColumns=[...failColumns,...naturalColumns,...(showRepair?repairColumns:[])];
 const bl=showRepair?'BL=1':'BL=0';
 $('yield').innerHTML='<thead><tr><th colspan="2">'+bl+' · Wafer</th><th colspan="'+failColumns.length+'">Fail Ratio</th><th class="nat" colspan="'+naturalColumns.length+'">Pass (Natural)</th>'+
  (showRepair?'<th class="rep" colspan="'+repairColumns.length+'">Repair</th>':'')+
  '<th colspan="'+(missing?3:2)+'">Summary</th></tr><tr><th rowspan="2">Lot ID</th><th rowspan="2">WfrID</th>'+
  visibleColumns.map(([cat])=>'<th class="'+cls(cat)+'">'+sortHead(cat,'C'+cat)+'</th>').join('')+
  (missing?'<th rowspan="2">'+sortHead(0,'Missing')+'</th>':'')+'<th rowspan="2">'+sortHead('fail','Fail %')+'</th><th rowspan="2">'+sortHead('pass','Yield')+'</th></tr><tr>'+
  visibleColumns.map(([cat])=>'<th class="'+cls(cat)+'"><span class="yt-name" role="button" tabindex="0" data-cat="'+cat+'"></span></th>').join('')+'</tr></thead><tbody></tbody>';
 const sortable=[...visibleColumns.map(([cat])=>cat),...(missing?[0]:[]),'fail','pass'];
 paintRows=()=>{
  for(const button of $('yield').querySelectorAll('.yt-sort')){
   const on=button.dataset.sort===String(sorted.key);
   button.dataset.way=on?sorted.up?'up':'down':'';
   button.title=on?sorted.up?'Low to high. Click for the wafer order.':'High to low. Click for low to high.':'Click to sort from high to low';
   button.parentElement.setAttribute('aria-sort',on?sorted.up?'ascending':'descending':'none');
  }
  $('yield').tBodies[0].innerHTML=sortRows(rows,sortable).map(r=>'<tr data-id="run'+r.id+'" '+accent(r.i)+'><td><span class="pill">'+r.lot+'</span></td><td>#'+r.label+'</td>'+
   visibleColumns.map(([cat])=>'<td class="'+cls(cat)+look(r,cat)+'"'+exact(r.m.counts[cat],r.m.total)+(mode==='a'&&cat>4&&r.m.counts[cat]?' data-trace="'+cat+'" title="Follow C'+cat+' in Fail Tree"':'')+'>'+pct(r.m.counts[cat],r.m.total)+'</td>').join('')+
   (missing?'<td class="warn"'+exact(r.m.counts[0],r.m.total)+'>'+pct(r.m.counts[0],r.m.total)+'</td>':'')+'<td'+exact(r.m.fail,r.m.total)+'>'+pct(r.m.fail,r.m.total)+'</td><td'+exact(r.m.pass,r.m.total)+'>'+r.m.y+'</td></tr>').join('');
 };
 paintRows();
 for(const [cat,name] of visibleColumns){
  const node=nameNode(cat), text=names[group[0].version]?.[cat]||name;
  node.textContent=text;
  node.title='Click to rename';
  node.setAttribute('aria-label','Rename C'+cat+': '+text);
 }
 drawMaps(rows);
 shownRows=rows;
 paintFind();
}

// Maps follow the Maps page: movable cards, one readout for all of them and one export.
const placed={order:[],pins:[]};
const catName=cat=>{
 const standard=[...failColumns,...naturalColumns,...repairColumns].find(column=>column[0]===cat)?.[1]??'';
 return (names[group[0].version]?.[cat]||standard).replaceAll('\n',' ');
};
const catText=cat=>cat===undefined?'Untested':!cat?'Missing':'C'+cat+' '+catName(cat);
const catColor=cat=>cat===undefined?'#f4f7fa':colors[cat]||'#ccd9f6';
const catOf=r=>new Map(r.dies.map(d=>[d.slice(0,2).join(),d[mode==='a'?2:3]]));
const plural=(n,word)=>n+' '+word+(n===1?'':'s');
const dieHint='';
let inspected=null;
function drawMaps(rows){
 const grid=$('maps'), shown=arrangeMaps(rows,placed,r=>r.id);
 const own={state:placed,keys:()=>rows.map(r=>r.id),changed(){$('reset-order').hidden=!mapsMoved(placed);}};
 grid.className='wm-grid';
 fitMaps(grid,[footprint]);
 grid.replaceChildren();
 inspected=null;
 const totals=new Map();
 for(const r of shown){
  const cats=catOf(r), name=r.lot+' #'+r.label;
  if(r.dies.length)for(const [x,y] of footprint){const cat=cats.get(x+','+y);totals.set(cat,(totals.get(cat)||0)+1);}
  const card=el('article',null,'card wm-tile'), head=el('div',null,'wm-tile-head'), title=el('div');
  card.id='yt-run'+r.id;
  card.dataset.source=r.id;
  card.style.setProperty('--accent',lotTone(r.i));
  title.append(el('strong',name),el('span',stageText(lotStageLabel(r))));
  const grip=mapGrip(name,shown.length);
  head.append(title,grip);
  makePinnable(grid,card,grip,own,r.id);
  const metrics=el('div',null,'wm-stats');
  for(const [label,value,look] of [['Yield',r.m.y],...(mode==='a'?[['Repair',r.m.counts[3]+r.m.counts[4],'repair']]:[]),
   ['Hard Fail',r.m.hard,'hard'],['Soft Fail',r.m.soft,'soft']]){
   const item=el('div');
   if(look)item.className='yt-'+look;
   item.append(el('span',label),el('b',value));
   metrics.append(item);
  }
  card.append(head,metrics);
  card.insertAdjacentHTML('beforeend',draw(r));
  if(r.warning)card.append(el('div','⚠ '+r.warning,'yt-warning'));
  const readout=el('div',dieHint,'wm-readout');
  card.append(readout);
  card.dieCats=cats;
  card.mapInfo={name:name+'  '+lotStageLabel(r),summary:'Yield '+r.m.y+'  Hard Fail '+r.m.hard+'  Soft Fail '+r.m.soft,run:r};
  makeDraggable(grid,card,head,grip,()=>saveMapOrder(grid,own),findDock(r.id));
  grid.append(card);
 }
 const legend=[...totals].sort((a,b)=>(a[0]||99)-(b[0]||99)), bl=mode==='a'?'BL=1':'BL=0';
 const bar=el('div',null,'wm-key card'), info=el('div',null,'wm-totals'), keys=el('div',null,'yt-cats');
 info.append(el('strong',plural(new Set(rows.map(r=>r.lot)).size,'lot')+' · '+plural(rows.length,'wafer')),el('span','Cat map · '+bl));
 for(const [cat,count] of legend){
  const item=el('span'), swatch=el('i');
  swatch.style.background=catColor(cat);
  item.append(swatch,catText(cat)+' · '+count.toLocaleString());
  keys.append(item);
 }
 const box=grid.querySelector('.yt-map').viewBox.baseVal, count=plural(rows.length,'wafer');
 const heading='Yield Map '+bl, context=$('scope').value+' · '+count;
 bar.append(info,keys,mapSheetActions({grid,width:box.width,height:box.height,heading,context,panel:catPanel(legend),
  // As many columns as the page shows now.
  get columns(){return getComputedStyle(grid).gridTemplateColumns.split(' ').length;},
  tables:()=>mapSheets(heading,context),
  resetId:'yt-reset-order',moved:mapsMoved(placed),reset(){placed.order=[];placed.pins=[];render();},
  scope:{lot_scopes:lotScopes(rows),category:'Yield',item:bl,filename:heading+' '+count}}));
 $('map-bar').replaceChildren(bar);
}
// Only the map under the pointer shows the die.
function inspect(die){
 if(die===inspected)return;
 const card=die.closest('.wm-tile'), before=inspected?.closest('.wm-tile'), [x,y]=die.dataset.key.split(',');
 inspected?.classList.remove('picked');
 if(before&&before!==card)before.querySelector('.wm-readout').textContent=dieHint;
 inspected=die;
 die.classList.add('picked');
 card.querySelector('.wm-readout').textContent='X '+x+'   Y '+y+'   ·   '+catText(card.dieCats.get(die.dataset.key));
}
// Cats and their die counts, for the title row of exported images.
function catPanel(legend){
 return room=>{
  const node=exportSvgNode('g',{'font-family':'Segoe UI, Arial, sans-serif','font-size':13,'font-weight':700});
  const pen=document.createElement('canvas').getContext('2d');
  pen.font='700 13px "Segoe UI", Arial, sans-serif';
  const limit=Math.min(room,760);
  let x=0, y=0, width=0;
  for(const [cat,count] of legend){
   const text=catText(cat)+' · '+count.toLocaleString(), size=Math.ceil(pen.measureText(text).width)+22;
   if(x&&x+size>limit){x=0;y+=22;}
   node.append(exportSvgNode('rect',{x,y:y+1,width:14,height:14,rx:3,fill:catColor(cat),stroke:'#9eafbd','stroke-width':.8}),
    exportSvgNode('text',{x:x+20,y:y+13,fill:'#17324d'},text));
   x+=size;
   width=Math.max(width,x);
   x+=16;
  }
  return {node,width,height:y+18};
 };
}
// Cat maps in the order on screen.
function catSheet(note,title){
 const runs=[...$('maps').children].map(card=>[card.mapInfo,card.mapInfo.run]).filter(([,r])=>r.dies.length);
 const maps=runs.map(([{name},r])=>{
  const cats=catOf(r);
  return {name,rows:sheetMap(footprint.map(([x,y])=>{
   const cat=cats.get(x+','+y);
   return [x,y,{v:cat===undefined?'':cat||'—',fill:catColor(cat),ink:cat===9?'#ffffff':'#102e43'}];
  }))};
 });
 return maps.length?[{name:'Cat Maps',title,note,map:true,rows:sheetMosaic(maps,4)}]:[];
}
function mapSheets(heading,note){
 const runs=[...$('maps').children].map(card=>card.mapInfo.run).filter(r=>r.dies.length);
 if(!runs.length)throw new Error('There are no maps to export.');
 const summary=[['Lot','Wafer','WT / Stage','Dies','Pass','Repair','Fail','Hard Fail (C9)','Soft Fail (C5–C8, C18–C19)','Missing','Yield']], data=[['Lot','Wafer','WT / Stage','X','Y','Cat','Item Name']];
 for(const r of runs){
  const about=[r.lot,'#'+r.label,lotStageLabel(r)], cats=catOf(r), {counts,total,pass,fail,hard,soft}=r.m;
  summary.push([...about,total,pass,counts[3]+counts[4],fail,hard,soft,counts[0],{v:total?pass/total:0,percent:true,places:1}]);
  for(const [x,y] of footprint){
   const cat=cats.get(x+','+y);
   data.push([...about,x,y,cat||'—',cat?catName(cat):catText(cat)]);
  }
 }
 return [...catSheet(note,heading),{name:'Summary',title:heading+' · Summary',note,heads:1,rows:summary},{name:'Data',title:heading+' · Data by die',note,heads:1,rows:data}];
}

// Long tables scroll in a box of their own until they are expanded. The choice is kept.
for(const id of ['table','first-fail']){
 const card=$(id),more=$(id+'-more'),key='studio.yield'+(id==='table'?'Table':'Fails');
 const frames=[...card.querySelectorAll('.scroll,.yt-summary-grid:not(.yt-chart-grid)>div')];
 let open=pageStore.get(key)==='true';
 const show=()=>{
  card.classList.toggle('yt-open',open);
  more.textContent=open?'▴ Collapse':'▾ Expand all';
  more.title=open?'Show the table in a small box again':'Show every row without scrolling inside the table';
  more.setAttribute('aria-expanded',String(open));
  if(!card.offsetHeight)return;
  // A table wider than the page still needs its own sideways scrolling.
  for(const frame of frames)frame.classList.toggle('yt-wide',frame.firstElementChild.offsetWidth>frame.clientWidth);
  more.hidden=!open&&frames.every(frame=>frame.scrollHeight<=frame.clientHeight+1);
 };
 // Headings of an expanded table that scrolls sideways cannot stick to the page, so they are moved along.
 const follow=()=>{
  for(const frame of frames){
   const head=frame.querySelector('thead');
   if(!head)continue;
   const box=frame.getBoundingClientRect(),shift=52-box.top;
   head.style.transform=open&&frame.classList.contains('yt-wide')&&shift>0&&box.height?'translateY('+Math.min(shift,box.height-head.offsetHeight*2)+'px)':'';
  }
 };
 addEventListener('scroll',follow,{passive:true});
 more.onclick=()=>{open=!open;pageStore.set(key,open);show();follow();};
 const sizes=new ResizeObserver(show);
 for(const frame of frames)sizes.observe(frame.firstElementChild);
 sizes.observe(card);
 show();
}

// The yield table, the maps and the first-fail tables on screen.
function yieldTables(){
 const bl=mode==='a'?'BL=1':'BL=0',note=$('scope').value+' · '+bl;
 const rows=report.runs.map(r=>({...group.find(s=>s.id===r.id),...r}));
 const sheets=[{name:'Yield Table',title:'Yield Table',note,heads:3,fixed:2,rows:sheetTable($('yield'))}];
 sheets.push(...catSheet(note,'Yield Map '+bl));
 for(const [id,name] of [['fail-items','First Fail by Pattern'],['fail-voltages','First Fail by Voltage']])
  if(report.first_fail.total)sheets.push({name,title:name+' · BL=1 vs. BL=0',note:$('first-fail-count').textContent,heads:1,rows:sheetTable($(id))});
 return [sheets,{lot_scopes:lotScopes(rows),category:'Yield',item:bl,filename:'Yield Table '+bl+' '+rows.length+(rows.length===1?' wafer':' wafers')}];
}
const exportYield=exportButton('Export Excel','Save the yield table, maps and first-fail tables as Excel tables',()=>{
 if(!report)throw new Error('Select lots and wafers first.');
 return saveTables(...yieldTables());
});
exportYield.id='yt-export';
$('switch').after(exportYield);

// Find similar fails: draw an area on one Cat map and rank every wafer of the Flow by how much its fails gather there.
let shownRows=[];
const find={open:false,ref:null,area:new Set(),cats:'all',all:false,found:null,compare:null,error:'',request:0,opened:0};
const findCats=()=>find.cats==='all'?null:find.cats==='hard'?hardCats:find.cats==='soft'?softCats:[Number(find.cats)];
const isFail=cat=>{const cats=findCats();return cats?cats.includes(cat):!!cat&&(cat<1||cat>4);};
const waferName=id=>{const row=group.find(s=>s.id===id);return row.lot+' #'+row.label;};
const areaDies=()=>footprint.filter(([x,y])=>find.area.has(x+','+y));
function findDock(id){
 const card=$('find');
 return {
  ready:()=>find.open,
  over(x,y){const box=card.getBoundingClientRect();return find.open&&x>=box.left&&x<=box.right&&y>=box.top&&y<=box.bottom;},
  show(on){card.classList.toggle('dock',on&&find.open);if(!on)card.classList.remove('dock-over');},
  mark(on){card.classList.toggle('dock-over',on);},
  drop(){find.ref=id;runFind();}
 };
}
// The Cat map with other results faded and the area outlined.
function findMap(r,drawable){
 const box=el('div');
 box.innerHTML=draw(r);
 const svg=box.firstChild,cats=catOf(r);
 const xs=footprint.map(p=>p[0]),ys=footprint.map(p=>p[1]),x0=Math.min(...xs),y0=Math.min(...ys);
 for(const cell of svg.querySelectorAll('[data-key]'))if(!isFail(cats.get(cell.dataset.key)))cell.setAttribute('opacity','.45');
 const zone=new Map(footprint.map(([x,y])=>[x+','+y,find.area.has(x+','+y)?1:0]));
 // The outline closes along the wafer edge too.
 const d=areaDies().flatMap(([x,y])=>[[x-1,y,x,y,x,y+1],[x+1,y,x+1,y,x+1,y+1],[x,y-1,x,y,x+1,y],[x,y+1,x,y+1,x+1,y+1]]
  .filter(([nx,ny])=>zone.get(nx+','+ny)!==1)
  .map(([,,ax,ay,bx,by])=>'M'+(44+(ax-x0)*42)+' '+(31+(ay-y0)*42)+'L'+(44+(bx-x0)*42)+' '+(31+(by-y0)*42))).join('');
 if(d)for(const [stroke,width] of zoneLineLooks(footprint.map(([x,y])=>catColor(cats.get(x+','+y)))))
  svg.append(exportSvgNode('path',{d,stroke,'stroke-width':width,'stroke-linecap':'round',fill:'none','pointer-events':'none'}));
 if(drawable){
  svg.classList.add('yt-draw');
  boxDies(svg,({x,y,width,height})=>footprint.filter(([a,b])=>{
   const px=45+(a-x0)*42,py=32+(b-y0)*42;
   return px<x+width&&px+40>x&&py<y+height&&py+40>y;
  }).map(([a,b])=>a+','+b),keys=>{
   const erase=keys.every(key=>find.area.has(key));
   for(const key of keys)if(erase)find.area.delete(key);else find.area.add(key);
   runFind();
  });
 }
 return svg;
}
async function runFind(){
 const request=++find.request;
 find.error='';
 if(find.ref===null||!find.area.size){Object.assign(find,{found:null,compare:null});return paintFind();}
 paintFind();
 try{
  const found=await api('yield-similar',{source:find.ref,area:areaDies(),cats:findCats(),bl:mode==='a'?1:0});
  if(request!==find.request)return;
  find.found=found;
  const best=found.wafers.find(row=>row.match&&row.id!==find.ref);
  // Keep the wafer being compared while it is still a match.
  if(!found.wafers.some(row=>row.match&&row.id===find.compare?.id))await compareWith(best?.id??null);
 }catch(error){
  if(request!==find.request)return;
  Object.assign(find,{found:null,compare:null,error:error.message});
 }
 if(request===find.request)paintFind();
}
async function compareWith(id){
 const request=++find.opened;
 if(id===null){find.compare=null;return;}
 const {runs}=await api('yield-table',{ids:[id]});
 if(request!==find.opened||find.ref===null)return;
 find.compare=runs[0];
 paintFind();
}
function addWafer(id){
 const row=group.find(s=>s.id===id),top=scrollY;
 if(!active.has(lotText(row.lot))){
  // Only this wafer is wanted, not those chosen earlier in its Lot.
  group.filter(s=>s.i===row.i).forEach(s=>chosen.delete(s.id));
  active.add(lotText(row.lot));
 }
 chosen.add(id);
 return update().then(()=>scrollTo(0,top));
}
const rateText=([fails,tested])=>fails+' / '+tested+' · '+pct(fails,tested);
const findRows=()=>find.found.wafers.filter(row=>row.id!==find.ref&&(find.all||row.match));
function findTable(){
 const table=el('table'),head=table.createTHead().insertRow(),body=table.createTBody();
 for(const [name,title] of [['Lot ID',''],['WfrID',''],['In area','Fails / classified dies inside the area'],['Outside','Fails / classified dies outside the area'],['Difference','Fail rate in the area minus the rate outside, in percentage points']]){
  const cell=el('th',name);cell.title=title;head.append(cell);
 }
 for(const row of findRows()){
  const wafer=group.find(s=>s.id===row.id),line=body.insertRow();
  line.tabIndex=0;
  line.style.setProperty('--accent',lotTone(wafer.i));
  line.setAttribute('aria-selected',String(row.id===find.compare?.id));
  line.title='Show this wafer';
  line.insertCell().append(el('span',wafer.lot,'pill'));
  line.insertCell().textContent='#'+wafer.label;
  line.insertCell().textContent=rateText(row.inside);
  line.insertCell().textContent=rateText(row.outside);
  line.insertCell().textContent=row.gap===null?'Too few dies':(row.gap>=0?'+':'')+(row.gap*100).toFixed(1);
  line.onclick=safe(()=>compareWith(row.id));
  line.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();line.click();}};
 }
 return table;
}
function exportFind(){
 const ref=find.found.wafers.find(row=>row.id===find.ref),share=([fails,tested])=>tested?{v:fails/tested,percent:true,places:1}:null;
 const line=row=>{const s=group.find(s=>s.id===row.id);return [s.lot,'#'+s.label,...row.inside,share(row.inside),...row.outside,share(row.outside),row.gap===null?null:{v:row.gap*100,places:1},row.match?'Yes':'No'];};
 const note='Reference '+waferName(find.ref)+' · '+plural(find.area.size,'die')+' in the area · '+catChoice()+' · '+(mode==='a'?'BL=1':'BL=0')+' · '+$('scope').value;
 const outline=areaDies().map(([x,y])=>[x,y]);
 return saveTables([{name:'Similar Fails',title:'Similar Fails',note,heads:1,rows:[['Lot','Wafer','Fails in area','Classified in area','Fail rate in area','Fails outside','Classified outside','Fail rate outside','Difference (points)','Concentrated in area'],line(ref),...findRows().map(line)]},
  {name:'Area',title:'Area on '+waferName(find.ref),note,heads:1,rows:[['X','Y'],...outline]}],
  {lot_scopes:lotScopes([group.find(s=>s.id===find.ref)]),category:'Yield',item:mode==='a'?'BL=1':'BL=0',filename:'Similar Fails '+waferName(find.ref).replace(' · ',' ')});
}
const catChoice=()=>({all:'All fails',hard:'Hard Fail (C9)',soft:'Soft Fail (C5–C8, C18, C19)'})[find.cats]??catText(Number(find.cats));
let findBasis='';
function paintFind(){
 const host=$('find'),wasOn=document.activeElement?.closest?.('#yt-find tbody tr')?.rowIndex,scroll=host.querySelector('.yt-find-scroll')?.scrollTop??0;
 const act=(name,title,fn,off)=>{const button=el('button',name);button.type='button';button.title=title;button.disabled=!!off;button.onclick=safe(fn);return button;};
 if(find.ref!==null&&!shownRows.some(r=>r.id===find.ref))Object.assign(find,{ref:null,found:null,compare:null});
 // BL=1 and BL=0 have their own Cats.
 if(findBasis!==mode){findBasis=mode;if(find.open&&find.ref!==null&&find.area.size)return void runFind();}
 const head=el('div',null,'yt-find-head'),toggle=act((find.open?'▴ ':'▾ ')+'Find similar fails','Draw a fail area on one wafer and find other wafers that fail there',()=>{
  find.open=!find.open;
  if(find.open&&find.ref===null&&shownRows.length===1)find.ref=shownRows[0].id;
  paintFind();
 });
 toggle.setAttribute('aria-expanded',String(find.open));
 head.append(toggle);
 host.replaceChildren(head);
 if(!find.open)return;
 const pick=el('select'),cats=el('select'),ref=shownRows.find(r=>r.id===find.ref);
 pick.setAttribute('aria-label','Wafer with the fail area');
 lotOptions(pick,[['','Choose a wafer…'],...shownRows.map(r=>[String(r.id),r.lot+' #'+r.label])],ref?String(ref.id):'');
 pick.onchange=()=>{find.ref=pick.value?Number(pick.value):null;runFind();};
 cats.setAttribute('aria-label','Fail Cat');
 const own=find.cats;
 find.cats='all';const all=catChoice();find.cats='hard';const hard=catChoice();find.cats='soft';const soft=catChoice();find.cats=own;
 const single=failColumns.map(([cat])=>cat).filter(cat=>cat!==9).sort((a,b)=>a-b);
 lotOptions(cats,[['all',all],['hard',hard],['soft',soft],...single.map(cat=>[String(cat),catText(cat)])],find.cats);
 cats.onchange=()=>{find.cats=cats.value;runFind();};
 const label=el('label','Fail ');label.append(cats);
 head.append(pick,label,act('Clear area','Remove the drawn area',()=>{find.area.clear();runFind();},!find.area.size));
 const body=el('div',null,'yt-find-body');
 host.append(body);
 if(!ref){body.append(el('p','Choose a wafer or drag a map here, then draw the fail area.','zone-hint'));return;}
 const column=(title,note,node,...extra)=>{const box=el('div',null,'yt-find-map'),line=el('div',null,'yt-find-title');line.append(el('strong',title),el('span',note),...extra);box.append(line,node);return box;};
 const rates=row=>'In area '+pct(...row.inside)+' · Outside '+pct(...row.outside);
 const own_row=find.found?.wafers.find(row=>row.id===find.ref);
 body.append(column(ref.lot+' #'+ref.label,own_row?rates(own_row):'',findMap(ref,true)));
 const side=el('div',null,'yt-find-results');
 if(find.error)side.append(el('p',find.error,'zone-hint'));
 else if(!find.area.size)side.append(el('p','Draw the fail area on the wafer.','zone-hint'));
 else if(!find.found)side.append(el('p','Searching…','zone-hint'));
 else{
  const {compare,found}=find,row=compare&&found.wafers.find(row=>row.id===compare.id);
  if(row)body.append(column(waferName(compare.id),rates(row),findMap(compare,false),
   ...(shownRows.some(r=>r.id===compare.id)?[]:[act('＋ Add','Add this wafer to the selected wafers',()=>addWafer(compare.id))])));
  const count=found.wafers.filter(row=>row.match&&row.id!==find.ref).length,line=el('div',null,'yt-find-title'),all=el('label'),box=el('input');
  box.type='checkbox';box.checked=find.all;box.onchange=()=>{find.all=box.checked;paintFind();};
  all.append(box,'Show all wafers');
  line.append(el('strong',plural(count,'similar wafer')),el('span','of '+(found.wafers.length-1)),all,exportButton('Export Excel','Save this list as an Excel table',exportFind));
  side.append(line);
  if(own_row&&!own_row.match)side.append(el('p','The fails of '+ref.lot+' #'+ref.label+' are not clearly concentrated in this area.','zone-hint'));
  if(findRows().length){const frame=el('div',null,'yt-find-scroll');frame.append(findTable());side.append(frame);}
  else side.append(el('p','No other wafer fails clearly more often in this area than outside it.','zone-hint'));
 }
 body.append(side);
 const frame=side.querySelector('.yt-find-scroll');
 if(frame){frame.scrollTop=scroll;if(wasOn)frame.querySelectorAll('tr')[wasOn]?.focus({preventScroll:true});}
}

const nameNode=cat=>$('yield').querySelector('.yt-name[data-cat="'+cat+'"]');
function rename(node){
 const cat=+node.dataset.cat, version=group[0].version, before=node.textContent;
 const standard=[...failColumns,...naturalColumns,...repairColumns].find(column=>column[0]===cat)[1];
 const input=document.createElement('textarea');
 input.className='yt-name-input';
 input.rows=2;
 input.maxLength=60;
 input.value=before;
 input.placeholder=standard;
 input.title='Enter: save · Shift+Enter: new line · Esc: cancel · Blank: default name';
 input.setAttribute('aria-label','Item name for C'+cat);
 let closed=false, saving=false;
 const close=focus=>{
  closed=true;
  if(!input.isConnected)return;
  render();
  if(focus)nameNode(cat)?.focus();
 };
 const save=async focus=>{
  if(closed||saving)return;
  const value=input.value.trim();
  if(value===before)return close(focus);
  saving=true;
  try{
   names=(await api('yield-rename',{version,cat,name:value===standard?'':value})).names;
   notice('');
   close(focus);
  }catch(err){notice(err.message,'failure');}
  finally{saving=false;}
 };
 input.onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Escape')close(true);
  else if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();save(true);}
 };
 input.onblur=()=>save(false);
 node.replaceWith(input);
 input.focus();
 input.select();
}
function message(text){
 $('map-tip').hidden=true;
 $('empty').textContent=text;
 $('empty').hidden=!text;
 $('table').hidden=!!text;
 $('maps').hidden=$('map-bar').hidden=$('find').hidden=!!text;
 $('first-fail').hidden=!!text;
}
async function update(){
 const ticket=++revision;
 report=null;
 const cards=lots.map((lot,i)=>({...group.find(s=>s.lot===lot),lot:lotText(lot),tone:lotTone(i)}));
 paintRunPicker('yield',cards,lot=>group.filter(s=>lotText(s.lot)===lot),{lots:active,wafers:chosen},update);
 const ids=group.filter(s=>active.has(lotText(s.lot))&&chosen.has(s.id)).sort(waferRunOrder).map(s=>s.id);
 if(!sources.length)return message('Import Raw Data into the Database first.');
 if(!ids.length)return message(pickHint);
 message('Loading…');
 try{
  const result=await api('yield-table',{ids});
  if(ticket!==revision)return;
  report=result;
  render();
  message('');
 }catch(err){if(ticket===revision)message(err.message);}
}
// keep: the same Flow and stage is read again, so the choice stays.
function reset(keep){
 if(keep!==true){active.clear();chosen.clear();}
 Object.assign(find,{ref:null,area:new Set(),found:null,compare:null});
 group=sources.filter(s=>s.scope===$('scope').value).sort(waferRunOrder);
 lots=[...new Set(group.map(s=>s.lot))].sort();
 for(const s of group){
  s.i=lots.indexOf(s.lot);
  s.label=fmt(s.wafer)+(group.some(t=>t!==s&&t.lot===s.lot&&t.wafer===s.wafer)?' · R'+s.id:'');
 }
 update();
}
$('scope').onchange=()=>reset();
$('bl1').onclick=()=>{mode='a';render()};$('bl0').onclick=()=>{mode='b';render()};
$('yield').onkeydown=e=>{if(e.target.matches('.yt-name')&&(e.key==='Enter'||e.key===' ')){e.preventDefault();rename(e.target);}};
$('yield').onclick=e=>{
 const sort=e.target.closest('.yt-sort');
 if(sort){
  const key=['fail','pass'].includes(sort.dataset.sort)?sort.dataset.sort:Number(sort.dataset.sort);
  // High to low, then low to high, then the wafer order again.
  if(sorted.key!==key)Object.assign(sorted,{key,up:false});
  else if(!sorted.up)sorted.up=true;
  else sorted.key=null;
  return paintRows();
 }
 const name=e.target.closest('.yt-name');if(name)return rename(name);const row=e.target.closest('[data-id]');if(row)$(row.dataset.id).scrollIntoView({block:'center'})};
$('maps').onpointerover=$('maps').onclick=e=>{
 const die=e.target.closest('[data-key]');
 if(die)inspect(die);
};

// The Cat of a die and the test that judged it.
const judgeTests=new WeakMap();
function judgeOf(run,key){
 if(!judgeTests.has(run))judgeTests.set(run,new Map(run.judges.map(([x,y,...tests])=>[x+','+y,tests])));
 return report.judge_items[judgeTests.get(run).get(key)?.[mode==='a'?0:1]];
}
const itemText=item=>item.name+(item.voltage==null?'':' · '+voltage(item.voltage)+' V');
$('maps').addEventListener('pointermove', event=>{
 const die=event.target.closest('[data-key]'),card=die?.closest('.wm-tile');
 const tip=$('map-tip');
 if(!card?.dieCats||!report){
  tip.hidden=true;
  return;
 }
 const key=die.dataset.key,[x,y]=key.split(','),cat=card.dieCats.get(key),lines=['X '+x+' · Y '+y+' · '+catText(cat)];
 if(cat>4){
  const item=judgeOf(card.mapInfo.run,key);
  lines.push(item?itemText(item):'Judge test not in the raw data');
 }
 // The first fail of the Flow, where it has another Cat than BL=1.
 const first=report.fail_items[die.dataset.failTno];
 if(first)lines.push((mode==='a'?'First fail in Flow: '+itemText(first)+' · ':'')+'FBC '+die.dataset.fcntd);
 tip.textContent=lines.join('\n');
 tip.hidden=false;
 const {offsetWidth,offsetHeight}=tip;
 tip.style.left=Math.max(4,Math.min(event.clientX+14,window.innerWidth-offsetWidth-8))+'px';
 tip.style.top=Math.max(4,event.clientY+18+offsetHeight<window.innerHeight?event.clientY+18:event.clientY-offsetHeight-12)+'px';
});
$('maps').addEventListener('pointerleave',()=>{$('map-tip').hidden=true;});

async function refresh(){
 const ticket=++revision;
 message('Loading…');
 try{
  const result=await api('yield-catalog');
  if(ticket!==revision)return;
  names=result.names;
  await loadLotSplits();
  if(ticket!==revision)return;
  sources=result.sources.map(s=>({...s,realLot:s.lot,lot:escapeLot(lotName(s))}));
  const scopes=[...new Set(sources.map(s=>s.scope))], old=$('scope').value;
  $('scope').replaceChildren(...scopes.map(v=>new Option(stageMenuText(v),v,false,v===old)));
  reset($('scope').value===old);
 }catch(err){
  s.shown.delete('yield');
  if(ticket===revision)message(err.message);
 }
}
function renameLots(before,after){
 if(!before.some(name=>active.has(name)))return;
 for(const name of before)active.delete(name);
 for(const name of after)active.add(name);
}
// A fail ratio opens its Cat in Fail Tree, with the wafers of this page.
$('yield').addEventListener('click',safe(async event=>{
 const cell=event.target.closest('[data-trace]');
 if(!cell)return;
 const row=shownRows.find(r=>'run'+r.id===cell.closest('tr').dataset.id);
 const wafers=refreshYield.chosen();
 await navigate('tree');
 if(!linkedChoice.on())await refreshTree.choose(wafers);
 await refreshTree.follow(row.id,Number(cell.dataset.trace));
}));
return Object.assign(refresh,{renameLots,
 standardName:cat=>(failColumns.find(column=>column[0]===cat)?.[1]??'').replaceAll('\n',' '),
 chosen:()=>({lots:active,rows:group.filter(s=>active.has(lotText(s.lot))&&chosen.has(s.id)).map(s=>({...s,lot:lotText(s.lot)})),scope:$('scope').value}),
 choose:({lots:names,rows,scope})=>{
  if($('scope').value!==scope&&[...$('scope').options].some(option=>option.value===scope)){$('scope').value=scope;reset();}
  active.clear();chosen.clear();
  for(const name of names)active.add(name);
  for(const row of rows)chosen.add(row.id);
  return update();
 }});
})();
