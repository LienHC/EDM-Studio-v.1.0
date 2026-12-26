// FBM info.: address failure types of every chip, for every voltage of a Monitor or for one other test with FCNTD.
const refreshFbm=(()=>{
'use strict';
const part=id=>document.getElementById('fbm-'+id);
const state={ratio:false,catalog:null,lots:new Set(),wafers:new Set(),step:null,bits:false,only:'',report:null,known:new Map(),order:[],pins:[],
  focus:null,chip:null,look:'',blk:'',picked:0,marked:new Set(),rows:0,zoom:null,revision:0,chipRevision:0};
const looks=failureTypes.map(type=>type.slice(1));
// A choice is '' for all types, one type number, or BL or WL for all parts of that line.
const kindsOf=only=>only===''?looks.map((_,kind)=>kind):failureLines[only]??[only];
const choiceName=only=>failureLines[only]?only:failureTypes[only][0];
const typeChoices=()=>Object.fromEntries(failureOrder.flatMap(kind=>[...Object.entries(failureLines).filter(([,kinds])=>kinds[0]===kind).map(([line])=>[line,line+' (all)']),['t'+kind,failureTypes[kind][0]]]));
const choiceOf=value=>value.startsWith('t')?Number(value.slice(1)):value;
const sumOf=(found,kinds)=>kinds.reduce((sum,kind)=>[sum[0]+(found[kind]?.[0]??0),sum[1]+(found[kind]?.[1]??0)],[0,0]);
const noFail='#cceeff',noData='#d9e1e7';
const scope=()=>part('scope').value,monitor=()=>part('monitor').value;
const shortMonitor=name=>name.replace(/\s+Monitor\s*$/i,'');
const scopedSources=()=>(state.catalog?.sources??[]).filter(row=>row.scope===scope()).sort(waferRunOrder);
const selectedRows=()=>scopedSources().filter(row=>state.lots.has(row.lot)&&state.wafers.has(row.id));
const sourceOf=id=>state.catalog.sources.find(row=>row.id===id);
const waferLabel=row=>row.lot+' '+lotWafer(row.wafer);
const volts=value=>value.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:12,useGrouping:false});
// A test outside the Monitors can have no voltage in the Test Flow. It is shown by its number then.
const stepVolts=number=>{const [,value,tnos]=state.report.steps[number];return value==null?'TNO '+tnos[0]:volts(value)+' V';};
const stepFile=()=>stepVolts(state.step).replace(/ V$/,'V');
// The Monitor, or a single test with its name from the Test Flow.
const itemText=()=>{
  const test=(state.catalog?.tests[scope()]??[]).find(([tno])=>'TNO '+tno===monitor());
  return shortMonitor(monitor())+(test?.[2]?' '+test[2]:'');
};
const amount=pair=>pair?pair[state.bits?1:0]:0;
const unit=()=>state.bits?'fail bits':'failures';
const maps=()=>arrangeMaps(state.report.maps,state,map=>map.source);
function status(text,error=false){
  const node=part('status');
  node.textContent=text;
  node.classList.toggle('vm-error',error);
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
  paintRunPicker('fbm',lots.map((lot,i)=>({...cards.get(lot),tone:lotTone(i)})),lot=>rows.filter(row=>row.lot===lot),state,update);
}

// One picture per type. BL, WL and Huge-Bits are drawn with the limits of Setting.
const gridSize=12;
function typePicture(kind){
  const {wl,bl,huge}=failureRules(),middle=5,cells=[];
  if(kind===0){
    // The nearest cells of a slightly uneven area.
    const all=[];
    for(let r=0;r<gridSize;r++)for(let c=0;c<gridSize;c++)all.push([r,c,Math.hypot(r-5.3,(c-5.6)*1.15)+(r*7+c*5)%4*.22]);
    cells.push(...all.sort((a,b)=>a[2]-b[2]).slice(0,huge));
  }else if(kind<7){
    const part=(kind-1)%3,limit=kind<4?bl:wl,all=Array.from({length:gridSize},(_,i)=>i);
    // Whole, the second half, or the limit with gaps as far as the picture has room for them.
    const count=Math.min(limit,gridSize-3),places=part===0?all:part===1?all.slice(gridSize/2):Array.from({length:count},(_,i)=>i+Math.floor(i*(gridSize-count+1)/count));
    for(const at of places)cells.push(kind<4?[at,middle]:[middle,at]);
  }else cells.push(...[[5,5],...[[[5,6],[6,5],[6,6]],[[6,5]],[[5,6]],[[6,5],[6,6]],[]][kind-7]]);
  return gridPicture(cells,looks[kind][1]);
}
function gridPicture(cells,fill){
  const size=8,edge=gridSize*size,svg=exportSvgNode('svg',{viewBox:'0 0 '+(edge+1)+' '+(edge+1),'aria-hidden':'true'});
  svg.append(exportSvgNode('rect',{x:.5,y:.5,width:edge,height:edge,fill:'#f4f8fb',stroke:'#b9c9d5'}));
  for(let i=1;i<gridSize;i++)svg.append(exportSvgNode('path',{d:'M'+(i*size+.5)+' 0V'+edge+'M0 '+(i*size+.5)+'H'+edge,stroke:'#dce6ed'}));
  for(const [r,c] of cells)svg.append(exportSvgNode('rect',{x:c*size+1,y:r*size+1,width:size-1,height:size-1,fill}));
  return svg;
}
function paintTypes(){
  const {wl,bl,huge,whole,across}=failureRules(),folded=pageStore.get('studio.fbmFold')==='true';
  // The Guide speaks two languages, the FBM page only English.
  const rulesIn=say=>{
    const lineRules=(name,limit)=>[say('≥ {0} % of all bits of one {1}',whole,name),say('≥ {0} bits, most in one filled section',nfmt.format(limit)),say('≥ {0} bits spread over the {1}',nfmt.format(limit),name)];
    return [say('≥ {0} connected bits in one compact area',nfmt.format(huge)),...lineRules('BL',bl),...lineRules('WL',wl),
      say('2 × 2 bits'),say('2 neighbouring bits on one BL'),say('2 neighbouring bits on one WL'),say('Any other connected shape'),say('1 bit alone')];
  };
  const rules=rulesIn(guideFill),guideRules=rulesIn(guideSay);
  part('limits').textContent='WL ≥ '+nfmt.format(wl)+' bits · BL ≥ '+nfmt.format(bl)+' bits · Whole line ≥ '+whole+' % · Huge-Bits ≥ '+nfmt.format(huge)+' connected bits · '+(across?'Across neighbouring IOs':'Same IO only');
  part('fold').textContent=folded?'▾ Show':'▴ Hide';
  part('fold').setAttribute('aria-expanded',String(!folded));
  part('explain').hidden=folded;
  part('rules').replaceChildren(...failureOrder.map(kind=>{
    const row=el('li');
    row.append(typePicture(kind),el('b',failureTypes[kind][0]),el('span',guideRules[kind]));
    return row;
  }));
  paintFlow();
  const shapes=el('div');
  shapes.append(shapeRange('Huge-Bits'),shapeRange('Others'));
  part('range').replaceChildren(rangePicture('BL'),rangePicture('WL'),shapes);
  const sum=state.report&&!part('result').hidden?totals(state.report.maps.flatMap(map=>map.cells))[state.step]:null;
  part('types').replaceChildren(...failureOrder.map(kind=>{
    const card=button('',()=>{state.only=state.only===kind?'':kind;repaint();},state.only===kind);
    card.disabled=!sum;
    card.append(typePicture(kind),el('b',failureTypes[kind][0]));
    card.title=rules[kind];
    if(sum){
      card.title+='. Click to show only this type on the wafer maps.';
      const count=amount(sum.types[kind]);
      card.append(el('em',nfmt.format(count)+' '+(count===1?unit().slice(0,-1):unit())+' · '+stepVolts(state.step)));
    }
    return card;
  }));
}
// The order of the calculation. What one step takes is not looked at again.
function paintFlow(){
  const {wl,bl,huge}=failureRules(),many=nfmt.format(huge),say=guideSay;
  const steps=[[[],say('Fail bits'),say('All fails down to this voltage, BLK by BLK')],
    [[0],'',say('≥ {0} connected bits, compact',many)],
    [['BL','WL'],'',say('BL ≥ {0} or WL ≥ {1} bits. Longest line first. ≥ 2 lines side by side: each counts as 1. Then whole, partial or scattered',nfmt.format(bl),nfmt.format(wl))],
    [[7],'',say('2 × 2 of the bits left')],[[8,9],'',say('2 neighbours left')],[[11],'',say('1 bit left alone')],
    [[10],'',say('Any other shape left. From {0} bits over several lines: Huge-Bits',many)]];
  part('flow').replaceChildren(...steps.map(([kinds,name,text],number)=>{
    const item=el('li'),head=el('b',number?number+'. '+name:name);
    kinds.forEach((kind,i)=>head.append(i?' / ':'',failureKey(failureLines[kind]?.[0]??kind),kind===9?'(H)':choiceName(kind)));
    item.append(head,el('span',text));
    return item;
  }));
}
// A BLK to scale with an example of every part: BLs from top to bottom, WLs from left to right.
function rangePicture(name){
  const {whole,[name.toLowerCase()]:limit}=failureRules(),bl=name==='BL',length=bl?1024:256,left=54,top=46,wide=300,high=256,share=whole/100;
  const width=left+wide+(bl?34:150),height=top+high+(bl?92:34),svg=exportSvgNode('svg',{viewBox:'0 0 '+width+' '+height,width,height,'font-family':'Segoe UI, sans-serif','font-size':12});
  const add=(tag,values,text)=>{const node=exportSvgNode(tag,values);if(text!=null)node.textContent=text;svg.append(node);return node;};
  svg.setAttribute('role','img');
  svg.setAttribute('aria-label',guideSay('One BLK with a whole, a partial and a scattered {0}',name));
  add('rect',{x:left,y:top,width:wide,height:high,fill:'#f4f8fb',stroke:'#90a7bb'});
  for(let io=1;io<16;io++)add('line',{x1:left+io*wide/16,x2:left+io*wide/16,y1:top,y2:top+high,stroke:io%4?'#e3ebf1':'#c3d1dc'});
  for(let io=0;io<16;io+=4)add('text',{x:left+(io+.5)*wide/16,y:top-6,fill:'#48657b','text-anchor':'middle'},'IO '+io);
  for(const wl of [0,512,1023])add('text',{x:left-6,y:top+wl/1023*high+4,fill:'#48657b','text-anchor':'end'},(wl?'':'WL ')+wl);
  const edge=share*(bl?high:wide),dash={stroke:'#b3261e','stroke-width':1.5,'stroke-dasharray':'5 4'};
  if(bl){
    add('line',{x1:left,x2:left+wide,y1:top+edge,y2:top+edge,...dash});
    add('text',{x:left+wide+4,y:top+edge+4,fill:'#b3261e','font-weight':700},whole+' %');
  }else{
    add('line',{x1:left+edge,x2:left+edge,y1:top,y2:top+high,...dash});
    add('text',{x:left+edge,y:top+high+16,fill:'#b3261e','font-weight':700,'text-anchor':'middle'},whole+' %');
  }
  // Examples: every bit, all bits up to an open, and bits here and there.
  const spots=Array.from({length:Math.min(limit,24)},(_,i,n=Math.min(limit,24))=>Math.round((i+.25+.5*((i*7)%5)/5)*length/n));
  [[[0,length]],[[0,length*.45]],spots.map(at=>[at,at])].forEach((ranges,number)=>{
    const kind=failureLines[name][number],at=(number+.5)/3,label=['Whole','Partial','Scattered'][number];
    const about=[guideSay('≥ {0} of {1}',nfmt.format(Math.ceil(share*length)),nfmt.format(length)),guideSay('> half in a section'),guideSay('≥ {0}, no such section',nfmt.format(limit))][number];
    const across=bl?left+at*wide:top+at*high,size=bl?high:wide;
    for(const [from,to] of ranges){
      const start=from/length*size,long=Math.max(3,(to-from)/length*size);
      add('rect',bl?{x:across-4,y:top+Math.min(start,size-long),width:8,height:long,fill:looks[kind][1]}:{x:left+Math.min(start,size-long),y:across-4,width:long,height:8,fill:looks[kind][1]});
    }
    const text=(dy,values,words)=>add('text',bl?{x:across,y:top+high+20+dy,'text-anchor':'middle',...values}:{x:left+wide+10,y:across-2+dy,...values},words);
    text(0,{fill:'#17334b','font-weight':700},label);
    text(16,{fill:'#48657b','font-size':11},about);
  });
  add('text',{x:2,y:16,fill:'#17334b','font-size':14,'font-weight':700},guideSay('{0} in one BLK',name));
  add('text',{x:135,y:16,fill:'#48657b'},bl?guideSay('One IO, WL 0 to 1023: 1,024 bits'):guideSay('16 IO × 16 BL: 256 bits'));
  return svg;
}
// Shapes that belong to a type, and similar ones that do not.
function shapeRange(name){
  const {bl,huge}=failureRules(),say=guideSay,box=(rows,columns,r=0,c=0)=>Array.from({length:rows*columns},(_,i)=>[r+Math.floor(i/columns),c+i%columns]);
  const cross=[...box(11,1,0,5),...box(1,11,5,0).filter(([,c])=>c!==5)];
  const shapes=name==='Huge-Bits'?[
    [typePicture(0),'Huge-Bits',say('≥ {0} connected bits, length < 2 × width, ≥ 40 % of the frame filled',nfmt.format(huge))],
    [gridPicture(box(12,3,0,4),looks[2][1]),say('Not: 3 lines'),say('Too long and narrow. Each line at its limit counts as 1'),true],
    [gridPicture(cross,looks[1][1]),say('Not: BL + WL'),say('Less than 40 % of the frame filled'),true],
  ]:[
    [gridPicture(box(3,1,4,5),looks[10][1]),'Others',say('3 or more in a row, below the BL limit of {0}',nfmt.format(bl))],
    [gridPicture([[4,5],[5,5],[5,6]],looks[10][1]),'Others',say('Corners and steps')],
    [gridPicture(box(3,2,4,5),looks[10][1]),'Others',say('Blocks other than 2 × 2, below {0} bits',nfmt.format(huge))],
    [gridPicture([[5,5],[6,6]],looks[11][1]),say('Not: 2 × 1-Bit'),say('Touching at a corner is not connected'),true],
  ];
  const panel=el('div',null,'fbm-shapes'),row=el('div');
  row.append(...shapes.map(([picture,title,text,not])=>{
    const item=el('div');
    item.append(picture,el('b',title),el('span',text));
    if(not)item.className='fbm-not';
    return item;
  }));
  panel.append(el('h4',name),row);
  return panel;
}
part('fold').onclick=()=>{pageStore.set('studio.fbmFold',String(pageStore.get('studio.fbmFold')!=='true'));paintTypes();};

// The failures of the selected chips per voltage: {types:[[failures, bits]…], having, chips, tested, hidden, missing}.
// having counts the chips with a type, or with any part of a BL or WL.
function totals(cells){
  return state.report.steps.map((_,number)=>{
    const sum={types:looks.map(()=>[0,0]),having:Object.fromEntries([...looks.keys(),...Object.keys(failureLines)].map(key=>[key,0])),chips:0,tested:0,hidden:0,missing:0,byHand:0};
    for(const [,,steps] of cells){
      const step=steps[number];
      if(!step){sum.missing++;continue;}
      const kinds=Object.entries(step[1]);
      sum.tested++;
      for(const [line,parts] of Object.entries(failureLines))if(parts.some(kind=>step[1][kind]))sum.having[line]++;
      if(step[0])sum.hidden++;
      if(step[2])sum.byHand++;
      if(kinds.length||step[0])sum.chips++;
      for(const [kind,[count,bits]] of kinds){sum.types[kind][0]+=count;sum.types[kind][1]+=bits;sum.having[kind]++;}
    }
    return sum;
  });
}
// The share of chips. A share that is not quite 0 or 100 % is not rounded to it.
const chipShare=(chips,sum)=>({share:sum.tested?chips/sum.tested:null});
const shareText=share=>share==null?'—':(share<1?Math.min(share*100,99.9):100).toFixed(share>0&&share<.001?2:1)+'%';
function typeTable(sums,extra,ratio=false){
  const table=el('table',null,'fbm-table'),head=table.createTHead().insertRow(),body=table.createTBody();
  head.append(el('th',ratio?'Type · % of chips':'Type'));
  sums.forEach((_,number)=>{
    const cell=el('th'),pick=button(stepVolts(number),()=>setStep(number));
    pick.title='Show the wafer maps at '+stepVolts(number)+' · TNO '+state.report.steps[number][2].join(', ');
    pick.setAttribute('aria-pressed',String(number===state.step));
    cell.className=number===state.step?'fbm-now':'';
    cell.append(pick);
    head.append(cell);
  });
  const line=(name,values,className)=>{
    const row=body.insertRow();
    row.className=className??'';
    row.append(typeof name==='string'?el('th',name):name);
    values.forEach((value,number)=>{
      const cell=row.insertCell();
      if(value.share!==undefined){cell.textContent=shareText(value.share);if(value.share!=null)cell.dataset.value=value.share;}
      else cell.textContent=typeof value==='number'?nfmt.format(value):value;
      cell.className=number===state.step?'fbm-now':'';
    });
  };
  state.report.types.forEach((name,kind)=>{
    const label=el('th'),[group]=Object.entries(failureLines).find(([,kinds])=>kinds.includes(kind))??[];
    if(group&&failureLines[group][0]===kind)line(group,sums.map(sum=>sum.empty?'—':ratio?chipShare(sum.having[group],sum):amount(sumOf(sum.types,failureLines[group]))),'fbm-group');
    if(group)label.className='fbm-part';
    label.append(failureKey(kind),name);
    line(label,sums.map(sum=>sum.empty?'—':ratio?chipShare(sum.having[kind],sum):amount(sum.types[kind])));
  });
  if(!ratio)line('Total '+unit(),sums.map(sum=>sum.empty?'—':sum.types.reduce((total,pair)=>total+amount(pair),0)),'fbm-sum');
  extra?.(line);
  return table;
}
function paintTable(){
  const sums=totals(state.report.maps.flatMap(map=>map.cells)),[hidden,missing,byHand]=['hidden','missing','byHand'].map(key=>sums.some(sum=>sum[key]));
  part('table').replaceChildren(typeTable(sums,line=>{
    const chips=(name,key,className)=>line(name,sums.map(sum=>state.ratio?chipShare(sum[key],sum):sum[key]),className);
    chips('Chips with fails','chips',state.ratio?'fbm-sum':'');
    if(hidden)chips('Chips ＊','hidden');
    if(byHand)chips('Chips with a type changed by hand','byHand');
    line('Chip count',sums.map(sum=>sum.tested));
    if(missing)line('Chips without data',sums.map(sum=>sum.missing));
  },state.ratio));
  part('note').textContent=hidden?hiddenNote:'';
}
const hiddenNote='＊ Fail Bit > Recorded: the address output limit was reached, so only the recorded addresses are sorted.';

function cellLook(step){
  if(!step)return {text:'—',fill:noData,ink:'#17334b'};
  const [hidden,found]=step,star=hidden?'＊':'',kinds=kindsOf(state.only),kind=kinds.find(own=>found[own]),pair=sumOf(found,kinds);
  if(kind===undefined)return {text:star,fill:hidden?noData:!Object.keys(found).length?noFail:'#fff',ink:'#17334b'};
  const {parts,more}=typeParts(state.only===''?Object.keys(found).map(Number):[]);
  if(parts.length>1)return {parts,more,star,fill:looks[kind][1],ink:looks[kind][2]};
  return {text:(state.only===''?looks[kind][0]:nfmt.format(amount(pair)))+star,fill:looks[kind][1],ink:looks[kind][2]};
}
function cellTip(x,y,step){
  const lines=['X '+x+' · Y '+y+' · '+stepVolts(state.step)];
  if(!step)lines.push('Missing sweep data');
  else{
    for(const [kind,[count,bits]] of Object.entries(step[1]))lines.push(state.report.types[kind]+': '+nfmt.format(count)+' · '+nfmt.format(bits)+(bits===1?' bit':' bits'));
    if(step[2])lines.push(plural(step[2],'failure')+' changed by hand');
    if(step[0])lines.push('＊ Fail Bit > Recorded, some fail bits have no address');
    else if(lines.length===1)lines.push('No fail bits');
  }
  return lines.join('\n');
}
const tip=document.getElementById('vm-tip');
function showTip(text,x,y){
  tip.textContent=text;
  tip.hidden=false;
  tip.style.left=Math.max(4,Math.min(x+12,innerWidth-tip.offsetWidth-8))+'px';
  tip.style.top=Math.max(4,y+14+tip.offsetHeight<innerHeight?y+14:y-tip.offsetHeight-9)+'px';
}
const hideTip=()=>{tip.hidden=true;};
const own={state,keys:()=>state.report.maps.map(map=>map.source),changed(){resetOrder.hidden=!mapsMoved(state);}};
function paintMap(map){
  const row=sourceOf(map.source),card=el('article',null,'card vm-map-card'),header=el('div',null,'vm-map-heading'),title=el('div');
  title.append(el('h3',waferLabel(row)+' · '+shortMonitor(monitor())),el('p','','fbm-about'));
  title.firstChild.append(el('span',stageText(lotStageLabel(row)),'vm-map-stage'));
  const grip=mapGrip(waferLabel(row),state.report.maps.length);
  header.append(title,grip);
  card.append(header);
  makePinnable(part('maps'),card,grip,own,map.source);
  if(!map.cells.length){card.append(el('p','No TNO=0 coordinates.'));return card;}
  const xs=map.cells.map(cell=>cell[0]),ys=map.cells.map(cell=>cell[1]);
  const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
  if(x1-x0>99||y1-y0>99){card.append(el('p','Coordinate range exceeds the map display limit.'));return card;}
  const frame=el('div',null,'vm-plane-scroll'),grid=el('div',null,'vm-plane'),columns=x1-x0+2;
  grid.dataset.columns=columns;
  grid.style.setProperty('--vm-die-size','clamp(12px, calc((100cqw - '+(columns-1)*2+'px) / '+columns+'), var(--map-cell-limit,'+(columns<15?54:columns<22?44:36)+'px))');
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
      cell.className='vm-cell';
      cell.dataset.die=x+','+y;
      cell.steps=found[2];
      cell.onpointermove=event=>showTip(cellTip(x,y,cell.steps[state.step]),event.clientX,event.clientY);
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
// Another voltage or type only changes the cells, so the cards stay where they are.
function paintCells(){
  for(const card of part('maps').children){
    const about=card.querySelector('.fbm-about');
    if(about)about.textContent=stepVolts(state.step)+' · '+(state.only===''?'All types':choiceName(state.only)+' '+unit());
    for(const cell of card.querySelectorAll('.vm-cell')){
      const step=cell.steps[state.step],{text,parts,more,star,fill,ink}=cellLook(step),[x,y]=cell.dataset.die.split(',');
      // Several types share the cell, each letter on the color of its type.
      cell.replaceChildren(...parts?[...parts.map(([letter,own])=>{
        const part=el('span',letter);
        part.style.background=looks[own][1];
        part.style.color=looks[own][2];
        return part;
      }),...star?[el('sub',star)]:[]]:[text]);
      if(parts&&star)cell.lastChild.style.color=looks[parts.at(-1)[1]][2];
      cell.classList.toggle('fbm-several',Boolean(parts));
      cell.classList.toggle('fbm-more',Boolean(more));
      cell.style.background=fill;
      cell.style.color=ink;
      cell.classList.toggle('fbm-by-hand',Boolean(step?.[2]));
      cell.setAttribute('aria-label',cellTip(x,y,step).replaceAll('\n',', '));
      cell.setAttribute('aria-pressed',String(state.focus?.source===card.mapKey&&state.focus.x===Number(x)&&state.focus.y===Number(y)));
    }
  }
}
const severalText='Several types: 1 V H 4 as above, G = Huge-Bits, B = BL, W = WL, X = Others, such as 1BW';
function paintLegend(){
  const key=(color,text)=>{const item=el('span'),mark=el('i',null,'fbm-key');mark.style.background=color;item.append(mark,text);return item;};
  part('legend').replaceChildren(...state.report.types.map((name,kind)=>key(looks[kind][1],(looks[kind][0]===name?'':looks[kind][0]+' = ')+name)),
    ...state.only===''?[el('span',severalText+'. Underlined = more than 3')]:[],
    key(noFail,'No fail bits'),key(noData,'— Missing data'),el('span','＊ Fail Bit > Recorded'),el('span','◥ Type changed by hand'));
}
function paintOptions(){
  const choose=(text,on,run)=>button(text,run,on);
  part('count').replaceChildren(el('b','Count'),choose('Failures',!state.bits,()=>setBits(false)),choose('Fail bits',state.bits,()=>setBits(true)),
    el('b','Table'),choose('Count',!state.ratio,()=>setRatio(false)),choose('Ratio',state.ratio,()=>setRatio(true)));
  part('count').lastChild.title='Chips with the type ÷ Chip count. A chip with several types counts in each.';
  options(voltSelect,Object.fromEntries(state.report.steps.map((step,number)=>[number,stepVolts(number)])),state.step);
  options(typeSelect,{'':'All types',...typeChoices()},typeof state.only==='number'?'t'+state.only:state.only);
}
const repaint=()=>{paintTypes();paintLegend();paintOptions();paintTable();paintCells();if(state.chip)paintChip();};
function setBits(bits){state.bits=bits;repaint();}
function setRatio(ratio){state.ratio=ratio;paintOptions();paintTable();}
const tableUnit=()=>state.ratio?'% of chips':unit();
function setStep(number){
  state.step=number;
  repaint();
  if(state.focus)void loadChip();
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
  part('chip').hidden=false;
  const chip=await api('fbm-chip',{ids:[source],monitor:monitor(),x,y,step:state.step,limits:failureRules()});
  if(token!==state.chipRevision)return;
  state.chip=chip;
  state.look=kindsOf(state.only).some(kind=>chip.failures.some(row=>row[0]===kind))?state.only:'';
  state.blk='';
  state.picked=0;
  paintChip();
});
const span=values=>{const low=Math.min(...values),high=Math.max(...values);return low===high?String(low):low+'–'+high;};
function place(bits){
  return {blk:bits[0][0],wl:span(bits.map(bit=>bit[1])),io:span(bits.map(bit=>bit[3])),bl:span(bits.map(bit=>bit[2]))};
}
function paintChip(){
  const {summary,failures,total,incomplete}=state.chip,row=sourceOf(state.focus.source);
  part('chip-label').textContent=waferLabel(row)+' · '+shortMonitor(monitor())+' · X'+state.focus.x+' Y'+state.focus.y;
  const sums=summary.map(step=>{
    const sum={types:looks.map(()=>[0,0]),empty:!step};
    for(const [kind,pair] of Object.entries(step?.[1]??{}))sum.types[kind]=pair;
    return sum;
  });
  part('chip-table').replaceChildren(typeTable(sums));
  part('chip-note').textContent=incomplete.length?hiddenNote+' '+incomplete.map(([tno,listed,count])=>'TNO '+tno+': '+nfmt.format(listed)+' of '+nfmt.format(count)).join(' · '):'';
  // Choose from the types this chip has at this voltage.
  const has=new Set(failures.map(([kind])=>kind)),choices=Object.entries(typeChoices()).filter(([value])=>kindsOf(choiceOf(value)).some(kind=>has.has(kind)));
  part('look').replaceChildren(el('b','Show'),...[['','All types'],...choices].map(([value,name])=>{
    const choice=choiceOf(value),item=button(name,()=>{state.look=choice;state.picked=0;paintFailures();},state.look===choice);
    if(value)item.prepend(failureKey(kindsOf(choice)[0]));
    item.value=value;
    return item;
  }));
  paintFailures();
}
// The list starts with 100 failures. Every failure of the chosen types and BLK is in the pictures.
const firstRows=100,mostRows=1000;
const typedFailures=()=>state.chip.failures.filter(([kind])=>kindsOf(state.look).includes(kind));
const shownFailures=()=>typedFailures().filter(([,bits])=>state.blk===''||bits[0][0]===state.blk);
const plural=(count,word)=>nfmt.format(count)+' '+word+(count===1?'':'s');
// The BLKs with failures, most fail bits first.
function worstBlocks(failures){
  const blocks=new Map();
  for(const failure of failures){
    const [,bits]=failure,blk=bits[0][0];
    if(!blocks.has(blk))blocks.set(blk,{blk,failures:[],bits:0});
    blocks.get(blk).failures.push(failure);
    blocks.get(blk).bits+=bits.length;
  }
  return [...blocks.values()].sort((a,b)=>b.bits-a.bits||b.failures.length-a.failures.length||a.blk-b.blk);
}
function paintFailures(){
  for(const item of part('look').querySelectorAll('button'))item.setAttribute('aria-pressed',String(choiceOf(item.value)===state.look));
  const typed=typedFailures(),blocks=worstBlocks(typed);
  if(!blocks.some(({blk})=>blk===state.blk))state.blk='';
  part('worst').replaceChildren(new Option('All BLKs · '+nfmt.format(blocks.length)+' with fails',''),
    ...blocks.map(({blk,failures,bits},rank)=>new Option((rank+1)+'. BLK '+blk+' · '+plural(bits,'fail bit')+' · '+plural(failures.length,'failure'),blk)));
  part('worst').value=state.blk;
  part('spread-label').textContent=(state.look===''?'All types':choiceName(state.look))+' · '+stepVolts(state.step)+' · '+plural(typed.reduce((sum,row)=>sum+row[1].length,0),'fail bit')+
    '. A larger circle has more failures, a bar is a BL or WL. Click a BLK to see only its failures.';
  part('spread').replaceChildren(drawChip(blocks));
  showBlock(state.blk);
}
// One BLK, or all of them, in the list and the pictures. The Chip Map itself stays.
function showBlock(blk){
  state.blk=blk;
  state.picked=0;
  state.rows=firstRows;
  state.shownBlk=null;
  part('worst').value=blk;
  paintList();
}
part('worst').onchange=()=>showBlock(part('worst').value===''?'':Number(part('worst').value));
part('more').onclick=()=>{state.rows=mostRows;paintList();};
function paintList(){
  const shown=shownFailures(),rows=shown.slice(0,state.rows);
  part('list-title').textContent='Failures at '+stepVolts(state.step)+(state.blk===''?'':' · BLK '+state.blk)+(shown.length>rows.length?' · first '+nfmt.format(rows.length)+' of ':' · ')+nfmt.format(shown.length);
  const table=el('table',null,'fbm-table'),head=table.createTHead().insertRow(),body=table.createTBody();
  for(const name of ['No.','Type','BLK','WL','IO','BL','Fail bits','Of line'])head.append(el('th',name));
  rows.forEach((failure,number)=>{
    const [kind,bits,was]=failure,line=body.insertRow(),at=place(bits),type=el('td'),pick=event=>pickRow(number,event);
    type.append(failureKey(kind),state.report.types[kind]);
    if(was)type.append(el('small','was '+wasText(was)));
    line.append(el('td',number+1),type,...[at.blk,at.wl,at.io,at.bl,nfmt.format(bits.length),ofLine(failure)].map(value=>el('td',value)));
    line.tabIndex=0;
    line.onclick=pick;
    line.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();pick(event);}};
  });
  part('list').replaceChildren(rows.length?table:el('p',state.chip.summary[state.step]?'No recorded fail bits at this voltage.':'Missing sweep data.','fbm-empty'));
  part('more').hidden=state.rows>=mostRows||shown.length<=rows.length;
  part('more').textContent=shown.length>mostRows?'Show first '+nfmt.format(mostRows):'Show all '+nfmt.format(shown.length);
  markPicked();
}
const lineOf=kind=>Object.keys(failureLines).find(name=>failureLines[name].includes(kind));
// The BL or WL a failure is drawn as. One changed by hand can have bits beside the line, and is drawn as an area then.
function lineIn([kind,bits,was]){
  const name=lineOf(kind),[first]=bits;
  return name&&(!was||bits.every(bit=>name==='BL'?bit[2]===first[2]&&bit[3]===first[3]:bit[1]===first[1]))?name:undefined;
}
const lineLength=name=>name==='BL'?1024:256;
const ofLine=failure=>lineIn(failure)?(failure[1].length/lineLength(lineIn(failure))*100).toFixed(1)+' %':'—';
// The automatic types of a failure changed by hand, such as 7 × 1-Bit.
const wasText=was=>was.map(([kind,count])=>(count>1?nfmt.format(count)+' × ':'')+state.report.types[kind]).join(', ');
function markPicked(){
  const shown=shownFailures(),failure=shown[state.picked],name=failure&&lineIn(failure);
  // The selected failure is always one of the marked ones. Another one alone starts a new choice.
  state.marked=new Set(shown.filter(own=>state.marked.has(own)));
  if(!state.marked.has(failure))state.marked=new Set(failure?[failure]:[]);
  part('list').querySelectorAll('tbody tr').forEach((line,number)=>{
    line.setAttribute('aria-selected',String(state.marked.has(shown[number])));
    line.classList.toggle('fbm-shown',number===state.picked&&state.marked.size>1);
  });
  paintChange();
  const blk=failure?.[1][0][0];
  part('view-title').textContent=failure?'Bit map · '+state.report.types[failure[0]]:'Bit map';
  part('view').replaceChildren(...(failure?drawBits(failure):[]));
  // Room for the whole line below the Bit map as soon as the list has one, so the Chip Map stays in its place.
  paintZoom();
  part('zoom').classList.toggle('fbm-no-line',!name);
  part('view').classList.toggle('fbm-has-line',shown.some(lineIn));
  if(!failure){part('block-title').textContent='BLK Map';part('block').replaceChildren();}
  else if(state.shownBlk!==blk){
    const own=typedFailures().filter(([,bits])=>bits[0][0]===blk),counts=new Map();
    for(const [kind] of own)counts.set(kind,(counts.get(kind)??0)+1);
    part('block-title').textContent='BLK Map · BLK '+blk;
    part('block').replaceChildren(drawBlock(own),el('p',[...counts].map(([kind,count])=>state.report.types[kind]+' '+nfmt.format(count)).join(' · ')+' · '+plural(own.reduce((sum,row)=>sum+row[1].length,0),'fail bit')));
  }
  state.shownBlk=failure?blk:null;
  if(failure)ring(part('block').querySelector('.fbm-ring'),failure);
  const band=part('spread').querySelector('.fbm-band');
  band.setAttribute('visibility',failure?'visible':'hidden');
  if(failure){band.setAttribute('x',chipLeft+blkColumn(blk)*cellWide);band.setAttribute('y',chipTop+blkRow(blk)*cellHigh);}
}
// Zooming keeps the selected failure in the middle and the size of the picture. It stays from one failure to the next until Fit.
function paintZoom(){
  part('zoom').hidden=!shownFailures().length;
  part('zoom-text').textContent=state.cells+' × '+state.cells+' bits';
  part('zoom-in').disabled=state.cells<=zoomSteps[0];
  part('zoom-out').disabled=state.cells>=zoomSteps.at(-1);
  part('zoom-fit').disabled=state.zoom===null;
}
function zoomBits(out){
  const next=out===null?null:out?zoomSteps.find(step=>step>state.cells):zoomSteps.findLast(step=>step<state.cells);
  if(next===undefined||!shownFailures().length)return;
  state.zoom=next;
  markPicked();
}
part('zoom-in').onclick=()=>zoomBits(false);
part('zoom-out').onclick=()=>zoomBits(true);
part('zoom-fit').onclick=()=>zoomBits(null);
part('view').ondblclick=()=>zoomBits(null);
part('view').addEventListener('wheel',event=>{
  if(!event.ctrlKey&&!event.metaKey)return;  // The wheel alone scrolls the page.
  event.preventDefault();
  zoomBits(event.deltaY>0);
},{passive:false});
// Ctrl adds or takes away one failure, Shift takes all up to this one.
function pickRow(number,{ctrlKey,metaKey,shiftKey}={}){
  const shown=shownFailures(),failure=shown[number];
  if(shiftKey){
    for(const own of shown.slice(Math.min(number,state.picked),Math.max(number,state.picked)+1))state.marked.add(own);
    getSelection()?.removeAllRanges();
  }else if(ctrlKey||metaKey){
    if(!state.marked.delete(failure))state.marked.add(failure);
    else{
      if(!state.marked.size)state.marked.add(failure);
      number=shown.indexOf([...state.marked].at(-1));
    }
  }else state.marked=new Set([failure]);
  state.picked=number;
  markPicked();
}
// The type of the marked failures, chosen by hand.
const changeCount=el('span',null,'fbm-marked'),changeType=el('select'),changeEvery=el('select'),changeOne=Object.assign(el('input'),{type:'checkbox'}),oneLabel=el('label');
const changeButton=button('Change',()=>changeTypes(changeType.value)),automaticButton=button('Back to automatic',()=>changeTypes(null));
oneLabel.append(changeOne,'As one failure');
changeType.setAttribute('aria-label','New failure type');
changeType.append(new Option('Change type to…',''),...failureOrder.map(kind=>new Option(failureTypes[kind][0],failureTypes[kind][0])));
changeEvery.setAttribute('aria-label','Where the change applies');
options(changeEvery,{'':'These fail bits',every:'All voltages'},pageStore.get('studio.fbmChange')??'');
changeEvery.title='These fail bits: wherever exactly these bits fail. All voltages: also where the failure has at least half of its bits in common';
changeEvery.onchange=()=>pageStore.set('studio.fbmChange',changeEvery.value);
changeOne.onchange=changeType.onchange=()=>paintChange();
changeCount.title=keyNames('Ctrl + click adds a failure of the list, Shift + click all up to it');
const splitButton=button('Sort again',()=>changeTypes('Split'));
splitButton.title='Sort the bits of Huge-Bits, BL or WL again without this type, by the rules that come after it';
splitButton.className=automaticButton.className='secondary';
part('change').append(changeCount,changeType,changeEvery,oneLabel,changeButton,splitButton,automaticButton);
function paintChange(){
  const marked=[...state.marked],together=marked.length>1&&marked.every(([,bits])=>bits[0][0]===marked[0][1][0][0]);
  part('change').hidden=!marked.length;
  changeCount.textContent=nfmt.format(marked.length)+' selected';
  oneLabel.hidden=!together;
  if(!together)changeOne.checked=false;
  changeButton.disabled=!changeType.value||state.changing;
  const without=['Huge-Bits','BL','WL'].filter(name=>marked.some(failure=>canSplit(failure)&&(lineOf(failure[0])??'Huge-Bits')===name));
  splitButton.textContent='Sort again'+(without.length?' without '+without.join(', '):'');
  splitButton.disabled=!marked.some(canSplit)||state.changing;
  automaticButton.disabled=!marked.some(([,,was])=>was)||state.changing;
}
const canSplit=([kind])=>kind===0||Boolean(lineOf(kind));
const changeTypes=safe(async type=>{
  const marked=[...state.marked],{source,x,y}=state.focus,token=state.chipRevision;
  const failures=type===null?marked.filter(([,,was])=>was):type==='Split'?marked.filter(canSplit):marked,own=new Set(failures.flatMap(([,bits])=>bits.map(String)));
  state.changing=true;
  paintChange();
  try{
    const chip=await api('fbm-change',{ids:[source],monitor:monitor(),x,y,step:state.step,limits:failureRules(),type,failures:failures.map(([,bits])=>bits),
      one:type!==null&&type!=='Split'&&changeOne.checked,every:changeEvery.value==='every'});
    handChanges++;
    failureTypesChanged();
    // The other chips stay as they are, so only this one is replaced.
    const cell=state.known.get(source)?.cells.find(own=>own[0]===x&&own[1]===y);
    if(cell)cell[2]=chip.summary;
    const card=[...part('maps').children].find(own=>own.mapKey===source),die=card?.querySelector('[data-die="'+x+','+y+'"]');
    if(die)die.steps=chip.summary;
    if(token!==state.chipRevision)return;
    state.chip=chip;
    changeType.value='';
    changeOne.checked=false;
    const has=([,bits])=>bits.some(bit=>own.has(String(bit)));
    if(!typedFailures().some(has))state.look='';
    state.marked=new Set();
    repaint();
    const changed=shownFailures().find(has);
    if(changed)pickFailure(changed);
    // All parts stay selected, so they can be changed further together.
    state.marked=new Set(shownFailures().filter(has));
    markPicked();
  }finally{
    state.changing=false;
    paintChange();
  }
});
// A failure chosen in a picture is also shown in the list.
function pickFailure(failure){
  const number=shownFailures().indexOf(failure);
  if(number<0)return;
  state.picked=number;
  if(number>=state.rows&&number<mostRows){state.rows=mostRows;paintList();}
  else markPicked();
  const list=part('list'),line=list.querySelectorAll('tbody tr')[number];
  if(line)list.scrollTop=line.offsetTop-list.clientHeight/2;
}
// Neighbouring places as [from, to], both included.
function runs(places){
  const list=[];
  for(const place of [...new Set(places)].sort((a,b)=>a-b)){
    if(list.length&&place===list.at(-1)[1]+1)list.at(-1)[1]=place;
    else list.push([place,place]);
  }
  return list;
}
// All 256 BLKs, 16 in a column. Lines lie where they are in the BLK, everything else is one circle that grows with the number of failures.
const chipLeft=8,chipTop=6,cellWide=62,cellHigh=23,cellText=20;
function picture(width,height,label){
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+width+' '+height,width,height,role:'img','aria-label':label,'font-family':'Segoe UI, sans-serif','font-size':11});
  const add=(tag,values,text,into=svg)=>{const node=exportSvgNode(tag,values);if(text!=null)node.textContent=text;into.append(node);return node;};
  add('rect',{x:0,y:0,width,height,fill:'#fff'});
  return [svg,add];
}
const edge='#08182d';
const mostCommon=kinds=>{const counts=new Map();for(const kind of kinds)counts.set(kind,(counts.get(kind)??0)+1);return [...counts].sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0][0];};
function drawChip(blocks){
  const [svg,add]=picture(chipLeft*2+cellWide*16,chipTop*2+cellHigh*16,'Failures of the 256 BLKs of the chip'),found=new Map(blocks.map((block,rank)=>[block.blk,{...block,rank}]));
  for(let blk=0;blk<256;blk++){
    const x=chipLeft+blkColumn(blk)*cellWide,y=chipTop+blkRow(blk)*cellHigh,block=found.get(blk),cell=add('g',{'data-blk':blk});
    add('rect',{x:x+1,y:y+1,width:cellWide-2,height:cellHigh-2,rx:5,fill:'#f7fafc',stroke:block?'#90a7bb':'#dfe8ee'},null,cell);
    add('text',{x:x+5,y:y+11,fill:'#48657b','font-size':9},blk,cell);
    if(!block)continue;
    const dots=[];
    for(const failure of block.failures){
      const [kind,bits]=failure,line=lineIn(failure);
      if(!line){dots.push(kind);continue;}
      const [,wl,bl,io]=bits[0];
      add('rect',line==='BL'?{x:x+cellText+(io*16+bl)/255*(cellWide-cellText-6),y:y+2,width:4,height:cellHigh-4,rx:1,fill:looks[kind][1]}:{x:x+cellText,y:y+2+wl/1023*(cellHigh-8),width:cellWide-cellText-2,height:4,rx:1,fill:looks[kind][1]},null,cell);
    }
    if(dots.length){
      const kind=mostCommon(dots),count=dots.length,r=Math.min(10.5,3.5+1.7*Math.sqrt(count-1)),cx=x+cellText+(cellWide-cellText)*.42,cy=y+cellHigh/2,inside=r>7;
      add('circle',{cx,cy,r,fill:looks[kind][1],stroke:edge,'stroke-width':1.2},null,cell);
      const label=count>1&&add('text',inside?{x:cx,y:cy+3.5,fill:looks[kind][2],'font-weight':700,'font-size':count>99?8.5:10,'text-anchor':'middle'}:{x:cx+r+3,y:cy+4,fill:'#17334b','font-weight':700},count>999?'1k+':count,cell);
      // The circle keeps its color in dark mode, so its number does as well.
      if(label&&inside)label.style.fill=looks[kind][2];
    }
    const counts=new Map();
    for(const [kind] of block.failures)counts.set(kind,(counts.get(kind)??0)+1);
    add('title',{},'BLK '+blk+' · No. '+(block.rank+1)+' of '+blocks.length+'\n'+plural(block.bits,'fail bit')+'\n'+[...counts].map(([kind,count])=>state.report.types[kind]+': '+nfmt.format(count)).join('\n'),cell);
    cell.style.cursor='pointer';
    cell.onclick=()=>showBlock(state.blk===blk?'':blk);
  }
  add('rect',{class:'fbm-band',x:0,y:0,width:cellWide,height:cellHigh,rx:6,fill:'none',stroke:edge,'stroke-width':2.5,visibility:'hidden'});
  return svg;
}
// The Bit map and the BLK Map have the same frame, so they are equally large and stand in line.
// One BLK as a scatter plot: all IOs and BLs across, WL 0 at the top. Marks are larger than their bits so that they can be seen.
const blockLeft=48,blockTop=36,blockSize=400,acrossOf=bit=>blockLeft+(bit[3]*16+bit[2]+.5)/256*blockSize,downOf=bit=>blockTop+(bit[1]+.5)/1024*blockSize;
function boxOf(failure,scale=state.markScale){
  const [kind,bits]=failure;
  const xs=bits.map(acrossOf),ys=bits.map(downOf),x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys),line=lineIn(failure);
  const [wide,high]=line==='BL'?[8,8]:line==='WL'?[8,8]:kind===8?[8,15]:kind===9?[15,8]:kind===11?[8,8]:kind===7?[12,12]:kind===0?[18,18]:[13,13];
  const w=Math.max(line?wide:wide*scale,x1-x0),h=Math.max(line?high:high*scale,y1-y0);
  return [(x0+x1-w)/2,(y0+y1-h)/2,w,h];
}
function ring(node,failure){
  const [x,y,w,h]=boxOf(failure);
  for(const [name,value] of Object.entries({x:x-4,y:y-4,width:w+8,height:h+8,visibility:'visible'}))node.setAttribute(name,value);
}
function drawBlock(failures){
  const [svg,add]=picture(blockLeft+blockSize+10,blockTop+blockSize+12,'Fail bits of BLK '+failures[0][1][0][0]),right=blockLeft+blockSize,bottom=blockTop+blockSize;
  add('rect',{x:blockLeft,y:blockTop,width:blockSize,height:blockSize,fill:'#f7fafc',stroke:'#90a7bb'});
  add('text',{x:2,y:30,fill:'#17334b','font-weight':700},'WL / IO');
  for(let io=0;io<16;io++){
    const x=blockLeft+io*blockSize/16;
    if(io)add('line',{x1:x,x2:x,y1:blockTop,y2:bottom,stroke:'#dfe8ee'});
    add('text',{x:x+blockSize/32,y:30,fill:'#48657b','text-anchor':'middle'},io);
  }
  for(let wl=0;wl<=1024;wl+=128){
    const y=blockTop+wl/1024*blockSize;
    if(wl&&wl<1024)add('line',{x1:blockLeft,x2:right,y1:y,y2:y,stroke:'#dfe8ee'});
    add('text',{x:blockLeft-5,y:y+(wl?4:9),fill:'#48657b','text-anchor':'end'},Math.min(wl,1023));
  }
  // Many marks are drawn smaller. A pale circle with a number shows where at least three lie together, and twice as many as elsewhere.
  const small=failures.filter(failure=>!lineIn(failure)).length;
  state.markScale=small>300?.5:small>80?.7:1;
  const near=new Map();
  for(const failure of failures)if(!lineIn(failure)){
    const [x,y,w,h]=boxOf(failure),spot=[x+w/2,y+h/2],key=Math.floor((spot[0]-blockLeft)/50)+','+Math.floor((spot[1]-blockTop)/50);
    if(!near.has(key))near.set(key,[]);
    near.get(key).push([failure[0],...spot]);
  }
  const labels=[];
  for(const spots of near.values())if(spots.length>2&&spots.length>=2*small/64){
    const mean=at=>spots.reduce((sum,spot)=>sum+spot[at],0)/spots.length,cx=mean(1),cy=mean(2),r=Math.min(40,14+4*Math.sqrt(spots.length));
    add('circle',{cx,cy,r,fill:looks[mostCommon(spots.map(([kind])=>kind))][1],'fill-opacity':.32,stroke:edge,'stroke-width':1,'stroke-dasharray':'3 3'});
    labels.push([cx,Math.max(blockTop+11,cy-r-3),spots.length]);
  }
  // Lines first, so the small marks stay on top of them.
  for(const failure of [...failures].sort((a,b)=>Boolean(lineIn(b))-Boolean(lineIn(a)))){
    const [kind,bits]=failure,line=lineIn(failure),color=looks[kind][1],[x,y,w,h]=boxOf(failure),mark=add('g',{});
    if(line){
      const bl=line==='BL',scale=blockSize/(bl?1024:256),start=bl?blockTop:blockLeft,cross=bl?acrossOf(bits[0]):downOf(bits[0]);
      add('rect',bl?{x:cross-1,y:blockTop,width:2,height:blockSize,fill:color,'fill-opacity':.45}:{x:blockLeft,y:cross-1,width:blockSize,height:2,fill:color,'fill-opacity':.45},null,mark);
      for(const [from,to] of runs(bits.map(bit=>bl?bit[1]:bit[3]*16+bit[2]))){
        const long=Math.max(4,(to-from+1)*scale),at=Math.min(start+from*scale,start+blockSize-long);
        add('rect',bl?{x:cross-4,y:at,width:8,height:long,rx:1.5,fill:color}:{x:at,y:cross-4,width:long,height:8,rx:1.5,fill:color},null,mark);
      }
    }else{
      // Bits put together by hand can lie apart, so the area is pale and shows each of them.
      const apart=failure[2]&&bits.length>1;
      add('rect',{x,y,width:w,height:h,rx:kind===7||kind===0||apart?2:Math.min(w,h)/2,fill:color,...apart?{'fill-opacity':.3}:{},stroke:edge,'stroke-width':1.5*state.markScale},null,mark);
      if(apart)for(const bit of bits)add('rect',{x:acrossOf(bit)-2.5,y:downOf(bit)-2,width:5,height:4,fill:color,stroke:edge,'stroke-width':.5},null,mark);
    }
    const at=place(bits);
    add('title',{},state.report.types[kind]+' · WL '+at.wl+' · IO '+at.io+' · BL '+at.bl+' · '+plural(bits.length,'bit'),mark);
    mark.style.cursor='pointer';
    mark.onclick=()=>pickFailure(failure);
  }
  for(const [x,y,count] of labels)add('text',{x,y,fill:'#17334b','font-weight':700,'text-anchor':'middle'},count);
  add('rect',{class:'fbm-ring',rx:6,fill:'none',stroke:edge,'stroke-width':2.5,visibility:'hidden'}).style.pointerEvents='none';
  return svg;
}
// The full length of the BL or WL of a failure, with every fail bit on it.
function drawLine(name,failure,from0,count){
  const bl=name==='BL',length=lineLength(name),place=bit=>bl?bit[1]:bit[3]*16+bit[2],[first]=failure[1],same=bit=>bit[0]===first[0]&&(bl?bit[2]===first[2]&&bit[3]===first[3]:bit[1]===first[1]);
  const left=blockLeft,wide=blockSize,top=24,high=20,scale=wide/length,width=left+wide+10,height=66;
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+width+' '+height,width,height,'font-family':'Segoe UI, sans-serif','font-size':11});
  const add=(tag,values,text)=>{const node=exportSvgNode(tag,values);if(text!=null)node.textContent=text;svg.append(node);return node;};
  svg.setAttribute('role','img');
  svg.setAttribute('aria-label','Fail bits on the whole '+name);
  add('rect',{x:0,y:0,width,height,fill:'#fff'});
  add('text',{x:left,y:14,fill:'#17334b','font-weight':700,'font-size':12},(bl?'Whole BL '+first[2]+' of IO '+first[3]+' · WL 0 to 1023':'Whole WL '+first[1]+' · IO 0 to 15')+' · '+nfmt.format(failure[1].length)+' of '+nfmt.format(length)+' bits');
  add('rect',{x:left,y:top,width:wide,height:high,fill:'#eef7e6',stroke:'#90a7bb'});
  for(const other of state.chip.failures)for(const [from,to] of runs(other[1].filter(same).map(place))){
    const long=Math.max(1.5,(to-from+1)*scale);
    add('rect',{x:left+Math.min(from*scale,wide-long),y:top+1,width:long,height:high-2,fill:looks[other[0]][1]}).append(exportSvgNode('title',{},state.report.types[other[0]]+' · '+(bl?'WL '+(from===to?from:from+'–'+to):'IO '+(from>>4)+' BL '+from%16+(from===to?'':' – IO '+(to>>4)+' BL '+to%16))));
  }
  // The part of the line in the Bit map above.
  add('rect',{x:left+from0*scale-1,y:top-3,width:Math.max(6,count*scale+2),height:high+6,rx:2,fill:'none',stroke:edge,'stroke-width':2}).append(exportSvgNode('title',{},'Shown in the Bit map'));
  for(let i=0;i<=8;i++){
    const at=left+i*wide/8;
    if(i&&i<8)add('line',{x1:at,x2:at,y1:top+high,y2:top+high+4,stroke:'#90a7bb'});
    add('text',{x:at,y:top+high+16,fill:'#48657b','text-anchor':i===0?'start':i===8?'end':'middle'},bl?Math.min(i*128,1023):i<8?'IO '+i*2:'15');
  }
  return svg;
}
// The selected failure with its surroundings, 12 to 32 bits each way or as far as zoomed. One column per BL, IO after IO.
const fewestCells=12,mostCells=32,zoomSteps=[6,8,12,16,24,32,48,64,96,128,192,256];
function drawBits(failure){
  const column=bit=>bit[3]*16+bit[2],[kind,bits]=failure,ends=values=>[Math.min(...values),Math.max(...values)];
  const wl=ends(bits.map(bit=>bit[1])),across=ends(bits.map(column)),long=([low,high])=>high-low+1;
  const count=state.zoom??Math.min(mostCells,Math.max(fewestCells,long(wl)+6,long(across)+6)),size=blockSize/count;
  state.cells=count;
  const start=(range,last)=>Math.max(0,Math.min(last+1-count,range[0]-(long(range)>count?3:Math.floor((count-long(range))/2))));
  const w0=start(wl,1023),c0=start(across,255),w1=w0+count-1,c1=c0+count-1,cutWl=wl[0]<w0||wl[1]>w1,cutColumn=across[0]<c0||across[1]>c1;
  const left=blockLeft,top=blockTop,[svg,add]=picture(blockLeft+blockSize+10,blockTop+blockSize+12,state.report.types[kind]+' in BLK '+bits[0][0]);
  add('text',{x:2,y:14,fill:'#17334b','font-weight':700},'IO');
  add('text',{x:2,y:30,fill:'#17334b','font-weight':700},'WL / BL');
  // Labels and grid lines give way as the bits get smaller.
  const everyColumn=size<5?16:size<16?4:1,everyRow=[1,2,4,8,16,32].find(step=>step*size>=14)??32,mark=Math.max(size-Math.min(3,size/4),3.5);
  add('rect',{x:left,y:top,width:blockSize,height:blockSize,fill:'#f7fafc',stroke:'#90a7bb'});
  for(let i=0;i<count;i++){
    const c=c0+i,w=w0+i,x=left+i*size,y=top+i*size;
    // The first IO gives way when the next one starts right after it.
    if(c%16===0?size>=2||c%32===0:!i&&(15-c%16)*size>12)add('text',{x:x+2,y:14,fill:'#17334b','font-weight':700},c>>4);
    if(everyColumn<16&&c%16%everyColumn===0)add('text',{x:x+size/2,y:30,fill:'#48657b','text-anchor':'middle'},c%16);
    if((everyRow>2?w:i)%everyRow===0)add('text',{x:left-5,y:y+size/2+4,fill:'#48657b','text-anchor':'end'},w);
    if(i&&(size>=5||w%everyRow===0))add('line',{x1:left,x2:left+blockSize,y1:y,y2:y,stroke:'#dfe8ee'});
  }
  for(let i=1;i<count;i++){
    const c=c0+i,x=left+i*size;
    if(size>=5||c%16===0)add('line',{x1:x,x2:x,y1:top,y2:top+blockSize,stroke:c%16===0?'#2c485f':'#dfe8ee','stroke-width':c%16===0&&size>=5?2:1});
  }
  for(const other of state.chip.failures)for(const bit of other[1]){
    const c=column(bit),[blk,w]=bit;
    if(blk!==failure[1][0][0]||w<w0||w>w1||c<c0||c>c1)continue;
    const cell=add('rect',{x:left+(c-c0+.5)*size-mark/2,y:top+(w-w0+.5)*size-mark/2,width:mark,height:mark,fill:looks[other[0]][1],
      stroke:other===failure&&size>=12?edge:'none','stroke-width':2});
    const title=exportSvgNode('title',{});
    title.textContent=state.report.types[other[0]]+' · WL '+w+' · IO '+bit[3]+' · BL '+bit[2];
    cell.append(title);
  }
  // Small bits keep their color; a frame around them shows which failure is selected.
  if(size<12){
    const box=([low,high],from)=>{const near=Math.max(low,from),far=Math.min(high,from+count-1);return [(near-from)*size-5,(far-near+1)*size+10];};
    const [x,wide]=box(across,c0),[y,high]=box(wl,w0);
    add('rect',{x:left+x,y:top+y,width:wide,height:high,rx:4,fill:'none',stroke:edge,'stroke-width':2}).style.pointerEvents='none';
  }
  const nodes=[svg],line=lineIn(failure);
  if(line)nodes.push(drawLine(line,failure,line==='BL'?w0:c0,count));
  else if(cutWl||cutColumn)nodes.push(el('p','Only part of this failure fits: '+(cutWl?'WL '+w0+'–'+w1:'')+(cutWl&&cutColumn?', ':'')+(cutColumn?'IO '+(c0>>4)+'–'+(c1>>4):'')+'.'));
  return nodes;
}

async function update(){
  const revision=++state.revision;
  ++state.chipRevision;
  hideTip();
  state.focus=state.chip=null;
  part('chip').hidden=true;
  paintFilters();
  // A change by hand has already been put into the results kept here.
  const rows=selectedRows(),name=monitor(),{changes,...limits}=failureRules();
  const stop=(text,error)=>{part('result').hidden=true;paintTypes();status(text,error);};
  if(!scopedSources().length)return stop('Import Raw Data into the Database first.');
  if(!name)return stop('Select an item.');
  if(!rows.length)return stop(pickHint);
  // A wafer keeps its result until the Monitor, the limits or the data change.
  const key=JSON.stringify([scope(),name,limits]);
  if(state.key!==key){state.key=key;state.known.clear();state.step=null;}
  try{
    const ids=rows.map(row=>row.id).filter(id=>!state.known.has(id));
    if(ids.length)status('');
    for(let i=0;i<ids.length;i+=5){
      progress('Sorting fail bits',i,ids.length);
      const found=await api('fbm-report',{ids:ids.slice(i,i+5),monitor:name,limits});
      if(revision!==state.revision)return;
      state.frame={types:found.types,steps:found.steps};
      for(const map of found.maps)state.known.set(map.source,map);
    }
    state.report={...state.frame,maps:rows.map(row=>state.known.get(row.id))};
    state.step??=state.report.steps.length-1;
    status('');
    part('result').hidden=false;
    fitMaps(part('maps'),state.report.maps.map(map=>map.cells));
    part('maps').replaceChildren(...maps().map(paintMap));
    own.changed();
    repaint();
  }catch(error){
    s.shown.delete('fbm');
    if(revision===state.revision)stop(error.message,true);
  }
}
function fillMonitors(){
  const previous=monitor(),select=part('monitor'),rows=[];
  const version=scopedSources()[0]?.version,all=part('index').value==='all',other=state.catalog?.other[version]??[];
  const flow=s.generalSaved?.[testVersionLabel(version)],types=new Map((flow?.rows??[]).map(row=>[Number(row.tno),row.type])),afm=afmSections(flow);
  const test=([tno,,name,value])=>({...itemMenuRow(tno,{name,vddc:value,type:types.get(tno)},'FBC',afm,types.has(tno)),value:'TNO '+tno});
  const sweeps=(state.catalog?.sweeps[version]??[]).filter(([name])=>all||!other.includes(name));
  for(const kind of ['reset','own','shared',''])for(const [name,isMonitor,own] of sweeps)
    if(own===kind)rows.push({value:name,...sweepPlace(name,isMonitor,kind)});
  rows.push(...groupedItems((state.catalog?.tests[scope()]??[]).filter(([,,,,address])=>all||address).map(test)));
  // Address items without data show that they are on the list, but cannot be chosen.
  const absent=state.catalog?.absent[scope()]??[];
  rows.push(...absent.map(item=>({...test(item),group:'No data yet'})));
  fillItemMenu(select,rows,'','Select an item');
  if(absent.length)select.lastElementChild.disabled=true;
  select.value=previous;
  if(select.selectedIndex<0)select.value='';
}
part('scope').onchange=()=>{state.lots.clear();state.wafers.clear();fillMonitors();void update();};
part('monitor').onchange=()=>void update();
if(pageStore.get('studio.fbmIndex')==='all')part('index').value='all';
part('index').onchange=()=>{
  const before=monitor();
  pageStore.set('studio.fbmIndex',part('index').value);
  fillMonitors();
  if(monitor()!==before)void update();
};
addEventListener('scroll',hideTip,true);

// Exports show what is on screen.
const fileScope=(rows,filename)=>({lot_scopes:lotScopes(rows),category:'FBM',item:shortMonitor(monitor()),filename});
const shownText=()=>itemText()+' · '+stepVolts(state.step)+' · '+(state.only===''?'All types':choiceName(state.only)+' '+unit());
const images=(title,save)=>['svg','png'].map(format=>exportButton('Export '+format.toUpperCase(),title+' as '+format.toUpperCase(),()=>save(format)));
const limitText=()=>part('limits').textContent+(state.report?.maps.some(map=>map.cells.some(([,,steps])=>steps.some(step=>step?.[2])))?' · Some types changed by hand':'');
const wide=(name,node,note)=>({name,note,heads:1,rows:sheetTable(node)});
// Chips with every type per wafer, with the share of the tested chips beside them.
function ratioSheet(){
  const keys=state.report.types.flatMap((name,kind)=>{
    const line=Object.keys(failureLines).find(line=>failureLines[line][0]===kind);
    return line?[[line,line],[name,kind]]:[[name,kind]];
  });
  const row=(lot,wafer,sum,number)=>[lot,wafer,stepVolts(number),sum.tested,...[...keys.map(([,key])=>sum.having[key]),sum.chips].flatMap(chips=>[chips,sum.tested?{v:chips/sum.tested,percent:true}:'—'])];
  return {name:'Chip ratio',note:'Chips with the type ÷ Chip count. A chip with several types counts in each. · '+limitText(),heads:1,
    rows:[['Lot','Wafer','Voltage','Chip count',...[...keys.map(([name])=>name),'Any fail'].flatMap(name=>[name,name+' %'])],
      ...totals(state.report.maps.flatMap(map=>map.cells)).map((sum,number)=>row('All','',sum,number)),
      ...state.report.maps.flatMap(map=>{const source=sourceOf(map.source);return totals(map.cells).map((sum,number)=>row(source.lot,lotWafer(source.wafer),sum,number));})]};
}
part('table-tools').append(...images('Save this table',format=>exportPageImage(part('table').querySelector('table'),'Failure Types by Voltage',
  itemText()+' · '+selectedRows().length+' wafers · '+tableUnit()+' · '+limitText(),fileScope(selectedRows(),'Failure Types'),format)),
exportButton('Export Excel','Save this table and the numbers of every wafer',()=>saveTables([
  wide('Failure Types',part('table').querySelector('table'),itemText()+' · '+selectedRows().length+' wafers · '+tableUnit()+' · '+limitText()),
  {name:'By wafer',note:'Failures and fail bits · '+limitText(),heads:1,rows:[['Lot','Wafer','Voltage (V)',...state.report.types.flatMap(name=>[name,name+' bits']),'Chips with fails','Chips ＊','Chip count'],
    ...state.report.maps.flatMap(map=>{
      const row=sourceOf(map.source);
      return totals(map.cells).map((sum,number)=>[row.lot,lotWafer(row.wafer),state.report.steps[number][1]==null?stepVolts(number):{v:state.report.steps[number][1],places:volts(state.report.steps[number][1]).split('.')[1].length},
        ...sum.types.flat(),sum.chips,sum.hidden,sum.tested]);
    })]},ratioSheet()],fileScope(selectedRows(),'Failure Types'))));
const voltSelect=el('select'),typeSelect=el('select'),labelled=(text,node)=>{const label=el('label',text);label.append(node);return label;};
voltSelect.onchange=()=>setStep(Number(voltSelect.value));
typeSelect.onchange=()=>{state.only=choiceOf(typeSelect.value);repaint();};
const resetOrder=button('Reset order',()=>{state.order=[];state.pins=[];settleMaps(part('maps'),own);});
resetOrder.hidden=true;
const mapExports=el('span',null,'vm-exports'),mapName=()=>'FBM Wafer Maps '+stepFile()+(state.only===''?'':' '+choiceName(state.only));
mapExports.append(resetOrder,...images('Save every wafer map',format=>exportPageImage(part('maps'),'FBM Wafer Maps',shownText()+' · '+legendText(),fileScope(selectedRows(),mapName()),format)),
  exportButton('Export Excel','Save every wafer map as Excel tables',()=>saveTables([{name:'FBM Wafer Maps',note:shownText()+' · '+legendText(),map:true,
    rows:sheetMosaic([...part('maps').children].filter(card=>card.querySelector('.vm-plane')).map(card=>{
      const grid=card.querySelector('.vm-plane'),columns=Number(grid.dataset.columns),row=sourceOf(card.mapKey);
      const cells=[...grid.children].map(node=>node.className==='vm-axis'?{...sheetCell(node,false),bold:true}:node.className==='vm-cell'?sheetCell(node):null);
      return {name:waferLabel(row)+' '+lotStageLabel(row),rows:Array.from({length:cells.length/columns},(_,i)=>cells.slice(i*columns,(i+1)*columns))};
    }),4)}],fileScope(selectedRows(),mapName()))));
const legendText=()=>(limitText().endsWith('by hand')?'Some types changed by hand · ':'')+looks.map(([code],kind)=>code===state.report.types[kind]?'':code+' = '+state.report.types[kind]).filter(Boolean).join(', ')+(state.only===''?' · '+severalText:'')+' · light blue: no fail · — no data · ＊ Fail Bit > Recorded';
part('map-tools').append(labelled('Voltage ',voltSelect),labelled('Show ',typeSelect),mapExports);
const byHand=()=>shownFailures().some(([,,was])=>was);
const chipFile=()=>{
  if(!state.chip)throw new Error('Select a chip on a wafer map first.');
  const row=sourceOf(state.focus.source);
  return fileScope([row],'Chip Failure Types '+lotWafer(row.wafer)+' X'+state.focus.x+' Y'+state.focus.y+' '+stepFile()+(state.blk===''?'':' BLK '+state.blk));
};
part('chip-tools').append(button('← Back to Wafer Map',()=>part('map-tools').scrollIntoView({block:'start'})),
  exportButton('Export Excel','Save the failure types and every listed failure of this chip',()=>{
    const scope=chipFile(),note=part('chip-label').textContent+(state.blk===''?'':' · BLK '+state.blk)+' · '+limitText();
    return saveTables([wide('Chip Failure Types',part('chip-table').querySelector('table'),note+' · '+unit()),
      {name:'Failures',note:note+' · '+stepVolts(state.step),heads:1,rows:[['No.','Type','BLK','WL','IO','BL','Fail bits','Of line',...byHand()?['Automatic type']:[]],
        ...shownFailures().map((failure,number)=>{const [kind,bits,was]=failure,at=place(bits);return [number+1,state.report.types[kind],at.blk,at.wl,at.io,at.bl,bits.length,ofLine(failure),...byHand()?[was?wasText(was):'']:[]];})]},
      {name:'Fail Addresses',note:note+' · '+stepVolts(state.step),heads:1,rows:[['No.','Type','BLK','WL','BL','IO'],
        ...shownFailures().flatMap(([kind,bits],number)=>bits.map(bit=>[number+1,state.report.types[kind],...bit]))]}],scope);
  }));
part('chip-tools').firstChild.className='secondary';
for(const [id,name,tools] of [['view','Bit Map','view-tools'],['block','BLK Map','block-tools'],['spread','Chip Map','spread-tools']])
  part(tools).append(...images('Save the '+name,format=>{
    const scope=chipFile();
    if(!part(id).querySelector('svg'))throw new Error('This chip has no failure at this voltage.');
    const title=id==='spread'?name+(state.look===''?'':' · '+choiceName(state.look)):part(id+'-title').textContent;
    return exportPageImage(part(id),title,part('chip-label').textContent+' · '+stepVolts(state.step),{...scope,filename:scope.filename.replace('Chip Failure Types',name)+(state.look===''?'':' '+choiceName(state.look))},format);
  }));

async function refresh(){
  const token=++state.revision;
  try{
    const [catalog]=await Promise.all([api('fbm-catalog'),loadLotSplits()]);
    if(token!==state.revision)return;
    for(const row of catalog.sources)Object.assign(row,{realLot:row.lot,lot:lotName(row)});
    const previous=scope();
    state.catalog=catalog;
    state.key=null;
    lotOptions(part('scope'),[...new Set(catalog.sources.map(row=>row.scope))].sort(numericOrder).map(name=>[name,stageMenuText(name)]),previous);
    if(scope()!==previous){state.lots.clear();state.wafers.clear();}
    fillMonitors();
    await update();
  }catch(error){
    s.shown.delete('fbm');
    if(token===state.revision)status(error.message,true);
  }
}
// One chip of another page, with its wafer alone. The other pages keep their choice.
async function openFail({row,item,voltage,x,y}){
  hideTip();
  await navigate('fbm',{own:true});
  part('scope').value=row.scope;
  state.lots=new Set([row.lot]);
  state.wafers=new Set([row.id]);
  fillMonitors();
  part('monitor').value=item;
  state.key=null;
  await update();
  linkedChoice.keep('fbm');
  if(!state.report||part('result').hidden||s.page!=='fbm')return;
  const step=state.report.steps.findIndex(own=>Math.abs(own[1]-voltage)<1e-9);
  if(step>=0)state.step=step;
  repaint();
  await openChip({source:row.id,x,y});
}
function renameLots(before,after){
  if(!before.some(name=>state.lots.has(name)))return;
  for(const name of before)state.lots.delete(name);
  for(const name of after)state.lots.add(name);
}
return Object.assign(refresh,{renameLots,openFail,
  chosen:()=>({lots:state.lots,rows:selectedRows(),scope:scope()}),
  choose:({lots,rows,scope:wanted})=>{
    const field=part('scope'),other=field.value!==wanted&&[...field.options].some(option=>option.value===wanted);
    if(other)field.value=wanted;
    state.lots=new Set(lots);
    state.wafers=new Set(rows.map(row=>row.id));
    if(other)fillMonitors();
    return update();
  },paintTypes});
})();
