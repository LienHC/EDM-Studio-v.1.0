// WAT Analysis: Read SNM and write trip of every WAT site, by its place on the wafer, against the yield or the Vmin of the chips around it.
const refreshMargin=(()=>{
'use strict';
const part=id=>document.getElementById('mar-'+id);
const usualModel={wat:.9,vdd:.9,nsat:.3,psat:.6,swing:90,square:false,wpu:null,wpg:null,wpd:null};
const saved=(()=>{try{return JSON.parse(pageStore.get('studio.margin')??'{}');}catch{return {};}})();
const state={catalog:null,lots:new Set(),wafers:new Set(),mode:saved.mode==='mapping'?'mapping':'site',model:{...usualModel,...saved.model},
  target:saved.target??'Yield',bits:saved.bits??0,reach:saved.reach??1,metric:saved.metric??'rsnm',axis:saved.axis==='sigma'?'sigma':'percent',places:{},place:'',map:null,site:null,added:[],undo:[],dies:[],
  report:null,maps:[],focus:null,cell:null,edit:false,revision:0,cellRevision:0};
const siteTones=['#2f62d9','#c2541b','#13795b','#9b2f8f','#8a6a00','#0b7d86','#b3363e','#5a5fd6','#4d7a24'];
const ink='#17334b',soft='#48657b',grid='#dce6ed',limitTone='#c22f28',bare='#e3eaf0';
const scope=()=>part('scope').value;
const scopedSources=()=>(state.catalog?.sources??[]).filter(row=>row.scope===scope()).sort(waferRunOrder);
const selectedRows=()=>scopedSources().filter(row=>state.lots.has(row.lot)&&state.wafers.has(row.id));
const sourceOf=id=>state.catalog.sources.find(row=>row.id===id);
const waferLabel=row=>row.lot+' '+lotWafer(row.wafer);
const plural=(count,word)=>nfmt.format(count)+' '+word+(count===1?'':'s');
const isYield=()=>state.target==='Yield';
const targetName=()=>isYield()?'Yield':state.target.replace(/\s*Monitor$/i,'')+' Vmin';
const metricOf=key=>state.catalog.metrics.find(([own])=>own===key);
const metricText=key=>{const [,name,unit]=metricOf(key);return name+(unit?' ('+unit+')':'');};
function keep(){
  const {mode,model,target,bits,reach,metric,axis}=state;
  pageStore.set('studio.margin',JSON.stringify({mode,model,target,bits,reach,metric,axis}));
}
function status(text,error=false){
  part('status').textContent=text;
  part('status').classList.toggle('vm-error',error);
}
function button(text,run,pressed){
  const node=el('button',text);
  node.type='button';
  if(pressed!==undefined)node.setAttribute('aria-pressed',String(pressed));
  node.onclick=safe(run);
  return node;
}
// Three digits, or one decimal for a voltage.
function show(value,unit){
  if(value==null)return '—';
  if(unit==='mV')return value.toFixed(1);
  const size=Math.abs(value);
  return size>=1000?nfmt.format(Math.round(value)):size>=100?value.toFixed(1):size>=.1||!size?value.toFixed(2):value.toPrecision(2);
}
const showMetric=(key,value)=>show(value,metricOf(key)[2]);
const showChance=chance=>chance==null?'—':chance<.001?'<0.001':chance.toFixed(3);
// A Vmin is the mean step of the chips, read between the two voltages around it. Outside of the sweep only the side is known.
function showLevel(level){
  if(level==null)return '—';
  if(isYield())return level.toFixed(1)+'%';
  const {steps}=state.report,last=steps.length-1,text=volt=>volt.toFixed(3).replace(/0$/,'');
  if(level<0||level>last)return (level<0?'<'+text(steps[0]):'>'+text(steps[last]))+' V';
  const low=Math.min(Math.floor(level),last-1);
  return text(last?steps[low]+(steps[low+1]-steps[low])*(level-low):steps[0])+' V';
}

const tip=document.getElementById('vm-tip');
const hideTip=()=>{tip.hidden=true;};
function showTip(text,x,y){
  tip.textContent=text;
  tip.hidden=false;
  tip.style.left=Math.max(4,Math.min(x+12,innerWidth-tip.offsetWidth-8))+'px';
  tip.style.top=Math.max(4,y+14+tip.offsetHeight<innerHeight?y+14:y-tip.offsetHeight-9)+'px';
}
function explain(node,text){
  node.addEventListener('pointermove',event=>showTip(text,event.clientX,event.clientY));
  node.addEventListener('pointerleave',hideTip);
}

function paintFilters(){
  const rows=scopedSources(),cards=new Map(rows.map(row=>[row.lot,row])),lots=[...cards.keys()].sort(numericOrder);
  paintRunPicker('margin',lots.map((lot,i)=>({...cards.get(lot),tone:lotTone(i)})),lot=>rows.filter(row=>row.lot===lot),state,update);
}
function paintSettings(){
  for(const node of part('mode').children){
    node.classList.toggle('active',node.dataset.mode===state.mode);
    node.setAttribute('aria-pressed',String(node.dataset.mode===state.mode));
  }
  const monitors=state.catalog.monitors[scopedSources()[0]?.version]??[];
  if(!isYield()&&!monitors.includes(state.target))state.target='Yield';
  lotOptions(part('target'),[['Yield','Yield'],...monitors.map(name=>[name,name.replace(/\s*Monitor$/i,'')+' Vmin'])],state.target);
  part('bits').value=state.bits;
  part('bits').parentElement.hidden=isYield();
  part('reach').value=String(state.reach);
  for(const key of Object.keys(usualModel)){
    const field=part('model-'+key);
    if(field.type==='checkbox')field.checked=state.model[key];
    else field.value=state.model[key]??'';
  }
  part('model-nsat').disabled=part('model-psat').disabled=state.model.square;
  part('widths').hidden=!state.catalog.wide;
}

// Wafer maps in the frame of Maps: square dies, Y/X at the corner and the value in the die.
const measure=document.createElement('canvas').getContext('2d');
function waferDrawing(dies,label,paint,step=36){
  const xs=dies.map(die=>die[0]),ys=dies.map(die=>die[1]),x0=Math.min(...xs),y0=Math.min(...ys),nx=Math.max(...xs)-x0+1,ny=Math.max(...ys)-y0+1;
  const width=Math.max(300,step*nx+58),height=step*ny+46,left=(width-step*nx)/2+17,axis=Math.min(16,Math.max(10,Math.round(step*.42)));
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+width+' '+height,role:'img','aria-label':label}),add=(tag,attrs,text)=>{const node=exportSvgNode(tag,attrs,text);svg.append(node);return node;};
  svg.style.maxWidth=width+'px';
  const text=(x,y,value,attrs={})=>add('text',{x,y,'text-anchor':'middle','pointer-events':'none','font-weight':700,'font-size':axis,fill:'#405f78',...attrs},value);
  add('rect',{x:left-2,y:30,width:nx*step+3,height:ny*step+3,fill:'none',stroke:'#8ca1b4','stroke-width':1.3});
  const every=Math.ceil(axis*2/step);
  for(let i=0;i<nx;i+=every)text(left+(i+.5)*step,22,x0+i);
  for(let j=0;j<ny;j+=every)text(left-23,36+(j+.5)*step,y0+j);
  text(left-23,22,'Y/X');
  measure.font='700 16px Arial';
  const cells=dies.map(die=>{
    const px=left+(die[0]-x0)*step,py=32+(die[1]-y0)*step,look=paint(die);
    const cell=add('rect',{x:px,y:py,width:step-1,height:step-1,rx:Math.min(3,step/8),fill:look.fill,class:look.fill===bare?'zone-die mar-bare':'zone-die'});
    if(look.tip)explain(cell,look.tip);
    if(look.run)cell.addEventListener('click',look.run);
    if(look.text!=null){
      const wide=measure.measureText(look.text).width,size=Math.min(25,Math.floor(step*.48),Math.max(9,Math.floor(16*(step-5)/wide)));
      text(px+(step-1)/2,py+(step-1)/2+size*.345,look.text,{'font-size':size,'font-family':'Arial, sans-serif',fill:inkOn(look.fill)});
    }
    return {die,px,py};
  });
  return {svg,hit:({x,y,width,height})=>cells.filter(({px,py})=>px<x+width&&px+step>x&&py<y+height&&py+step>y).map(cell=>cell.die)};
}
// Black or white, whichever reads better on the color, as in Maps.
function inkOn(hex){
  const rgb=hex.slice(1).match(/../g).map(pair=>parseInt(pair,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]>.179?'#000':'#fff';
}

// Sites: the chips around each test key. Each chip belongs to one site at most.
function siteNames(){
  const names=[...new Set([...state.catalog.sites.map(([site])=>site),...Object.keys(state.places),...state.added])];
  return names.length?names.sort(numericOrder):['1'];
}
const toneOf=site=>siteTones[siteNames().indexOf(site)%siteTones.length];
// A map belongs to all Lots, to a Lot or to a wafer: '', 'FAX000' or 'FAX000|3'.
const placeQuery=place=>{const [lot,wafer]=place.split('|');return {lot:lot||null,wafer:wafer?Number(wafer):null};};
const placeText=place=>{const {lot,wafer}=placeQuery(place);return !lot?'All Lots (default map)':wafer?lot+' '+lotWafer(wafer):'Lot '+lot;};
// Without places the saved map goes, and the next wider one counts again.
async function savePlaces(places,undo=true){
  if(undo)state.undo.push([state.place,state.map.own?state.places:null]);
  await api('wat-sites-save',{sites:places,...placeQuery(state.place)});
  await update();
}
function paintPlaces(){
  const rows=selectedRows(),lots=[...new Set(rows.map(row=>lotPrefix(row.realLot)))].sort(numericOrder);
  const wafers=[...new Set(rows.map(row=>lotPrefix(row.realLot)+'|'+Number(row.wafer)))].sort(numericOrder),known=['',...lots,...wafers],own=new Set([...state.map?.lots??[],...state.map?.wafers??[]]);
  if(!known.includes(state.place))known.push(state.place);
  lotOptions(part('place'),known.map(place=>[place,placeText(place)+(own.has(place)?' · own map':'')]),state.place);
  part('place').parentElement.hidden=state.mode==='mapping';
}
function originText(){
  const {origin,own}=state.map,{lot}=placeQuery(state.place),count=Object.keys(state.places).length;
  if(own)return state.place?'Own map of '+placeText(state.place)+', saved. Change it at any time.':'Default map, saved for every Lot and wafer without a map of its own. Change it at any time.';
  const text={lot:'Uses the map of Lot '+lot+'.',default:'Uses the default map.',file:'Positions from the X and Y of the WAT file.',
    'built-in':'Built-in '+count+'-point layout, numbered clockwise from the top. Check it against your test keys and correct it where needed.',none:'No positions yet.'}[origin];
  return text+(state.place?' A change here is kept for '+placeText(state.place)+' only.':'');
}
function drawSite(dies){
  const picked=new Set(dies.map(String)),own=new Set((state.places[state.site]??[]).map(String)),erase=dies.every(die=>own.has(String(die)));
  const places={};
  for(const [site,chips] of Object.entries(state.places)){
    const left=chips.filter(chip=>!picked.has(String(chip)));
    if(left.length)places[site]=left;
  }
  if(!erase)places[state.site]=[...(places[state.site]??[]),...dies];
  return savePlaces(places);
}
function paintSites(){
  const mapping=state.mode==='mapping',{dies,catalog}=state,card=part('sites');
  paintPlaces();
  part('site-title').textContent=mapping?'WAT Points':'WAT Sites';
  part('site-hint').textContent=mapping?'Every WAT point belongs to the chip at the X and Y of the file.':'Choose a site, then click a chip or drag a box around the chips next to its test key.';
  part('reach').parentElement.title='For a site with one marked chip'+(mapping?', as in Mapping':'')+'. Several marked chips are used as they are.';
  if(!dies.length)return card.replaceChildren(el('p',scopedSources().length?'No TNO=0 coordinates in these Lots.':'Import Raw Data to see the wafer.','zone-hint'));
  const points=new Set(dies.map(String)),filed=catalog.sites.filter(([,x,y])=>x!=null&&y!=null&&points.has(x+','+y));
  if(mapping){
    const at=new Map();
    for(const [site,x,y] of filed)at.set(x+','+y,[...(at.get(x+','+y)??[]),site]);
    const {svg}=waferDrawing(dies,'WAT points on the wafer',die=>{
      const sites=at.get(String(die));
      return {fill:sites?siteTones[0]:bare,text:sites?.join(','),tip:'X '+die[0]+' · Y '+die[1]+(sites?'\nSite '+sites.join(', '):'')};
    });
    const side=el('div',null,'zone-side'),off=catalog.sites.length-filed.length;
    side.append(el('strong',plural(filed.length,'point')+' on the wafer'));
    if(off)side.append(el('p',plural(off,'site')+' without an X and Y of these Lots.','zone-hint'));
    if(!filed.length)side.append(el('p','Mapping needs the columns X and Y in the WAT file, in the chip coordinates of the Raw Data.','zone-hint'));
    return card.replaceChildren(svg,side);
  }
  const names=siteNames(),owner=new Map(Object.entries(state.places).flatMap(([site,chips])=>chips.map(chip=>[String(chip),site])));
  if(!names.includes(state.site))state.site=names.find(site=>!state.places[site])??names[0];
  const drawing=waferDrawing(dies,'Sites on the wafer',die=>{
    const site=owner.get(String(die));
    return {fill:site?toneOf(site):bare,text:site,tip:'X '+die[0]+' · Y '+die[1]+(site?'\nSite '+site:'')};
  });
  drawing.svg.classList.add('draw');
  boxDies(drawing.svg,drawing.hit,safe(drawSite));
  const side=el('div',null,'zone-side'),list=el('div',null,'zone-list mar-sites');
  const others=[...state.map.lots,...state.map.wafers].filter(place=>place!==state.place);
  side.append(el('p',originText()+(state.sample?' Shown on the dies of Lot '+state.sample+'.':'')+(others.length?' Own maps: '+others.slice(0,8).map(placeText).join(', ')+(others.length>8?' and '+(others.length-8)+' more':'')+'.':''),'zone-hint'));
  for(const site of names){
    const node=button(null,()=>{state.site=site;paintSites();},site===state.site),mark=el('i'),chips=state.places[site]?.length??0;
    node.className='zone-area';
    mark.style.background=toneOf(site);
    node.append(mark,el('b','Site '+site),el('span',chips?plural(chips,'chip'):'not set'));
    list.append(node);
  }
  const quiet=(text,title,run,off)=>{const node=button(text,run);node.className='quiet';node.title=title;node.disabled=!!off;return node;};
  const actions=el('div',null,'zone-actions'),open=filed.filter(([site])=>!state.places[site]);
  const filedSite=catalog.sites.some(([site])=>site===state.site);
  let next=1;
  while(names.includes(String(next)))next++;
  actions.append(quiet('＋ Site '+next,'Add a site. Its name must be the one in the WAT file.',()=>{state.added.push(String(next));state.site=String(next);paintSites();}),
    quiet('Use X, Y of file','Set every open site to the chip at the X and Y of the WAT file',()=>savePlaces({...state.places,...Object.fromEntries(open.filter(([,x,y])=>!owner.has(x+','+y)).map(([site,x,y])=>[site,[[x,y]]]))}),!open.length),
    quiet('Undo','Go back one step',()=>{const [place,places]=state.undo.pop();state.place=place;return savePlaces(places,false);},!state.undo.length),
    quiet('Clear','Remove the chips of all sites and keep the sites',()=>{state.added.push(...Object.keys(state.places));return savePlaces({});},!owner.size),
    quiet('Remove Site '+state.site,filedSite?'This site is in the WAT file':'Remove this site and its chips',()=>{
      const {[state.site]:chips,...rest}=state.places;
      state.added=state.added.filter(site=>site!==state.site);state.site=null;
      if(chips)return savePlaces(Object.keys(rest).length?rest:null);
      paintSites();
    },filedSite||!state.places[state.site]&&!state.added.includes(state.site)),
    quiet(state.place&&state.map.own?'Use default map':'Reset map',state.place&&state.map.own?'Remove the own map of '+placeText(state.place):'Remove the added sites and all chips. The X and Y of the file or the built-in layout count again.',()=>{
      state.added=[];state.site=null;
      if(state.map.own)return savePlaces(null);
      paintSites();
    },!state.map.own&&!state.added.length));
  const pick=el('select');
  lotOptions(pick,[['','Built-in layout…'],...Object.keys(state.map.layouts).map(count=>[count,count+' points'])],'');
  pick.setAttribute('aria-label','Built-in layout');
  pick.title='Replace this map with a usual WAT layout';
  pick.onchange=safe(()=>pick.value?savePlaces(state.map.layouts[pick.value]):null);
  actions.append(pick);
  side.append(list,actions);
  card.replaceChildren(drawing.svg,side);
}

// Charts. Each has a frame with ticks and one unit per axis.
function ticksOf(low,high,count=5){
  if(low===high){low-=Math.abs(low)*.05||1;high+=Math.abs(high)*.05||1;}
  const rough=(high-low)/count,power=10**Math.floor(Math.log10(rough)),step=[1,2,5,10].map(size=>size*power).find(size=>size>=rough*.999);
  const ticks=[];
  for(let i=Math.floor(low/step+1e-9);i<=Math.ceil(high/step-1e-9);i++)ticks.push(Number((i*step).toPrecision(12)));
  return ticks;
}
// A chart is drawn as wide as its card, so its text has the size of the page.
const chartWidth=()=>{const page=document.getElementById('page-margin').clientWidth;return page?Math.round(Math.min(1100,Math.max(440,(innerWidth>1050?(page-12)/2:page)-30))):620;};
function chart({width=chartWidth(),height=340,label,xs,ys,xName,yName,xText=String,yText=String,least=0}){
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+width+' '+height,role:'img','aria-label':label,class:'mar-chart'});
  const longest=Math.max(least,...ys.map(value=>yText(value).length)),left=34+longest*7.2,right=width-16,top=14,bottom=height-46;
  const x=value=>left+(value-xs[0])/(xs.at(-1)-xs[0])*(right-left),y=value=>bottom-(value-ys[0])/(ys.at(-1)-ys[0])*(bottom-top);
  const add=(tag,attrs,text)=>{const node=exportSvgNode(tag,attrs,text);svg.append(node);return node;};
  const write=(px,py,text,attrs={})=>add('text',{x:px,y:py,fill:soft,'font-size':12.5,'font-weight':600,'text-anchor':'middle',...attrs},text);
  for(const value of ys){
    add('line',{x1:left,x2:right,y1:y(value),y2:y(value),stroke:grid});
    write(left-7,y(value)+4,yText(value),{'text-anchor':'end'});
  }
  add('line',{x1:left,x2:right,y1:bottom,y2:bottom,stroke:soft});
  write((left+right)/2,height-7,xName,{fill:ink,'font-size':13});
  write(0,0,yName,{fill:ink,'font-size':13,transform:'translate(14 '+(top+bottom)/2+') rotate(-90)'});
  return {svg,add,write,x,y,left,right,top,bottom,ticksX:()=>{for(const value of xs){add('line',{x1:x(value),x2:x(value),y1:bottom,y2:bottom+4,stroke:soft});write(x(value),bottom+18,xText(value));}}};
}
function dot(plot,cx,cy,fill,text,point){
  const node=plot.add('circle',{cx,cy,r:4.5,fill,'fill-opacity':.78,stroke:'#fff','stroke-width':1,class:'mar-dot'});
  explain(node,text);
  if(point)node.addEventListener('click',()=>void openCell(point[0],point[1]));
  return node;
}
const lotTones=()=>lotToneMap(scopedSources());
const pointText=([source,site,level,values],metric)=>waferLabel(sourceOf(source))+' · Site '+site+'\n'+metricOf(metric)[1]+': '+showMetric(metric,values[metric])+' '+metricOf(metric)[2]+(level==null?'':'\n'+targetName()+': '+showLevel(level));
const limitsOf=metric=>state.catalog.specs[metric]??[null,null,null];

function paintTrend(){
  const metric=state.metric,own=state.report.points.filter(point=>point[3][metric]!=null),runs=selectedRows().filter(row=>own.some(point=>point[0]===row.id)).sort((a,b)=>numericOrder(a.lot,b.lot)||waferRunOrder(a,b));
  const host=part('trend');
  if(!own.length)return host.replaceChildren(el('p','No value of this parameter.','fbm-empty'));
  const limits=limitsOf(metric),values=own.map(point=>point[3][metric]),within=limits.filter(value=>value!=null);
  const ys=ticksOf(Math.min(...values,...within),Math.max(...values,...within)),tones=lotTones();
  const plot=chart({width:Math.max(chartWidth(),90+runs.length*30),label:'Trend of '+metricText(metric),xs:[-.5,runs.length-.5],ys,xName:'Wafer',yName:metricText(metric)});
  limits.forEach((limit,i)=>{
    if(limit==null)return;
    plot.add('line',{x1:plot.left,x2:plot.right,y1:plot.y(limit),y2:plot.y(limit),stroke:i===1?soft:limitTone,'stroke-width':1.4,'stroke-dasharray':i===1?'2 4':'7 4'});
    plot.write(plot.right,plot.y(limit)-4,['LSL','Target','USL'][i],{'text-anchor':'end',fill:i===1?soft:limitTone,'font-size':11.5});
  });
  const means=runs.map(row=>{const found=own.filter(point=>point[0]===row.id).map(point=>point[3][metric]);return found.reduce((a,b)=>a+b)/found.length;});
  runs.forEach((row,i)=>{
    if(i&&runs[i-1].lot!==row.lot)plot.add('line',{x1:plot.x(i-.5),x2:plot.x(i-.5),y1:plot.top,y2:plot.bottom,stroke:grid,'stroke-width':2});
    plot.write(plot.x(i),plot.bottom+18,lotWafer(row.wafer),{'font-size':runs.length>40?10:12});
    for(const point of own)if(point[0]===row.id)dot(plot,plot.x(i),plot.y(point[3][metric]),tones.get(row.lot),pointText(point,metric),point);
  });
  for(const lot of new Set(runs.map(row=>row.lot)))plot.add('polyline',{points:runs.map((row,i)=>row.lot===lot?plot.x(i)+','+plot.y(means[i]):'').filter(Boolean).join(' '),fill:'none',stroke:ink,'stroke-width':1.8,'pointer-events':'none'});
  runs.forEach((row,i)=>explain(plot.add('rect',{x:plot.x(i)-6,y:plot.y(means[i])-1.8,width:12,height:3.6,fill:ink}),waferLabel(row)+'\nMean '+showMetric(metric,means[i])+' '+metricOf(metric)[2]));
  if(plot.svg.viewBox.baseVal.width>chartWidth())plot.svg.style.minWidth=plot.svg.viewBox.baseVal.width+'px';
  host.replaceChildren(plot.svg);
}
function paintScatter(){
  const metric=state.metric,own=state.report.points.filter(point=>point[2]!=null&&point[3][metric]!=null),host=part('scatter'),facts=part('fit');
  facts.textContent='';
  if(own.length<3)return host.replaceChildren(el('p',state.mode==='site'&&!Object.keys(state.places).length?'Set the sites on the wafer first.':'Fewer than three sites have both a WAT value and chips with a result.','fbm-empty'));
  const pairs=own.map(point=>[point[3][metric],point[2]]),[xs,levels]=[0,1].map(i=>pairs.map(pair=>pair[i])),tones=lotTones(),{steps}=state.report;
  let ys=ticksOf(Math.min(...levels),Math.max(...levels));
  if(isYield())ys=ys.filter(value=>value<=100);
  else{
    const low=Math.floor(Math.min(...levels)),high=Math.max(low+1,Math.ceil(Math.max(...levels))),every=Math.ceil((high-low)/7);
    ys=[];
    for(let step=low;step<high+every;step+=every)ys.push(Math.min(step,steps.length));
    ys=[...new Set(ys)];
  }
  if(ys.length<2)ys=[ys[0]-1,ys[0]];
  const plot=chart({label:targetName()+' against '+metricText(metric),xs:ticksOf(Math.min(...xs),Math.max(...xs)),ys,xName:metricText(metric),yName:targetName()+(isYield()?' (%)':' (V)'),
    yText:value=>isYield()?String(value):showLevel(value).replace(' V','')});
  plot.ticksX();
  for(const point of own)dot(plot,plot.x(point[3][metric]),plot.y(point[2]),tones.get(sourceOf(point[0]).lot),pointText(point,metric),point);
  const n=pairs.length,mx=xs.reduce((a,b)=>a+b)/n,my=levels.reduce((a,b)=>a+b)/n,size=xs.reduce((sum,x)=>sum+(x-mx)**2,0);
  const {r}=state.report.relations.find(row=>row.metric===metric).all;
  if(r!=null&&size){
    // The line ends at the first and last point, or where it leaves the chart.
    const slope=pairs.reduce((sum,[x,y])=>sum+(x-mx)*(y-my),0)/size,line=x=>my+slope*(x-mx);
    let ends=[Math.min(...xs),Math.max(...xs)];
    if(slope)ends=ends.map(x=>{const y=Math.min(Math.max(line(x),ys[0]),ys.at(-1));return mx+(y-my)/slope;});
    plot.add('line',{x1:plot.x(ends[0]),y1:plot.y(line(ends[0])),x2:plot.x(ends[1]),y2:plot.y(line(ends[1])),stroke:ink,'stroke-width':2,'pointer-events':'none'});
    facts.textContent='n = '+n+' · r = '+r.toFixed(2)+' · R² = '+(r*r).toFixed(2)+(isYield()?' · Slope '+slope.toPrecision(3)+' % per '+(metricOf(metric)[2]||'1'):'');
  }
  host.replaceChildren(plot.svg);
}

// Vmin of the chips around the sites with a low, a middle and a high value of the parameter.
const thirdTones=['#c2541b','#8a8f98','#2f62d9'];
function sigmaAt(share){
  // Inverse of the normal distribution by halving, exact enough for a drawing.
  const below=z=>{
    const t=1/(1+.2316419*Math.abs(z)),tail=Math.exp(-z*z/2)/Math.sqrt(2*Math.PI)*t*(.31938153+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));
    return z>0?1-tail:tail;
  };
  let low=-6,high=6;
  for(let i=0;i<40;i++){const at=(low+high)/2;if(below(at)<share)low=at;else high=at;}
  return (low+high)/2;
}
function paintSpread(){
  const {report,metric}=state;
  part('spread').hidden=isYield();
  if(isYield())return;
  for(const node of part('axis').children){node.classList.toggle('active',node.dataset.axis===state.axis);node.setAttribute('aria-pressed',String(node.dataset.axis===state.axis));}
  part('ecdf-title').textContent=targetName()+' ECDF, FBC1 = '+state.bits+' bit';
  part('ecdf-note').textContent=report.undecided?plural(report.undecided,'chip')+' left out: the address limit hides their Vmin at '+state.bits+' bit.':'';
  const own=report.points.filter(point=>point[4].length&&point[3][metric]!=null).sort((a,b)=>a[3][metric]-b[3][metric]),{steps}=report,sigma=state.axis==='sigma';
  if(own.length<3){part('ecdf').replaceChildren(el('p','Fewer than three sites have chips with a Vmin.','fbm-empty'));}
  else{
    const thirds=[0,1,2].map(i=>own.slice(Math.round(own.length*i/3),Math.round(own.length*(i+1)/3))).map((points,i)=>{
      // A chip next to two sites of a group counts once.
      const chips=[...new Map(points.flatMap(([source,,,,near])=>near.map(([x,y,level])=>[source+'|'+x+'|'+y,level]))).values()];
      return {name:['Low ','Middle ','High '][i]+showMetric(metric,points[0][3][metric])+' to '+showMetric(metric,points.at(-1)[3][metric]),color:thirdTones[i],n:chips.length,
        shares:steps.map(volt=>chips.filter(level=>level<=steps.indexOf(volt)).length/chips.length)};
    });
    const xs=ticksOf(steps[0],steps.at(-1)),plot=chart({label:targetName()+' ECDF by '+metricText(metric),xs,ys:sigma?[-3,-2,-1,0,1,2,3]:[0,20,40,60,80,100],xName:targetName()+' (V)',yName:sigma?'Chips (σ)':'Chips (%)',xText:value=>value.toFixed(2)});
    plot.ticksX();
    for(const third of thirds){
      const spots=third.shares.map((share,i)=>[steps[i],share]).filter(([,share])=>!sigma||share>0&&share<1).map(([volt,share])=>[volt,share,sigma?Math.max(-3,Math.min(3,sigmaAt(share))):share*100]);
      // Between two tested voltages the ECDF is not known, so the sigma line joins its points and the ECDF rises in steps.
      const line=sigma?spots.map(([volt,,at])=>plot.x(volt)+','+plot.y(at)):spots.flatMap(([volt,,at],i)=>[...(i?[plot.x(volt)+','+plot.y(spots[i-1][2])]:[]),plot.x(volt)+','+plot.y(at)]);
      if(line.length)plot.add('polyline',{points:line.join(' '),fill:'none',stroke:third.color,'stroke-width':2.2});
      for(const [volt,share,at] of spots)explain(plot.add('circle',{cx:plot.x(volt),cy:plot.y(at),r:3.6,fill:third.color}),third.name+' '+metricOf(metric)[2]+'\n'+(share*100).toFixed(1)+'% of '+plural(third.n,'chip')+' at '+volt.toFixed(3).replace(/0$/,'')+' V or lower');
    }
    // The upper left of an ECDF is empty. The names stand there, so that an exported image has them too.
    [metricText(metric),...thirds.map(third=>third.name+' · '+plural(third.n,'chip'))].forEach((text,i)=>plot.write(plot.left+12,plot.top+18+i*18,text,{'text-anchor':'start',fill:i?thirds[i-1].color:ink}));
    part('ecdf').replaceChildren(plot.svg);
  }
  const number=value=>value==null?'—':value.toFixed(2),verdictOf=(entry,name)=>({higher:'Rises with '+name,lower:'Falls as '+name+' rises',unclear:'No relation shown',few:'Not judged'})[entry.result];
  const table=tableOf([[{text:'Parameter',down:2},{text:'μ of the wafers',across:4},{text:'σ of the wafers',across:4}],['n','r','Chance','Result','n','r','Chance','Result']],
    report.shapes.map(row=>[row.name,...[['middle','μ'],['sigma','σ']].flatMap(([key,name])=>[nfmt.format(row[key].n),number(row[key].r),showChance(row[key].chance),verdictOf(row[key],name)])]),'mar-relations');
  for(const row of table.tBodies[0].rows)for(const at of [4,8])if(/^(Rises|Falls)/.test(row.cells[at].textContent))row.cells[at].className='mar-found';
  const volts=value=>value==null?'—':(value*1000).toFixed(1);
  part('shapes').replaceChildren(table);
  // One column per wafer on the page, one row per wafer in Excel.
  const heads=['Wafer','Chips','Vmin μ (mV)','Vmin σ (mV)'],rows=report.spread.map(([source,n,middle,deviation])=>[waferLabel(sourceOf(source)),nfmt.format(n),volts(middle),volts(deviation)]);
  state.spreadRows=[heads,...rows];
  part('spread-wafers').replaceChildren(tableOf([[heads[0],...rows.map(row=>row[0])]],[1,2,3].map(at=>[heads[at],...rows.map(row=>row[at])])));
}

// Wafer maps of one parameter, all on one scale, in the colors of Maps.
const ramp=Array.from({length:7},(_,i)=>mapPalette[Math.round(i*8/6)]);
function paintMaps(){
  const metric=state.metric,unit=metricOf(metric)[2],host=part('maps'),shown=state.maps.filter(map=>map.sites.length),values=state.report.points.map(point=>point[3][metric]).filter(value=>value!=null);
  const low=Math.min(...values),high=Math.max(...values),level=value=>high>low?Math.min(ramp.length-1,Math.floor((value-low)/(high-low)*ramp.length)):3;
  const levels=new Map(state.report.points.map(([source,site,target])=>[source+'|'+site,target]));
  const wide=host.clientWidth||document.getElementById('page-margin').clientWidth||1200,fit=mapFit(shown.map(map=>map.dies)),columns=Math.max(1,Math.min(fit.across,Math.floor((wide+14)/(fit.least+14))));
  host.style.gridTemplateColumns='repeat('+columns+',minmax(0,1fr))';
  // One die size for all wafers. It leaves room for the longest value.
  const spans=shown.filter(map=>map.dies.length).map(map=>Math.max(...map.dies.map(die=>die[0]))-Math.min(...map.dies.map(die=>die[0]))+1);
  const step=Math.max(26,Math.min(56,Math.floor((Math.floor((wide+14)/columns)-80)/Math.max(1,...spans))));
  const info=el('div',null,'wm-totals'),scale=el('div',null,'wm-ramp'),ends=el('div'),swatches=el('div'),edge=at=>showMetric(metric,low+(high-low)*at/ramp.length);
  info.append(el('strong',plural(new Set(shown.map(map=>sourceOf(map.source).lot)).size,'lot')+' · '+plural(shown.length,'wafer')),el('span',plural(values.length,'WAT site')));
  ends.append(el('b',values.length?edge(0):'—'),el('span','Shared scale · '+metricText(metric)),el('b',values.length?edge(ramp.length):'—'));
  for(const [i,color] of (high>low?ramp:ramp.slice(3,4)).entries()){
    const swatch=el('i');swatch.style.background=color;swatch.title=high>low?edge(i)+' to '+edge(i+1):edge(0);swatches.append(swatch);
  }
  scale.append(ends,swatches);
  part('legend').replaceChildren(info,scale,chartLegend(['No WAT','Not calculated'],[bare,'#a6b1ba']),part('map-tools'));
  host.replaceChildren(...shown.map(map=>{
    const row=sourceOf(map.source),card=el('article',null,'card wm-tile'),head=el('div',null,'wm-tile-head'),title=el('div');
    title.append(el('strong',waferLabel(row)),el('span',stageText(lotStageLabel(row))));
    head.append(title);
    card.append(head);
    const at=new Map(),off=[],own=[];
    for(const site of map.sites){
      const value=site.result?state.report.points.find(point=>point[0]===map.source&&point[1]===site.site)?.[3][metric]:null;
      if(value!=null)own.push(value);
      if(!site.chips.length)off.push(site.site);
      for(const chip of site.chips)at.set(String(chip),{site,value});
    }
    own.sort((a,b)=>a-b);
    const stats=el('div',null,'wm-stats'),middle=own.length/2,median=own.length?(own[Math.floor(middle-.5)]+own[Math.floor(middle)])/2:null;
    for(const [name,value] of [['Median'+(unit?' · '+unit:''),median],['Min',own[0]],['Max',own.at(-1)]]){
      const item=el('div');item.append(el('span',name),el('b',showMetric(metric,value)));stats.append(item);
    }
    card.append(stats);
    if(!at.size||!map.dies.length){card.append(el('p',state.mode==='site'?'No site is set on this wafer.':'No WAT point has a chip of this wafer.','wm-readout'));return card;}
    const drawing=waferDrawing(map.dies,waferLabel(row)+' '+metricText(metric),die=>{
      const found=at.get(String(die));
      if(!found)return {fill:bare,tip:'X '+die[0]+' · Y '+die[1]};
      return {fill:found.value==null?'#a6b1ba':ramp[level(found.value)],text:found.value==null?null:showMetric(metric,found.value),run:()=>void openCell(map.source,found.site.site),
        tip:'Site '+found.site.site+' · X '+die[0]+' · Y '+die[1]+'\n'+metricOf(metric)[1]+': '+showMetric(metric,found.value)+' '+unit+'\n'+targetName()+': '+showLevel(levels.get(map.source+'|'+found.site.site))};
    },step),pane=el('div',null,'wm-pane');
    pane.append(drawing.svg);
    card.append(pane,el('div',off.length?'Without a chip: Site '+off.slice(0,12).join(', ')+(off.length>12?' and '+(off.length-12)+' more':''):plural(own.length,'WAT site'),'wm-readout'));
    return card;
  }));
}

function tableOf(heads,rows,className=''){
  const table=el('table',null,'fbm-table '+className),head=table.createTHead(),body=table.createTBody();
  for(const names of heads){
    const row=head.insertRow();
    for(const name of names)row.append(typeof name==='string'?el('th',name):Object.assign(el('th',name.text),{colSpan:name.across??1,rowSpan:name.down??1}));
  }
  for(const cells of rows){
    const row=body.insertRow();
    cells.forEach((value,i)=>{const cell=el(i?'td':'th');cell.append(value??'—');row.append(cell);});
  }
  return table;
}
function chooseMetric(metric){
  state.metric=metric;
  keep();
  paintMetric();
}
function paintMetric(){
  lotOptions(part('metric'),state.report.summary.map(row=>[row.metric,metricText(row.metric)]),state.metric);
  state.metric=part('metric').value;
  for(const row of part('stats').querySelectorAll('tbody tr'))row.setAttribute('aria-selected',String(row.dataset.metric===state.metric));
  paintTrend();
  paintScatter();
  paintSpread();
  paintMaps();
}
function paintSummary(){
  const rows=state.report.summary;
  const table=tableOf([['Parameter','Unit','N','Mean','Median','σ','σ within wafer','σ of wafer means','Min','Max','LSL','Target','USL','Out of spec','Cpk','Ppk']],rows.map(row=>{
    const number=value=>show(value,row.unit),limits=row.limits.map((limit,i)=>{
      if(!state.edit)return limit==null?'—':String(limit);
      const input=el('input');
      Object.assign(input,{type:'number',step:'any',value:limit??''});
      input.dataset.limit=row.metric+' '+i;
      input.setAttribute('aria-label',['LSL','Target','USL'][i]+' of '+row.name);
      return input;
    });
    const name=button(row.name,()=>chooseMetric(row.metric));
    name.title='Show the charts of '+row.name;
    return [name,row.unit||'—',nfmt.format(row.n),number(row.mean),number(row.median),number(row.sigma),number(row.inside),number(row.between),number(row.min),number(row.max),...limits,
      row.out==null?'—':nfmt.format(row.out),row.cpk==null?'—':row.cpk.toFixed(2),row.ppk==null?'—':row.ppk.toFixed(2)];
  }),'mar-stats');
  [...table.tBodies[0].rows].forEach((row,i)=>{row.dataset.metric=rows[i].metric;if(rows[i].out)row.cells[13].className='mar-out';});
  part('stats').replaceChildren(table);
  editLimits.textContent=state.edit?'Save limits':'Edit limits';
}
async function toggleLimits(){
  if(!state.edit){state.edit=true;paintSummary();paintMetric();return;}
  const specs={...state.catalog.specs};
  for(const input of part('stats').querySelectorAll('input')){
    if(!input.validity.valid)throw new Error('Enter the limits as numbers.');
    const [metric,place]=input.dataset.limit.split(' ');
    specs[metric]=[...(specs[metric]??[null,null,null])];
    specs[metric][place]=input.value===''?null:Number(input.value);
  }
  state.catalog.specs=(await api('wat-specs-save',{specs})).specs;
  state.edit=false;
  await update();
}
const verdict=result=>({higher:'Rises with '+targetName(),lower:'Falls as '+targetName()+' rises',unclear:'No relation shown',few:'Not judged'})[result];
function paintRelations(){
  const number=value=>value==null?'—':value.toFixed(2),questions=[['wafers','Between wafers'],['places','Between sites'],['local','Within wafer and site']];
  const table=tableOf([[{text:'Parameter',down:2},{text:'All sites together',across:3},...questions.map(([,text])=>({text,across:4}))],
    ['n','r','R²',...questions.flatMap(()=>['n','r','Chance','Result'])]],
    state.report.relations.map(row=>[row.name,nfmt.format(row.all.n),number(row.all.r),number(row.all.r==null?null:row.all.r**2),
      ...questions.flatMap(([key])=>{const own=row[key];return [nfmt.format(own.n),number(own.r),showChance(own.chance),verdict(own.result)];})]),'mar-relations');
  for(const row of table.tBodies[0].rows)for(const at of [7,11,15])if(/^(Rises|Falls)/.test(row.cells[at].textContent))row.cells[at].className='mar-found';
  part('relations').replaceChildren(table);
  part('relation-title').textContent='Relation to '+targetName();
}
function paintZones(){
  part('zones').replaceChildren(tableOf([['Zone','WAT sites','Read SNM median (mV)','Write trip median (mV)','Chips',isYield()?'Yield':targetName()+' μ (mV)']],
    state.report.zones.map(zone=>[zone.name,nfmt.format(zone.sites),show(zone.rsnm,'mV'),show(zone.trip,'mV'),nfmt.format(zone.chips),isYield()?showLevel(zone.target):show(zone.target==null?null:zone.target*1000,'mV')])));
}

// The cell: butterfly of one site, and what the typical cell depends on.
async function openCell(source,site){
  hideTip();
  state.focus={source,site};
  await loadCell();
  part('cell').scrollIntoView({block:'nearest'});
}
const loadCell=safe(async()=>{
  const token=++state.cellRevision,{source,site}=state.focus,found=await api('wat-cell',{source,site,mode:state.mode,model:state.model});
  if(token!==state.cellRevision)return;
  state.cell=found;
  paintCell();
});
function paintButterfly(){
  const {vdd,read,hold}=state.cell,side=440,left=52,top=12,size=side-left-16,label='Butterfly curves';
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+side+' '+(side-8),role:'img','aria-label':label,class:'mar-chart mar-square'});
  const x=volts=>left+volts/vdd*size,y=volts=>top+size-volts/vdd*size,add=(tag,attrs,text)=>svg.append(exportSvgNode(tag,attrs,text));
  const write=(px,py,text,attrs={})=>add('text',{x:px,y:py,fill:soft,'font-size':12.5,'font-weight':600,'text-anchor':'middle',...attrs},text);
  for(const volts of ticksOf(0,vdd).filter(value=>value<=vdd+1e-9)){
    add('line',{x1:x(volts),x2:x(volts),y1:top,y2:top+size,stroke:grid});
    add('line',{x1:left,x2:left+size,y1:y(volts),y2:y(volts),stroke:grid});
    write(x(volts),top+size+17,volts);write(left-7,y(volts)+4,volts,{'text-anchor':'end'});
  }
  add('rect',{x:left,y:top,width:size,height:size,fill:'none',stroke:soft});
  write(left+size/2,top+size+37,'Node Q (V)',{fill:ink,'font-size':13});
  write(0,0,'Node QB (V)',{fill:ink,'font-size':13,transform:'translate(14 '+(top+size/2)+') rotate(-90)'});
  for(const [own,color,dash] of [[hold,'#8ca1b4','5 4'],[read,'#2f62d9',null]]){
    const last=own.curve.length-1,points=own.curve.map((out,i)=>[i/last*vdd,out]);
    for(const line of [points,points.map(([a,b])=>[b,a])])add('polyline',{points:line.map(([a,b])=>x(a).toFixed(1)+','+y(b).toFixed(1)).join(' '),fill:'none',stroke:color,'stroke-width':dash?1.6:2.4,...(dash?{'stroke-dasharray':dash}:{})});
  }
  if(read.side>0){
    const [a,b]=read.corner,length=read.side/vdd*size;
    // Both eyes are alike, because the cell has one PU, PG and PD.
    for(const [cx,cy] of [[a,b],[b,a]])add('rect',{x:x(cx),y:y(cy)-length,width:length,height:length,fill:'#c2541b','fill-opacity':.18,stroke:'#c2541b','stroke-width':1.6});
  }
  part('butterfly').replaceChildren(svg);
}
function paintCell(){
  const {source,site}=state.focus,row=sourceOf(source),found=state.maps.find(map=>map.source===source)?.sites.find(own=>own.site===site);
  part('cell').hidden=!found?.result;
  if(!found?.result)return;
  const {result,devices}=found,key=(color,text)=>{const item=el('span'),mark=el('i',null,'fbm-key');mark.style.background=color;item.append(mark,text);return item;};
  part('cell-label').textContent=waferLabel(row)+' · Site '+site+(found.chips.length?' · '+found.chips.slice(0,4).map(([x,y])=>'X'+x+' Y'+y).join(', ')+(found.chips.length>4?' …':''):'')+' · Cell VDD '+state.cell.vdd+' V';
  paintButterfly();
  part('cell-legend').replaceChildren(key('#2f62d9','Read'),key('#8ca1b4','Hold'),key('#c2541b','Read SNM square'));
  const list=[['Read SNM',result.rsnm>0?show(result.rsnm,'mV')+' mV':'0, the cell flips while it is read'],['Hold SNM',show(state.cell.hold.side*1000,'mV')+' mV'],
    ['Write trip',result.trip==null?'No write above −VDD/2':show(result.trip,'mV')+' mV'+(result.trip<0?', needs a negative bit line':'')],
    ['PD/PG (β)',result.cr.toFixed(2)],['PG/PU (γ)',result.pr.toFixed(2)]];
  const values=tableOf([['Result','Value']],list),swings=result.swing.map(([value,from])=>value.toFixed(0)+(from==='Ioff'?'':' ＊'));
  const parts=tableOf([['Device','Vt (mV)','Idsat (µA)','Ioff (pA)','Swing (mV/dec)']],['PU','PG','PD'].map((name,i)=>{
    const [vt,idsat,ioff]=devices[i];
    return [name,show(vt*1000,'mV'),show(idsat),show(ioff==null?null:ioff*1e6),swings[i]];
  }));
  part('cell-values').replaceChildren(values);
  part('cell-devices').replaceChildren(parts,...swings.some(text=>text.includes('＊'))?[el('p','＊ Swing of the model, because Ioff is missing or gives no possible swing.')]:[]);
}
function paintTypical(){
  const own=state.report.typical;
  part('typical').hidden=!own;
  if(!own)return;
  const signed=value=>value==null?'—':(value>0?'+':value<0?'−':'')+Math.abs(value).toFixed(1);
  part('changes').replaceChildren(tableOf([['Device','Change','Read SNM (mV)','Write trip (mV)']],own.changes.map(([device,change,rsnm,trip])=>[device,change,signed(rsnm),signed(trip)])));
  const both=own.sweep.flatMap(row=>row.slice(1)).filter(value=>value!=null),volts=own.sweep.map(row=>row[0]);
  const plot=chart({label:'Margins by cell VDD',xs:volts,ys:ticksOf(Math.min(0,...both),Math.max(...both)),xName:'Cell VDD (V)',yName:'Typical cell (mV)',xText:value=>value.toFixed(1)});
  plot.ticksX();
  [['#2f62d9','Read SNM'],['#c2541b','Write trip']].forEach(([color,name],i)=>{
    const points=own.sweep.filter(row=>row[i+1]!=null);
    plot.add('polyline',{points:points.map(row=>plot.x(row[0])+','+plot.y(row[i+1])).join(' '),fill:'none',stroke:color,'stroke-width':2.2});
    for(const row of points)explain(plot.add('circle',{cx:plot.x(row[0]),cy:plot.y(row[i+1]),r:4,fill:color}),name+' at '+row[0]+' V: '+show(row[i+1],'mV')+' mV');
    plot.write(plot.left+12,plot.top+14+i*17,name,{'text-anchor':'start',fill:color});
  });
  part('sweep').replaceChildren(plot.svg);
}

function paintReport(){
  const {counts}=state.report;
  const facts=[plural(counts.sites,'WAT site'),counts.empty&&plural(counts.empty,'site')+' without a Vt or Idsat',counts.off&&plural(counts.off,'site')+' without a chip',
    counts.unread&&plural(counts.unread,'cell')+' flip while read',counts.stuck&&plural(counts.stuck,'cell')+' need a negative bit line'];
  status(facts.filter(Boolean).join(' · '));
  part('result').hidden=false;
  paintSummary();
  paintMetric();
  paintRelations();
  paintZones();
  paintTypical();
}
function paintWat(){
  const {wat,alone,double}=state.catalog,sites=wat.reduce((sum,row)=>sum+row[2],0);
  part('wat').textContent=!wat.length?'No WAT imported yet.':'WAT: '+plural(wat.length,'wafer')+', '+plural(sites,'site')+
    (alone.length?' · without Raw Data: '+alone.slice(0,6).map(([lot,wafer])=>lot+' '+lotWafer(wafer)).join(', ')+(alone.length>6?' and '+(alone.length-6)+' more':''):'')+
    (double.length?' · left out, in two Lot IDs: '+double.map(([lot,wafer])=>lot+' '+lotWafer(wafer)).join(', '):'');
}
async function update(){
  const revision=++state.revision;
  ++state.cellRevision;
  hideTip();
  const stop=(text,error)=>{part('result').hidden=true;state.report=null;status(text,error);};
  try{
    paintFilters();
    paintSettings();
    paintWat();
    const rows=selectedRows();
    const lots=[...new Set(scopedSources().filter(row=>state.lots.has(row.lot)).map(row=>row.realLot))];
    const chosen=new Set(rows.flatMap(row=>[lotPrefix(row.realLot),lotPrefix(row.realLot)+'|'+Number(row.wafer)]));
    if(!chosen.has(state.place))state.place='';
    // Before a Lot is chosen, the default map is shown on the dies of the first one.
    const shown=lots.length?lots:scopedSources().map(row=>row.realLot).sort(numericOrder).slice(0,1);
    const map=await api('wat-site-map',{lots:shown,...placeQuery(state.place)});
    if(revision!==state.revision)return;
    Object.assign(state,{map,places:map.sites,dies:map.dies,sample:lots.length?'':lotPrefix(shown[0]??'')});
    paintSites();
    if(!scopedSources().length)return stop('Import Raw Data into the Database first.');
    if(!state.catalog.wat.length)return stop((Object.keys(state.places).length?'The site positions are ready. ':'You can set the site positions now. ')+'Import the WAT file with the Vt, Idsat (or Ion) and Ioff of PU, PG and PD.');
    if(!rows.length)return stop(pickHint);
    const known=new Set(state.catalog.wat.map(([lot,wafer])=>lot+'|'+wafer)),ids=rows.filter(row=>known.has(lotPrefix(row.realLot)+'|'+Number(row.wafer))).map(row=>row.id);
    if(!ids.length)return stop('The selected wafers have no WAT.');
    const query={mode:state.mode,model:state.model};
    const maps=[];
    for(let i=0;i<ids.length;i+=5){
      status('');progress('Calculating the cells',i,ids.length);
      maps.push(...(await api('wat-margins',{...query,ids:ids.slice(i,i+5)})).wafers);
      if(revision!==state.revision)return;
    }
    if(!isYield()){
      const missing=(await api('vmin-prepare',{monitor:state.target})).ids.filter(id=>ids.includes(id));
      for(let i=0;i<missing.length;i+=3){
        if(revision!==state.revision)return;
        progress('Reading Fail Addresses',i,missing.length);
        await api('vmin-prepare',{monitor:state.target,ids:missing.slice(i,i+3)});
      }
    }
    const report=await api('wat-report',{...query,ids,target:state.target,bits:state.bits,reach:state.reach,zones:zoneQuery()});
    if(revision!==state.revision)return;
    Object.assign(state,{maps,report});
    if(!report.summary.length)return stop('No site has a Vt and an Idsat of every device.',true);
    paintReport();
    const first=maps.flatMap(map=>map.sites.filter(site=>site.result).map(site=>({source:map.source,site:site.site})));
    if(!first.some(own=>own.source===state.focus?.source&&own.site===state.focus.site))state.focus=first[0];
    await loadCell();
  }catch(error){
    s.shown.delete('margin');
    if(revision===state.revision)stop(error.message,true);
  }
}

// Settings
part('scope').onchange=()=>{state.lots.clear();state.wafers.clear();void update();};
for(const node of part('mode').children)node.onclick=()=>{state.mode=node.dataset.mode;keep();void update();};
part('target').onchange=()=>{state.target=part('target').value;keep();void update();};
part('place').onchange=()=>{state.place=part('place').value;void update();};
part('reach').onchange=()=>{state.reach=Number(part('reach').value);keep();void update();};
part('bits').onchange=()=>{
  const field=part('bits');
  if(!field.checkValidity()||field.value===''){field.value=state.bits;return;}
  state.bits=Number(field.value);keep();void update();
};
for(const node of part('axis').children)node.onclick=()=>{state.axis=node.dataset.axis;keep();paintSpread();};
part('metric').onchange=()=>chooseMetric(part('metric').value);
for(const key of Object.keys(usualModel)){
  const field=part('model-'+key);
  field.onchange=()=>{
    state.model[key]=field.type==='checkbox'?field.checked:field.value===''?null:Number(field.value);
    keep();void update();
  };
}
part('model-default').onclick=()=>{
  const {wpu,wpg,wpd}=state.model;
  Object.assign(state.model,usualModel,{wpu,wpg,wpd});keep();void update();
};
async function importWat(paths){
  if(!paths.length)return;
  const found=await api('wat-import',{paths});
  notice('Imported WAT: '+found.lots.join(', ')+' · '+plural(found.wafers,'wafer')+' · '+plural(found.sites,'site')+(found.notes.length?' · '+found.notes.join(' '):''));
  await refresh();
}
part('import').onclick=safe(async()=>importWat((await api('pick',{kind:'wat'})).paths??[]));
part('demo').onclick=safe(async()=>importWat((await api('wat-demo',{})).paths));

// Exports show what is on screen.
const contextText=()=>(state.mode==='site'?'By site':'Mapping')+' · Cell VDD '+(state.model.vdd??.9)+' V · Ion at Vg = Vd = '+(state.model.wat??.9)+' V · typical cell of each site, without mismatch'+(state.mode==='site'&&state.map?.origin==='built-in'?' · site positions: built-in layout, not checked':'');
const file=filename=>({lot_scopes:lotScopes(selectedRows().filter(row=>state.maps.some(map=>map.source===row.id))),category:'WAT Analysis',item:state.mode==='site'?'By site':'Mapping',filename});
const images=(node,title)=>['svg','png'].map(format=>exportButton('Export '+format.toUpperCase(),'Save as '+format.toUpperCase(),()=>{
  if(state.edit)throw new Error('Save the limits first.');
  const own=node(),text=title();
  if(!own)throw new Error('There is nothing to export yet.');
  return exportPageImage(own,text,contextText(),file(text),format);
}));
const sheet=(id,title,heads)=>exportButton('Export Excel','Save this table',()=>{
  if(state.edit)throw new Error('Save the limits first.');
  return saveTables([{name:title(),note:contextText(),heads,rows:sheetTable(part(id).querySelector('table'))}],file(title()));
});
const tableTools=(id,title,heads)=>[...images(()=>part(id).querySelector('table'),title),sheet(id,title,heads)];
const editLimits=button('Edit limits',toggleLimits);
part('stats-tools').append(editLimits,...tableTools('stats',()=>'WAT Summary',1),exportButton('Export sites','Save every site with its WAT, margins and target',()=>{
  const {metrics}=state.catalog,chips=new Map(state.maps.flatMap(map=>map.sites.map(site=>[map.source+'|'+site.site,site.chips])));
  return saveTables([{name:'WAT Sites',note:contextText(),heads:1,rows:[['Lot','Wafer','Site','Chips (X,Y)',...metrics.map(([key])=>metricText(key)),targetName()],
    ...state.report.points.map(([source,site,level,values])=>{
      const row=sourceOf(source);
      return [row.lot,lotWafer(row.wafer),site,chips.get(source+'|'+site).map(([x,y])=>'('+x+','+y+')').join(' ')||'—',...metrics.map(([key])=>values[key]??'—'),showLevel(level)];
    })]}],file('WAT Sites'));
}));
part('relation-tools').append(...tableTools('relations',()=>'Relation to '+targetName(),2));
part('zone-tools').append(...tableTools('zones',()=>'Margins by Zone',1));
part('trend-tools').append(...images(()=>part('trend').querySelector('svg'),()=>'Trend '+metricOf(state.metric)[1].replace('/','-')));
part('scatter-tools').append(...images(()=>part('scatter').querySelector('svg'),()=>targetName()+' and '+metricOf(state.metric)[1].replace('/','-')));
part('ecdf-tools').append(...images(()=>part('ecdf').querySelector('svg'),()=>targetName()+' ECDF by '+metricOf(state.metric)[1].replace('/','-')),
  exportButton('Export Excel','Save both tables',()=>saveTables([sheetTable(part('shapes').querySelector('table')),state.spreadRows].map((rows,i)=>({name:['Relation to μ and σ','Vmin of the Wafers'][i],note:contextText()+' · '+targetName()+', FBC1 = '+state.bits+' bit',heads:2-i,rows})),file(targetName()+' Distribution'))));
part('map-tools').append(...images(()=>part('maps'),()=>'Wafer Maps '+metricOf(state.metric)[1].replace('/','-')));
part('cell-tools').append(...images(()=>part('butterfly').querySelector('svg'),()=>'Butterfly '+waferLabel(sourceOf(state.focus.source))+' Site '+state.focus.site));
part('changes-tools').append(...tableTools('changes',()=>'Margin Sensitivity',1));
part('sweep-tools').append(...images(()=>part('sweep').querySelector('svg'),()=>'Margins by Cell VDD'));

async function refresh(){
  const token=++state.revision;
  try{
    const [catalog]=await Promise.all([api('wat-catalog',{}),loadLotSplits()]);
    if(token!==state.revision)return;
    for(const row of catalog.sources)Object.assign(row,{realLot:row.lot,lot:lotName(row)});
    const previous=scope();
    Object.assign(state,{catalog,edit:false});
    lotOptions(part('scope'),[...new Set(catalog.sources.map(row=>row.scope))].sort(numericOrder).map(name=>[name,stageMenuText(name)]),previous);
    if(scope()!==previous){state.lots.clear();state.wafers.clear();}
    await update();
  }catch(error){
    s.shown.delete('margin');
    if(token===state.revision)status(error.message,true);
  }
}
addEventListener('scroll',hideTip,true);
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
