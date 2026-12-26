const refreshVmin = (() => {
'use strict';
const part = id => document.getElementById('vm-' + id);
const state = {origin: null, moved: false, catalog: null, lots: new Set(), wafers: new Set(), monitors: new Set(), types: new Set(),
  maps: [], order: [], pins: [], style: 'studio', focus: null, audit: null, revision: 0, chipRevision: 0, blockRevision: 0};
const bitInput = part('bits');
const normalColors = new Map([
  [.56,'#fff2b6'], [.60,'#ffe58c'], [.64,'#f9da67'], [.68,'#e7b951'],
  [.72,'#f7ae60'], [.765,'#ed974f'], [.81,'#ed8068'], [.90,'#e47052'],
  [.99,'#d65349'], [1.035,'#ba3b54'], [1.20,'#901735'],
]);
const retentionColors = ['#eadcf8','#ccafe6','#ab80d3','#965ac0','#71409f','#56277d','#351449'];
const chartColors = ['#087c72','#6d3ca4','#265fa7','#a14b21','#953851','#486e28','#2e7189'];

const formatted = value => value==null ? '—' : value.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:12,useGrouping:false});
const shortMonitor = name => name.replace(/\s+Monitor\s*$/i,'');
const scope = () => part('scope').value;
const scopedSources = () => (state.catalog?.sources || []).filter(row=>row.scope===scope()).sort(waferRunOrder);
const selectedRows = () => scopedSources().filter(row=>state.lots.has(row.lot)&&state.wafers.has(row.id));
const availableMonitors = () => state.catalog?.monitors[scopedSources()[0]?.version] || [];
const waferLabel = row => row.lot+' '+lotWafer(row.wafer);
const samePoint = (a,b) => a && b && a.source===b.source && a.monitor===b.monitor && a.x===b.x && a.y===b.y;
function status(text, error=false){
  const note=part('status');
  note.textContent=text;
  note.classList.toggle('vm-error',error);
}
function toggle(set,value){
  if(!set.delete(value))set.add(value);
}
function button(label, handler, pressed){
  const item=el('button',label);
  item.type='button';
  if(pressed!==undefined)item.setAttribute('aria-pressed',pressed);
  item.onclick=handler;
  return item;
}
const accentOf = lot => lotTone([...new Set(scopedSources().map(row=>row.lot))].sort(numericOrder).indexOf(lot));
function paintFilters(){
  const rows=scopedSources(),cards=new Map(rows.map(row=>[row.lot,row]));
  paintRunPicker('vmin',[...cards.keys()].sort(numericOrder).map(lot=>({...cards.get(lot),tone:accentOf(lot)})),lot=>rows.filter(row=>row.lot===lot),state,update);
}
// Two boxes to move cards between, by a click or by dragging. Cards of another pair are not accepted.
function paintChoice(ids,names,chosen,draw,texts){
  for(const [id,selected] of [[ids[0],false],[ids[1],true]]){
    const zone=part(id),shown=names.filter(name=>chosen.has(name)===selected),kind='text/'+ids[1];
    zone.replaceChildren(...shown.map(name=>{
      const card=button('⠿ ',()=>{toggle(chosen,name);update();});
      card.append(...draw(name));
      card.draggable=true;
      card.title='Move to '+texts[selected?0:1];
      card.addEventListener('dragstart',event=>{
        event.dataTransfer.setData(kind,name);
        event.dataTransfer.effectAllowed='move';
      });
      return card;
    }));
    if(!shown.length)zone.append(el('small',texts[selected?3:2]));
    zone.ondragover=event=>{
      if(!event.dataTransfer.types.includes(kind))return;
      event.preventDefault();
      event.dataTransfer.dropEffect='move';
    };
    zone.ondrop=event=>{
      event.preventDefault();
      const name=event.dataTransfer.getData(kind);
      if(!names.includes(name)||chosen.has(name)===selected)return;
      toggle(chosen,name);
      update();
    };
  }
}
const typeNames=failureOrder.map(kind=>failureTypes[kind][0]);
function paintMonitors(){
  paintChoice(['available','selected'],availableMonitors(),state.monitors,name=>[shortMonitor(name)],
    ['Available Monitors','Selected Monitors','No more groups.','Select a Monitor.']);
  paintChoice(['types-available','types-selected'],typeNames,state.types,name=>[failureKey(failureTypes.findIndex(type=>type[0]===name)),name],
    ['Available Failure Types','Selected Failure Types','No more types.','All fail bits count.']);
  const only=onlyTypes(),{wl,bl,huge,whole,across}=failureRules(),note=part('types-note');
  note.hidden=!only;
  note.textContent='WL ≥ '+wl+' · BL ≥ '+bl+' · Huge-Bits ≥ '+huge+' bits · whole line ≥ '+whole+' % · '+(across?'across neighbouring IOs':'same IO only');
  part('no-fail-text').textContent=noFailText({only});
}
// The chosen failure types for the server. Undefined counts every fail bit, as all types do.
function onlyTypes(){
  const types=typeNames.filter(name=>state.types.has(name));
  return types.length&&types.length<typeNames.length?{types,limits:failureRules()}:undefined;
}
const typesText=only=>only?' · '+failureNames(only.types).join(' + '):'';
const noFailText=map=>map.only?'No fail bits of the selected types':'No fail bits';
const vminName=()=>bitInput.value+' bit Vmin'+typesText(onlyTypes());
function voltageColor(value, map){
  if(map.family==='retention'){
    const i=map.voltages.indexOf(value);
    const index=i<0?0:Math.round(i*(retentionColors.length-1)/Math.max(1,map.voltages.length-1));
    return retentionColors[index];
  }
  if(normalColors.has(value))return normalColors.get(value);
  const nearest=[...normalColors.keys()].sort((a,b)=>Math.abs(a-value)-Math.abs(b-value)||a-b)[0];
  return normalColors.get(nearest);
}
function paintValue(node,result,map){
  const [kind,value]=result;
  node.dataset.kind=kind;
  if(kind==='vmin'||kind==='below'){
    node.style.background=voltageColor(value,map);
    node.textContent=(kind==='below'?'≤':'')+formatted(value);
    if(map.family==='retention' ? map.voltages.indexOf(value)>map.voltages.length/2 : value>=1.035)
      node.classList.add('vm-light-text');
  }else if(kind==='upper'||kind==='missing'){
    node.textContent='—';
  }else if(kind==='uncertain'){
    node.textContent=map.recorded?'＊':'?';
  }
}
// Maps on the Analysis page carry their own bit threshold and wafer.
const bitsOf=map=>map.bits??Number(bitInput.value);
const rowOf=map=>map.row??sourceOf(map.source);
function tipText(label,result,map){
  const [kind,value,step,readings]=result;
  const bits=bitsOf(map);
  const lines=[label+' · '+shortMonitor(map.monitor)+typesText(map.only)];
  if(kind==='vmin')lines.push(bits+' bit Vmin: '+formatted(value)+' V');
  if(kind==='below')lines.push(bits+' bit Vmin: ≤'+formatted(value)+' V · fewer than '+bits+' fail bits down to the lowest tested step');
  if(kind==='missing')lines.push('Missing sweep data');
  if(kind==='upper')lines.push((bits?'Fail bits exceed '+bits:'Fails')+' at the highest tested step · no previous voltage');
  if(kind==='uncertain')lines.push(map.recorded?'Fail Bit > Recorded for this BLK (address output limit) · '+bits+' bit Vmin cannot be determined':
    'Fail Address list is incomplete · '+bits+' bit Vmin cannot be determined');
  if(kind==='no-fail')lines.push(noFailText(map)+' across the sweep');
  if(step){
    const over=bits?'Fail bits '+(kind==='vmin'?'at or over ':'exceed ')+bits:'First fail';
    const name=kind==='below'?'Lowest tested step':kind==='vmin'||kind==='upper'?over:'Step';
    lines.push(name+' · VDDC '+formatted(step[1])+' V');
    for(const [tno,count] of readings){
      const unit=map.recorded?(count===1?' recorded address':' recorded addresses'):(count===1?' fail bit':' fail bits');
      lines.push('TNO '+tno+' · '+count+unit);
    }
  }
  return lines.join('\n');
}
function bindTip(node,label,result,map){
  const text=tipText(label,result,map);
  node.setAttribute('aria-label',text.replaceAll('\n',', '));
  node.addEventListener('pointermove',event=>showTip(text,event.clientX,event.clientY));
  node.addEventListener('pointerleave',hideTip);
  node.addEventListener('focus',()=>{
    const area=node.getBoundingClientRect();
    showTip(text,area.right,area.top);
  });
  node.addEventListener('blur',hideTip);
}
function hideTip(){part('tip').hidden=true;}
function showTip(text,x,y){
  const tip=part('tip');
  tip.textContent=text;
  tip.hidden=false;
  tip.style.left=Math.max(4,Math.min(x+12,innerWidth-tip.offsetWidth-8))+'px';
  tip.style.top=Math.max(4,y+14+tip.offsetHeight<innerHeight?y+14:y-tip.offsetHeight-9)+'px';
}
function paintMap(map,view=pageView){
  const row=rowOf(map);
  const card=el('article',null,'card vm-map-card');
  if(view===pageView&&state.focus?.source===map.source&&state.focus.monitor===map.monitor)card.classList.add('vm-focused');
  const header=el('div',null,'vm-map-heading');
  const title=el('div');
  title.append(el('h3',waferLabel(row)+' · '+shortMonitor(map.monitor)),
    el('p',bitsOf(map)+' bit Vmin'+typesText(map.only)));
  const grip=mapGrip(waferLabel(row)+' '+shortMonitor(map.monitor),view.count());
  card.dataset.key=mapKeyOf(map);
  title.firstChild.append(el('span',stageText(lotStageLabel(row)),'vm-map-stage'));
  const about=view.about?.(map);
  if(about?.badge)title.firstChild.append(el('span',about.badge,'an-badge'));
  header.append(title,grip);
  card.append(header);
  const dock=view.dock?.(map);
  makePinnable(view.grid,card,grip,view.cards,mapKeyOf(map),dock);
  if(!map.cells.length){
    card.append(el('p','No TNO=0 coordinates.'));
    return card;
  }
  const coords=map.cells.map(([x,y])=>[x,y]);
  const minX=Math.min(...coords.map(p=>p[0])),maxX=Math.max(...coords.map(p=>p[0]));
  const minY=Math.min(...coords.map(p=>p[1])),maxY=Math.max(...coords.map(p=>p[1]));
  if(maxX-minX>99||maxY-minY>99){
    card.append(el('p','Coordinate range exceeds the map display limit.'));
    return card;
  }
  const frame=el('div',null,'vm-plane-scroll');
  const grid=el('div',null,'vm-plane');
  const columns=maxX-minX+2;
  grid.dataset.columns=columns;
  const maxCell=columns<15?54:columns<22?44:36;
  grid.style.setProperty('--vm-die-size','clamp(12px, calc((100cqw - '+(columns-1)*2+'px) / '+columns+'), var(--map-cell-limit,'+maxCell+'px))');
  grid.style.gridTemplateColumns='repeat('+columns+', var(--vm-die-size))';
  const byCoord=new Map(map.cells.map(([x,y,...result])=>[x+','+y,result]));
  grid.append(el('span','Y/X','vm-axis'));
  for(let x=minX;x<=maxX;x++)grid.append(el('span',String(x),'vm-axis'));
  for(let y=minY;y<=maxY;y++){
    grid.append(el('span',String(y),'vm-axis'));
    for(let x=minX;x<=maxX;x++){
      const result=byCoord.get(x+','+y);
      if(!result){grid.append(el('span'));continue;}
      const selected={source:map.source,monitor:map.monitor,x,y};
      const cell=button('',()=>view.open(selected,cell));
      cell.className='vm-cell';
      cell.dataset.die=x+','+y;
      cell.setAttribute('aria-pressed',String(view===pageView&&samePoint(state.focus,selected)));
      paintValue(cell,result,map);
      bindTip(cell,'X '+x+' · Y '+y,result,map);
      grid.append(cell);
    }
  }
  const plane=el('div',null,'vm-plane-box');
  plane.append(grid);
  frame.append(plane);
  card.append(frame);
  makeDraggable(view.grid,card,header,grip,()=>saveMapOrder(view.grid,view.cards),dock);
  return card;
}
const mapKeyOf = map => map.source+':'+map.monitor;
const cardOf = map => [...part('maps').children].find(card=>card.dataset.key===mapKeyOf(map));
// Moved maps keep their place for later selections. The Box Plot and the tables stay in Lot and wafer order.
const shownMaps = () => arrangeMaps(state.maps,state,mapKeyOf);
const pageCards={state,keys:()=>state.maps.map(mapKeyOf),changed(){resetOrder.hidden=!mapsMoved(state);}};
const resetOrder=button('Reset order',()=>{
  state.order=[];state.pins=[];
  // The cards are moved, not drawn again, so zones and the selected chip stay.
  settleMaps(part('maps'),pageCards);
  paintZoneReference('vmin');
});
resetOrder.hidden=true;
const pageView={grid:part('maps'),count:()=>state.maps.length,open:selectChip,cards:pageCards,dock:map=>zoneDock('vmin',mapKeyOf(map))};
function paintMaps(){fitMaps(part('maps'),state.maps.map(map=>map.cells));part('maps').replaceChildren(...shownMaps().map(map=>paintMap(map)));}

// Zones of the maps on screen, drawn over the cells. The Vmin values stay as they are.
const zoneView={request:0,found:null};
const lotKey=map=>lotPrefix(rowOf(map).realLot??rowOf(map).lot);
const zoneCells=(map,zone,found=zoneView.found)=>{
  const zoneOf=found.lots[lotKey(map)];
  return map.cells.filter(([x,y])=>zoneOf.get(x+','+y)===zone);
};
async function paintZones(){
  const request=++zoneView.request,{maps}=state;
  if(!maps.length)return;
  const found=await mapZones(maps.map(map=>({source:{lot:lotKey(map)}})));
  if(request!==zoneView.request||maps!==state.maps)return;
  zoneView.found=found;
  part('maps').classList.toggle('vm-zoned',zoneState.on);
  paintZoneLines();
}
function paintZoneLines(){
  const {found}=zoneView;
  if(!found&&zoneState.on)return;
  const looks=mapLineLooks(state.maps);
  if(found)zoneLineOf(looks);
  state.maps.forEach(map=>paintMapZones(cardOf(map),map,found,looks));
  paintZoneReference('vmin');
}
// The chip colors of all maps on screen decide the color of the lines.
const cellColors={noFail:'#cceeff',other:'#d9e1e7'};
const mapLineLooks=maps=>zoneLineLooks(maps.flatMap(map=>map.cells.map(([,,kind,value])=>
  kind==='vmin'||kind==='below'?voltageColor(value,map):kind==='no-fail'?cellColors.noFail:cellColors.other)));
function paintMapZones(card,map,found,looks){
  card.querySelectorAll('.vm-zone-lines,.wm-zones').forEach(node=>node.remove());
  const plane=card.querySelector('.vm-plane-box'),zoneOf=found?.lots[lotKey(map)];
  if(!plane)return;
  for(const cell of plane.querySelectorAll('.vm-cell'))
    cell.style.boxShadow=zoneOf?'inset 0 -3px '+zoneColors[zoneOf.get(cell.dataset.die)]:'';
  if(!zoneOf)return;
  const xs=map.cells.map(cell=>cell[0]),ys=map.cells.map(cell=>cell[1]),x0=Math.min(...xs)-1,y0=Math.min(...ys)-1;
  // One unit is one die, headings included, so the lines follow any cell size.
  const lines=exportSvgNode('svg',{viewBox:'0 0 '+(Math.max(...xs)-x0+1)+' '+(Math.max(...ys)-y0+1),preserveAspectRatio:'none',class:'vm-zone-lines','aria-hidden':'true'});
  const d=zoneBorders(map.cells,zoneOf).map(([x1,y1,x2,y2])=>'M'+(x1-x0)+' '+(y1-y0)+'L'+(x2-x0)+' '+(y2-y0)).join('');
  if(d)for(const [stroke,width] of looks)
    lines.append(exportSvgNode('path',{d,stroke,'stroke-width':width,'stroke-linecap':'round',fill:'none','vector-effect':'non-scaling-stroke'}));
  plane.append(lines);
  const row=el('div','Median','wm-zones');
  found.names.forEach((name,zone)=>{
    const stats=boxStats(zoneCells(map,zone,found)),item=el('span'),mark=el('i');
    mark.style.background=zoneColors[zone];
    item.title='Median of '+stats.n+' chips with an exact Vmin · No fail '+stats.noFail+' · ≤'+formatted(map.voltages[0])+' '+stats.below+' · Can\'t Judge '+stats.unknown;
    item.append(mark,name,el('b',stats.n?formatted(stats.median):'—'));
    row.append(item);
  });
  card.append(row);
}
function zoneSheet(){
  const {found}=zoneView;
  if(!found||!zoneState.on)return [];
  const rows=[['Lot','Wafer','WT / Stage','Monitor','Zone','Chips','Median Vmin (V)','Exact Vmin','No fail','≤ Lowest step','Can\'t Judge']];
  for(const map of state.maps){
    const row=sourceOf(map.source);
    found.names.forEach((name,zone)=>{
      const cells=zoneCells(map,zone),stats=boxStats(cells);
      rows.push([row.lot,lotWafer(row.wafer),lotStageLabel(row),shortMonitor(map.monitor),name,cells.length,
        stats.n?{v:stats.median,places:formatted(stats.median).split('.')[1].length}:null,stats.n,stats.noFail,stats.below,stats.unknown]);
    });
  }
  return [{name:'Zones',title:'Vmin by wafer zone',note:vminName()+' (V) · Medians use chips with an exact Vmin',heads:1,rows}];
}

function quantile(sorted,q){
  const at=(sorted.length-1)*q, low=Math.floor(at);
  return sorted[low]+(sorted[Math.min(low+1,sorted.length-1)]-sorted[low])*(at-low);
}
function boxStats(cells){
  const values=cells.filter(cell=>cell[2]==='vmin').map(cell=>cell[3]).sort((a,b)=>a-b);
  const count=kind=>cells.filter(cell=>cell[2]===kind).length;
  const stats={n:values.length,noFail:count('no-fail'),below:count('below'),
    unknown:count('upper')+count('missing')+count('uncertain')};
  if(!values.length)return stats;
  const q1=quantile(values,.25), median=quantile(values,.5), q3=quantile(values,.75);
  // The margin keeps values exactly on a fence inside despite binary rounding.
  const reach=1.5*(q3-q1)+1e-9;
  const inside=values.filter(value=>value>=q1-reach&&value<=q3+reach);
  return {...stats,q1,median,q3,mean:values.reduce((sum,value)=>sum+value,0)/values.length,low:inside[0],high:inside.at(-1),
    outlier:value=>value<q1-reach||value>q3+reach,outliers:values.length-inside.length};
}
const boxItem='Vmin info.';
const boxTitleKey=monitors=>'vmin/'+monitors.join('/');
// Several Monitors share one chart, with the Monitors of a wafer side by side. A letter under
// each box names its Monitor. Every Monitor keeps its own Vmin, and is marked on its own.
const monitorTones=['#076e68','#764392','#a75809','#5b6b79','#87790a','#0f8fa8','#b04a8a'];
function paintBox(monitors){
  const several=monitors.length>1;
  // Keep each lot together. The report order (wafer first) is kept within a lot.
  const lotOf=map=>state.catalog.sources.find(source=>source.id===map.source).lot;
  const maps=state.maps.filter(map=>monitors.includes(map.monitor)).sort((a,b)=>numericOrder(lotOf(a),lotOf(b)));
  const wafers=new Set(maps.map(map=>map.source)).size, at=map=>monitors.indexOf(map.monitor), nameOf=name=>monitorNames.on?shortMonitor(name):boxLabelOf(name,monitors), letter=map=>nameOf(map.monitor);
  const voltages=[...new Set(maps.flatMap(map=>map.voltages))].sort((a,b)=>a-b);
  const lowest=voltages[0], highest=voltages.at(-1);
  const card=el('section',null,'card vm-box-card');
  const heading=el('div',null,'vm-map-heading');
  const title=el('div');
  title.append(titleEditor(boxTitleKey(monitors),'Vmin Box Plot · '+monitors.map(shortMonitor).join(' / '),()=>{paintBoxes();markFocus();}),
    el('p',vminName()+' · sweep '+formatted(lowest)+' to '+formatted(highest)+' V · one dot per chip'+(several?' · Monitors side by side per wafer':'')));
  heading.append(title,el('span',wafers+(wafers===1?' wafer':' wafers'),'vm-chip-count'));
  const boxes=maps.map(map=>boxStats(map.cells)),marks=maps.map(()=>null);
  const manyLots=new Set(maps.map(lotOf)).size>1;
  const key=(name,i)=>{
    const item=chartLegend([shortMonitor(name)],[monitorTones[i%monitorTones.length]]).firstChild;
    if(!monitorNames.on)item.firstChild.after(boxLabelEditor(name,monitors),' · ');
    return item;
  };
  card.append(heading);
  monitors.forEach((name,i)=>{
    const own=maps.flatMap((map,index)=>map.monitor===name?[index]:[]),sets=own.map(index=>boxes[index]),found=medianMarks(sets,boxItem);
    own.forEach((index,j)=>{marks[index]=found[j];});
    const names=own.map(index=>(manyLots?lotOf(maps[index])+' ':'')+lotWafer(sourceOf(maps[index].source).wafer));
    const line=markLegend(found,names,sets,value=>formatted(value)+' V',boxItem);
    if(several)line.prepend(key(name,i));
    card.append(line);
  });

  // Chips without one sit in the bands outside it.
  const axisWidth=88, room=Math.max(420,(part('boxes').clientWidth||pageWidth())-axisWidth-34);
  const column=Math.max(20,Math.min(state.column,room/maps.length));
  const width=Math.ceil(column*maps.length);
  boxWidth.fit(28,columnLimit(room,maps.length));
  // Every tested step takes the same height, whatever the voltage difference.
  const gaps=voltages.slice(1).map((value,i)=>value-voltages[i]);
  const unit=24, plot=Math.max(1,gaps.length)*unit, heights=voltages.map((_,i)=>i*unit);
  const band=32, upperBand=34, top=upperBand+band, bottom=top+plot+24, belowBand=bottom, floor=belowBand+band;
  // Monitor names stand upright when a column is too narrow for them.
  const nameSize=several?Math.max(...monitors.map(name=>[...nameOf(name)].reduce((sum,char)=>sum+(char>'\u2e7f'?13:7.4),0))):0;
  const upright=nameSize+10>column&&nameSize>8;
  const labels=floor+17, waferLabels=labels+(several?20:0)+(upright?nameSize-6:0), height=waferLabels+10;
  const y=value=>{
    const i=Math.max(0,voltages.findLastIndex(voltage=>voltage<=value));
    const part=i<gaps.length?(value-voltages[i])/gaps[i]*(heights[i+1]-heights[i]):0;
    return bottom-12-heights[i]-part;
  };
  const canvas=(wide,name)=>exportSvgNode('svg',{viewBox:'0 0 '+wide+' '+height,width:wide,height,...name});
  const axis=canvas(axisWidth,{'aria-hidden':'true'});
  const svg=canvas(width,{role:'img','aria-label':monitors.map(shortMonitor).join(', ')+' '+vminName()+' box plot by wafer'});
  const add=(tag,attrs,text,parent=svg)=>{const node=exportSvgNode(tag,attrs,text);parent.append(node);return node;};
  const label=(text,at,className='vm-box-tick')=>add('text',{x:axisWidth-7,y:at+4,'text-anchor':'end',class:className},text,axis);
  const lowOf=map=>'≤'+formatted(Math.min(...map.voltages));
  const lowText=new Set(maps.map(lowOf)).size===1?lowOf(maps[0]):'≤Lowest';
  add('rect',{x:0,y:upperBand,width,height:band,class:'vm-box-unknown'});
  add('rect',{x:0,y:belowBand,width,height:band,class:'vm-box-below'});
  label('Can\'t Judge',upperBand+band/2);
  label(lowText,belowBand+band/2);
  for(const value of voltages){
    label(formatted(value),y(value));
    add('line',{x1:0,x2:width,y1:y(value),y2:y(value),class:'vm-box-grid'});
  }
  add('line',{x1:axisWidth-.5,x2:axisWidth-.5,y1:upperBand,y2:floor,class:'vm-box-axis'},null,axis);

  const dots=[], notes=[];
  let lotStart=0, waferStart=0, accent='';
  maps.forEach((map,i)=>{
    const row=state.catalog.sources.find(source=>source.id===map.source);
    const next=maps[i+1]&&state.catalog.sources.find(source=>source.id===maps[i+1].source);
    if(maps[i-1]===undefined||lotOf(maps[i-1])!==row.lot)accent='--accent:'+accentOf(row.lot);
    const left=i*column, center=left+column/2, stats=boxes[i], mark=marks[i], last=maps[i+1]?.source!==map.source;
    if(next?.lot!==row.lot){
      add('rect',{x:lotStart+1,y:4,width:left+column-lotStart-2,height:22,rx:5,class:'vm-box-lot-bar',style:accent});
      add('text',{x:(lotStart+left+column)/2,y:20,'text-anchor':'middle',class:'vm-box-lot'},row.lot);
      if(next)add('line',{x1:left+column,x2:left+column,y1:upperBand,y2:height,class:'vm-box-split'});
      lotStart=left+column;
    }
    const tone=mark?'--accent:'+betterColors[mark]:several?'--accent:'+monitorTones[at(map)%monitorTones.length]:accent;
    const note=notes.push(waferLabel(row)+' · '+shortMonitor(map.monitor)+(mark?' · '+(mark==='better'?'Better':'Worse')+' median':'')+'\n'+
      (stats.n?'Median '+formatted(stats.median)+' V · Q1 '+formatted(stats.q1)+' · Q3 '+formatted(stats.q3)+
        '\nWhiskers '+formatted(stats.low)+' to '+formatted(stats.high)+' V · '+stats.outliers+(stats.outliers===1?' outlier':' outliers'):'No exact Vmin values')+
      '\nn '+stats.n+' · No fail '+stats.noFail+' · '+lowOf(map)+' '+stats.below+' · Can\'t Judge '+stats.unknown)-1;
    add('rect',{x:left,y:upperBand,width:column,height:height-upperBand,class:'vm-box-hit','data-note':note});
    const half=boxHalf(column);
    if(stats.n){
      const line=(x1,x2,y1,y2,className='vm-box-line')=>add('line',{x1,x2,y1,y2,class:className,style:tone});
      line(center,center,y(stats.high),y(stats.q3));
      line(center,center,y(stats.q1),y(stats.low));
      for(const end of [stats.high,stats.low])line(center-half*.45,center+half*.45,y(end),y(end));
      add('rect',{x:center-half,y:y(stats.q3),width:half*2,height:Math.max(1,y(stats.q1)-y(stats.q3)),class:'vm-box'+(mark?' vm-box-marked':''),rx:2.5,style:tone});
    }
    const groups=new Map();
    for(const cell of map.cells){
      // Chips without a fail have no Vmin to place; the tooltip counts them.
      if(cell[2]==='no-fail')continue;
      const level=cell[2]==='vmin'?y(cell[3]):cell[2]==='below'?belowBand+band/2:upperBand+band/2;
      if(!groups.has(level))groups.set(level,[]);
      groups.get(level).push(cell);
    }
    const pitch=column<30?3.4:column<50?4.2:5.2, radius=column<30?1.3:column<50?1.6:2, perRow=Math.max(3,Math.floor((half*2-2)/pitch));
    for(const [level,cells] of groups){
      const lines=Math.ceil(cells.length/perRow), rise=Math.min(pitch,(level<=upperBand+band||level>=belowBand?band-8:unit-4)/lines);
      cells.forEach((cell,j)=>{
        const line=Math.floor(j/perRow), inLine=Math.min(perRow,cells.length-line*perRow);
        const kind=cell[2]==='vmin'?(stats.outlier(cell[3])?'outlier':'chip'):cell[2];
        add('circle',{cx:(center+(j%perRow-(inLine-1)/2)*pitch).toFixed(1),cy:(level+(line-(lines-1)/2)*rise).toFixed(1),r:radius,
          class:'vm-box-dot','data-kind':kind,style:tone,'data-dot':dots.push([map,cell])-1,'data-chip':[map.source,at(map),cell[0],cell[1]].join()});
      });
    }
    if(stats.n)add('line',{x1:center-half,x2:center+half,y1:y(stats.median),y2:y(stats.median),class:'vm-box-median',style:tone});
    if(upright){
      const wide=Math.min(18,column-2);
      if(mark)add('rect',{x:center-wide/2,y:floor+4,width:wide,height:nameSize+8,rx:4,fill:betterColors[mark]});
      add('text',{transform:'translate('+(center+4)+' '+(floor+8)+') rotate(-90)','text-anchor':'end',class:'vm-box-tick',...(mark?{style:'fill:#fff'}:{})},letter(map));
    }else{
      const wide=Math.min(column-2,Math.max(34,nameSize+10));
      if(mark)add('rect',{x:center-wide/2,y:labels-13,width:wide,height:17,rx:4,fill:betterColors[mark]});
      add('text',{x:center,y:labels,'text-anchor':'middle',class:'vm-box-tick'+(column<28?' vm-box-narrow':''),...(mark?{style:'fill:#fff'}:{})},several?letter(map):lotWafer(row.wafer));
    }
    if(several&&last){
      add('text',{x:(waferStart+left+column)/2,y:waferLabels,'text-anchor':'middle',class:'vm-box-tick'},lotWafer(row.wafer));
      if(next?.lot===row.lot)add('line',{x1:left+column,x2:left+column,y1:upperBand,y2:height,class:'vm-box-wafer-split'});
      waferStart=left+column;
    }
  });
  // Drawn last, so no dot covers a label.
  if(medianLabels.on)drawMedianLabels(add,boxes.flatMap((stats,i)=>stats.n?[{text:formatted(stats.median),x:(i+.5)*column,y:y(stats.median)}]:[]),boxHalf(column),column);
  svg.addEventListener('pointermove',event=>{
    const {dot,note}=event.target.dataset;
    if(dot!==undefined){
      const [map,[x,y,...result]]=dots[dot];
      const row=state.catalog.sources.find(source=>source.id===map.source);
      showTip(tipText(waferLabel(row)+' · X '+x+' · Y '+y,result,map),event.clientX,event.clientY);
    }else if(note!==undefined)showTip(notes[note],event.clientX,event.clientY);
    else hideTip();
  });
  svg.addEventListener('pointerleave',hideTip);
  svg.addEventListener('click',event=>{
    const {dot}=event.target.dataset;
    if(dot===undefined)return;
    const [map,[x,y]]=dots[dot];
    selectChip({source:map.source,monitor:map.monitor,x,y},event.target);
  });
  const scroller=el('div',null,'vm-box-scroll');
  scroller.append(svg);
  const frame=el('div',null,'vm-box-frame');
  frame.append(axis,scroller);
  card.monitors=monitors;
  card.classList.toggle('vm-box-several',several);
  card.drawing=[axis,svg];
  card.append(frame);
  return card;
}
keepLegendsAligned(part('boxes'),true);
state.column=savedColumn('studio.vminBoxWidth');
const boxWidth=widthSlider('studio.vminBoxWidth',state,()=>{paintBoxes();markFocus();});
const boxBetter=betterSwitch(boxItem,()=>{paintBoxes();markFocus();});
const boxLabels=medianSwitch(()=>{paintBoxes();markFocus();});
// The letter of a Monitor can be replaced by a typed name, which stays with that Monitor.
const boxNamesTyped=new Map(Object.entries(JSON.parse(pageStore.get('studio.vminLabels')??'{}')));
function boxLabelOf(name,monitors){return boxNamesTyped.get(name)??String.fromCharCode(65+monitors.indexOf(name));}
function boxLabelEditor(name,monitors){
  const now=boxLabelOf(name,monitors),label=el('b',now,'chart-title vm-box-name');
  label.contentEditable='plaintext-only';
  label.spellcheck=false;
  label.title='Click to rename. Enter saves, Esc cancels. Leave it blank for the letter.';
  label.setAttribute('role','textbox');
  label.setAttribute('aria-label','Label of '+shortMonitor(name));
  label.onfocus=()=>getSelection().selectAllChildren(label);
  label.onkeydown=event=>{
    if(event.isComposing)return;  // Enter also confirms Chinese input.
    if(event.key==='Enter'){event.preventDefault();label.blur();}
    if(event.key==='Escape'){label.textContent=now;label.blur();}
  };
  label.onblur=()=>{
    const text=[...label.textContent.replace(/\s+/g,' ').trim()].slice(0,24).join('');
    if(text===now)return void(label.textContent=now);
    if(text)boxNamesTyped.set(name,text);
    else boxNamesTyped.delete(name);
    pageStore.set('studio.vminLabels',JSON.stringify(Object.fromEntries(boxNamesTyped)));
    paintBoxes();markFocus();
  };
  return label;
}
// Side by side, the boxes carry this label or the name of their Monitor.
const monitorNames={on:pageStore.get('studio.vminNames')==='true'};
const boxNames=el('label',null,'median-switch'),boxNamesInput=el('input');
boxNamesInput.type='checkbox';
boxNamesInput.onchange=()=>{
  monitorNames.on=boxNamesInput.checked;
  pageStore.set('studio.vminNames',monitorNames.on);
  paintBoxes();markFocus();
};
boxNames.append(boxNamesInput,'Monitor names');
boxNames.show=()=>{
  boxNamesInput.checked=monitorNames.on;
  boxNames.hidden=splitMonitors.on||new Set(state.maps.map(map=>map.monitor)).size<2;
};
// Several Monitors: one chart with them side by side per wafer, or one chart each.
const boxLayout=el('div',null,'chips vm-box-layout');
for(const [text,split] of [['Side by side',false],['Separate',true]]){
  const choice=button(text,safe(async()=>{
    if(splitMonitors.on===split)return;
    splitMonitors.on=split;
    paintBoxes();markFocus();
    await api('box-options',{split});
  }));
  choice.dataset.split=split;
  boxLayout.append(choice);
}
boxLayout.show=()=>{
  boxLayout.hidden=new Set(state.maps.map(map=>map.monitor)).size<2;
  for(const choice of boxLayout.children){
    const on=choice.dataset.split===String(splitMonitors.on);
    choice.classList.toggle('active',on);choice.setAttribute('aria-pressed',on);
  }
};
// Cumulative: the share of chips that pass at each voltage, one curve per Lot and Monitor.
const savedReach=(key,usual)=>Math.min(100,Math.max(1,Number(pageStore.get(key))||usual));
const reaches={ecdf:savedReach('studio.vminReach',50),bits:savedReach('studio.vminReachBits',90)};
const curve={mode:['ecdf','bits','sigma','pair'].includes(pageStore.get('studio.vminChart'))?pageStore.get('studio.vminChart'):'box',
  get reach(){return reaches[this.mode];}};
const chartTabs=el('div',null,'chips vm-box-layout');
for(const [mode,label] of [['box','Box plot'],['ecdf','ECDF'],['bits',''],['sigma','Sigma'],['pair','Correlation']]){
  const tab=button(label,()=>{
    curve.mode=mode;
    pageStore.set('studio.vminChart',mode);
    paintBoxes();markFocus();
  });
  tab.dataset.mode=mode;
  chartTabs.append(tab);
}
chartTabs.show=()=>{
  for(const tab of chartTabs.children){
    if(tab.dataset.mode==='bits')tab.textContent=rangeName();
    const on=tab.dataset.mode===curve.mode;
    tab.classList.toggle('active',on);tab.setAttribute('aria-pressed',on);
  }
};
const reachControl=el('label','Reach ','box-width vm-reach'),reachSlider=el('input'),reachInput=el('input');
Object.assign(reachSlider,{type:'range',min:1,max:100,step:1,title:'Share of chips. The chart shows the voltage where each curve reaches it.'});
Object.assign(reachInput,{type:'number',min:1,max:100,step:'any'});
reachInput.setAttribute('aria-label','Share of chips in percent');
function setReach(value){
  reaches[curve.mode]=Math.min(100,Math.max(1,Number(value)||curve.reach));
  pageStore.set(curve.mode==='bits'?'studio.vminReachBits':'studio.vminReach',curve.reach);
  reachControl.show();
  redrawCurves();
}
reachControl.show=()=>{reachSlider.value=reachInput.value=curve.reach;};
reachSlider.oninput=()=>setReach(reachSlider.value);
reachInput.onchange=()=>setReach(reachInput.value);
reachControl.append(reachSlider,reachInput,'%');
const redrawCurves=()=>{for(const card of part('boxes').children)card.redraw?.();};
addEventListener('chartheight',()=>{for(const card of part('boxes').children)card.drawChips?.();});

const curveTones=['#076e68','#d97a1c','#365897','#b0447a','#764392','#2a9d62','#a75809','#0f8f9c','#8a2f2f','#55703a','#3f4fae','#6b7480'];
const curveDashes=['','8 4','2 4','10 4 2 4','5 3','1 3','12 3'];
function curveSets(monitors){
  const maps=state.maps.filter(map=>monitors.includes(map.monitor));
  const lots=[...new Set(maps.map(map=>sourceOf(map.source).lot))].sort(numericOrder),both=lots.length>1&&monitors.length>1;
  return lots.flatMap(lot=>monitors.map((monitor,i)=>{
    const own=maps.filter(map=>map.monitor===monitor&&sourceOf(map.source).lot===lot),cells=own.flatMap(map=>map.cells);
    const voltages=[...new Set(own.flatMap(map=>map.voltages))].sort((a,b)=>a-b),count=kind=>cells.filter(cell=>cell[2]===kind).length;
    // Chips without enough data for a judgement are left out. A chip still over the limit at the highest step counts, but never passes.
    const open=count('missing')+count('uncertain'),n=cells.length-open;
    const values=cells.filter(cell=>cell[2]==='vmin').map(cell=>cell[3]),low=count('below')+count('no-fail');
    const points=voltages.map(voltage=>{const passed=low+values.filter(value=>value<=voltage+1e-9).length;return {voltage,passed,share:n?passed/n:0};});
    return {lot,monitor,wafers:own.length,n,open,points,name:lot+(monitors.length>1?' · '+shortMonitor(monitor):''),
      dash:both?curveDashes[i%curveDashes.length]:'',color:monitors.length===1?accentOf(lot):null};
  })).filter(set=>set.points.length).map((set,i)=>({...set,color:set.color??curveTones[i%curveTones.length]}));
}
const reachOf=set=>set.n?set.points.find(point=>point.share*100>=curve.reach-1e-9)??null:null;
const shareText=share=>{
  const percent=share*100,text=percent.toFixed(1);
  // Never round up to 100 % while a chip is missing.
  return (share<1&&text==='100.0'?'99.9':text.replace(/\.0$/,''))+'%';
};
const curveUsual=monitors=>'Vmin ECDF · '+monitors.map(shortMonitor).join(' / ');
const curveTitleKey=monitors=>'vmin-ecdf/'+monitors.join('/');
const chartTitleOf=monitors=>curve.mode==='pair'?chartTitles.get(pairTitleKey(monitors))??pairUsual(monitors):curve.mode==='sigma'?chartTitles.get(sigmaTitleKey(monitors))??sigmaUsual(monitors):curve.mode==='bits'?chartTitles.get(rangeTitleKey(monitors))??rangeUsual(monitors):curve.mode==='ecdf'?chartTitles.get(curveTitleKey(monitors))??curveUsual(monitors):
  chartTitles.get(boxTitleKey(monitors))??'Vmin Box Plot · '+monitors.map(shortMonitor).join(' / ');
function paintCurve(monitors){
  const sets=curveSets(monitors),voltages=[...new Set(sets.flatMap(set=>set.points.map(point=>point.voltage)))].sort((a,b)=>a-b);
  const wafers=new Set(state.maps.filter(map=>monitors.includes(map.monitor)).map(map=>map.source)).size;
  const card=el('section',null,'card vm-box-card'),top=el('div',null,'vm-map-heading'),title=el('div'),side=el('div',null,'vm-curve-side');
  title.append(titleEditor(curveTitleKey(monitors),curveUsual(monitors),()=>{paintBoxes();markFocus();}),
    el('p',vminName()+' · sweep '+formatted(voltages[0])+' to '+formatted(voltages.at(-1))+' V · share of chips with their Vmin at or below each voltage'));
  const frame=el('div',null,'vm-curve-frame'),plot=el('div'),keys=el('div');
  frame.append(plot);
  side.append(chartWidthControl(frame,redrawCurves),el('span',wafers+(wafers===1?' wafer':' wafers'),'vm-chip-count'));
  top.append(title,side);
  card.append(top,keys,frame);
  card.redraw=()=>{
    // Another chart may have changed the shared width.
    frame.style.width='calc((100% - 20px) * '+lotState.chartWidth/100+')';
    const field=side.querySelector('.chart-width input');
    if(document.activeElement!==field)field.value=lotState.chartWidth;
    keys.replaceChildren(chartLegend(sets.map(set=>{
      const at=reachOf(set);
      return set.name+' · n='+set.n.toLocaleString()+' · '+(at?curve.reach+'% at '+formatted(at.voltage)+' V':curve.reach+'% not reached')+
        (set.open?' · '+set.open.toLocaleString()+' left out':'');
    }),sets.map(set=>set.color)));
    const svg=curveDrawing(sets,voltages,monitors);
    plot.replaceChildren(svg);
    card.drawing=[svg];
  };
  card.monitors=[];
  return card;
}
function curveDrawing(sets,voltages,monitors){
  const width=Math.max(420,Math.round(((part('boxes').clientWidth||pageWidth())-50)*lotState.chartWidth/100)),height=380;
  const left=64,right=width-24,top=30,bottom=height-62;
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+width+' '+height,role:'img','aria-label':monitors.map(shortMonitor).join(', ')+' cumulative Vmin distribution'});
  const add=(tag,attrs,text,parent=svg)=>{const node=exportSvgNode(tag,attrs,text);parent.append(node);return node;};
  const y=lotY({add,left,right,top,bottom},100,'Cumulative',value=>value+'%');
  const step=(right-left)/voltages.length,x=voltage=>left+(voltages.indexOf(voltage)+.5)*step;
  const reached=new Set(sets.map(set=>reachOf(set)?.voltage));
  // Leave out labels that would touch, but keep the voltages of the selected percentage.
  let end=-Infinity;
  voltages.forEach((voltage,i)=>{
    const at=x(voltage),near=voltages.slice(i+1).some(other=>reached.has(other)&&x(other)-at<42);
    add('line',{x1:at,x2:at,y1:top,y2:bottom,class:'chart-grid'});
    if(reached.has(voltage)){
      add('rect',{x:at-21,y:bottom+6,width:42,height:19,rx:4,fill:'#143550'});
      add('text',{x:at,y:bottom+20,'text-anchor':'middle',class:'chart-label',style:'fill:#fff'},formatted(voltage));
      end=at;
    }else if(at-end>=42&&!near){add('text',{x:at,y:bottom+20,'text-anchor':'middle',class:'chart-label'},formatted(voltage));end=at;}
  });
  add('line',{x1:left,x2:left,y1:top,y2:bottom,class:'chart-axis'});
  add('line',{x1:left,x2:right,y1:bottom,y2:bottom,class:'chart-axis'});
  add('text',{x:(left+right)/2,y:height-10,'text-anchor':'middle',class:'chart-label chart-axis-title'},'Vmin (V)');
  const level=y(curve.reach);
  add('line',{x1:left,x2:right,y1:level,y2:level,stroke:'#143550','stroke-width':1.4,'stroke-dasharray':'6 4'});
  add('text',{x:right-4,y:level<top+18?level+16:level-6,'text-anchor':'end',class:'chart-label'},curve.reach+'%');
  for(const set of sets){
    let path='M '+left+' '+bottom;
    for(const point of set.points)path+=' H '+x(point.voltage)+' V '+y(point.share*100);
    add('path',{d:path+' H '+right,fill:'none',stroke:set.color,'stroke-width':2.2,...(set.dash?{'stroke-dasharray':set.dash}:{})});
  }
  for(const set of sets){
    const at=reachOf(set);
    if(at)add('line',{x1:x(at.voltage),x2:x(at.voltage),y1:level,y2:bottom,stroke:set.color,'stroke-width':1.6,'stroke-dasharray':'5 4'});
    for(const point of set.points){
      const note=set.name+' · '+formatted(point.voltage)+' V\n'+shareText(point.share)+' · '+point.passed.toLocaleString()+' of '+set.n.toLocaleString()+' chips';
      add('circle',{cx:x(point.voltage),cy:y(point.share*100),r:point===at?5:3.4,fill:set.color,stroke:'#fff','stroke-width':1.2,'data-note':note,role:'img','aria-label':note.replace('\n',' · ')});
    }
  }
  svg.addEventListener('pointermove',event=>{
    const {note}=event.target.dataset;
    if(note)showTip(note,event.clientX,event.clientY);else hideTip();
  });
  svg.addEventListener('pointerleave',hideTip);
  return svg;
}
function curveSheets(){
  const place=value=>({v:value,places:formatted(value).split('.')[1].length}),note=vminName();
  const every=boxCharts().map(monitors=>[monitors,curveSets(monitors)]);
  return [...every.map(([monitors,sets])=>{
    const voltages=[...new Set(sets.flatMap(set=>set.points.map(point=>point.voltage)))].sort((a,b)=>a-b);
    return {name:every.length>1?'ECDF '+shortMonitor(monitors[0]):'ECDF',title:chartTitleOf(monitors),note:note+' · Percent of chips with their Vmin at or below each voltage',heads:1,
      rows:[['Vmin (V)',...sets.map(set=>set.name)],...voltages.map(voltage=>[place(voltage),...sets.map(set=>{
        const point=set.points.findLast(point=>point.voltage<=voltage);
        return point?{v:point.share,percent:true,places:1}:null;
      })])]};
  }),{name:'Reach',title:'Voltage that covers the Vmin of '+curve.reach+'% of chips',note,heads:1,
    rows:[['Lot','Monitor','Wafers','Chips judged','Left out','Reach (%)','Vmin (V)'],...every.flatMap(([,sets])=>sets.map(set=>{
      const at=reachOf(set);
      return [set.lot,shortMonitor(set.monitor),set.wafers,set.n,set.open,curve.reach,at?place(at.voltage):'Not reached'];
    }))]}];
}
// Compares wafers or Lots from 0 bit to the n set beside the chart. Voltages are places on the ladder of the Monitor:
// 0 fewer fail bits than allowed at the lowest step (≤) or no fail, 1 the lowest step, one more than the steps for a fail at the highest one.
const ranges={bits:[],limit:null,wafers:new Map(),sets:new Map(),by:pageStore.get('studio.vminCompare')==='lot'?'lot':'wafer',reference:'',pattern:'',request:0};
const wholeBits=value=>Math.min(1000000,Math.max(1,Math.round(Number(value))||10));
ranges.last=wholeBits(pageStore.get('studio.vminRange')??10);
const rangeLast=()=>ranges.last;
// The slider moves in steps of 5. Any whole number can be typed.
const rangeControl=el('label','0 to ','box-width vm-range-bits'),rangeSlider=el('input'),rangeInput=el('input');
Object.assign(rangeSlider,{type:'range',min:5,max:100,step:5,title:'Largest number of fail bits compared'});
Object.assign(rangeInput,{type:'number',min:1,max:1000000,step:1});
rangeInput.setAttribute('aria-label','Largest number of fail bits');
rangeControl.append(rangeSlider,rangeInput,'bit');
rangeControl.show=()=>{rangeSlider.value=rangeInput.value=ranges.last;};
let rangeTimer;
function setRange(value){
  clearTimeout(rangeTimer);
  ranges.last=wholeBits(value);
  pageStore.set('studio.vminRange',String(ranges.last));
  paintBoxes();
}
rangeSlider.oninput=()=>{rangeInput.value=rangeSlider.value;clearTimeout(rangeTimer);rangeTimer=setTimeout(()=>setRange(rangeSlider.value),200);};
rangeInput.onchange=()=>setRange(rangeInput.value);
const rangeName=()=>'0–'+rangeLast()+' bit';
const rangeKey=(source,monitor)=>source+':'+monitor;
const middle=values=>quantile([...values].sort((a,b)=>a-b),.5);
const fewestWafers=5,fewestPairs=7;  // With fewer wafers (on a side, or as pairs of Patterns), a chance below 1 % is impossible.
const rangeBy=el('div',null,'chips vm-box-layout');
for(const [by,label] of [['wafer','By wafer'],['lot','By Lot']]){
  const choice=button(label,()=>{
    ranges.by=by;ranges.reference='';
    pageStore.set('studio.vminCompare',by);
    paintBoxes();markFocus();
  });
  choice.dataset.by=by;
  rangeBy.append(choice);
}
rangeBy.show=()=>{for(const choice of rangeBy.children){
  const on=choice.dataset.by===ranges.by;
  choice.classList.toggle('active',on);choice.setAttribute('aria-pressed',on);
}};
const rangeReference=el('label','Compare with '),rangeSelect=el('select');
rangeSelect.setAttribute('aria-label','Compare with');
rangeSelect.onchange=()=>{ranges[merged()?'pattern':'reference']=rangeSelect.value;redrawCurves();};
rangeReference.append(rangeSelect);
const placeText=(rank,voltages)=>rank<1?'≤'+formatted(voltages[0]):rank>voltages.length?'>'+formatted(voltages.at(-1)):formatted(voltages[rank-1]);
const shortNumber=value=>value.toFixed(1).replace('-0.0','0.0');
// Side by side: several Patterns in one chart, compared on the same chips.
const shownMonitors=()=>[...new Set(state.maps.map(map=>map.monitor))];
// Patterns with different sweeps are compared on the voltages they have in common.
const sharedSteps=monitors=>{
  const ladders=state.maps.filter(map=>monitors.includes(map.monitor)).map(map=>map.voltages);
  return ladders[0]?.filter(step=>ladders.every(ladder=>ladder.some(other=>Math.abs(other-step)<1e-6)))??[];
};
const merged=()=>{const monitors=shownMonitors();return !splitMonitors.on&&monitors.length>1&&sharedSteps(monitors).length>1;};
const levelOf=ranks=>ranks.reduce((sum,rank)=>sum+rank,0)/ranks.length;
function measured(set){
  const judged=set.wafers.flatMap(wafer=>wafer.judged),levels=set.wafers.flatMap(wafer=>wafer.levels);
  // A chip counts for the whole range or not at all, so every bit number describes the same chips.
  return {...set,n:judged.length,open:set.wafers.reduce((sum,wafer)=>sum+wafer.chips.length,0)-judged.length,levels,
    ranks:ranges.bits.map((_,i)=>judged.map(chip=>chip[2][i]).sort((a,b)=>a-b)),
    level:levels.length?middle(levels):null,gap:judged.length?middle(judged.map(([,,ranks])=>ranks[0]-ranks.at(-1))):null};
}
function patternSets(monitors){
  const steps=sharedSteps(monitors),groups=new Map(),maps=state.maps.filter(map=>monitors.includes(map.monitor));
  const rows=[...new Set(maps.map(map=>map.source))].map(sourceOf),lots=[...new Set(rows.map(row=>row.lot))].sort(numericOrder);
  for(const lot of lots)for(const row of rows.filter(row=>row.lot===lot)){
    const same=rows.some(other=>other.id!==row.id&&other.lot===lot&&other.wafer===row.wafer),name=ranges.by==='lot'?lot:waferLabel(row)+(same?' · R'+row.id:'');
    if(!groups.has(name))groups.set(name,{group:name,lot,wafers:[]});
    // The lowest common voltage that passes. Above the last one: none of them does.
    const lists=monitors.map(monitor=>{
      const own=ranges.wafers.get(rangeKey(row.id,monitor));
      const place=rank=>{
        if(!rank)return rank;
        const at=rank>own.voltages.length?-1:steps.findIndex(step=>step>own.voltages[rank-1]-1e-6);
        return at<0?steps.length+1:at+1;
      };
      return new Map((own?.chips??[]).map(([x,y,ranks])=>[x+','+y,[x,y,ranks.map(place)]]));
    });
    const keys=[...new Set(lists.flatMap(list=>[...list.keys()]))];
    // Only chips judged in every Pattern, in the same order, so they can be compared one by one.
    const both=keys.filter(key=>lists.every(list=>list.has(key)&&!list.get(key)[2].includes(null)));
    groups.get(name).wafers.push({row,lists,keys,both});
  }
  return [...groups.values()].flatMap(({group,lot,wafers})=>monitors.map((monitor,i)=>({...measured({name:group+' · '+shortMonitor(monitor),group,lot,monitor,voltages:steps,
    wafers:wafers.map(({row,lists,keys,both})=>{
      const judged=both.map(key=>lists[i].get(key));
      return {row,chips:keys.map(key=>lists[i].get(key)??[...key.split(',').map(Number),ranges.bits.map(()=>null)]),judged,levels:judged.map(chip=>levelOf(chip[2]))};
    })}),color:monitorTones[i%monitorTones.length],dash:''})));
}
// Level of every chip minus the same chip in the reference Pattern. The sums are whole numbers, so equal chips give exactly 0.
const levelSum=ranks=>ranks.reduce((sum,rank)=>sum+rank,0);
const differencesOf=(set,base)=>set.wafers.map((wafer,i)=>wafer.judged.map((chip,j)=>(levelSum(chip[2])-levelSum(base.wafers[i].judged[j][2]))/ranges.bits.length));
const pairUnits=(set,base)=>{const wafers=differencesOf(set,base);return ranges.by==='lot'?wafers.filter(values=>values.length).map(middle):wafers.flat();};
function rangeSets(monitor){
  const maps=state.maps.filter(map=>map.monitor===monitor),groups=new Map();
  const lots=[...new Set(maps.map(map=>sourceOf(map.source).lot))].sort(numericOrder);
  const same=row=>maps.some(map=>{const other=sourceOf(map.source);return other.id!==row.id&&other.lot===row.lot&&other.wafer===row.wafer;});
  for(const lot of lots)for(const map of maps){
    const row=sourceOf(map.source);
    if(row.lot!==lot)continue;
    const name=ranges.by==='lot'?lot:waferLabel(row)+(same(row)?' · R'+row.id:'');
    if(!groups.has(name))groups.set(name,{name,lot,monitor,voltages:map.voltages,wafers:[]});
    const chips=ranges.wafers.get(rangeKey(map.source,monitor)).chips,judged=chips.filter(([,,ranks])=>!ranks.includes(null));
    groups.get(name).wafers.push({row,chips,judged,levels:judged.map(([,,ranks])=>levelOf(ranks))});
  }
  return [...groups.values()].map((set,i)=>{
    const own=measured(set);
    return {...own,group:set.name,
      // Wafers are the unit for Lots, chips for single wafers.
      units:ranges.by==='lot'?set.wafers.filter(wafer=>wafer.levels.length).map(wafer=>middle(wafer.levels)):own.levels,
      color:lots.length>1?accentOf(set.lot):curveTones[i%curveTones.length],dash:lots.length>1?'':curveDashes[Math.floor(i/curveTones.length)]};
  });
}
// The lowest place on the ladder where the selected share of chips passes, for every bit number.
const rangeLine=set=>set.n?set.ranks.map(ranks=>ranks[Math.max(0,Math.ceil(ranks.length*curve.reach/100-1e-9)-1)]):null;
function rangeResult(set,reference,found){
  if(set===reference)return {text:'Reference'};
  if(!set.n||!reference.n)return {text:'No data'};
  if(!found)return {text:'…'};
  const {share,chance,limits}=found,higher=share>=.5,separation=higher?share:1-share;
  const mine=rangeLine(set),other=rangeLine(reference),step=mine.some((rank,bit)=>higher?rank>other[bit]:rank<other[bit]);
  const about='In '+shareText(separation)+' of the pairs, '+(ranges.by==='lot'?'the wafer':'the chip')+' of '+set.name+' is '+(higher?'higher':'lower')+' (ties count half). Chance '+
    (chance<.001?'below 0.1%':(chance*100).toFixed(1)+'%')+'. '+(step?'':'The lines do not differ by a voltage step in that direction.');
  if(ranges.by==='lot'&&Math.min(set.units.length,reference.units.length)<fewestWafers)return {separation,higher,text:'Needs '+fewestWafers+' wafers each',about};
  if(separation>=limits.separation&&chance<limits.chance&&step)return {separation,higher,kind:higher?'worse':'better',text:higher?'Higher Vmin':'Lower Vmin',about};
  return {separation,higher,text:noDifference,about};
}
function patternResult(set,base,found){
  if(set===base)return {text:'Reference'};
  if(!set.n)return {text:'No data'};
  if(!found)return {text:'…'};
  const {share,chance,limits,counts:[more,same,less]}=found,total=more+same+less,higher=share>=.5,separation=higher?share:1-share;
  const mine=rangeLine(set),other=rangeLine(base),step=mine.some((rank,bit)=>higher?rank>other[bit]:rank<other[bit]);
  const counts={delta:middle(differencesOf(set,base).flat()),more:more/total,same:same/total,less:less/total};
  const about='The same '+(ranges.by==='lot'?'wafer':'chip')+' is higher in '+more.toLocaleString()+', equal in '+same.toLocaleString()+' and lower in '+less.toLocaleString()+' of '+total.toLocaleString()+' cases than in '+shortMonitor(base.monitor)+'. Chance '+
    (chance<.001?'below 0.1%':(chance*100).toFixed(1)+'%')+'. '+(step?'':'The lines do not differ by a voltage step in that direction.');
  if(ranges.by==='lot'&&total<fewestPairs)return {...counts,text:'Needs '+fewestPairs+' wafers',about};
  if(separation>=limits.separation&&chance<limits.chance&&step)return {...counts,kind:higher?'worse':'better',text:higher?'Higher Vmin':'Lower Vmin',about};
  return {...counts,text:noDifference,about};
}
async function comparePatterns(sets,base){
  const key=JSON.stringify([ranges.limit,ranges.by,'patterns',sets.map(set=>[set.name,base(set).name,set.wafers.map(wafer=>wafer.row.id)])]);
  if(!ranges.sets.has(key)){
    const wanted=api('vmin-compare',{pairs:sets.map(set=>set===base(set)?[]:pairUnits(set,base(set)))}).then(({results,...limits})=>
      new Map(sets.map((set,i)=>[set.name,results[i]&&{share:results[i][0],chance:results[i][1],counts:results[i].slice(2),limits}])));
    ranges.sets.set(key,wanted);
    wanted.catch(()=>ranges.sets.delete(key));
  }
  return ranges.sets.get(key);
}
async function compareRanges(monitor,sets,reference){
  const key=JSON.stringify([ranges.limit,ranges.by,monitor,reference.name,sets.map(set=>[set.name,set.wafers.map(wafer=>wafer.row.id)])]);
  if(!ranges.sets.has(key)){
    const wanted=api('vmin-compare',{reference:reference.units,groups:sets.map(set=>set.units)}).then(({results,...limits})=>
      new Map(sets.map((set,i)=>[set.name,results[i]&&{share:results[i][0],chance:results[i][1],limits}])));
    ranges.sets.set(key,wanted);
    wanted.catch(()=>ranges.sets.delete(key));
  }
  return ranges.sets.get(key);
}
async function loadRanges(){
  if(ranges.limit!==rangeLast()){ranges.wafers.clear();ranges.sets.clear();ranges.limit=rangeLast();}
  const missing=[...new Set(state.maps.filter(map=>!ranges.wafers.has(rangeKey(map.source,map.monitor))).map(map=>map.source))];
  const monitors=[...new Set(state.maps.map(map=>map.monitor))],rev=state.revision,{limit}=ranges;
  for(let i=0;i<missing.length;i+=5){
    status('');progress('Comparing '+rangeName(),i,missing.length);
    const {bits,wafers}=await api('vmin-bits',{ids:missing.slice(i,i+5),monitors,bits:limit,only:onlyTypes()});
    if(rev!==state.revision||limit!==ranges.limit)return false;
    ranges.bits=bits;
    for(const wafer of wafers)ranges.wafers.set(rangeKey(wafer.source,wafer.monitor),wafer);
  }
  if(missing.length)status('');
  return rev===state.revision;
}
const rangeUsual=monitors=>'Vmin '+rangeName()+' · '+monitors.map(shortMonitor).join(' / ');
const rangeTitleKey=monitors=>'vmin-bits/'+monitors.join('/');
const patternHelp=monitors=>'Every chip is compared with itself in the reference Pattern'+(state.maps.some(map=>map.voltages.length!==sharedSteps(monitors).length)?', on the '+sharedSteps(monitors).length+' voltages all Patterns have in common':'')+'. Level: the mean voltage step of a chip over '+rangeName()+(rangeLast()>20?' ('+ranges.bits.length+' bit numbers)':'')+', then the median of all chips; step 1 is the lowest voltage. Gap: how many steps '+rangeLast()+' bit saves over 0 bit. Δ Level: the median difference of the same chips. '+
  'Higher, Same, Lower: share of chips (By Lot: of wafers, by their median difference). A difference needs at least 67% on one side (equal ones count half), less than 1% chance (sign test) and lines at least one step apart. By Lot needs '+fewestPairs+' wafers. Chips that cannot be judged at every bit number in every Pattern are left out.';
const rangeHelp=()=>'Line: the voltage that covers the Vmin of the selected share of chips. Lines are drawn slightly apart so none hides another. Level: the mean voltage step of a chip over '+rangeName()+(rangeLast()>20?' ('+ranges.bits.length+' bit numbers)':'')+', then the median of all chips; '+
  'step 1 is the lowest voltage. Gap: how many steps '+rangeLast()+' bit saves over 0 bit. Pairs: how often a chip (By Lot: a wafer) is on that side of the reference. A difference needs at least 67% of the pairs, less than 1% chance (Mann-Whitney) and lines at least one step apart. '+
  'By Lot needs '+fewestWafers+' wafers on each side. Chips that cannot be judged at every bit number are left out.';
function paintRange(monitors){
  const [monitor]=monitors,several=monitors.length>1;
  const card=el('section',null,'card vm-box-card'),top=el('div',null,'vm-map-heading'),title=el('div'),side=el('div',null,'vm-curve-side');
  const maps=state.maps.filter(map=>map.monitor===monitor),voltages=several?sharedSteps(monitors):maps[0].voltages,about=el('p');
  title.append(titleEditor(rangeTitleKey(monitors),rangeUsual(monitors),()=>{paintBoxes();markFocus();}),about);
  const frame=el('div',null,'vm-curve-frame'),plot=el('div'),scroll=el('div',null,'vm-range-scroll');
  frame.append(plot);
  side.append(chartWidthControl(frame,redrawCurves),el('span',maps.length+(maps.length===1?' wafer':' wafers'),'vm-chip-count'));
  top.append(title,side);
  // The same frame as in the Database. Its height is shared with the charts there.
  const chips=el('section',null,'vm-range-chips lot-plot'),wide=el('div',null,'lot-plot-wide'),scroller=el('div',null,'lot-plot-scroll'),marked=el('div'),chipsHead=el('div',null,'lot-chart-heading');
  chipsHead.append(el('h3',chipsTitle(monitors)),lotHeightInput());
  wide.append(scroller,lotHeightGrip());
  chartWidthControl(wide,redrawCurves);
  chips.append(chipsHead,marked,wide);
  const pinAxis=()=>{const pinned=card.chips.querySelector('[data-value-axis]');if(pinned)pinned.style.transform='translateX('+scroller.scrollLeft+'px)';};
  scroller.onscroll=pinAxis;
  card.help=several?patternHelp(monitors):rangeHelp();
  card.append(top,frame,scroll,chips);
  if(several){
    const legend=el('div',null,'legend chart-legend');
    monitors.forEach((name,i)=>{
      const item=chartLegend([shortMonitor(name)],[monitorTones[i%monitorTones.length]]).firstChild;
      item.firstChild.after(boxLabelEditor(name,monitors),' · ');
      legend.append(item);
    });
    frame.before(legend);
  }
  const sets=several?patternSets(monitors):rangeSets(monitor);
  card.sets=sets;
  card.several=several;
  const pattern=()=>monitors.includes(ranges.pattern)?ranges.pattern:monitor,only=()=>sets.find(set=>set.name===ranges.reference)??sets.find(set=>set.n)??sets[0];
  // The set another one is compared with: the same wafer in the reference Pattern, or the reference wafer.
  card.base=set=>several?sets.find(other=>other.group===set.group&&other.monitor===pattern()):only();
  card.against=()=>several?shortMonitor(pattern()):only().name;
  let turn=0;
  const draw=found=>{
    card.results=new Map(sets.map(set=>[set.name,(several?patternResult:rangeResult)(set,card.base(set),found?.get(set.name))]));
    const shown={...card,sets:rangeView.over?sets:sets.filter(set=>!overEverywhere(set))},svg=rangeDrawing(shown,voltages,monitors);
    plot.replaceChildren(svg);
    const hidden=sets.length-shown.sets.length;
    about.textContent=card.about+(hidden?' · '+hidden+(hidden===1?' row':' rows')+' all >'+formatted(voltages.at(-1))+' V hidden':'');
    card.drawing=[svg];
    const point=event=>{
      const name=event.target.closest?.('[data-set]')?.dataset.set;
      for(const node of card.querySelectorAll('[data-set]'))node.classList.toggle('vm-range-on',node.dataset.set===name);
      for(const chart of [svg,card.chips])chart?.classList.toggle('vm-range-focus',name!==undefined);
    };
    const follow=node=>{node.addEventListener('pointerover',point);node.addEventListener('pointerleave',point);};
    const usual=about.textContent;
    // Sorting and filtering show the rows at once. Only a new result moves in.
    card.showTable=(still=false)=>{
      const only=rangeOnly(card),kept=only?shown.sets.filter(set=>set===card.base(set)||only.fits(card.results.get(set.name))):shown.sets;
      about.textContent=usual+(only?' · Table: '+only.name+' only':'');
      card.table=rangeTable({...shown,own:card,sets:sortRange({...shown,sets:kept})},maps[0]);
      if(still)card.table.dataset.still='';
      scroll.replaceChildren(card.table);
      const tools=rangeTools(card);
      card.querySelector('.vm-range-tools')?.remove();
      scroll.before(tools);
      card.showFold();
      follow(card.table);
    };
    card.showTable();
    card.chips=null;
    card.drawChips=()=>{
      chips.hidden=!shown.sets.some(set=>set.n);
      if(chips.hidden)return;
      const place=scroller.scrollLeft,drawn=rangeChips(shown,voltages,monitors,Math.max(396,scroller.clientWidth-14));
      card.chips=drawn.svg;
      marked.replaceChildren(drawn.legend);
      scroller.replaceChildren(drawn.svg);
      scroller.scrollLeft=place;
      pinAxis();
      follow(drawn.svg);
      markFocus();
    };
    card.drawChips();
    follow(svg);
  };
  const {limit}=ranges;
  card.redraw=()=>{
    if(limit!==ranges.limit)return;  // A new range is being loaded.
    const now=++turn;
    about.textContent='Voltage that covers the Vmin of '+curve.reach+'% of chips, for 0 to '+rangeLast()+' fail bits'+typesText(onlyTypes())+' · compared with '+card.against();
    card.about=about.textContent;
    wide.style.width=frame.style.width='calc((100% - 20px) * '+lotState.chartWidth/100+')';
    const field=side.querySelector('.chart-width input');
    if(document.activeElement!==field)field.value=lotState.chartWidth;
    let settled=false;
    card.ready=(several?comparePatterns(sets,card.base):compareRanges(monitor,sets,only())).then(found=>{settled=true;if(now===turn)draw(found);return found;});
    card.ready.catch(error=>{if(now===turn)status(error.message,true);});
    // Known results are drawn at once, new ones after the calculation.
    if(!card.drawing||!settled)queueMicrotask(()=>{if(!settled&&!card.drawing)draw();});
  };
  card.monitors=monitors;
  return card;
}
const chipsTitle=monitors=>'Vmin level of every chip · '+monitors.map(shortMonitor).join(' / ');
// The tools above the table: fold the columns behind the Result, and close the rows that are over the limit at every bit number.
const rangeView={folded:pageStore.get('studio.vminFold')!=='false',over:true,sort:null,only:null};
const refreshRangeTables=()=>{for(const card of part('boxes').children)card.showTable?.(true);};
// The results that can be shown alone. The reference always stays in the table.
const rangeArrows={better:'▼ ',worse:'▲ '},noDifference='No clear difference';
const rangeKinds=[{key:'worse',name:'Higher Vmin',fits:result=>result.kind==='worse'},{key:'better',name:'Lower Vmin',fits:result=>result.kind==='better'},
  {key:'none',name:noDifference,fits:result=>result.text===noDifference}];
const countRange=(card,kind)=>card.sets.filter(set=>kind.fits(card.results.get(set.name))).length;
const rangeOnly=card=>card.several?undefined:rangeKinds.find(kind=>kind.key===rangeView.only&&countRange(card,kind));
const overEverywhere=set=>Boolean(set.n)&&rangeLine(set).every(rank=>rank>set.voltages.length);
function rangeTools(card){
  const tools=el('div',null,'vm-range-tools'),over=card.sets.filter(overEverywhere).length,name=card.several?'Level – Lower':'Level – Pairs';
  const fold=button('',()=>{
    rangeView.folded=!rangeView.folded;
    pageStore.set('studio.vminFold',String(rangeView.folded));
    for(const other of part('boxes').children)other.showFold?.();
  });
  card.showFold=()=>{
    fold.textContent=name+(rangeView.folded?' ▸':' ◂');
    fold.title=rangeView.folded?'Show these columns':'Hide these columns';
    fold.setAttribute('aria-expanded',!rangeView.folded);
    card.table.classList.toggle('vm-range-folded',rangeView.folded);
  };
  fold.className='secondary';
  tools.append(fold);
  if(!card.several)for(const kind of rangeKinds){
    const count=countRange(card,kind),on=rangeOnly(card)===kind;
    if(!count)continue;
    const pick=button((rangeArrows[kind.key]??'')+kind.name+' · '+count,()=>{
      rangeView.only=on?null:kind.key;
      refreshRangeTables();
      card.querySelector('.vm-range-tools [data-kind='+kind.key+']')?.focus();
    });
    pick.dataset.kind=kind.key;
    pick.title=on?'Show all rows':'Show only these rows and the reference. Export Excel always lists all rows.';
    pick.className='secondary'+(on?' active':'');
    pick.setAttribute('aria-pressed',on);
    tools.append(pick);
  }
  if(over){
    const top=formatted(card.sets[0].voltages.at(-1)),rows=over+(over===1?' row':' rows');
    const close=button((rangeView.over?'Hide ':'Show ')+rows+' all >'+top+' V',()=>{rangeView.over=!rangeView.over;redrawCurves();});
    close.title='Rows over '+top+' V at every bit number, in the table and both charts. Export Excel always lists them.';
    close.className='secondary'+(rangeView.over?'':' active');
    close.setAttribute('aria-pressed',!rangeView.over);
    tools.append(close);
  }
  return tools;
}
// The wafers (By Lot: Lots) with the lowest and the highest Level, for each Pattern. Equal medians are decided by the mean.
const rangeLabels={on:pageStore.get('studio.vminBest')!=='false'};
const rangeLabelSwitch=el('label',null,'median-switch'),rangeLabelInput=el('input');
rangeLabelInput.type='checkbox';
rangeLabelInput.checked=rangeLabels.on;
rangeLabelInput.onchange=()=>{rangeLabels.on=rangeLabelInput.checked;pageStore.set('studio.vminBest',String(rangeLabels.on));redrawCurves();};
rangeLabelSwitch.append(rangeLabelInput,'Best / worst labels');
function bestAndWorst(sets){
  const marks=new Map(),mean=set=>levelOf(set.levels);
  for(const monitor of new Set(sets.map(set=>set.monitor))){
    const own=sets.filter(set=>set.monitor===monitor&&set.n).sort((a,b)=>a.level-b.level||mean(a)-mean(b)),best=own[0],worst=own.at(-1);
    // With two Lots every one of them would be marked.
    if(own.length<(ranges.by==='lot'?3:2)||best.level===worst.level&&Math.abs(mean(best)-mean(worst))<1e-9)continue;
    marks.set(best,'better');marks.set(worst,'worse');
  }
  return marks;
}
const markText=(set,mark,several)=>(mark==='better'?'Best':'Worst')+' · '+set.group+(several?' · '+shortMonitor(set.monitor):'');
// Labels with an arrow, each at the free place nearest to its mark. busy holds points of the drawing that should stay visible.
function drawCallouts(add,items,busy,{left,right,top,bottom}){
  const placed=[],tall=20;
  const crosses=(box,from,to)=>[0,.1,.2,.3,.4,.5,.6,.7,.8,.9,1].some(part=>{
    const px=from.x+(to.x-from.x)*part,py=from.y+(to.y-from.y)*part;
    return px>box.x-4&&px<box.x+box.wide+4&&py>box.y-2&&py<box.y+tall+2;
  });
  for(const {text,color,anchors} of items){
    const wide=Math.min(right-left,[...text].reduce((sum,char)=>sum+(char>'\u2e7f'?13:6.9),14));
    let found=null;
    for(const [ax,ay] of anchors)for(const dx of [0,-50,50,-110,110])for(const dy of [-30,30,-44,44,-62,62,-84,84,-110,110,-140,140]){
      const x=Math.min(right-wide,Math.max(left,ax+dx-wide/2)),y=ay+dy-tall/2;
      if(y<top||y+tall>bottom)continue;
      // The arrow leaves the label at the side facing the mark.
      const fromX=Math.min(x+wide-10,Math.max(x+10,ax)),fromY=dy<0?y+tall:y;
      let cost=Math.abs(dy)*.08+Math.abs(fromX-ax)*.1;
      for(const [px,py] of busy){
        if(px>x-3&&px<x+wide+3&&py>y-3&&py<y+tall+3)cost+=3;
        else if(Math.min(fromY,ay)+4<py&&py<Math.max(fromY,ay)-7&&Math.abs(px-(fromX+(ax-fromX)*(py-fromY)/(ay-fromY)))<5)cost+=1;
      }
      for(const box of placed){
        if(x<box.x+box.wide+6&&x+wide+6>box.x&&y<box.y+tall+4&&y+tall+4>box.y)cost+=1000;
        // No arrow may cross another label.
        if(crosses(box,{x:fromX,y:fromY},{x:ax,y:ay})||crosses({x,y,wide},{x:box.fromX,y:box.fromY},{x:box.ax,y:box.ay}))cost+=600;
      }
      if(!found||cost<found.cost)found={cost,x,y,ax,ay,fromX,fromY,wide};
    }
    if(!found)continue;
    placed.push(found);
    const {x,y,ax,ay,fromX,fromY}=found,length=Math.hypot(ax-fromX,ay-fromY),ux=(ax-fromX)/length,uy=(ay-fromY)/length,tipX=ax-ux*5,tipY=ay-uy*5,endX=tipX-ux*8,endY=tipY-uy*8;
    const group=add('g',{class:'vm-callout'});
    add('line',{x1:fromX,y1:fromY,x2:endX,y2:endY,stroke:color,'stroke-width':1.8},null,group);
    add('path',{d:'M'+tipX+' '+tipY+'L'+(endX-uy*4.5)+' '+(endY+ux*4.5)+'L'+(endX+uy*4.5)+' '+(endY-ux*4.5)+'Z',fill:color},null,group);
    add('rect',{x,y,width:wide,height:tall,rx:5,fill:color},null,group);
    add('text',{x:x+wide/2,y:y+14.5,'text-anchor':'middle',fill:'#fff'},text,group);
  }
}
// The chips behind the Level column, drawn by the box plot of the Database on the voltage steps.
function rangeChips({sets,base,several},voltages,monitors,room){
  const byLot=ranges.by==='lot',places=voltages.length+2,volts=level=>placeText(Math.round(level),voltages),marks=rangeLabels.on?bestAndWorst(sets):new Map();
  const groups=sets.filter(set=>set.n).map(set=>{
    const {monitor,lot}=set,values=[...set.levels].sort((a,b)=>a-b),q1=quantile(values,.25),q3=quantile(values,.75),reach=1.5*(q3-q1)+1e-9;
    const inside=values.filter(level=>level>=q1-reach&&level<=q3+reach),low=inside[0],high=inside.at(-1),{row}=set.wafers[0],mark=marks.get(set);
    const points=set.wafers.flatMap(wafer=>wafer.judged.map(([x,y,ranks],i)=>{
      const level=wafer.levels[i],focus={source:wafer.row.id,monitor,x,y};
      return [level,1,{focus,key:[wafer.row.id,monitors.indexOf(monitor),x,y].join(),tip:waferLabel(wafer.row)+(several?' · '+shortMonitor(monitor):'')+' · X '+x+' · Y '+y+
        '\nLevel '+shortNumber(level)+' · ≈ '+volts(level)+' V\n0 bit '+volts(ranks[0])+' V · '+rangeLast()+' bit '+volts(ranks.at(-1))+' V'}];
    }));
    return {set,lot,run:lot,wafer:row.wafer,label:set.name,caption:several?boxLabelOf(monitor,monitors):byLot?set.wafers.length+(set.wafers.length===1?' wafer':' wafers'):lotWafer(row.wafer),
      under:several&&!byLot?lotWafer(row.wafer):null,n:set.n,q1,median:set.level,q3,low,high,mean:levelOf(values),points,markers:points.filter(([level])=>level<low||level>high),
      note:set.name+(set===base(set)?' · Reference':'')+(mark?' · '+(mark==='better'?'Best':'Worst'):'')+'\nMedian level '+shortNumber(set.level)+' · ≈ '+volts(set.level)+' V · Q1 '+shortNumber(q1)+' · Q3 '+shortNumber(q3)+
        '\nn '+set.n.toLocaleString()+' · '+(values.length-inside.length)+' outliers'+(set.open?'\nLeft out '+set.open:'')};
  });
  const result={title:chipsTitle(monitors),unit:'V',fixedLots:true,groups,batches:[],room,stats:{n:groups.reduce((sum,g)=>sum+g.n,0)},span:{min:-.5,max:places-.5,forward:level=>level},
    ticks:Array.from({length:places},(_,rank)=>rank),format:volts,tone:(g,bar)=>bar||!several?accentOf(g.lot):g.set.color,marks:shown=>shown.map(g=>marks.get(g.set)??null)};
  const svg=lotGroupPlot(result),names=new Map(groups.map(g=>[g.label,g.set.group]));
  for(const node of svg.querySelectorAll('[data-wafer]')){node.classList.add('vm-range-line');node.dataset.set=names.get(node.dataset.wafer);}
  svg.addEventListener('click',event=>{if(event.target.chip)selectChip(event.target.chip.focus,event.target);});
  return {svg,legend:markLegend(result.marks(groups),groups.map(g=>g.label),groups,level=>volts(level)+' V',boxItem+' level')};
}
function rangeDrawing({sets,base,several},voltages,monitors){
  const width=Math.max(420,Math.round(((part('boxes').clientWidth||pageWidth())-50)*lotState.chartWidth/100));
  const places=voltages.length+2,step=Math.max(26,Math.min(44,320/places)),left=64,right=width-24,top=32,bottom=top+places*step,height=bottom+48;
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+width+' '+height,role:'img','aria-label':monitors.map(shortMonitor).join(', ')+' Vmin '+rangeName()});
  const add=(tag,attrs,text,parent=svg)=>{const node=exportSvgNode(tag,attrs,text);parent.append(node);return node;};
  const y=rank=>bottom-(rank+.5)*step,x=bit=>left+(bit+.5)*(right-left)/ranges.bits.length;
  add('text',{x:4,y:top-14,'text-anchor':'start',class:'chart-label chart-axis-title'},'Vmin (V)');
  for(let rank=0;rank<places;rank++){
    if(!rank||rank===places-1)add('rect',{x:left,y:y(rank)-step/2,width:right-left,height:step,fill:rank?'#f1f4f7':'#fdf8ec'});
    add('line',{x1:left,x2:right,y1:y(rank),y2:y(rank),class:'chart-grid'});
    add('text',{x:left-10,y:y(rank)+4,'text-anchor':'end',class:'chart-label'},placeText(rank,voltages));
  }
  const every=Math.ceil((String(rangeLast()).length*8+8)*ranges.bits.length/(right-left)),last=ranges.bits.length-1;
  ranges.bits.forEach((bit,i)=>{if((last-i)%every===0)add('text',{x:x(i),y:bottom+18,'text-anchor':'middle',class:'chart-label'},String(bit));});
  add('line',{x1:left,x2:left,y1:top,y2:bottom,class:'chart-axis'});
  add('line',{x1:left,x2:right,y1:bottom,y2:bottom,class:'chart-axis'});
  add('text',{x:(left+right)/2,y:height-8,'text-anchor':'middle',class:'chart-label chart-axis-title'},'Allowed fail bits (n)');
  const isBase=set=>set===base(set),strong=set=>!several&&isBase(set),drawn=sets.filter(set=>set.n),apart=Math.min(4,step*.62/Math.max(1,drawn.length-1));
  const marks=rangeLabels.on?bestAndWorst(sets):new Map(),callouts=[],busy=[];
  // The reference is drawn last, above the others.
  for(const [i,set] of [...drawn.entries()].sort((a,b)=>isBase(a[1])-isBase(b[1]))){
    const shift=((drawn.length-1)/2-i)*apart,line=rangeLine(set),group=add('g',{class:'vm-range-line','data-set':set.group});
    add('path',{d:line.map((rank,bit)=>(bit?'L':'M')+x(bit)+' '+(y(rank)+shift)).join(' '),fill:'none',stroke:set.color,
      'stroke-width':strong(set)?3.4:1.8,'stroke-linejoin':'round',...(set.dash?{'stroke-dasharray':set.dash}:{})},null,group);
    const points=line.map((rank,bit)=>[x(bit),y(rank)+shift]),mark=marks.get(set);
    points.forEach(([px,py],bit)=>{
      const [nx,ny]=points[bit+1]??[px,py],parts=Math.max(1,Math.ceil((nx-px)/9));
      for(let part=0;part<parts;part++)busy.push([px+(nx-px)*part/parts,py+(ny-py)*part/parts]);
    });
    if(mark)callouts.push({text:markText(set,mark,several),color:betterColors[mark],anchors:points});
    line.forEach((rank,bit)=>{
      const note=set.name+(isBase(set)?' · Reference':'')+' · '+ranges.bits[bit]+' bit\n'+curve.reach+'% of chips have their Vmin at or below '+placeText(rank,voltages)+' V · n '+set.n.toLocaleString();
      add('circle',{cx:x(bit),cy:y(rank)+shift,r:strong(set)?4.4:3.2,fill:set.color,stroke:'#fff','stroke-width':1,'data-note':note,'data-set':set.group,role:'img','aria-label':note.replace('\n',' · ')},null,group);
    });
  }
  drawCallouts(add,callouts,busy,{left:left+4,right:right-2,top:top+2,bottom:bottom-2});
  svg.addEventListener('pointermove',event=>{
    const {note}=event.target.dataset;
    if(note)showTip(note,event.clientX,event.clientY);else hideTip();
  });
  svg.addEventListener('pointerleave',hideTip);
  return svg;
}
const rangeHeads=several=>[ranges.by==='lot'?'Lot':'Wafer',...(several?['Pattern']:[]),...(ranges.by==='lot'?['Wafers']:[]),'Chips',...ranges.bits.map(bit=>bit+' bit'),'Level','≈ V','Gap',...(several?['Δ Level','Higher','Same','Lower']:['Pairs']),'Result'];
// The colors of one place on the ladder, for the table on screen and for Excel.
function rankLook(rank,voltages,map){
  if(rank>voltages.length)return {fill:'#d9e1e7'};
  const value=voltages[Math.max(0,rank-1)],dark=map.family==='retention'?voltages.indexOf(value)>voltages.length/2:value>=1.035;
  return {fill:voltageColor(value,map),...(dark?{ink:'#ffffff'}:{})};
}
const rangeInks={better:'#1257c9',worse:'#c92636'};
// Sorts the rows of the table. Rows without a number stay last, equal rows keep the order of Level and then of the page.
function sortRange(card){
  const {sort}=rangeView,{sets}=card;
  if(!sort||card.several)return sets;
  const bit=ranges.bits.findIndex(bit=>bit+' bit'===sort.name),result=set=>card.results.get(set.name);
  const valueOf=bit>=0?set=>rangeLine(set)[bit]:{Wafers:set=>set.wafers.length,Chips:set=>set.n,Level:set=>set.level,'≈ V':set=>Math.round(set.level),Gap:set=>set.gap,
    Pairs:set=>{const {separation,higher}=result(set);return separation==null?null:higher?separation:1-separation;},
    Result:set=>({better:0,worse:2})[result(set).kind]??1}[sort.name];
  if(!valueOf)return sets;
  const values=new Map(sets.map(set=>[set,set.n?valueOf(set):null])),way=sort.up?1:-1;
  return [...sets].sort((a,b)=>{
    const x=values.get(a),y=values.get(b);
    return x==null||y==null?(x==null)-(y==null):way*(x-y||a.level-b.level);
  });
}
function rangeTable(card,map){
  const table=el('table',null,'vm-range-table'+(card.several?' vm-range-several':'')),head=table.createTHead().insertRow(),body=table.createTBody(),{several}=card,voltages=card.sets[0]?.voltages,heads=rangeHeads(several);
  const marks=bestAndWorst(card.sets),detail=several?7:4,mark=row=>[...row.cells].slice(-1-detail,-1).forEach(cell=>cell.classList.add('vm-range-detail'));
  for(const [i,name] of heads.entries()){
    const cell=el('th',several?name:undefined);
    if(!several){
      // Lowest first, then highest first, then the order of the page.
      const {sort}=rangeView,on=sort?.name===name,sorter=button(name,()=>{
        rangeView.sort=i===0||on&&!sort.up?null:{name,up:!on};
        refreshRangeTables();
        card.own.querySelector('.vm-range-table th:nth-child('+(i+1)+') button')?.focus();
      });
      sorter.className='vm-range-sort';
      if(on)sorter.dataset.way=sort.up?'up':'down';
      sorter.title=i===0?'Back to the order of the page':'Sort by '+name;
      cell.setAttribute('aria-sort',on?sort.up?'ascending':'descending':'none');
      cell.append(sorter);
    }
    head.append(cell);
  }
  mark(head);
  if(!card.sets.length){
    const cell=body.insertRow().insertCell();
    cell.colSpan=heads.length;cell.textContent='All rows are hidden.';
  }
  for(const set of card.sets){
    const row=body.insertRow(),name=el('th'),swatch=el('i'),line=rangeLine(set),result=card.results.get(set.name),cell=(text,look)=>{const node=row.insertCell();node.textContent=text;if(look)node.className=look;return node;};
    row.dataset.set=set.group;
    row.classList.toggle('vm-range-reference',set===card.base(set));
    swatch.style.background=set.color;
    if(several){
      const first=card.sets.find(other=>other.group===set.group)===set;
      if(first){
        const group=el('th',set.group);
        group.rowSpan=card.sets.filter(other=>other.group===set.group).length;
        row.append(group);
      }
      row.classList.toggle('vm-range-first',first);
    }
    name.append(swatch,several?shortMonitor(set.monitor):set.name);
    row.append(name);
    if(ranges.by==='lot')cell(set.wafers.length);
    cell(set.n.toLocaleString()).title=set.open?set.open+' chips left out: they cannot be judged at every bit number':'';
    for(let bit=0;bit<ranges.bits.length;bit++){
      const node=cell(line?placeText(line[bit],voltages):'—');
      if(!line)continue;
      const {fill,ink}=rankLook(line[bit],voltages,map);
      node.style.background=fill;
      if(ink)node.style.color=ink;
    }
    const rated=marks.get(set),level=cell(set.n?shortNumber(set.level):'—',rated?'vm-range-'+rated:'');
    if(rated)level.title=markText(set,rated,several);
    cell(set.n?placeText(Math.round(set.level),voltages):'—');
    cell(set.n?shortNumber(set.gap):'—');
    if(several){
      cell(result.delta==null?'':(result.delta>0?'+':'')+shortNumber(result.delta));
      for(const share of ['more','same','less'])cell(result[share]==null?'':shareText(result[share]));
    }else cell(result.separation==null?'':shareText(result.separation)+(result.higher?' ↑':' ↓'));
    const last=cell((rangeArrows[result.kind]??'')+result.text,result.kind?'vm-range-'+result.kind:result.text===noDifference?'vm-range-none':'');
    last.title=result.about??'';
    mark(row);
  }
  return table;
}
function rangeSheets(){
  const cards=[...part('boxes').children].filter(card=>card.sets),place=(rank,voltages)=>rank<1||rank>voltages.length?placeText(rank,voltages):{v:voltages[rank-1],places:formatted(voltages[rank-1]).split('.')[1].length};
  return cards.flatMap((card,i)=>{
    const monitors=boxCharts()[i],{several}=card,name=monitors.map(shortMonitor).join(' / '),many=cards.length>1?name+' ':'',{voltages}=card.sets[0];
    const map=state.maps.find(map=>map.monitor===monitors[0]),marks=bestAndWorst(card.sets),toned=kind=>kind?{ink:rangeInks[kind],bold:true}:{};
    const colored=(rank,steps)=>{const shown=place(rank,steps);return {...(typeof shown==='object'?shown:{v:shown}),...rankLook(rank,steps,map)};};
    const own=several?set=>[shortMonitor(set.monitor)]:()=>[],chips=[['Lot','Wafer',...(several?['Pattern']:[]),'X','Y',...ranges.bits.map(bit=>bit+' bit'),'Level (steps)','Gap (steps)']];
    for(const set of card.sets)for(const wafer of set.wafers)for(const [x,y,ranks] of wafer.chips){
      const judged=!ranks.includes(null);
      chips.push([set.lot,lotWafer(wafer.row.wafer),...own(set),x,y,...ranks.map(rank=>rank==null?"Can't Judge":colored(rank,voltages)),
        judged?{v:ranks.reduce((a,b)=>a+b,0)/ranks.length,places:1}:null,judged?ranks[0]-ranks.at(-1):null]);
    }
    const note='Voltage that covers the Vmin of '+curve.reach+'% of chips · compared with '+card.against(),pairs=[];
    if(several){
      const base=card.base(card.sets[0]).monitor,others=monitors.filter(monitor=>monitor!==base),level=value=>({v:value,places:1});
      const rows=[['Lot','Wafer','X','Y',...[base,...others].map(monitor=>shortMonitor(monitor)+' Level'),...others.map(monitor=>'Δ '+shortMonitor(monitor))]];
      for(const set of card.sets.filter(set=>set.monitor===base)){
        const rest=others.map(monitor=>card.sets.find(other=>other.group===set.group&&other.monitor===monitor)),apart=rest.map(other=>differencesOf(other,set));
        set.wafers.forEach((wafer,w)=>wafer.judged.forEach(([x,y],c)=>rows.push([set.lot,lotWafer(wafer.row.wafer),x,y,
          ...[set,...rest].map(other=>level(other.wafers[w].levels[c])),...apart.map(list=>level(list[w][c]))])));
      }
      pairs.push({name:'Same chip',title:name+' · Level of the same chip',note:'Level over '+rangeName()+' in voltage steps · Δ against '+shortMonitor(base),heads:1,rows});
    }
    return [{name:many+rangeName().replace('–','-'),title:chartTitleOf(monitors),note:note+' · Level and gap in voltage steps, step 1 = '+formatted(voltages[0])+' V',heads:1,
      rows:[rangeHeads(several),...card.sets.map(set=>{
        const line=rangeLine(set),result=card.results.get(set.name);
        return [several?set.group:set.name,...own(set),...(ranges.by==='lot'?[set.wafers.length]:[]),set.n,...ranges.bits.map((_,bit)=>line?colored(line[bit],voltages):null),
          set.n?{v:set.level,places:1,...toned(marks.get(set))}:null,set.n?place(Math.round(set.level),voltages):null,set.n?{v:set.gap,places:1}:null,
          ...(several?[result.delta==null?null:{v:result.delta,places:1},...['more','same','less'].map(share=>result[share]==null?null:{v:result[share],percent:true,places:1})]:
            [result.separation==null?null:{v:result.separation,percent:true,places:1}]),{v:result.text,...toned(result.kind)}];
      })]},...pairs,{name:many+'Chips',title:name+' · Vmin of every chip',note:'Vmin (V) for '+rangeName()+' allowed',heads:1,rows:chips}];
  });
}
// Bit fail sigma: the share of all tested bits that failed down to each voltage, as a one-sided
// normal quantile. It counts fail bits directly, so it does not depend on Vmin(FBC1).
const savedNumber=(key,usual,min,max)=>{const value=Number(pageStore.get(key));return value>=min&&value<=max?value:usual;};
const sigmaView={wafers:new Map(),target:savedNumber('studio.vminSigma',5.5,3,7),mbit:savedNumber('studio.vminMbit',64,.001,1e6),
  max:savedNumber('studio.vminSigmaMax',null,1e-9,100),trim:pageStore.get('studio.vminTrim')==='true'};
const chipBits=()=>sigmaView.mbit*1048576;
// Quantile of a small upper tail (Acklam's approximation, relative error below 1.2e-9).
function sigmaOf(share){
  if(!(share>0&&share<1))return null;
  if(share>.5)return -sigmaOf(1-share);
  if(share<.02425){
    const q=Math.sqrt(-2*Math.log(share));
    return -(((((-.007784894002430293*q-.3223964580411365)*q-2.400758277161838)*q-2.549732539343734)*q+4.374664141464968)*q+2.938163982698783)/
      ((((.007784695709041462*q+.3224671290700398)*q+2.445134137142996)*q+3.754408661907416)*q+1);
  }
  const q=.5-share,r=q*q;
  return (((((-39.69683028665376*r+220.9460984245205)*r-275.9285104469687)*r+138.357751867269)*r-30.66479806614716)*r+2.506628277459239)*q/
    (((((-54.47609879822406*r+161.5858368580409)*r-155.6989798598866)*r+66.80131188771972)*r-13.28068155288572)*r+1);
}
// Share of failed bits at a sigma, for the note beside the target.
function shareAt(sigma){
  let low=0,high=.5;
  for(let i=0;i<200;i++){const at=(low+high)/2;if(sigmaOf(at)>sigma)low=at;else high=at;}
  return (low+high)/2;
}
const twoPlaces=value=>value.toFixed(2);
const failText=count=>count.toLocaleString()+(count===1?' fail bit':' fail bits');
const ppb=share=>(share*1e9).toLocaleString('en-US',{maximumSignificantDigits:3})+' ppb';
// A chip far beyond the others of its wafer hides them in a sum: over Q3 + 3 × IQR and at least 100 fail bits at any voltage.
const leastOutlier=100;
function markOutliers(chips,steps){
  const limits=steps.map((_,i)=>{
    const values=chips.map(chip=>chip[2][i]).sort((a,b)=>a-b),q1=quantile(values,.25),q3=quantile(values,.75);
    return Math.max(leastOutlier-1,q3+3*(q3-q1));
  });
  return new Set(chips.filter(chip=>chip[2].some((count,i)=>count>limits[i])));
}
function sigmaSets(monitors){
  const several=monitors.length>1,maps=state.maps.filter(map=>monitors.includes(map.monitor)),groups=new Map();
  const rows=[...new Set(maps.map(map=>map.source))].map(sourceOf),lots=[...new Set(rows.map(row=>row.lot))].sort(numericOrder);
  for(const lot of lots)for(const row of rows.filter(row=>row.lot===lot)){
    const same=rows.some(other=>other.id!==row.id&&other.lot===lot&&other.wafer===row.wafer),group=ranges.by==='lot'?lot:waferLabel(row)+(same?' · R'+row.id:'');
    for(const monitor of monitors){
      const own=sigmaView.wafers.get(rangeKey(row.id,monitor)),name=group+(several?' · '+shortMonitor(monitor):'');
      if(!own)continue;
      if(!groups.has(name))groups.set(name,{name,group,lot,monitor,voltages:own.voltages,wafers:[]});
      const judged=own.chips.filter(chip=>chip[2]);
      groups.get(name).wafers.push({row,chips:own.chips,judged,far:judged.length?markOutliers(judged,own.voltages):new Set()});
    }
  }
  return [...groups.values()].map((set,i)=>{
    const used=set.wafers.flatMap(wafer=>wafer.judged.filter(chip=>!sigmaView.trim||!wafer.far.has(chip))),n=used.length,bits=n*chipBits();
    const far=set.wafers.reduce((sum,wafer)=>sum+wafer.far.size,0),points=set.voltages.map((voltage,at)=>{
      const fails=used.reduce((sum,chip)=>sum+chip[2][at],0),share=n?fails/bits:0;
      return {voltage,at,fails,share,sigma:sigmaOf(share)};
    });
    return {...set,n,bits,far,points,open:set.wafers.reduce((sum,wafer)=>sum+wafer.chips.length-wafer.judged.length,0),
      // One fail bit in all chips is the most that can be told apart from none.
      limit:n?sigmaOf(1/bits):null,...(several?{color:monitorTones[monitors.indexOf(set.monitor)%monitorTones.length],dash:''}:
        {color:lots.length>1?accentOf(set.lot):curveTones[i%curveTones.length],dash:lots.length>1?'':curveDashes[Math.floor(i/curveTones.length)%curveDashes.length]})};
  }).map(set=>({...set,reach:sigmaReach(set)}));
}
// The voltage where a line reaches the target sigma, read on the straight line between two tested voltages.
function sigmaReach({n,points,limit}){
  const goal=sigmaView.target,reached=point=>point.fails?point.sigma>=goal:limit>=goal;
  if(!n)return {text:'—',rank:null,about:'No complete chip data'};
  for(const [i,point] of points.entries()){
    if(!point.fails&&limit<goal)return {text:'—',rank:null,about:'No fail bit from '+formatted(point.voltage)+' V up. '+n.toLocaleString()+' chips can only show up to '+twoPlaces(limit)+'σ, so '+goal+'σ cannot be read'};
    if(!reached(point))continue;
    if(!i)return {text:'≤'+formatted(point.voltage),rank:point.voltage-1e-6,about:'Already reached at the lowest tested voltage'};
    const before=points[i-1],top=point.fails?point.sigma:limit,voltage=before.voltage+(point.voltage-before.voltage)*(goal-before.sigma)/(top-before.sigma);
    return {text:(point.fails?'':'≤')+voltage.toFixed(3),rank:voltage,voltage,bound:!point.fails,least:before.voltage,
      about:'Between '+formatted(before.voltage)+' and '+formatted(point.voltage)+' V'+(point.fails?'':'. The upper voltage has no fail bit, so this is the highest it can be')};
  }
  return {text:'>'+formatted(points.at(-1).voltage),rank:Infinity,about:'Not reached at the highest tested voltage'};
}
function sigmaMarks(sets){
  const marks=new Map();
  if(!rangeLabels.on)return marks;
  for(const monitor of new Set(sets.map(set=>set.monitor))){
    const own=sets.filter(set=>set.monitor===monitor&&set.reach.rank!=null).sort((a,b)=>a.reach.rank-b.reach.rank||a.points[0].fails/a.n-b.points[0].fails/b.n);
    if(own.length<(ranges.by==='lot'?3:2)||own[0].reach.rank===own.at(-1).reach.rank)continue;
    marks.set(own[0],'better');
    // An upper bound is the worst only if even its lowest possible voltage is above the known ones.
    const last=own.at(-1);
    if(!last.reach.bound||own.every(set=>set.reach.bound||set.reach.rank<=last.reach.least))marks.set(last,'worse');
  }
  return marks;
}
const sigmaUsual=monitors=>'Bit Fail Sigma · '+monitors.map(shortMonitor).join(' / ');
const sigmaTitleKey=monitors=>'vmin-sigma/'+monitors.join('/');
const sigmaHelp='σ: fail bits of all chips together ÷ tested bits, as a one-sided normal quantile. A higher line is better. Normal bit cells give a nearly straight line; a bend or a flat part suggests defects. '+
  'Fail bits add up from the highest voltage down, each bit once. Hollow marks: no fail bit, so σ is above the mark. Voltages are to scale. The voltage at the target σ is read on the straight line between two tested voltages. '+
  'Chips with missing sweep data are left out. Outlier chips: at any voltage over Q3 + 3 × IQR of their wafer and at least '+leastOutlier+' fail bits.';
async function loadFails(){
  const missing=[...new Set(state.maps.filter(map=>!sigmaView.wafers.has(rangeKey(map.source,map.monitor))).map(map=>map.source))];
  const monitors=shownMonitors(),rev=state.revision;
  for(let i=0;i<missing.length;i+=5){
    status('');progress('Counting fail bits',i,missing.length);
    const {wafers}=await api('vmin-fails',{ids:missing.slice(i,i+5),monitors,only:onlyTypes()});
    if(rev!==state.revision)return false;
    for(const wafer of wafers)sigmaView.wafers.set(rangeKey(wafer.source,wafer.monitor),wafer);
  }
  if(missing.length)status('');
  return rev===state.revision;
}
async function paintSigmas(){
  const {request}=ranges;
  if(!state.maps.length)return;
  if(state.maps.some(map=>!sigmaView.wafers.has(rangeKey(map.source,map.monitor))))part('boxes').replaceChildren(el('p','Counting fail bits…','card empty'));
  try{
    if(!await loadFails()||request!==ranges.request)return;
    part('boxes').replaceChildren(...boxCharts().map(paintSigma));
    redrawCurves();
  }catch(error){
    if(request===ranges.request){part('boxes').replaceChildren();status(error.message,true);}
  }
}
function paintSigma(monitors){
  const several=monitors.length>1,card=el('section',null,'card vm-box-card vm-sigma-card'),top=el('div',null,'vm-map-heading'),title=el('div'),side=el('div',null,'vm-curve-side'),about=el('p');
  const wafers=new Set(state.maps.filter(map=>monitors.includes(map.monitor)).map(map=>map.source)).size;
  title.append(titleEditor(sigmaTitleKey(monitors),sigmaUsual(monitors),()=>{paintBoxes();markFocus();}),about);
  const frame=el('div',null,'vm-curve-frame'),plot=el('div'),scroll=el('div',null,'vm-range-scroll'),list=el('div',null,'lot-picked vm-sigma-list');
  frame.append(plot);
  list.hidden=true;
  side.append(sigmaMaxControl(),chartWidthControl(frame,redrawCurves),el('span',wafers+(wafers===1?' wafer':' wafers'),'vm-chip-count'));
  top.append(title,side);
  card.help=sigmaHelp;
  card.append(top,frame,list,scroll);
  if(several){
    const legend=el('div',null,'legend chart-legend');
    monitors.forEach((name,i)=>{
      const item=chartLegend([shortMonitor(name)],[monitorTones[i%monitorTones.length]]).firstChild;
      item.firstChild.after(boxLabelEditor(name,monitors),' · ');
      legend.append(item);
    });
    frame.before(legend);
  }
  card.redraw=()=>{
    const sets=sigmaSets(monitors),marks=sigmaMarks(sets),perChip=shareAt(sigmaView.target)*chipBits();
    card.sets=sets;card.several=several;
    about.textContent=(onlyTypes()?typesText(onlyTypes()).slice(3)+' · ':'')+sigmaView.mbit+' Mbit per chip · target '+sigmaView.target+'σ = '+perChip.toLocaleString('en-US',{maximumSignificantDigits:2})+' fail bits per chip on average'+
      (sigmaView.trim?' · outlier chips excluded':'');
    frame.style.width='calc((100% - 20px) * '+lotState.chartWidth/100+')';
    const field=side.querySelector('.chart-width:not(.chart-max) input');
    if(document.activeElement!==field)field.value=lotState.chartWidth;
    const svg=sigmaDrawing(sets,marks,monitors,several);
    plot.replaceChildren(svg);
    card.drawing=[svg];
    card.table=sigmaTable(sets,marks,several);
    scroll.replaceChildren(card.table);
    list.hidden=true;
    const point=event=>{
      const name=event.target.closest?.('[data-set]')?.dataset.set;
      for(const node of card.querySelectorAll('[data-set]'))node.classList.toggle('vm-range-on',node.dataset.set===name);
      svg.classList.toggle('vm-range-focus',name!==undefined);
    };
    for(const node of [svg,card.table]){node.addEventListener('pointerover',point);node.addEventListener('pointerleave',point);}
    const open=event=>{
      const node=event.target.closest?.('[data-at]');
      if(!node)return;
      const set=sets.find(set=>set.name===node.dataset.set);
      if(!set.points[node.dataset.at].fails&&!set.far)return;
      card.querySelectorAll('.vm-picked').forEach(dot=>dot.classList.remove('vm-picked'));
      svg.querySelector('circle[data-set="'+CSS.escape(set.name)+'"][data-at="'+node.dataset.at+'"]')?.classList.add('vm-picked');
      listFails(list,set,Number(node.dataset.at));
    };
    svg.addEventListener('click',open);
    card.table.addEventListener('click',open);
  };
  card.monitors=[];
  return card;
}
function sigmaDrawing(sets,marks,monitors,several){
  const width=Math.max(420,Math.round(((part('boxes').clientWidth||pageWidth())-50)*lotState.chartWidth/100)),height=430,left=64,right=width-28,top=34,bottom=height-62;
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+width+' '+height,role:'img','aria-label':monitors.map(shortMonitor).join(', ')+' bit fail sigma'});
  const add=(tag,attrs,text,parent=svg)=>{const node=exportSvgNode(tag,attrs,text);parent.append(node);return node;};
  const every=[...new Set(sets.flatMap(set=>set.voltages))].sort((a,b)=>a-b),within=every.filter(voltage=>!sigmaView.max||voltage<=sigmaView.max+1e-9);
  // A limit below the second voltage would leave nothing to draw.
  const voltages=within.length>1?within:every,shown=point=>point.voltage<=voltages.at(-1)+1e-9;
  const level=set=>point=>point.fails?point.sigma:set.limit,levels=sets.filter(set=>set.n).flatMap(set=>set.points.filter(shown).map(level(set))),{target}=sigmaView;
  const low=Math.floor(Math.min(target,...levels)*2-.2)/2,high=Math.ceil(Math.max(target,...levels)*2+.2)/2;
  const pad=22,span=voltages.at(-1)-voltages[0]||1,x=voltage=>left+pad+(voltage-voltages[0])/span*(right-left-2*pad),y=sigma=>bottom-(sigma-low)/(high-low)*(bottom-top);
  add('text',{x:4,y:top-14,'text-anchor':'start',class:'chart-label chart-axis-title'},'Bit fail σ');
  const step=high-low>6?1:.5;
  for(let sigma=low;sigma<=high+1e-9;sigma+=step){
    add('line',{x1:left,x2:right,y1:y(sigma),y2:y(sigma),class:'chart-grid'});
    add('text',{x:left-10,y:y(sigma)+4,'text-anchor':'end',class:'chart-label'},sigma.toFixed(1)+'σ');
  }
  let end=-Infinity;
  voltages.forEach((voltage,i)=>{
    const at=x(voltage),last=i===voltages.length-1;
    add('line',{x1:at,x2:at,y1:top,y2:bottom,class:'chart-grid'});
    if(at-end>=42&&(last||x(voltages.at(-1))-at>=42)){add('text',{x:at,y:bottom+20,'text-anchor':'middle',class:'chart-label'},formatted(voltage));end=at;}
  });
  add('line',{x1:left,x2:left,y1:top,y2:bottom,class:'chart-axis'});
  add('line',{x1:left,x2:right,y1:bottom,y2:bottom,class:'chart-axis'});
  add('text',{x:(left+right)/2,y:height-10,'text-anchor':'middle',class:'chart-label chart-axis-title'},'Voltage (V)');
  add('line',{x1:left,x2:right,y1:y(target),y2:y(target),stroke:'#143550','stroke-width':1.4,'stroke-dasharray':'6 4'});
  add('text',{x:right-4,y:y(target)-6,'text-anchor':'end',class:'chart-label'},target+'σ');
  const callouts=[],busy=[];
  for(const set of sets.filter(set=>set.n)){
    const group=add('g',{class:'vm-range-line','data-set':set.name}),points=set.points.filter(shown),solid=points.filter(point=>point.fails),at=point=>[x(point.voltage),y(level(set)(point))];
    const spots=points.map(at);
    if(solid.length)add('path',{d:solid.map((point,i)=>(i?'L':'M')+at(point).join(' ')).join(' '),fill:'none',stroke:set.color,'stroke-width':2,'stroke-linejoin':'round',...(set.dash?{'stroke-dasharray':set.dash}:{})},null,group);
    spots.forEach(([px,py],i)=>{
      const [nx,ny]=spots[i+1]??[px,py],parts=Math.max(1,Math.ceil(Math.hypot(nx-px,ny-py)/9));
      for(let part=0;part<parts;part++)busy.push([px+(nx-px)*part/parts,py+(ny-py)*part/parts]);
    });
    const {reach}=set;
    if(reach.voltage&&reach.voltage<=voltages.at(-1)&&!reach.bound)add('path',{d:'M'+(x(reach.voltage)-4)+' '+(bottom+1)+'l4 -7l4 7Z',fill:set.color},null,group);
    points.forEach((point,i)=>{
      const [cx,cy]=spots[i],note=set.name+' · '+formatted(point.voltage)+' V\n'+(point.fails?twoPlaces(point.sigma)+'σ · '+ppb(point.share):'No fail bit · above '+twoPlaces(set.limit)+'σ')+
        '\n'+failText(point.fails)+' in '+set.n.toLocaleString()+' chips'+(set.far?'\n'+set.far+(set.far===1?' outlier chip':' outlier chips')+(sigmaView.trim?' excluded':' included'):'')+(point.fails?'\nClick to list the chips':'');
      add('circle',{cx,cy,r:3.8,fill:point.fails?set.color:'#fff',stroke:point.fails?'#fff':set.color,'stroke-width':point.fails?1:1.6,'data-note':note,'data-set':set.name,'data-at':point.at,role:'img','aria-label':note.replaceAll('\n',' · ')},null,group);
    });
    if(marks.has(set)&&spots.length){
      // The mark is about the target, so its arrow points there: at the crossing, or at the point nearest to it.
      const near=[...(solid.length?solid.map(at):spots)].sort((a,b)=>Math.abs(a[1]-y(target))-Math.abs(b[1]-y(target)))[0];
      callouts.push({text:markText(set,marks.get(set),several),color:betterColors[marks.get(set)],
        anchors:[reach.voltage&&reach.voltage<=voltages.at(-1)&&!reach.bound?[x(reach.voltage),y(target)]:near]});
    }
  }
  drawCallouts(add,callouts,busy,{left:left+4,right:right-2,top:top+2,bottom:bottom-10});
  svg.addEventListener('pointermove',event=>{
    const {note}=event.target.dataset;
    if(note)showTip(note,event.clientX,event.clientY);else hideTip();
  });
  svg.addEventListener('pointerleave',hideTip);
  return svg;
}
const sigmaHeads=(voltages,several)=>[ranges.by==='lot'?'Lot':'Wafer',...(several?['Pattern']:[]),...(ranges.by==='lot'?['Wafers']:[]),'Chips',sigmaView.trim?'Excluded':'Outliers',
  ...voltages.map(voltage=>formatted(voltage)+' V'),'V at '+sigmaView.target+'σ'];
const allVoltages=sets=>[...new Set(sets.flatMap(set=>set.voltages))].sort((a,b)=>a-b);
function sigmaTable(sets,marks,several){
  const table=el('table',null,'vm-range-table vm-sigma-table'),head=table.createTHead().insertRow(),body=table.createTBody(),voltages=allVoltages(sets);
  for(const name of sigmaHeads(voltages,several))head.append(el('th',name));
  for(const set of sets){
    const row=body.insertRow(),name=el('th'),swatch=el('i'),cell=(text,look)=>{const node=row.insertCell();node.textContent=text;if(look)node.className=look;return node;};
    row.dataset.set=set.name;
    swatch.style.background=set.color;
    name.append(swatch,set.group);
    row.append(name);
    if(several)cell(shortMonitor(set.monitor));
    if(ranges.by==='lot')cell(set.wafers.length);
    cell(set.n.toLocaleString()).title=set.open?set.open+(set.open===1?' chip':' chips')+' left out: missing sweep data':'';
    cell(set.far||'');
    for(const voltage of voltages){
      const point=set.points.find(point=>point.voltage===voltage),node=cell(!point||!set.n?'—':point.fails?twoPlaces(point.sigma):'>'+twoPlaces(set.limit));
      if(!point||!set.n)continue;
      node.title=failText(point.fails)+(point.fails?' · '+ppb(point.share)+' · click to list the chips':'');
      node.dataset.at=point.at;node.dataset.set=set.name;
      if(!point.fails)node.className='vm-sigma-none';
    }
    const mark=marks.get(set);
    cell(set.reach.text,mark?'vm-range-'+mark:'').title=set.reach.about;
  }
  return table;
}
// The chips behind one point, most fail bits first. Outliers stay listed when they are excluded.
function listFails(panel,set,at){
  const {voltage,fails}=set.points[at],rows=set.wafers.flatMap(({row,judged,far})=>judged.filter(chip=>chip[2][at]).map(chip=>({row,chip,far:far.has(chip)}))).sort((a,b)=>b.chip[2][at]-a.chip[2][at]);
  const bar=el('div',null,'lot-picked-bar'),close=el('button','Close','quiet'),table=el('table'),head=el('thead'),line=el('tr'),body=el('tbody'),scroll=el('div',null,'table-scroll lot-summary-table'),shown=rows.slice(0,200);
  close.type='button';
  close.onclick=()=>{panel.hidden=true;panel.parentNode.querySelectorAll('.vm-picked').forEach(dot=>dot.classList.remove('vm-picked'));};
  bar.append(el('strong',set.name+' · '+formatted(voltage)+' V'),el('span',rows.length.toLocaleString()+(rows.length===1?' chip':' chips')+' with fail bits'+(rows.length>shown.length?' · first '+shown.length+' listed':'')),close);
  for(const name of ['Lot','Wafer','X','Y','Fail bits','Share','Outlier',''])line.append(el('th',name));
  head.append(line);
  for(const {row,chip,far} of shown){
    const [x,y,counts]=chip,item=el('tr'),out=far&&sigmaView.trim,open=button('Open chip',()=>selectChip({source:row.id,monitor:set.monitor,x,y},open));
    open.className='secondary';
    for(const value of [row.lot,lotWafer(row.wafer),x,y,counts[at].toLocaleString(),out?'Excluded':shareText(counts[at]/fails),far?'Yes':''])item.append(el('td',String(value)));
    const last=el('td');
    last.append(open);
    item.append(last);
    body.append(item);
  }
  table.append(head,body);
  scroll.append(table);
  panel.replaceChildren(bar,scroll);
  panel.hidden=false;
  panel.scrollIntoView({block:'nearest'});
}
function sigmaSheets(){
  const cards=[...part('boxes').children].filter(card=>card.sets),place=value=>({v:value,places:formatted(value).split('.')[1].length}),bits=sigmaView.mbit+' Mbit per chip'+(sigmaView.trim?' · outlier chips excluded':'');
  const sets=cards.flatMap(card=>card.sets),several=new Set(sets.map(set=>set.monitor)).size>1,voltages=allVoltages(sets),own=set=>[set.group,...(several?[shortMonitor(set.monitor)]:[])];
  const title=cards.length===1?chartTitleOf(boxCharts()[0]):'Bit Fail Sigma',lines=[],chips=[['Lot','Wafer',...(several?['Pattern']:[]),'X','Y',...voltages.map(voltage=>formatted(voltage)+' V'),'Outlier']];
  for(const set of sets){
    for(const point of set.points)lines.push([...own(set),place(point.voltage),set.n,point.fails,set.bits,set.n?{v:point.share*1e9,places:3}:null,
      point.fails?{v:point.sigma,places:2}:set.n?'>'+twoPlaces(set.limit):null]);
    for(const wafer of set.wafers)for(const chip of wafer.chips){
      const [x,y,counts]=chip,far=wafer.far.has(chip);
      chips.push([set.lot,lotWafer(wafer.row.wafer),...(several?[shortMonitor(set.monitor)]:[]),x,y,...voltages.map(voltage=>counts?.[set.voltages.indexOf(voltage)]??null),counts?far?sigmaView.trim?'Excluded':'Yes':'':'Missing data']);
    }
  }
  return [{name:'Sigma',title,note:bits+' · σ of the bit fail rate · > : no fail bit, σ is above this value',heads:1,rows:[sigmaHeads(voltages,several),
    ...sets.map(set=>[...own(set),...(ranges.by==='lot'?[set.wafers.length]:[]),set.n,set.far,...voltages.map(voltage=>{
      const point=set.points.find(point=>point.voltage===voltage);
      return !point||!set.n?null:point.fails?{v:point.sigma,places:2}:'>'+twoPlaces(set.limit);
    }),set.reach.voltage&&!set.reach.bound?{v:set.reach.voltage,places:3}:set.reach.text])]},
  {name:'Fail bits',title:'Fail bits and bit fail rate',note:bits,heads:1,rows:[[ranges.by==='lot'?'Lot':'Wafer',...(several?['Pattern']:[]),'Voltage (V)','Chips','Fail bits','Tested bits','Bit fail rate (ppb)','Sigma'],...lines]},
  {name:'Chips',title:'Fail bits of every chip',note:'Distinct fail bits from the highest voltage down',heads:1,rows:chips}];
}
// Controls of the Sigma chart.
const sigmaControl=el('label','Target ','box-width vm-reach'),sigmaSliderInput=el('input'),sigmaInput=el('input');
Object.assign(sigmaSliderInput,{type:'range',min:3,max:7,step:.1,title:'The chart shows the voltage where each line reaches this sigma.'});
Object.assign(sigmaInput,{type:'number',min:3,max:7,step:.1});
sigmaInput.setAttribute('aria-label','Target sigma');
sigmaControl.show=()=>{sigmaSliderInput.value=sigmaInput.value=sigmaView.target;};
function setTarget(value){
  sigmaView.target=Math.min(7,Math.max(3,Number(value)||sigmaView.target));
  pageStore.set('studio.vminSigma',String(sigmaView.target));
  sigmaControl.show();
  redrawCurves();
}
sigmaSliderInput.oninput=()=>setTarget(sigmaSliderInput.value);
sigmaInput.onchange=()=>setTarget(sigmaInput.value);
sigmaControl.append(sigmaSliderInput,sigmaInput,'σ');
const mbitControl=el('label','Chip size ','vm-reach'),mbitInput=el('input');
Object.assign(mbitInput,{type:'number',min:.001,max:1e6,step:'any',title:'Tested bits per chip in Mbit (1 Mbit = 1,048,576 bits). 256 BLK × 1024 WL × 16 BL × 16 IO = 64 Mbit.'});
mbitControl.show=()=>{mbitInput.value=sigmaView.mbit;};
mbitInput.onchange=()=>{
  const value=Number(mbitInput.value);
  if(value>=.001&&value<=1e6){sigmaView.mbit=value;pageStore.set('studio.vminMbit',String(value));}
  mbitControl.show();
  redrawCurves();
};
mbitControl.append(mbitInput,'Mbit');
const trimSwitch=el('label',null,'median-switch'),trimInput=el('input');
trimInput.type='checkbox';
trimInput.checked=sigmaView.trim;
trimInput.onchange=()=>{sigmaView.trim=trimInput.checked;pageStore.set('studio.vminTrim',String(sigmaView.trim));redrawCurves();};
trimSwitch.append(trimInput,'Exclude outlier chips');
trimSwitch.title='Leaves out chips far beyond the others of their wafer: over Q3 + 3 × IQR and at least '+leastOutlier+' fail bits at any voltage';
function sigmaMaxControl(){
  const label=el('label','Max value ','chart-width chart-max'),input=el('input');
  Object.assign(input,{type:'number',step:'any',placeholder:'Auto',title:'Highest voltage on the axis. Leave blank for all tested voltages. Results always use every voltage.'});
  if(sigmaView.max)input.value=sigmaView.max;
  input.onchange=()=>{
    const value=Number(input.value);
    sigmaView.max=value>0?value:null;
    if(!sigmaView.max)input.value='';
    pageStore.set('studio.vminSigmaMax',sigmaView.max?String(sigmaView.max):'');
    for(const other of part('boxes').querySelectorAll('.vm-sigma-card .chart-max input'))other.value=input.value;
    redrawCurves();
  };
  label.append(input);
  return label;
}
// Read against Write: the Vmin of the same chip in two Monitors. Voltages are places on the ladder of
// each Monitor, as for the bit range: 0 is ≤ the lowest step or no fail, one more than the steps a fail at the highest one.
const pairView={x:'',y:'',by:pageStore.get('studio.vminPairBy')==='wafer'?'wafer':'chip',found:null};
const pairTones={y:'#265fa7',x:'#a14b21',same:'#4f5d69'};
function pairMonitors(){
  const names=shownMonitors(),usual=pattern=>names.find(name=>pattern.test(name)),kept=name=>names.includes(name)?name:undefined;
  const y=kept(pairView.y)??usual(/^W\b|\bwrite\b/i)??names.at(-1),x=kept(pairView.x)??usual(/^R\b|\bread\b/i)??names[0];
  return [x===y?names.find(name=>name!==y):x,y];
}
const pairBy=el('div',null,'chips vm-box-layout');
for(const [by,label] of [['chip','By chip'],['wafer','By wafer']]){
  const choice=button(label,()=>{
    pairView.by=by;
    pageStore.set('studio.vminPairBy',by);
    paintBoxes();
  });
  choice.dataset.by=by;
  pairBy.append(choice);
}
pairBy.show=()=>{for(const choice of pairBy.children){
  const on=choice.dataset.by===pairView.by;
  choice.classList.toggle('active',on);choice.setAttribute('aria-pressed',on);
}};
const pairAxes=el('span',null,'vm-pair-axes');
for(const axis of ['x','y']){
  const label=el('label',axis.toUpperCase()+' '),select=el('select');
  select.setAttribute('aria-label','Monitor on the '+axis.toUpperCase()+' axis');
  select.onchange=()=>{
    // The same Monitor on both axes says nothing, so the two change places.
    const [x,y]=pairMonitors(),other=axis==='x'?'y':'x',now={x,y};
    if(select.value===now[other])pairView[other]=now[axis];
    pairView[axis]=select.value;
    paintBoxes();markFocus();
  };
  label.append(select);
  pairAxes.append(label);
}
pairAxes.show=()=>{
  const names=shownMonitors(),chosen=pairMonitors();
  pairAxes.querySelectorAll('select').forEach((select,i)=>lotOptions(select,names.map(name=>[name,shortMonitor(name)]),chosen[i]));
};
const pairUsual=([x,y])=>'Vmin · '+shortMonitor(x)+' vs '+shortMonitor(y);
const pairTitleKey=monitors=>'vmin-pair/'+monitors.join('/');
const pairPlace=([,,kind,value],voltages)=>kind==='vmin'?voltages.indexOf(value)+1:{'no-fail':0,below:0,upper:voltages.length+1}[kind]??null;
// Which Vmin is higher. Below the lowest and above the highest step only the limit is known.
function pairHigher(x,y,{x:xs,y:ys}){
  const reach=(place,voltages)=>place<1?[-Infinity,voltages[0]]:place>voltages.length?[voltages.at(-1)+1e-6,Infinity]:[voltages[place-1],voltages[place-1]];
  const [xLow,xHigh]=reach(x,xs),[yLow,yHigh]=reach(y,ys);
  return xHigh<yLow-1e-9?'y':yHigh<xLow-1e-9?'x':'same';
}
function pairData(monitors){
  const own=monitor=>new Map(state.maps.filter(map=>map.monitor===monitor).map(map=>[map.source,map]));
  const [xs,ys]=monitors.map(own),sorted=map=>[...map.voltages].sort((a,b)=>a-b),first=[...xs.values()][0],ladders={x:sorted(first),y:sorted([...ys.values()][0])};
  const wafers=[...xs.keys()].filter(source=>ys.has(source)).map(source=>{
    const other=new Map(ys.get(source).cells.map(cell=>[cell[0]+','+cell[1],cell])),chips=[];
    let open=0;
    for(const cell of xs.get(source).cells){
      const twin=other.get(cell[0]+','+cell[1]),x=pairPlace(cell,ladders.x),y=twin?pairPlace(twin,ladders.y):null;
      if(x===null||y===null)++open;
      else chips.push({at:[cell[0],cell[1]],x,y,higher:pairHigher(x,y,ladders)});
    }
    const row=sourceOf(source);
    return {row,name:waferLabel(row),chips,open,lot:lotKey(xs.get(source)),x:chips.length?middle(chips.map(chip=>chip.x)):null,y:chips.length?middle(chips.map(chip=>chip.y)):null};
  });
  return pairPart({monitors,names:monitors.map(shortMonitor),ladders},wafers);
}
// The wafers of one chart: all of them, or those of one Lot.
function pairPart(all,wafers,lot=null){
  const chips=wafers.flatMap(wafer=>wafer.chips),count=kind=>chips.filter(chip=>chip.higher===kind).length;
  const sides=['x','y'].map(side=>{
    const places=chips.map(chip=>chip[side]),top=all.ladders[side].length;
    return places.length?{median:middle(places),mean:levelOf(places),top:places.filter(place=>place>=top).length/places.length}:null;
  });
  return {...all,lot,wafers,chips,sides,worst:[],open:wafers.reduce((sum,wafer)=>sum+wafer.open,0),counts:{x:count('x'),y:count('y'),same:count('same')}};
}
// One chart per Lot. The worst Lot of a Monitor has the highest median, then the highest mean, as in the Box plot.
function pairLots(all){
  const parts=[...new Set(all.wafers.map(wafer=>wafer.row.lot))].sort(numericOrder).map(lot=>pairPart(all,all.wafers.filter(wafer=>wafer.row.lot===lot),lot));
  all.names.forEach((name,i)=>{
    const known=parts.filter(part=>part.sides[i]),order=(a,b)=>b.sides[i].median-a.sides[i].median||b.sides[i].mean-a.sides[i].mean,[first,second]=[...known].sort(order);
    if(second&&order(first,second)<-1e-9)first.worst.push(name);
  });
  return parts;
}
const pairLevels=({sides,names,ladders})=>sides.map((side,i)=>{
  const steps=ladders[i?'y':'x'];
  return side&&names[i]+' median '+pairStep(side.median,steps)+' V, '+shareText(side.top)+' at '+formatted(steps.at(-1))+' V or above';
}).filter(Boolean).join(' · ');
const pairAbout=data=>(data.lot===null?'':data.names.join(' vs ')+' · ')+vminName()+(data.worst.length?' · Worst Lot in '+data.worst.join(' and '):'')+(pairLevels(data)?' · '+pairLevels(data):'')+' · '+pairFacts(data);
const pairTitle=({lot,monitors})=>lot===null?[pairTitleKey(monitors),pairUsual(monitors)]:['vmin-pair-lot/'+lot+'/'+monitors.join('/'),lot];
const pairTitleOf=data=>{const [key,usual]=pairTitle(data);return chartTitles.get(key)??usual;};
const pairR=value=>value==null?'—':(value<0?'−':'+')+Math.abs(value).toFixed(2);
const pairStep=(place,voltages)=>Number.isInteger(place)?placeText(place,voltages):placeText(Math.floor(place),voltages)+' to '+placeText(Math.ceil(place),voltages);
const pairKinds=({names:[x,y]})=>[['y',y+' higher'],['x',x+' higher'],['same','Same step or not known']];
function pairFacts({relation:{inside,between,own}}){
  const known=own.filter(value=>value!==null),opposite=known.filter(value=>value<0).length;
  return 'r inside wafers '+pairR(inside.r)+(known.length>1?' (below 0 in '+opposite+' of '+known.length+')':'')+' · r between wafers '+
    (between.r==null?'— (too few wafers or no difference)':pairR(between.r)+' ('+between.wafers+' wafers, chance '+(between.chance<.001?'< 0.1%':shareText(between.chance))+')');
}
function pairPeak(chips){
  const sums=new Map();
  for(const {x,y} of chips)sums.set(x+','+y,(sums.get(x+','+y)??0)+1);
  return Math.max(0,...sums.values());
}
async function paintPair(){
  const {request}=ranges;
  if(!state.maps.length)return;
  if(shownMonitors().length<2){
    pairAxes.hidden=pairBy.hidden=true;
    return void part('boxes').replaceChildren(el('p','Select two Monitors, one for Read and one for Write, to compare the Vmin of the same chips.','card empty'));
  }
  pairAxes.show();pairBy.show();
  const all=pairData(pairMonitors()),parts=pairView.by==='chip'?pairLots(all):[all];
  try{
    await Promise.all(parts.map(async data=>{
      data.relation=await api('vmin-relation',{wafers:data.wafers.map(wafer=>({lot:wafer.lot,pairs:wafer.chips.map(chip=>[chip.x,chip.y])}))});
    }));
    if(request!==ranges.request)return;
    // The dots of all Lots share one scale, so their sizes can be compared.
    pairView.most=Math.max(1,...parts.map(data=>pairPeak(data.chips)));
    pairView.found=parts;
    part('boxes').replaceChildren(...parts.map(pairCard));
    redrawCurves();
  }catch(error){
    if(request===ranges.request){part('boxes').replaceChildren();status(error.message,true);}
  }
}
function pairCard(data){
  const {wafers,chips,open,worst}=data,card=el('section',null,'card vm-box-card'),top=el('div',null,'vm-map-heading'),title=el('div'),side=el('div',null,'vm-curve-side');
  title.append(titleEditor(...pairTitle(data),()=>{paintBoxes();markFocus();}),el('p',pairAbout(data)));
  if(worst.length){
    const badge=el('span','Worst · '+worst.join(' and '),'an-badge vm-pair-worst');
    badge.title='Highest median Vmin of the Lots shown';
    side.append(badge);
  }
  const frame=el('div',null,'vm-curve-frame'),plot=el('div'),keys=el('div');
  frame.append(plot);
  side.append(chartWidthControl(frame,redrawCurves),el('span',wafers.length+(wafers.length===1?' wafer · ':' wafers · ')+chips.length.toLocaleString()+' chips'+(open?' · '+open.toLocaleString()+' left out':''),'vm-chip-count'));
  side.lastChild.title='Left out: missing data or an incomplete address list in one of the two Monitors';
  top.append(title,side);
  card.append(top,keys,frame);
  card.redraw=()=>{
    frame.style.width='calc((100% - 20px) * '+lotState.chartWidth/100+')';
    const field=side.querySelector('.chart-width input');
    if(document.activeElement!==field)field.value=lotState.chartWidth;
    const lots=[...new Set(wafers.map(wafer=>wafer.row.lot))].sort(numericOrder);
    keys.replaceChildren(pairView.by==='wafer'?chartLegend(lots,lots.map(accentOf)):
      chartLegend(pairKinds(data).map(([kind,text])=>text+' · '+data.counts[kind].toLocaleString()+(chips.length?' ('+shareText(data.counts[kind]/chips.length)+')':'')),pairKinds(data).map(([kind])=>pairTones[kind])));
    const svg=pairDrawing(data);
    plot.replaceChildren(svg);
    card.drawing=[svg];
  };
  card.monitors=[];
  card.caption=()=>pairTitleOf(data);
  return card;
}
function pairDrawing({names,ladders,wafers,chips,relation}){
  const width=Math.max(420,Math.round(((part('boxes').clientWidth||pageWidth())-50)*lotState.chartWidth/100)),height=520,left=78,right=width-24,top=34,bottom=height-62;
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+width+' '+height,role:'img','aria-label':names.join(' and ')+' Vmin of the same chips'});
  const add=(tag,attrs,text,parent=svg)=>{const node=exportSvgNode(tag,attrs,text);parent.append(node);return node;};
  // One column and row per step, with one more for ≤ the lowest and one for > the highest.
  const wide=(right-left)/(ladders.x.length+2),high=(bottom-top)/(ladders.y.length+2),x=place=>left+(place+.5)*wide,y=place=>bottom-(place+.5)*high;
  const every=Math.ceil(46/wide);
  add('text',{x:4,y:top-14,'text-anchor':'start',class:'chart-label chart-axis-title'},names[1]+' Vmin (V)');
  for(let place=0;place<ladders.y.length+2;place++){
    add('line',{x1:left,x2:right,y1:y(place),y2:y(place),class:'chart-grid'});
    add('text',{x:left-10,y:y(place)+4,'text-anchor':'end',class:'chart-label'},placeText(place,ladders.y));
  }
  for(let place=0;place<ladders.x.length+2;place++){
    add('line',{x1:x(place),x2:x(place),y1:top,y2:bottom,class:'chart-grid'});
    if(place%every===0)add('text',{x:x(place),y:bottom+20,'text-anchor':'middle',class:'chart-label'},placeText(place,ladders.x));
  }
  add('line',{x1:left,x2:left,y1:top,y2:bottom,class:'chart-axis'});
  add('line',{x1:left,x2:right,y1:bottom,y2:bottom,class:'chart-axis'});
  add('text',{x:(left+right)/2,y:height-10,'text-anchor':'middle',class:'chart-label chart-axis-title'},names[0]+' Vmin (V)');
  if(ladders.x.join()===ladders.y.join()){
    add('line',{x1:x(0),y1:y(0),x2:x(ladders.x.length+1),y2:y(ladders.y.length+1),stroke:'#8a9aa8','stroke-width':1.4,'stroke-dasharray':'6 4'});
  }
  const spots=new Map(),put=(key,item)=>spots.has(key)?spots.get(key).push(item):spots.set(key,[item]);
  if(pairView.by==='chip'){
    for(const chip of chips)put(chip.x+','+chip.y,chip);
    const {most}=pairView,largest=Math.min(wide,high)*.48;
    for(const found of spots.values()){
      const [chip]=found,r=Math.max(2.5,largest*Math.sqrt(found.length/most)),wafersHere=wafers.filter(wafer=>wafer.chips.some(own=>own.x===chip.x&&own.y===chip.y)).length;
      const note=names[0]+' '+placeText(chip.x,ladders.x)+' V · '+names[1]+' '+placeText(chip.y,ladders.y)+' V\n'+found.length.toLocaleString()+(found.length===1?' chip':' chips')+' · '+shareText(found.length/chips.length)+' · on '+wafersHere+(wafersHere===1?' wafer':' wafers')+
        '\n'+(chip.higher==='same'?'Same step or not known':names[chip.higher==='x'?0:1]+' is higher');
      add('circle',{cx:x(chip.x),cy:y(chip.y),r,fill:pairTones[chip.higher],'data-note':note,role:'img','aria-label':note.replaceAll('\n',' · ')});
      const text=found.length.toLocaleString();
      if(r>=4+text.length*3.6)add('text',{x:x(chip.x),y:y(chip.y)+4,'text-anchor':'middle',class:'chart-label',style:'fill:#fff;pointer-events:none'},text);
    }
  }else{
    wafers.forEach((wafer,i)=>{if(wafer.chips.length)put(wafer.x+','+wafer.y,{wafer,r:relation.own[i]});});
    for(const found of spots.values())found.forEach(({wafer,r},i)=>{
      // Wafers with the same two medians spread around their place, so each one can be seen.
      const away=found.length>1?14*Math.sqrt(i+.5):0,turn=i*2.39996,cx=x(wafer.x)+away*Math.cos(turn),cy=y(wafer.y)+away*Math.sin(turn);
      const note=wafer.name+'\nMedian '+names[0]+' '+pairStep(wafer.x,ladders.x)+' V · '+names[1]+' '+pairStep(wafer.y,ladders.y)+' V\n'+wafer.chips.length.toLocaleString()+' chips · r '+pairR(r);
      add('circle',{cx,cy,r:10.5,fill:accentOf(wafer.row.lot),stroke:'#fff','stroke-width':1.2,'data-note':note,role:'img','aria-label':note.replaceAll('\n',' · ')});
      add('text',{x:cx,y:cy+4,'text-anchor':'middle',class:'chart-label',style:'fill:#fff;pointer-events:none'},lotWafer(wafer.row.wafer).replace('#',''));
    });
  }
  svg.addEventListener('pointermove',event=>{
    const {note}=event.target.dataset;
    if(note)showTip(note,event.clientX,event.clientY);else hideTip();
  });
  svg.addEventListener('pointerleave',hideTip);
  return svg;
}
function pairSheets(){
  const parts=pairView.found;
  if(!parts||!state.maps.length||shownMonitors().length<2)throw new Error('Select two Monitors to compare first.');
  const {monitors,names,ladders}=parts[0],note=vminName(),title=chartTitleOf(monitors),share=value=>({v:value,percent:true,places:1}),round=value=>value==null?null:{v:value,places:2};
  const place=(at,voltages)=>Number.isInteger(at)&&at>=1&&at<=voltages.length?{v:voltages[at-1],places:formatted(voltages[at-1]).split('.')[1].length}:pairStep(at,voltages);
  const every=voltages=>[...voltages.keys(),voltages.length,voltages.length+1],used=new Set(['relation','wafers','chips']);
  // Excel allows 31 characters and no two equal names.
  const sheetName=lot=>{
    const base=(lot??'Chart').replace(/[\[\]:*?\/\\]/g,'_').slice(0,27);
    let name=base;
    for(let i=2;used.has(name.toLowerCase());i++)name=base+' '+i;
    used.add(name.toLowerCase());
    return name;
  };
  const kinds=pairKinds(parts[0]);
  return [{name:'Relation',title,note:note+' · r: Spearman rank correlation',heads:1,rows:[
    ['Lot','Wafers','Chips','Left out',...names.flatMap((name,i)=>[name+' median (V)',name+' at '+formatted(ladders[i?'y':'x'].at(-1))+' V or above']),'Worst Lot in',
      'r inside wafers','r between wafers','Chance between wafers',...kinds.map(([,text])=>text)],
    ...parts.map(({lot,wafers,chips,open,sides,worst,counts,relation:{inside,between}})=>[lot??'All Lots',wafers.length,chips.length,open,
      ...sides.flatMap((side,i)=>side?[place(side.median,ladders[i?'y':'x']),share(side.top)]:[null,null]),worst.join(' and ')||null,
      round(inside.r),round(between.r),between.chance==null?null:share(between.chance),...kinds.map(([kind])=>counts[kind])])]},
  ...parts.map(data=>{
    const sums=new Map();
    for(const chip of data.chips)sums.set(chip.x+','+chip.y,(sums.get(chip.x+','+chip.y)??0)+1);
    return {name:sheetName(data.lot),title:pairTitleOf(data),note:note+' · Chips per voltage step · columns: '+names[0]+' Vmin (V) · rows: '+names[1]+' Vmin (V)',heads:1,
      rows:[[names[1]+' \\ '+names[0],...every(ladders.x).map(at=>placeText(at,ladders.x))],
        ...every(ladders.y).reverse().map(at=>[placeText(at,ladders.y),...every(ladders.x).map(x=>sums.get(x+','+at)??null)])]};
  }),
  {name:'Wafers',title:title+' · median of every wafer',note,heads:1,rows:[['Lot','Wafer','Chips','Left out',names[0]+' median (V)',names[1]+' median (V)','r inside the wafer'],
    ...parts.flatMap(({wafers,relation:{own}})=>wafers.map((wafer,i)=>[wafer.row.lot,lotWafer(wafer.row.wafer),wafer.chips.length,wafer.open,...(wafer.chips.length?[place(wafer.x,ladders.x),place(wafer.y,ladders.y)]:[null,null]),round(own[i])]))]},
  {name:'Chips',title:title+' · every chip',note,heads:1,rows:[['Lot','Wafer','X','Y',names[0]+' (V)',names[1]+' (V)','Higher Vmin'],
    ...parts.flatMap(({wafers})=>wafers.flatMap(wafer=>wafer.chips.map(chip=>[wafer.row.lot,lotWafer(wafer.row.wafer),...chip.at,place(chip.x,ladders.x),place(chip.y,ladders.y),chip.higher==='same'?'Same or not known':names[chip.higher==='x'?0:1]])))]}];
}
// The axis of the Box Plot stands beside the scrolled drawing. Join them.
function joinDrawings(nodes){
  const box=nodes.map(node=>node.viewBox.baseVal),width=box.reduce((sum,area)=>sum+area.width,0),height=box[0].height;
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+width+' '+height,width,height});
  let x=0;
  nodes.forEach((node,i)=>{
    const copy=node.cloneNode(true);
    for(const [key,value] of Object.entries({x,width:box[i].width,height}))copy.setAttribute(key,value);
    for(const dot of copy.querySelectorAll('.vm-picked'))dot.classList.remove('vm-picked');
    svg.append(copy);
    x+=box[i].width;
  });
  return svg;
}
// The charts on screen as one image, one below the other when the Monitors are separate.
async function exportCharts(format){
  if(['bits','sigma','pair'].includes(curve.mode))await ranges.work;
  const cards=[...part('boxes').children].filter(card=>card.drawing),charts=boxCharts();
  if(!cards.length)throw new Error('Display the chart before exporting it.');
  if(curve.mode==='bits')await Promise.all(cards.map(card=>card.ready));
  const host=el('div',null,'wm-export-host vm-view'),documents=[];
  document.body.append(host);
  try{
    cards.forEach((card,i)=>{
      const svg=joinDrawings(card.drawing),legend=el('div');
      for(const item of card.querySelectorAll('.chart-legend>span'))legend.append(item.cloneNode(true));
      host.replaceChildren(svg,legend);
      documents.push(chartExportDocument(svg,card.caption?.()??chartTitleOf(charts[i]),legend,card.querySelector('.vm-map-heading p').textContent));
      if(!card.table)return;
      const table=drawnPage(card.table);
      host.replaceChildren(table);
      documents.push(chartExportDocument(table,(curve.mode==='sigma'?'Sigma · ':'Comparison · ')+charts[i].map(shortMonitor).join(' / '),null,card.help));
      if(!card.chips)return;  // No chip chart, or all rows are hidden.
      const chips=joinDrawings([card.chips]),sheet=el('div',null,'lot-plot'),marked=card.querySelector('.vm-range-chips .chart-legend').cloneNode(true);
      sheet.append(chips,marked);
      host.replaceChildren(sheet);
      documents.push(chartExportDocument(chips,chipsTitle(charts[i]),marked,'One dot per chip: its mean voltage step over '+rangeName()));
    });
  }finally{host.remove();}
  let image=documents[0];
  if(documents.length>1){
    const size=key=>documents.map(node=>Number(node.getAttribute(key))),width=Math.max(...size('width')),height=size('height').reduce((a,b)=>a+b+12);
    image=exportSvgNode('svg',{xmlns:'http://www.w3.org/2000/svg',width,height,viewBox:'0 0 '+width+' '+height});
    image.append(exportSvgNode('rect',{width,height,fill:'#ffffff'}));
    let y=0;
    for(const node of documents){node.setAttribute('y',y);y+=Number(node.getAttribute('height'))+12;image.append(node);}
  }
  const name={box:'Vmin Box Plot',ecdf:'Vmin ECDF',bits:'Vmin '+rangeName().replace('–','-'),sigma:'Vmin Sigma',pair:'Vmin Correlation'}[curve.mode];
  await saveChartDocument(image,name,format,exportScope(state.maps,name));
}
const imageButtons=(title,save)=>['svg','png'].map(format=>exportButton('Export '+format.toUpperCase(),title+' as '+format.toUpperCase(),()=>save(format)));
part('box-export').before(chartTabs,boxLayout,boxNames,boxBetter,boxLabels,boxWidth,rangeControl,rangeBy,rangeReference,reachControl,sigmaControl,mbitControl,rangeLabelSwitch,trimSwitch,pairBy,pairAxes);
const chartExports=el('span',null,'vm-exports');
part('box-export').before(chartExports);
chartExports.append(...imageButtons('Save the charts',exportCharts),part('box-export'));
part('box-tools').querySelector('b').remove();
const boxCharts=()=>{
  const monitors=shownMonitors();
  if(curve.mode==='pair')return monitors.length>1?[pairMonitors()]:[];
  // The bit range needs voltages all Patterns have in common to join them.
  return splitMonitors.on||curve.mode==='bits'&&!merged()?monitors.map(name=>[name]):monitors.length?[monitors]:[];
};
function paintBoxes(){
  boxBetter.show();boxLabels.show();boxLayout.show();boxNames.show();
  part('box-tools').hidden=part('map-tools').hidden=part('zone-card').hidden=!state.maps.length;
  const cumulative=curve.mode!=='box',range=curve.mode==='bits',sigma=curve.mode==='sigma',pair=curve.mode==='pair';
  ++ranges.request;
  rangeBy.show();
  rangeReference.hidden=rangeControl.hidden=!range;
  rangeBy.hidden=rangeLabelSwitch.hidden=!range&&!sigma;
  sigmaControl.hidden=mbitControl.hidden=trimSwitch.hidden=!sigma;
  sigmaControl.show();mbitControl.show();
  rangeControl.show();
  chartTabs.show();if(cumulative&&!sigma&&!pair)reachControl.show();
  reachControl.hidden=!cumulative||sigma||pair;
  pairBy.hidden=pairAxes.hidden=!pair;
  if(pair)boxLayout.hidden=true;
  if(cumulative){boxNames.hidden=boxBetter.hidden=boxWidth.hidden=true;boxLabels.hidden=!range;}
  else boxBetter.hidden=boxLabels.hidden=false;
  if(sigma)return void(ranges.work=paintSigmas());
  if(pair)return void(ranges.work=paintPair());
  if(range)return void(ranges.work=paintRanges());
  part('boxes').replaceChildren(...boxCharts().map(cumulative?paintCurve:paintBox));
  if(cumulative)redrawCurves();
}
async function paintRanges(){
  const {request}=ranges;
  if(!state.maps.length)return;
  if(ranges.limit!==rangeLast()||state.maps.some(map=>!ranges.wafers.has(rangeKey(map.source,map.monitor)))){
    // The old chart stays until the new range is ready, so the page does not jump.
    if(![...part('boxes').children].some(card=>card.sets))part('boxes').replaceChildren(el('p','Comparing '+rangeName()+'…','card empty'));
  }
  try{
    if(!await loadRanges()||request!==ranges.request)return;
    const cards=boxCharts().map(paintRange),names=[...new Set(cards.flatMap(card=>card.sets.map(set=>set.name)))];
    if(merged()){
      const monitors=shownMonitors();
      lotOptions(rangeSelect,monitors.map(name=>[name,shortMonitor(name)]),monitors.includes(ranges.pattern)?ranges.pattern:monitors[0]);
      ranges.pattern=rangeSelect.value;
    }else{
      lotOptions(rangeSelect,names.map(name=>[name,name]),ranges.reference||cards[0].against());
      ranges.reference=rangeSelect.value;
    }
    part('boxes').replaceChildren(...cards);
    if(!splitMonitors.on&&cards.length>1)part('boxes').prepend(el('p','These Patterns have fewer than two test voltages in common, so each has its own chart.','vm-box-help'));
    redrawCurves();
  }catch(error){
    if(request===ranges.request){part('boxes').replaceChildren();status(error.message,true);}
  }
}
function markFocus(){
  const {focus}=state;
  part('maps').querySelectorAll('.vm-focused').forEach(card=>card.classList.remove('vm-focused'));
  part('maps').querySelectorAll('.vm-cell[aria-pressed=true]').forEach(cell=>cell.setAttribute('aria-pressed','false'));
  part('boxes').querySelectorAll('.vm-picked').forEach(dot=>dot.classList.remove('vm-picked'));
  if(!focus)return;
  const card=cardOf(focus);
  card?.classList.add('vm-focused');
  card?.querySelector('[data-die="'+focus.x+','+focus.y+'"]')?.setAttribute('aria-pressed','true');
  for(const box of part('boxes').children){
    if(box.monitors?.includes(focus.monitor))
      box.querySelector('[data-chip="'+[focus.source,box.monitors.indexOf(focus.monitor),focus.x,focus.y].join()+'"]')?.classList.add('vm-picked');
  }
}

function showHist(target,hist,unit){
  const data=Object.entries(hist);
  const voltages=[...new Set(data.flatMap(([,points])=>points.map(([v])=>v)))].sort((a,b)=>a-b);
  target.replaceChildren();
  if(!voltages.length){
    target.append(el('p','No exact Vmin values.','vm-chart-empty'));
    return;
  }

  const legend=el('div',null,'vm-legend vm-chart-legend');
  data.forEach(([name],i)=>{
    const swatch=el('i');
    swatch.style.background=chartColors[i%chartColors.length];
    const key=el('span',shortMonitor(name));
    key.prepend(swatch);
    legend.append(key);
  });

  // Use the shared Database chart axis and type styles for discrete Vmin bins.
  const width=Math.max((target.clientWidth||pageWidth()/2-34)-4,360,voltages.length*Math.max(44,data.length*14)+80);
  const height=250, left=52, right=width-16, top=32, bottom=198;
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+width+' '+height,role:'img',
    'aria-label':unit+' by Vmin voltage and Pattern'});
  const add=(tag,attrs,label,parent=svg)=>{
    const node=exportSvgNode(tag,attrs,label);
    parent.append(node);
    return node;
  };
  const peak=Math.max(...data.flatMap(([,points])=>points.map(([,n])=>n)));
  const decade=10**Math.floor(Math.log10(Math.max(1,peak/5)));
  const step=[1,2,5,10].map(n=>n*decade).find(n=>n>=peak/5);
  const cap=peak<=5?peak:step*5;
  const y=lotY({add,left,right,top,bottom},cap,unit,value=>value.toLocaleString());
  add('line',{x1:left,x2:left,y1:top,y2:bottom,class:'chart-axis'});
  add('line',{x1:left,x2:right,y1:bottom,y2:bottom,class:'chart-axis'});
  add('text',{x:(left+right)/2,y:height-13,'text-anchor':'middle',class:'chart-label chart-axis-title'},'Vmin (V)');

  const bins=data.map(([,points])=>new Map(points));
  const binWidth=(right-left)/voltages.length;
  const barWidth=Math.min(46,binWidth*.76/data.length);
  const barGap=data.length>1?Math.min(5,barWidth*.18):0;
  for(const [j,voltage] of voltages.entries()){
    const cx=left+(j+.5)*binWidth;
    add('text',{x:cx,y:bottom+19,'text-anchor':'middle',class:'chart-label'},formatted(voltage));
    for(const [i,counts] of bins.entries()){
      const count=counts.get(voltage)||0;
      if(!count)continue;
      const name=shortMonitor(data[i][0]);
      const label=name+' · '+formatted(voltage)+' V · '+count.toLocaleString()+' '+unit.toLowerCase();
      const x=cx+(i-data.length/2)*barWidth+barGap/2;
      const bar=add('rect',{x,y:y(count),width:barWidth-barGap,height:bottom-y(count),rx:2.5,
        fill:chartColors[i%chartColors.length],class:'vm-chart-bar',tabindex:'0','aria-label':label});
      add('title',{},label,bar);
      if(barWidth>=26){
        add('text',{x:x+(barWidth-barGap)/2,y:y(count)-5,'text-anchor':'middle',class:'chart-label vm-bar-count'},count.toLocaleString());
      }
    }
  }
  const frame=el('div',null,'vm-chart-frame');
  svg.style.minWidth=width+'px';
  frame.append(svg);
  target.append(legend,frame);
}
function aggregate(maps){
  const grouped={};
  for(const map of maps){
    for(const [pattern,points] of Object.entries(map.hist)){
      const bins=grouped[pattern]??=new Map();
      for(const [value,count] of points)bins.set(value,(bins.get(value)||0)+count);
    }
  }
  return Object.fromEntries(Object.entries(grouped).map(([name,bins])=>[name,[...bins]]));
}
function histMaps(){
  const {value}=part('wafer-hist');
  return state.maps.filter(map=>map.family===value||map.source+':'+map.monitor===value);
}
function paintWaferHist(){
  showHist(part('chip-histogram'),aggregate(histMaps()),'Chips');
}
function refreshWaferChoices(){
  const options=[];
  for(const family of [...new Set(state.maps.map(map=>map.family))]){
    options.push([family,'All selected wafers · '+(family==='retention'?'Retention':'Standard')]);
  }
  for(const map of state.maps){
    const row=state.catalog.sources.find(source=>source.id===map.source);
    options.push([map.source+':'+map.monitor,waferLabel(row)+' · '+shortMonitor(map.monitor)]);
  }
  lotOptions(part('wafer-hist'),options,part('wafer-hist').value);
  paintWaferHist();
}
function clearBlock(){++state.blockRevision;part('block-audit').replaceChildren();}
function eraseDetails(){
  part('focus').textContent='Select a chip on a wafer map.';
  state.origin=null;
  for(const id of ['back','to-blocks','to-check'])part(id).hidden=true;
  part('blocks').replaceChildren();
  clearBlock();
  part('block-status').textContent='';
  part('block-label').textContent='';
  part('block-histogram').replaceChildren(el('p','Select a chip to see its 256-BLK distribution.','vm-chart-empty'));
  state.audit=null;
  part('audit-label').textContent='';
  part('audit').replaceChildren(el('p','Select a chip on a wafer map.','vm-chart-empty'));
}
function paintAudit(){
  const audit=state.audit;
  if(!audit)return;
  const {result,map,label}=audit, bits=Number(bitInput.value), total=result.address_total;
  const first=Math.max(bits,10), rows=result.bits.filter(([number])=>audit.all||number<=first);
  part('audit-label').textContent=label+' · '+total.toLocaleString()+(map.only?' of '+result.recorded.toLocaleString():'')+' distinct Fail Addresses'+(map.only?' are '+failureNames(map.only.types).join(' / '):'')+(!audit.all&&total>first?' · first '+first.toLocaleString()+' shown':'');
  const zone=part('audit');
  zone.replaceChildren();
  if(result.incomplete.length){
    zone.append(el('p',(map.only?'Address list is incomplete. Types are known only for BLKs that are listed completely: ':'Address list is incomplete, Fail Bit is used for the count: ')+result.incomplete.map(([tno,listed,count])=>
      'TNO '+tno+' lists '+listed.toLocaleString()+' of '+count.toLocaleString()).join(' · '),'vm-error'));
  }
  zone.append(auditTable(result.steps,rows,map,bits,result.totals,new Set(result.incomplete.map(([tno])=>tno))));
}
// A total is a range while unlisted bits may be other addresses.
const totalText=total=>total?(total[0]===total[1]?'':'≥ ')+total[0].toLocaleString():'—';
// partial: tests that did not list every address, so a missing one is not a pass.
function auditTable(steps,rows,map,bits,totals,partial){
  const table=el('table',null,'vm-audit-table');
  const head=table.createTHead();
  const names=head.insertRow(), tnos=head.insertRow(), counts=head.insertRow();
  const listed=map.recorded&&head.insertRow(), sums=head.insertRow(), depth=map.recorded?5:4;
  for(const name of ['FBC1','Vmin (V) ★','BLK','WL','BL','IO']){
    const cell=el('th',name);cell.rowSpan=depth;names.append(cell);
  }
  for(const [i,[,vddc,tests]] of steps.entries()){
    const volts=el('th',formatted(vddc));
    volts.title='VDDC '+formatted(vddc)+' V';
    names.append(volts);
    tnos.append(el('th','TNO '+tests.map(([tno])=>tno).join(', ')));
    counts.append(el('th','Fail Bit : '+tests.map(([,count])=>count==null?'—':count.toLocaleString()).join(', ')));
    if(map.recorded)listed.append(el('th','Recorded : '+tests.map(test=>test[3].toLocaleString()).join(', ')));
    const sum=el('th',(map.only?'Selected types : ':'Total : ')+totalText(totals[i]));
    sum.title=(map.only?'Distinct fail bits of the selected types':'Distinct fail bits')+' from the highest voltage down to this one';
    sums.append(sum);
  }
  const body=table.createTBody();
  for(const [number,kind,voltage,address,fails] of rows){
    const row=body.insertRow();
    if(number===bits)row.className='vm-target-bit';
    row.append(el('th',number+' bit'+(number===1?' · worst':'')));
    const vmin=row.insertCell();
    vmin.className='vm-cell';
    paintValue(vmin,[kind,voltage],map);
    if(kind==='no-fail')vmin.textContent='No fail';
    for(const value of address||['—','—','—','—'])row.insertCell().textContent=value;
    const first=fails.indexOf(true),at=kind==='vmin'?steps.findIndex(step=>step[1]===voltage):-1;
    steps.forEach(([,,tests],i)=>{
      // A bit that failed once counts as a fail at every lower voltage, also in a shmoo hole.
      const fail=first>=0&&i>=first,cell=row.insertCell(),pass=address&&!fail&&!tests.some(([tno])=>partial.has(tno));
      cell.textContent=fail?'F':pass?'P':'';
      if(fail&&!fails[i])cell.title='Not in the Fail Address list here · counted as a fail because this bit failed at a higher voltage';
      if(fail)cell.className=i===first?'vm-first-fail':'vm-fail';
      else if(pass)cell.className='vm-pass';
      if(i===at){
        // Text, so the mark is also in the exported image and Excel table.
        cell.classList.add('vm-vmin-step');
        cell.append(el('span',cell.textContent?' ★':'★','vm-star'));
      }
    });
  }
  const frame=el('div',null,'vm-audit-frame');
  frame.append(table);
  return frame;
}
// Jumping to a result keeps the clicked item, so Back can return to it.
function jump(node){node.scrollIntoView({block:'start'});}
async function goBack(){
  const {node,top,page}=state.origin;
  if(page!=='vmin'){
    await navigate(page);
    if(!node.isConnected)return;
  }
  // A redrawn chart no longer holds the clicked dot. Return to the same position instead.
  if(node.isConnected)node.scrollIntoView({block:'center'});
  else scrollTo(0,top);
  node.focus?.({preventScroll:true});
}
async function selectBlock(cell,blk,focus,map,all=false){
  const token=++state.blockRevision, bits=Number(bitInput.value), zone=part('block-audit');
  part('blocks').querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
  cell.setAttribute('aria-pressed','true');
  try{
    const {block}=await api('vmin-chip',{...focus,ids:[focus.source],bits,blk,all,only:map.only});
    if(token!==state.blockRevision)return;
    const heading=el('div',null,'vm-map-heading');
    const back=button('← Back to BLK Vmin Map',()=>{
      jump(part('block-card'));
      cell.focus({preventScroll:true});
    });
    back.className='secondary';
    heading.append(el('h3','BLK '+blk+' · Fail Addresses'),back);
    zone.replaceChildren(heading,
      el('p',part('focus').textContent+' · '+block.address_total.toLocaleString()+(map.only?' of '+block.recorded.toLocaleString():'')+' distinct recorded'+(block.address_total===1&&!map.only?' address':' addresses')+(map.only?' are '+failureNames(map.only.types).join(' / '):'')));
    if(block.result[0]==='missing'){zone.append(el('p','Missing sweep data for this BLK.','vm-chart-empty'));jump(zone);return;}
    if(block.result[0]==='no-fail'){zone.append(el('p',noFailText(map)+' in this BLK across the sweep.','vm-chart-empty'));jump(zone);return;}
    const short=block.steps.flatMap(step=>step[2]).filter(([,count,,recorded])=>count!==recorded);
    if(short.length)zone.append(el('p','Address output limit reached: '+short.map(([tno,count,,recorded])=>
      'TNO '+tno+' records '+recorded.toLocaleString()+' of '+(count==null?'an unknown number of':count.toLocaleString())+' fail bits in this BLK').join(' · '),'vm-error'));
    if(!all&&block.address_total>Math.max(bits,10)){
      const more=button('Show all addresses',()=>selectBlock(cell,blk,focus,map,true));
      more.className='secondary';
      back.before(more);
    }
    zone.append(auditTable(block.steps,block.bits,map,bits,block.totals,new Set(short.map(([tno])=>tno))));
    jump(zone);
  }catch(error){
    if(token===state.blockRevision)zone.replaceChildren(el('p',error.message,'vm-error'));
  }
}
async function selectChip(focus,node,from){
  const token=++state.chipRevision;
  state.origin={node:from??node,top:scrollY,page:from?'analysis':'vmin'};
  state.focus=focus;
  hideTip();
  markFocus();
  const row=state.catalog.sources.find(source=>source.id===focus.source);
  const map=state.maps.find(entry=>entry.source===focus.source&&entry.monitor===focus.monitor);
  const description=waferLabel(row)+' · '+shortMonitor(focus.monitor)+' · X'+focus.x+' Y'+focus.y;
  part('focus').textContent=description;
  part('block-label').textContent=description+' · 256 BLKs';
  part('blocks').replaceChildren();
  clearBlock();
  part('block-status').textContent='Loading block data…';
  state.audit=null;
  part('audit-all').checked=false;
  part('audit-label').textContent=description;
  part('audit').replaceChildren(el('p','Loading Fail Addresses…'));
  part('wafer-hist').value=focus.source+':'+focus.monitor;
  paintWaferHist();
  for(const id of ['back','to-blocks','to-check'])part(id).hidden=false;
  part('back').textContent=from?'← '+labels.analysis:node.classList.contains('vm-cell')?'← Back to Wafer Map':curve.mode==='sigma'?'← Back to Sigma':'← Back to Box Plot';
  jump(part('check'));
  state.moved=false;
  try{
    const result=await api('vmin-chip',{...focus,ids:[focus.source],bits:Number(bitInput.value),only:map.only});
    if(token!==state.chipRevision)return;
    const blockMap={...map,recorded:true};
    const grid=el('div',null,'vm-blk-grid');
    for(let r=0;r<16;r++){
      for(let c=0;c<16;c++){
        const blk=blkAt(c,r);
        const cell=el('button',null,'vm-cell');
        cell.type='button';
        cell.dataset.blk=blk;
        cell.setAttribute('aria-pressed','false');
        cell.onclick=()=>selectBlock(cell,blk,focus,blockMap);
        const value=result.blocks[blk];
        paintValue(cell,value,blockMap);
        bindTip(cell,'BLK '+blk,value,blockMap);
        grid.append(cell);
      }
    }
    part('blocks').replaceChildren(grid);
    const top=result.steps[0]?.[1],unknown=result.blocks.filter(([kind])=>kind==='uncertain').length;
    if(unknown)part('blocks').append(el('p','＊ Fail Bit > Recorded: the address output limit was reached, so Vmin cannot be determined ('+unknown+(unknown===1?' BLK)':' BLKs)'),'vm-blk-note'));
    if(result.blocks.some(([kind])=>kind==='upper'))part('blocks').append(el('p','— Vmin > '+formatted(top)+' V: fails at the highest tested voltage','vm-blk-note'));
    part('block-status').textContent=result.available?'Click a BLK to list its Fail Addresses.':'Missing sweep data for this chip.';
    showHist(part('block-histogram'),result.hist,'BLKs');
    state.audit={result,map,label:description};
    paintAudit();
    // Loaded charts above can move the table. Follow it unless the user already scrolled.
    if(!state.moved)jump(part('check'));
  }catch(error){
    if(token!==state.chipRevision)return;
    part('block-status').textContent=error.message;
    part('audit').replaceChildren(el('p',error.message,'vm-error'));
  }
}

async function update(){
  const rev=++state.revision;
  ++state.chipRevision;
  hideTip();
  state.focus=null;
  state.maps=[];
  paintFilters();
  paintMonitors();
  part('maps').replaceChildren();
  part('boxes').replaceChildren();
  part('box-tools').hidden=part('map-tools').hidden=part('zone-card').hidden=true;
  part('graphs').hidden=part('detail').hidden=true;
  part('map-legend').hidden=true;
  eraseDetails();
  const ids=selectedRows().map(row=>row.id);
  if(!scopedSources().length)return status('Import Raw Data into the Database first.');
  if(!ids.length)return status(pickHint);
  if(!state.monitors.size)return status('Select a Monitor.');
  if(!bitInput.checkValidity()||!bitInput.value)return status('Enter a valid bit threshold.',true);
  status('');
  progress('Calculating Vmin',0,ids.length);
  await loadBoxOptions();
  if(rev!==state.revision)return;
  try{
    const maps=[], bits=Number(bitInput.value), monitors=[...state.monitors], only=onlyTypes(), choice=JSON.stringify(only);
    // The counts of the other charts are kept until the types or their limits change.
    if(state.choice!==choice){state.choice=choice;ranges.wafers.clear();ranges.sets.clear();sigmaView.wafers.clear();}
    // Small batches keep the progress visible and let a new selection stop the old one.
    for(let i=0;i<ids.length;i+=5){
      progress('Calculating Vmin',i,ids.length);
      const report=await api('vmin-report',{ids:ids.slice(i,i+5),bits,monitors,only});
      if(rev!==state.revision)return;
      maps.push(...report.maps.map(map=>({...map,only})));
    }
    state.maps=maps;
    part('graphs').hidden=part('detail').hidden=false;
    paintBoxes();
    paintMaps();
    part('graphs').hidden=part('detail').hidden=!state.maps.length;
    part('map-legend').hidden=!state.maps.length;
    refreshWaferChoices();
    status('');
    if(zoneState.on)void refreshZoneWafer();
    await paintZones();
  }catch(error){
    s.shown.delete('vmin');
    if(rev===state.revision)status(error.message,true);
  }
}
function resetSelection(){
  state.lots.clear();
  state.wafers.clear();
  state.monitors.clear();
  update();
}
part('scope').onchange=resetSelection;
part('bits').onchange=update;
part('wafer-hist').onchange=paintWaferHist;
// The other addresses are read only when asked for.
part('audit-all').onchange=async()=>{
  const audit=state.audit,all=part('audit-all').checked;
  if(!audit)return;
  if(all&&!audit.full){
    const token=state.chipRevision,box=part('audit-all');
    box.disabled=true;
    try{
      const result=await api('vmin-chip',{...state.focus,ids:[state.focus.source],bits:Number(bitInput.value),all:true,only:audit.map.only});
      if(token!==state.chipRevision)return;
      Object.assign(audit,{result,full:true});
    }catch(error){
      if(token!==state.chipRevision)return;
      box.checked=false;
      part('audit').prepend(el('p',error.message,'vm-error'));
      return;
    }finally{box.disabled=false;}
  }
  audit.all=part('audit-all').checked;
  paintAudit();
};
for(const name of ['wheel','pointerdown','keydown'])addEventListener(name,()=>{state.moved=true;},{passive:true});
part('back').onclick=safe(goBack);
part('to-blocks').onclick=()=>jump(part('block-card'));
part('to-check').onclick=()=>jump(part('check'));
part('box-export').onclick=async()=>{
  const item=part('box-export'), rows=selectedRows();
  item.disabled=true;
  item.textContent='Exporting…';
  try{
    if(curve.mode==='bits'){await ranges.work;await Promise.all([...part('boxes').children].map(card=>card.ready));}
    if(['sigma','pair'].includes(curve.mode))await ranges.work;
    const result=curve.mode==='pair'?await api('save-table',{sheets:pairSheets(),...exportScope(state.maps,'Vmin Correlation')}):curve.mode==='sigma'?await api('save-table',{sheets:sigmaSheets(),...exportScope(state.maps,'Vmin Sigma')}):curve.mode==='bits'?await api('save-table',{sheets:rangeSheets(),...exportScope(state.maps,'Vmin '+rangeName().replace('–','-'))}):curve.mode==='ecdf'?await api('save-table',{sheets:curveSheets(),...exportScope(state.maps,'Vmin ECDF')}):await api('vmin-export',{ids:rows.map(row=>row.id),bits:Number(bitInput.value),only:onlyTypes(),higher:higherItems.has(boxItem),labels:medianLabels.on,
      names:monitorNames.on?{}:Object.fromEntries(boxNamesTyped),
      titles:Object.fromEntries([...chartTitles].filter(([key])=>key.startsWith('vmin/')).map(([key,text])=>[key.slice(5),text])),
      monitors:availableMonitors().filter(name=>state.monitors.has(name)),lots:[...new Set(rows.map(row=>row.lot))].sort(numericOrder)});
    s.shown.delete('lot');
    notice(result.paths.length>1?'Saved to '+result.paths.length+' Lot folders · '+result.path:'Saved '+result.path);
  }catch(error){status(error.message,true);}
  finally{item.disabled=false;item.textContent='Export Excel';}
};
addEventListener('scroll',hideTip,true);
const sourceOf=id=>state.catalog.sources.find(source=>source.id===id);
// Saved under the Lot, then Vmin and the Monitor name.
function exportScope(maps,name){
  const monitors=[...new Set(maps.map(map=>shortMonitor(map.monitor)))];
  return {lot_scopes:lotScopes(maps.map(map=>sourceOf(map.source))),category:'Vmin',
    item:monitors.length===1?monitors[0]:'Multiple Monitors',filename:name+(['Vmin Sigma','Vmin '+rangeName().replace('–','-')].includes(name)?'':' FBC1 '+bitInput.value+'bit')+(onlyTypes()?' '+failureNames(onlyTypes().types,3).join(', '):'')};
}
function histTable(name,note,hist){
  const names=Object.keys(hist),counts=names.map(key=>new Map(hist[key]));
  const voltages=[...new Set(counts.flatMap(bins=>[...bins.keys()]))].sort((a,b)=>a-b);
  if(!voltages.length)throw new Error('There is no distribution to export.');
  return {name,title:name,note,heads:1,rows:[['Vmin (V)',...names.map(shortMonitor)],...voltages.map(value=>[{v:value,places:formatted(value).split('.')[1].length},...counts.map(bins=>bins.get(value)??0)])]};
}
// Reads a drawn grid of cells, headings included, row by row.
function gridRows(grid,columns){
  const cells=[...grid.children].map(node=>node.classList.contains('vm-axis')?{...sheetCell(node,false),bold:true}:
    node.classList.contains('vm-cell')?sheetCell(node):null);
  return Array.from({length:cells.length/columns},(_,i)=>cells.slice(i*columns,(i+1)*columns));
}
const legendText=unknown=>'Light blue: '+(onlyTypes()?'no fail of the selected types':'no fail')+' · — over the limit at the highest step, or no data · '+unknown+' · ≤ fewer fail bits than selected at the lowest step';
const legendNote=()=>legendText('? list incomplete'),blockNote=()=>legendText('＊ Fail Bit > Recorded, Vmin cannot be determined');
function mapSheets(maps=shownMaps(),card=cardOf){
  const note=bitsOf(maps[0])+' bit Vmin (V)'+typesText(maps[0].only)+' · '+legendNote();
  return [...new Set(maps.map(map=>map.monitor))].map(monitor=>{
    const tiles=maps.flatMap(map=>{
      const grid=card(map).querySelector('.vm-plane'),row=rowOf(map);
      return map.monitor===monitor&&grid?[{name:waferLabel(row)+' '+lotStageLabel(row),rows:gridRows(grid,Number(grid.dataset.columns))}]:[];
    });
    return tiles.length?{name:shortMonitor(monitor),title:'Vmin Wafer Maps · '+shortMonitor(monitor),note,map:true,rows:sheetMosaic(tiles,4)}:null;
  }).filter(Boolean);
}
// Images of the page: the histograms, wafer maps, check table and BLK map look as they do on screen.
const histImages=(target,title,about,scope)=>imageButtons('Save this distribution',format=>{
  const svg=part(target).querySelector('svg');
  if(!svg)throw new Error('There is no distribution to export.');
  Object.assign(svg.dataset,{lotContext:about(),lotExport:JSON.stringify(scope())});
  return exportChartImage(svg,title,part(target).querySelector('.vm-legend'),format);
});
const heading=(box,...buttons)=>{const node=el('span',null,'vm-exports');node.append(...buttons);box.append(node);};
heading(part('map-tools'),resetOrder,...imageButtons('Save every wafer map',format=>
  exportPageImage(part('maps'),'Vmin Wafer Maps',vminName()+' (V) · '+legendNote(),exportScope(state.maps,'Vmin Wafer Maps'),format)),exportButton('Export Excel','Save every wafer map as Excel tables',
  ()=>saveTables([...mapSheets(),...zoneSheet()],exportScope(state.maps,'Vmin Wafer Maps'))));
heading(part('chip-histogram').parentElement.querySelector('h3'),...histImages('chip-histogram','Chip Vmin distribution',
  ()=>part('wafer-hist').selectedOptions[0].textContent+' · '+vminName(),()=>exportScope(histMaps(),'Chip Vmin Distribution')),exportButton('Export Excel','Save this distribution as an Excel table',()=>{
  const maps=histMaps(),label=part('wafer-hist').selectedOptions[0].textContent;
  return saveTables([histTable('Chip Vmin distribution',label+' · '+vminName()+' · chips',aggregate(maps))],exportScope(maps,'Chip Vmin Distribution'));
}));
function chipScope(name){
  if(!state.audit)throw new Error('Select a chip on a wafer map first.');
  const {map}=state.audit,{x,y}=state.focus;
  return exportScope([map],name+' '+lotWafer(sourceOf(map.source).wafer)+' X'+x+' Y'+y);
}
heading(part('block-label').previousElementSibling,...histImages('block-histogram','BLK Vmin distribution',
  ()=>state.audit.label+' · '+vminName(),()=>chipScope('BLK Vmin Distribution')),exportButton('Export Excel','Save this distribution as an Excel table',()=>{
  const scope=chipScope('BLK Vmin Distribution');
  return saveTables([histTable('BLK Vmin distribution',state.audit.label+' · BLKs',state.audit.result.hist)],scope);
}));
heading(part('check').querySelector('.vm-jumps'),...imageButtons('Save the check table',async format=>{
  const scope=chipScope('Chip Vmin Check'),node=part('audit').querySelector('table');
  if(!node)throw new Error('Select a chip on a wafer map first.');
  const box=node.parentElement,top=box.scrollTop;
  box.scrollTop=0;  // The heading rows stay in view while the table scrolls.
  try{await exportPageImage(node,'Chip Vmin Check',part('audit-label').textContent+' · '+vminName(),scope,format);}
  finally{box.scrollTop=top;}
}),exportButton('Export Excel','Save the check table and the BLK Vmin Map as Excel tables',()=>{
  const scope=chipScope('Chip Vmin Check'),sheets=[],note=state.audit.label+' · '+vminName();
  const table=part('audit').querySelector('table'),grid=part('blocks').querySelector('.vm-blk-grid');
  if(table)sheets.push({name:'Chip Vmin Check',note:part('audit-label').textContent,heads:table.tHead.rows.length,rows:sheetTable(table)});
  if(grid){
    const cells=[...grid.children],rows=[[{v:'',bold:true},...Array.from({length:16},(_,c)=>({v:'BLK '+c*16+'–'+(c*16+15),bold:true}))]];
    for(let r=0;r<16;r++)rows.push([{v:'+'+r,bold:true},...cells.slice(r*16,r*16+16).map(cell=>sheetCell(cell))]);
    sheets.push({name:'BLK Vmin Map',note:note+' · '+blockNote(),heads:1,fixed:1,rows});
  }
  const block=part('block-audit').querySelector('table');
  if(block)sheets.push({name:part('block-audit').querySelector('h3').textContent.replace(' · ',' '),note,heads:block.tHead.rows.length,rows:sheetTable(block)});
  return saveTables(sheets,scope);
}));
heading(part('block-card').querySelector('.vm-jumps'),...imageButtons('Save the BLK Vmin Map',format=>{
  const scope=chipScope('BLK Vmin Map'),node=part('blocks').querySelector('.vm-blk-grid');
  if(!node)throw new Error('Select a chip on a wafer map first.');
  return exportPageImage(node,'BLK Vmin Map',state.audit.label+' · '+vminName()+' (V) · '+blockNote(),scope,format);
}));
async function refresh(){
  const token=++state.revision;
  try{
    const [catalog]=await Promise.all([api('vmin-catalog'),loadLotSplits()]);
    if(token!==state.revision)return;
    // Sub-lots count as Lots on this page. realLot is the archived one.
    for(const row of catalog.sources)Object.assign(row,{realLot:row.lot,lot:lotName(row)});
    ranges.wafers.clear();ranges.sets.clear();
    const previous=scope();
    state.catalog=catalog;
    lotOptions(part('scope'),[...new Set(catalog.sources.map(row=>row.scope))].sort(numericOrder).map(name=>[name,stageMenuText(name)]),previous);
    if(!previous||scope()!==previous){resetSelection();return;}
    for(const name of state.monitors)if(!availableMonitors().includes(name))state.monitors.delete(name);
    await update();
  }catch(error){
    s.shown.delete('vmin');
    if(token===state.revision)status(error.message,true);
  }
}
// The maps of the Analysis page, drawn like the ones above. view.result holds {maps,zones,scope}.
function drawSimilar(view){
  const {maps,zones,scope}=view.result,grid=el('div',null,'vm-similar-maps vm-zoned'),cards=new Map(),looks=mapLineLooks(maps);
  fitMaps(grid,maps.map(map=>map.cells));
  const reset=button('Reset order',()=>{
    view.order=[];view.pins=[];
    settleMaps(grid,own.cards);
  });
  reset.id=view.resetId;
  const shown=()=>arrangeMaps(maps,view,mapKeyOf);
  const own={grid,count:()=>maps.length,about:view.about,open:(focus,cell)=>safe(()=>openSimilar(maps,focus,cell))(),
    cards:{state:view,keys:()=>maps.map(mapKeyOf),changed(){reset.hidden=!mapsMoved(view);}}};
  for(const map of maps){
    const card=paintMap(map,own);
    paintMapZones(card,map,zones,looks);
    card.append(el('div',view.about(map).text,'an-about'));
    cards.set(map,card);
  }
  grid.append(...shown().map(map=>cards.get(map)));
  reset.hidden=!mapsMoved(view);
  const bar=el('section',null,'card vm-similar-bar'),lots=new Set(maps.map(lotKey)).size,legend=el('div',null,'vm-legend');
  legend.append(...[...part('map-legend').children].map(node=>node.cloneNode(true)));
  bar.append(el('strong',lots+(lots===1?' lot · ':' lots · ')+maps.length+(maps.length===1?' wafer':' wafers')),legend);
  bar.append(mapZoom(grid,view.resetId));
  heading(bar,reset,...imageButtons('Save every map on screen',format=>exportPageImage(grid,'Similar Vmin Wafer Maps',bitsOf(maps[0])+' bit Vmin (V)'+typesText(maps[0].only)+' · '+legendNote(),scope,format)),exportButton('Export all Excel','Save every map on screen as Excel tables',
    ()=>saveTables([...mapSheets(shown(),map=>cards.get(map)),...view.sheets()],scope)));
  const box=el('div',null,'vm-view');
  box.append(bar,grid);
  view.put(box);
}
// Show the wafers of the clicked map's Flow version and stage on this page, with the chip opened.
async function openSimilar(maps,focus,cell){
  hideTip();
  const target=maps.find(map=>map.source===focus.source),same=maps.filter(map=>map.row.scope===target.row.scope);
  await navigate('vmin',{own:true});
  part('scope').value=target.row.scope;
  state.lots=new Set(same.map(map=>lotName(map.row)));
  state.wafers=new Set(same.map(map=>map.source));
  state.monitors=new Set([target.monitor]);
  bitInput.value=target.bits;
  state.types=new Set(target.only?.types);
  await update();
  const map=state.maps.find(map=>map.source===focus.source&&map.monitor===focus.monitor);
  if(!map||s.page!=='vmin')return;
  await selectChip(focus,cardOf(map).querySelector('[data-die="'+focus.x+','+focus.y+'"]'),cell);
}
// One chip of another page, with its wafer alone. The other pages keep their choice.
async function openFail({row,monitor,x,y}){
  hideTip();
  await navigate('vmin',{own:true});
  part('scope').value=row.scope;
  state.lots=new Set([row.lot]);
  state.wafers=new Set([row.id]);
  state.monitors=new Set([monitor]);
  state.types=new Set();
  await update();
  linkedChoice.keep('vmin');
  const map=state.maps.find(map=>map.source===row.id&&map.monitor===monitor);
  if(map&&s.page==='vmin')await selectChip({source:row.id,monitor,x,y},cardOf(map).querySelector('[data-die="'+x+','+y+'"]'));
}
function renameLots(before,after){
  if(!before.some(name=>state.lots.has(name)))return;
  for(const name of before)state.lots.delete(name);
  for(const name of after)state.lots.add(name);
}
return Object.assign(refresh,{renameLots,openFail,
  chosen:()=>({lots:state.lots,rows:selectedRows(),scope:scope()}),
  choose:({lots,rows,scope:wanted})=>{
    const field=part('scope');
    if([...field.options].some(option=>option.value===wanted))field.value=wanted;
    state.lots=new Set(lots);
    state.wafers=new Set(rows.map(row=>row.id));
    for(const name of state.monitors)if(!availableMonitors().includes(name))state.monitors.delete(name);
    return update();
  },
  paintZones,paintZoneLines,drawSimilar,shortMonitor,bits:()=>Number(bitInput.value),only:onlyTypes,typesText,typed:()=>state.types.size>0,lots:()=>[...new Set(state.maps.map(lotKey))],
  tiles:()=>shownMaps().flatMap(map=>{
    const card=cardOf(map);
    return card?.querySelector('.vm-plane')?[[mapKeyOf(map),waferLabel(sourceOf(map.source))+' · '+shortMonitor(map.monitor),card]]:[];
  })});
})();
