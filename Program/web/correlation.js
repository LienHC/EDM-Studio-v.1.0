// Correlation: every chip of a wafer map in four parts, by the Monitors that also fail at a Function fail address.
const refreshCorrelation=(()=>{
'use strict';
const part=id=>document.getElementById('cor-'+id);
const state={catalog:null,lots:new Set(),wafers:new Set(),functions:null,sides:[[],[]],report:null,known:new Map(),order:[],pins:[],focus:null,chip:null,only:'',rows:0,revision:0,chipRevision:0};
// In reading order of the four parts, with the colors of the Excel tool this page follows.
const fills=['#ffffff','#ffd966','#ff6600','#e3e7eb'],ink='#17334b';
let kinds=[];
const passFill='#cceeff',noData='#d9e1e7',excludedFill='#a6b1ba',firstRows=100;
const scope=()=>part('scope').value;
const scopedSources=()=>(state.catalog?.sources??[]).filter(row=>row.scope===scope()).sort(waferRunOrder);
const selectedRows=()=>scopedSources().filter(row=>state.lots.has(row.lot)&&state.wafers.has(row.id));
const sourceOf=id=>state.catalog.sources.find(row=>row.id===id);
const waferLabel=row=>row.lot+' '+lotWafer(row.wafer);
const plural=(count,word)=>nfmt.format(count)+' '+word+(count===1?'':'s');
const functionNames=()=>state.functions?['Scan','March'].filter(name=>state.functions.has(name)):[];
const patternName=()=>functionNames().join(' + ');
const patternAt=()=>state.report.patterns.indexOf(patternName());
const shortMonitor=name=>name.replace(/\s*Monitor$/i,'');
const sideName=side=>state.sides[side].map(shortMonitor).join(' / ');
const isRead=name=>/^r[-_ ]*low[-_ ]*pbl/i.test(name),isWrite=name=>/^w[-_ ]*low[-_ ]*pbl/i.test(name);
// The pBL pair keeps the names of the Excel tool. Other Monitors are named themselves.
function nameKinds(){
  const [a,b]=state.sides,known=a.length===1&&b.length===1&&isRead(a[0])&&isWrite(b[0]);
  kinds=known?['Read Fail','Write Fail','Write&Read Fail','No monitor item Fail']:[a.length?sideName(0)+' only':'—',b.length?sideName(1)+' only':'—','Both','No monitor item Fail'];
}
const monitorText=()=>[0,1].filter(side=>state.sides[side].length).map(sideName).join(' and ');
const lossText='＊ A test reached its address limit, so some addresses are missing.';
function status(text,error=false){
  part('status').textContent=text;
  part('status').classList.toggle('vm-error',error);
}
function button(text,run,pressed){
  const node=el('button',text);
  node.type='button';
  if(pressed!==undefined)node.setAttribute('aria-pressed',String(pressed));
  node.onclick=run;
  return node;
}
function paintFilters(){
  const rows=scopedSources(),cards=new Map(rows.map(row=>[row.lot,row])),lots=[...cards.keys()].sort(numericOrder);
  paintRunPicker('correlation',lots.map((lot,i)=>({...cards.get(lot),tone:lotTone(i)})),lot=>rows.filter(row=>row.lot===lot),state,update);
}

// Chips of one wafer for one Pattern. A chip counts in every part that has an address.
function sumOf(cells,at){
  const sum={tested:0,chips:[0,0,0,0],bits:[0,0,0,0],lost:0,missing:0};
  for(const [,,,states] of cells){
    const own=states[at];
    if(own==='excluded')continue;
    if(own==='missing'){sum.missing++;continue;}
    sum.tested++;
    if(typeof own==='string')continue;
    own[0].forEach((count,kind)=>{sum.bits[kind]+=count;if(count)sum.chips[kind]++;});
    sum.lost+=own[2];
  }
  return sum;
}
const percent=(chips,sum)=>sum.tested?(chips/sum.tested*100).toFixed(1)+'%':'—';
function paintTable(){
  const table=el('table',null,'fbm-table cor-table'),head=table.createTHead(),top=head.insertRow(),low=head.insertRow(),body=table.createTBody();
  for(const name of ['Pattern','Lot','Wafer','DC Pass Chips'])top.append(Object.assign(el('th',name),{rowSpan:2}));
  for(const [kind,name] of kinds.entries()){
    const cell=Object.assign(el('th'),{colSpan:3}),mark=el('i',null,'fbm-key');
    mark.style.background=fills[kind];
    cell.append(mark,name);
    top.append(cell);
    for(const text of ['Chips','% of chips','Addresses'])low.append(el('th',text));
  }
  top.append(Object.assign(el('th','BLKs without address'),{rowSpan:2}));
  const at=patternAt(),line=(lot,wafer,sum,className)=>{
    const row=body.insertRow();
    if(className)row.className=className;
    row.append(...[patternName(),lot,wafer,nfmt.format(sum.tested),...kinds.flatMap((_,kind)=>[nfmt.format(sum.chips[kind]),percent(sum.chips[kind],sum),nfmt.format(sum.bits[kind])]),nfmt.format(sum.lost)].map(value=>el('td',value)));
  };
  const maps=state.report.maps;
  if(maps.length>1)line('All','',sumOf(maps.flatMap(map=>map.cells),at),'fbm-sum');
  for(const map of maps){const row=sourceOf(map.source);line(row.lot,lotWafer(row.wafer),sumOf(map.cells,at));}
  part('table').replaceChildren(table);
  const missing=maps.reduce((sum,map)=>sum+sumOf(map.cells,at).missing,0);
  part('note').textContent='A chip counts in every part it has.'+(missing?' '+plural(missing,'chip')+' without data left out.':'');
}

const tip=document.getElementById('vm-tip');
const hideTip=()=>{tip.hidden=true;};
function showTip(text,x,y){
  tip.textContent=text;
  tip.hidden=false;
  tip.style.left=Math.max(4,Math.min(x+12,innerWidth-tip.offsetWidth-8))+'px';
  tip.style.top=Math.max(4,y+14+tip.offsetHeight<innerHeight?y+14:y-tip.offsetHeight-9)+'px';
}
function cellTip([x,y,cat,states]){
  const own=states[patternAt()],lines=['X '+x+' · Y '+y+' · Cat '+(cat==null?'—':'C'+cat)];
  if(own==='excluded')lines.push('Left out: DC fail');
  else if(own==='missing')lines.push('Missing Function data');
  else if(own==='pass')lines.push('No '+patternName()+' fail');
  else if(own==='none')lines.push('No '+patternName()+' fail address');
  else{
    lines.push(...kinds.map((name,kind)=>name+': '+nfmt.format(own[0][kind])),'Fail BLK: '+own[1]);
    if(own[2])lines.push('BLKs without address: '+own[2]);
    if(own[3])lines.push(lossText);
  }
  return lines.join('\n');
}
const own={state,keys:()=>state.report.maps.map(map=>map.source),changed(){resetOrder.hidden=!mapsMoved(state);}};
function paintMap(map){
  const row=sourceOf(map.source),card=el('article',null,'card vm-map-card'),header=el('div',null,'vm-map-heading'),title=el('div');
  title.append(el('h3',waferLabel(row)),el('p','','cor-about'));
  title.firstChild.append(el('span',stageText(lotStageLabel(row)),'vm-map-stage'));
  const grip=mapGrip(waferLabel(row),state.report.maps.length);
  header.append(title,grip);
  card.append(header);
  makePinnable(part('maps'),card,grip,own,map.source);
  if(map.needs.length){card.append(el('p','Import '+map.needs.map(wt=>'WT'+wt).join(' and ')+' of this wafer first. Its fails are left out here.'));return card;}
  if(!map.cells.length||!map.tested){card.append(el('p',map.cells.length?'No Function test in this wafer run.':'No TNO=0 coordinates.'));return card;}
  const xs=map.cells.map(cell=>cell[0]),ys=map.cells.map(cell=>cell[1]);
  const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
  if(x1-x0>99||y1-y0>99){card.append(el('p','Coordinate range exceeds the map display limit.'));return card;}
  const frame=el('div',null,'vm-plane-scroll'),grid=el('div',null,'vm-plane'),columns=x1-x0+2;
  grid.style.setProperty('--vm-die-size','clamp(var(--map-cell-min,24px), calc((100cqw - '+(columns-1)*2+'px) / '+columns+'), var(--map-cell-limit,58px))');
  grid.style.gridTemplateColumns='repeat('+columns+', var(--vm-die-size))';
  const at=new Map(map.cells.map(cell=>[cell[0]+','+cell[1],cell]));
  grid.append(el('span','Y/X','vm-axis'));
  for(let x=x0;x<=x1;x++)grid.append(el('span',String(x),'vm-axis'));
  for(let y=y0;y<=y1;y++){
    grid.append(el('span',String(y),'vm-axis'));
    for(let x=x0;x<=x1;x++){
      const found=at.get(x+','+y);
      if(!found){grid.append(el('span'));continue;}
      const cell=button('',()=>openChip({source:map.source,x,y}));
      cell.className='vm-cell cor-cell';
      cell.found=found;
      cell.onpointermove=event=>showTip(cellTip(found),event.clientX,event.clientY);
      cell.onpointerleave=cell.onblur=hideTip;
      grid.append(cell);
    }
  }
  const plane=el('div',null,'vm-plane-box');
  plane.append(grid);
  frame.append(plane);
  card.append(frame);
  makeDraggable(part('maps'),card,header,grip,()=>saveMapOrder(part('maps'),own));
  return card;
}
const lookOf=own=>own==='excluded'?excludedFill:own==='missing'?noData:own==='pass'?passFill:'#ffffff';
// Another Pattern only changes the cells, so the cards stay where they are.
function paintCells(){
  const at=patternAt();
  for(const card of part('maps').children){
    const about=card.querySelector('.cor-about');
    if(about)about.textContent=aboutText();
    for(const cell of card.querySelectorAll('.cor-cell')){
      const own=cell.found[3][at],[x,y]=cell.found,whole=typeof own==='string';
      cell.style.background=lookOf(own);
      cell.replaceChildren(...whole?[]:own[0].map((count,kind)=>{
        const quarter=el('span',count?short(count):'');
        quarter.style.background=count?fills[kind]:'#ffffff';
        quarter.style.color=ink;
        return quarter;
      }));
      cell.classList.toggle('cor-lost',!whole&&own[3]);
      cell.setAttribute('aria-label',cellTip(cell.found).replaceAll('\n',', '));
      cell.setAttribute('aria-pressed',String(state.focus?.source===card.mapKey&&state.focus.x===x&&state.focus.y===y));
    }
  }
}
// A quarter has room for three characters. The exact number is in the hint, the table and Excel.
const short=count=>count<1000?String(count):count<9950?(count/1000).toFixed(1).replace('.0','')+'k':Math.round(count/1000)+'k';
const aboutText=()=>patternName()+' in '+monitorText();
function paintLegend(){
  const key=(color,...text)=>{const item=el('span'),mark=el('i',null,'fbm-key');mark.style.background=color;item.append(mark,...text);return item;};
  const places=['top left','top right','bottom left','bottom right'];
  part('legend').replaceChildren(...kinds.map((name,kind)=>key(fills[kind],name+' ('+places[kind]+')')),
    key(passFill,'No fail'),key(excludedFill,'DC fail, left out'),key(noData,'Missing data'),el('span','Blank: fail in another test'),el('span','Dashed frame: addresses missing'));
}
function repaint(){
  paintTable();
  paintCells();
}

// The blocks: Function Patterns go into the first box, Monitors to side A or B. A click finds the place by itself.
const available=()=>state.catalog.monitors[scopedSources()[0]?.version]??[];
const boxOf=name=>state.functions.has(name)?'function':['a','b'][state.sides.findIndex(side=>side.includes(name))]??'available';
const isFunction=name=>name==='Scan'||name==='March';
function move(name,box){
  if(box===boxOf(name)||box!=='available'&&isFunction(name)!==(box==='function'))return;
  state.functions.delete(name);
  for(const side of state.sides)if(side.includes(name))side.splice(side.indexOf(name),1);
  if(box==='function')state.functions.add(name);
  else if(box!=='available')state.sides[box==='a'?0:1].push(name);
  void update(isFunction(name));
}
const dragged='text/cor-block';
function paintBlocks(){
  const names=[...['Scan','March'],...available()],hints={available:'Everything is in use.',function:'Add Scan or March.',a:'Drop Monitors here.',b:'Drop Monitors here.'};
  for(const box of Object.keys(hints)){
    const zone=part('box-'+box),order=box==='a'||box==='b'?state.sides[box==='a'?0:1]:names.filter(name=>boxOf(name)===box);
    zone.replaceChildren(...order.map(name=>{
      const card=button('⠿ '+shortMonitor(name),()=>move(name,box!=='available'?'available':isFunction(name)?'function':state.sides[0].length&&!state.sides[1].length?'b':'a'));
      card.draggable=true;
      card.dataset.kind=isFunction(name)?'function':'monitor';
      card.title=box==='available'?'Click to use, or drag into a box':'Click to take out, or drag to another box';
      card.ondragstart=event=>{event.dataTransfer.setData(dragged,name);event.dataTransfer.effectAllowed='move';};
      return card;
    }));
    if(!order.length)zone.append(el('small',hints[box]));
    zone.ondragover=event=>{
      if(!event.dataTransfer.types.includes(dragged))return;
      event.preventDefault();
      event.dataTransfer.dropEffect='move';
    };
    zone.ondrop=event=>{
      const name=event.dataTransfer.getData(dragged);
      event.preventDefault();
      if(names.includes(name))move(name,box);
    };
  }
}
part('swap').onclick=()=>{state.sides.reverse();void update();};
part('default').onclick=()=>{state.functions=null;pageStore.set('studio.hardStop','');void update();};
// The Hard Fail tests end at the Stop Sign, Scan starts after it. A Flow without the chosen test shows its usual one.
function stopNow(){
  const version=scopedSources()[0]?.version,tests=state.catalog.stops[version]??[],wanted=hardStop();
  return wanted===0||tests.some(([tno])=>tno===wanted)?wanted:state.catalog.usual_stop[version]??0;
}
function paintStops(){
  const tests=state.catalog.stops[scopedSources()[0].version]??[];
  part('stop').replaceChildren(new Option('None','0'),...tests.map(([tno,name,vdd])=>new Option('TNO '+tno+' · '+name+(vdd==null?'':' · '+vdd.toFixed(3).replace(/0$/,'')+' V'),tno)));
  part('stop').value=String(stopNow());
}
part('stop').onchange=()=>{pageStore.set('studio.hardStop',part('stop').value);void update(true);};
const stopText=()=>{const own=state.report.tests['Hard Fail'];return own?'Hard Fail TNO '+own[0]+' to '+own[1]+' left out':'no Hard Fail test left out';};
// Blocks that this Flow does not have are dropped. Without any, the page starts with the pBL pair.
function keepBlocks(){
  const names=available(),first=!state.functions;
  state.functions??=new Set(['Scan','March']);
  state.sides=state.sides.map(side=>side.filter(name=>names.includes(name)));
  if(first)state.sides=[names.filter(isRead).slice(0,1),names.filter(isWrite).slice(0,1)];
}

async function openChip(focus){
  hideTip();
  state.focus=focus;
  state.chip=null;
  paintCells();
  await loadChip();
  part('chip').scrollIntoView({block:'start'});
}
const loadChip=safe(async()=>{
  const token=++state.chipRevision,{source,x,y}=state.focus;
  const chip=await api('correlation-chip',{ids:[source],sides:state.sides,stop:stopNow(),pattern:patternName(),x,y});
  if(token!==state.chipRevision)return;
  part('chip').hidden=false;
  Object.assign(state,{chip,only:'',rows:firstRows});
  paintChip();
});
const shownLines=()=>state.only===''?state.chip.addresses:state.chip.addresses.filter(line=>line[0]===state.only);
const chipText=()=>waferLabel(sourceOf(state.focus.source))+' '+lotStageLabel(sourceOf(state.focus.source))+' · X '+state.focus.x+' Y '+state.focus.y+' · '+patternName();
const headings=()=>['No.','Match','BLK','WL','BL','IO','Function TNO',...[0,1].filter(side=>state.sides[side].length).map(side=>sideName(side)+' TNO')];
const cellsOf=([kind,blk,wl,bl,io,functions,...sides],number)=>[number+1,kinds[kind],blk,wl,bl,io,...[functions,...sides.filter((_,side)=>state.sides[side].length)].map(list=>list.join(', ')||'—')];
function paintChip(){
  const lines=shownLines(),{chip}=state,counts=kinds.map((_,kind)=>chip.addresses.filter(line=>line[0]===kind).length);
  part('chip-label').textContent=chipText();
  part('look').replaceChildren(el('b','Show'),button('All '+nfmt.format(chip.addresses.length),()=>show(''),state.only===''),...kinds.map((name,kind)=>{
    const node=button(name+' '+nfmt.format(counts[kind]),()=>show(kind),state.only===kind);
    node.disabled=!counts[kind];
    return node;
  }));
  const table=el('table',null,'fbm-table cor-list'),head=table.createTHead().insertRow(),body=table.createTBody();
  for(const name of headings())head.append(el('th',name));
  lines.slice(0,state.rows).forEach((line,number)=>{
    const row=body.insertRow();
    row.append(...cellsOf(line,number).map(value=>el('td',value)));
    const mark=el('i',null,'fbm-key');
    mark.style.background=fills[line[0]];
    row.cells[1].prepend(mark);
  });
  part('list').replaceChildren(lines.length?table:el('p','No fail address for this Pattern.','fbm-empty'));
  part('more').hidden=lines.length<=state.rows;
  part('more').textContent='Show all '+nfmt.format(lines.length);
  part('chip-note').textContent=[chip.total>chip.addresses.length?'First '+nfmt.format(chip.addresses.length)+' of '+nfmt.format(chip.total)+' addresses.':'',
    chip.lost.length?'BLKs without address (FBC): '+chip.lost.map(([blk,count])=>blk+' ('+nfmt.format(count)+')').join(', '):''].filter(Boolean).join(' ');
}
function show(kind){Object.assign(state,{only:kind,rows:firstRows});paintChip();}
part('more').onclick=()=>{state.rows=Infinity;paintChip();};

// keep: only the Function blocks changed, so the counts and the chosen chip stay.
async function update(keep=false){
  const revision=++state.revision;
  ++state.chipRevision;
  hideTip();
  if(keep!==true){state.focus=state.chip=null;part('chip').hidden=true;}
  paintFilters();
  if(scopedSources().length){keepBlocks();paintBlocks();paintStops();nameKinds();}
  const rows=selectedRows(),stop=(text,error)=>{part('result').hidden=true;status(text,error);};
  if(!scopedSources().length)return stop('Import Raw Data into the Database first.');
  if(!rows.length)return stop(pickHint);
  if(!state.functions.size)return stop('Add Scan or March to Function.');
  if(!state.sides.flat().length)return stop('Add a Monitor to side A or B.');
  const key=JSON.stringify([scope(),state.sides,stopNow()]);
  if(state.key!==key){state.key=key;state.known.clear();}
  try{
    const ids=rows.map(row=>row.id).filter(id=>!state.known.has(id));
    for(let i=0;i<ids.length;i+=5){
      status('');progress('Matching addresses',i,ids.length);
      const found=await api('correlation-report',{ids:ids.slice(i,i+5),sides:state.sides,stop:stopNow()});
      if(revision!==state.revision)return;
      state.frame={patterns:found.patterns,tests:found.tests};
      for(const map of found.maps)state.known.set(map.source,map);
    }
    state.report={...state.frame,maps:rows.map(row=>state.known.get(row.id))};
    if(patternAt()<0)return stop('This Test Flow has no '+patternName()+' tests.',true);
    status('');
    part('result').hidden=false;
    fitMaps(part('maps'),state.report.maps.map(map=>map.cells));
    part('maps').replaceChildren(...arrangeMaps(state.report.maps,state,map=>map.source).map(paintMap));
    own.changed();
    paintLegend();
    repaint();
    if(state.focus)void loadChip();
  }catch(error){
    s.shown.delete('correlation');
    if(revision===state.revision)stop(error.message,true);
  }
}
part('scope').onchange=()=>{state.lots.clear();state.wafers.clear();void update();};
addEventListener('scroll',hideTip,true);

// Exports show what is on screen.
const fileScope=(rows,filename)=>({lot_scopes:lotScopes(rows),category:'Correlation',item:patternName()+' in '+monitorText().replaceAll(' / ',' '),filename});
const images=(title,save)=>['svg','png'].map(format=>exportButton('Export '+format.toUpperCase(),title+' as '+format.toUpperCase(),()=>save(format)));
const ruleText=()=>patternName()+' fail address in '+monitorText()+', any voltage · same X, Y, BLK, WL, BL, IO · '+stopText();
part('table-tools').append(...images('Save this table',format=>exportPageImage(part('table').querySelector('table'),'Function to Monitor '+patternName(),ruleText(),fileScope(selectedRows(),'Correlation Summary '+patternName()),format)),
  exportButton('Export Excel','Save this table',()=>saveTables([{name:'Summary',note:ruleText()+' · '+part('note').textContent,heads:2,rows:sheetTable(part('table').querySelector('table'))}],fileScope(selectedRows(),'Correlation Summary '+patternName()))));
const resetOrder=button('Reset order',()=>{state.order=[];state.pins=[];settleMaps(part('maps'),own);});
resetOrder.hidden=true;
const mapExports=el('span',null,'vm-exports'),legendText=()=>['Top left','top right','bottom left','bottom right'].map((place,kind)=>place+': '+kinds[kind]).join(' · ');
// Two rows and two columns of cells for every chip, as on the screen.
function mapRows(map){
  const xs=map.cells.map(cell=>cell[0]),ys=map.cells.map(cell=>cell[1]),x0=Math.min(...xs),y0=Math.min(...ys),at=patternAt();
  const width=(Math.max(...xs)-x0+1)*2+1,rows=Array.from({length:(Math.max(...ys)-y0+1)*2+1},()=>Array(width).fill(null));
  rows[0][0]={v:'Y/X',bold:true};
  for(let x=1;x<width;x++)rows[0][x]={v:x%2?x0+(x-1)/2:'',bold:true};
  for(let y=1;y<rows.length;y++)rows[y][0]={v:y%2?y0+(y-1)/2:'',bold:true};
  for(const [x,y,,states] of map.cells){
    const own=states[at];
    for(let kind=0;kind<4;kind++){
      const count=typeof own==='string'?0:own[0][kind];
      rows[(y-y0)*2+1+(kind>>1)][(x-x0)*2+1+kind%2]={v:count||'',fill:count?fills[kind]:lookOf(own),ink};
    }
  }
  return rows;
}
const mapFile=()=>fileScope(selectedRows(),'Correlation Wafer Maps '+patternName());
mapExports.append(resetOrder,...images('Save every wafer map',format=>exportPageImage(part('maps'),'Function to Monitor '+patternName(),ruleText()+' · '+legendText(),mapFile(),format)),
  exportButton('Export Excel','Save every wafer map as Excel tables',()=>saveTables([{name:'Correlation Maps',note:ruleText()+' · '+legendText(),map:true,
    rows:sheetMosaic(arrangeMaps(state.report.maps,state,map=>map.source).filter(map=>map.tested).map(map=>{
      const row=sourceOf(map.source);
      return {name:waferLabel(row)+' '+lotStageLabel(row),rows:mapRows(map)};
    }),2)}],mapFile())));
part('map-tools').append(mapExports);
part('chip-tools').append(button('← Back to Wafer Map',()=>part('map-tools').scrollIntoView({block:'start'})),
  exportButton('Export Excel','Save the listed addresses of this chip',()=>{
    if(!state.chip)throw new Error('Select a chip on a wafer map first.');
    const row=sourceOf(state.focus.source);
    return saveTables([{name:'Fail Addresses',note:chipText()+' · '+part('chip-note').textContent,heads:1,rows:[headings(),...shownLines().map(cellsOf)]}],
      fileScope([row],'Correlation '+patternName()+' '+lotWafer(row.wafer)+' X'+state.focus.x+' Y'+state.focus.y+(state.only===''?'':' '+kinds[state.only])));
  }));
part('chip-tools').firstChild.className='secondary';

async function refresh(){
  const token=++state.revision;
  try{
    const [catalog]=await Promise.all([api('correlation-catalog'),loadLotSplits()]);
    if(token!==state.revision)return;
    for(const row of catalog.sources)Object.assign(row,{realLot:row.lot,lot:lotName(row)});
    const previous=scope();
    state.catalog=catalog;
    state.key=null;
    lotOptions(part('scope'),[...new Set(catalog.sources.map(row=>row.scope))].sort(numericOrder).map(name=>[name,stageMenuText(name)]),previous);
    if(scope()!==previous){state.lots.clear();state.wafers.clear();}
    await update();
  }catch(error){
    s.shown.delete('correlation');
    if(token===state.revision)status(error.message,true);
  }
}
function renameLots(before,after){
  if(!before.some(name=>state.lots.has(name)))return;
  for(const name of before)state.lots.delete(name);
  for(const name of after)state.lots.add(name);
}
return Object.assign(refresh,{renameLots,
  chosen:()=>({lots:state.lots,rows:selectedRows(),scope:scope()}),
  choose:({lots,rows,scope:wanted})=>{
    const field=part('scope');
    if([...field.options].some(option=>option.value===wanted))field.value=wanted;
    state.lots=new Set(lots);
    state.wafers=new Set(rows.map(row=>row.id));
    return update();
  }});
})();
