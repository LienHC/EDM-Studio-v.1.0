// Similar Wafers: every wafer in the Lot Database whose readings stand out in the same area as on a chosen wafer.
const analysisState={
  page:'analysis',query:null,item:null,found:null,result:null,order:[],pins:[],revision:0,resetId:'an-reset-order',
  unit:()=>analysisState.item.unit,
  host:()=>$('an-view'),
  put(...nodes){put('an-view',...nodes);},
  rows:()=>analysisState.found.wafers.filter(row=>row.match||row.id===analysisState.found.source)
};
// The wafer next to the simulated wafer, or the only one on screen.
function similarReference(page){
  const tiles=zoneRefs[page].tiles();
  return tiles.find(([key])=>key===zoneRefs[page].key)??(tiles.length===1?tiles[0]:undefined);
}
function similarButton(page){
  const box=el('div',null,'zone-similar'),button=el('button','Find similar wafers →','primary');
  button.type='button';
  button.onclick=safe(()=>findSimilarWafers(page));
  box.append(button,el('span',null,'zone-hint'));
  updateSimilarButton(page,box);
  return box;
}
function updateSimilarButton(page,box=$('page-'+page).querySelector('.zone-similar')){
  if(!box)return;
  const reference=similarReference(page),drawn=!!zoneQuery();
  box.firstChild.disabled=!reference||!drawn;
  box.lastChild.textContent=!drawn?'Draw an area first.':!reference?'Choose a wafer to compare first.':reference[1].replace(/\s+/g,' ');
}
async function findSimilarWafers(page){
  const reference=similarReference(page),zones=zoneQuery();
  if(!reference||!zones)return;
  // Areas without dies are left out by the calculation, so the active one can move up.
  const drawn=zoneState.areas.slice(0,zoneArea).filter(area=>area.length).length;
  const common={page,zones:structuredClone(zones),zone:zones.mode==='custom'&&zoneState.areas[zoneArea]?.length?drawn:null,direction:null};
  if(page==='vmin'){
    // The key of a Vmin map is the wafer, a colon and the Monitor.
    const [,source,monitor]=reference[0].match(/^(\d+):(.*)$/s),bits=refreshVmin.bits(),only=refreshVmin.only();
    analysisState.query={...common,source:Number(source),kind:'VMIN',monitor,bits,only};
    analysisState.item={heading:refreshVmin.shortMonitor(monitor)+' · '+bits+' bit Vmin'+refreshVmin.typesText(only),unit:'V'};
  }else{
    const {result}=dbMap;
    analysisState.query={...common,source:Number(reference[0]),tno:result.tno,kind:result.kind};
    analysisState.item={heading:result.heading,folders:result.folders,unit:$('db-unit').value||result.results.find(row=>row.unit)?.unit||''};
  }
  analysisState.order=[];analysisState.pins=[];
  s.shown.delete('analysis');
  await navigate('analysis');
  scrollTo(0,0);
}
async function refreshAnalysis(){
  const rev=++analysisState.revision,{query}=analysisState;
  Object.assign(analysisState,{found:null,result:null});
  $('an-head').hidden=true;
  const note=text=>analysisState.put(el('p',text,'card empty'));
  if(!query)return note('Start with Find similar wafers on Wafer Maps or Vmin info.');
  const vmin=query.page==='vmin';
  try{
    if(vmin){
      const {ids}=await api('vmin-prepare',{monitor:query.monitor});
      for(let i=0;i<ids.length;i+=3){
        if(rev!==analysisState.revision)return;
        note('Reading Fail Addresses. Each wafer is read only once.');progress('Reading Fail Addresses',i,ids.length);
        await api('vmin-prepare',{monitor:query.monitor,ids:ids.slice(i,i+3)});
      }
      if(rev!==analysisState.revision)return;
    }
    note('Comparing every wafer in the Lot Database…');progress('Comparing the wafers');
    const found=await api('similar-wafers',query);
    if(rev!==analysisState.revision)return;
    analysisState.found=found;
    // The chosen area and direction stay when the page is calculated again.
    Object.assign(query,{zone:found.zone,direction:found.direction});
    paintAnalysisHead();
    const area=found.names[found.zone],lots=Object.fromEntries(Object.entries(found.lots).map(([lot,dies])=>[lot,new Map(dies.map(([x,y,side])=>[x+','+y,side]))]));
    const zones={names:[area,'Outside'],lots},rows=analysisState.rows(),reference=rows[0],similarTo='Similar to '+lotPrefix(reference.lot)+' '+lotWafer(reference.wafer);
    const label=similarTo+' · '+area+' '+found.direction+' than outside';
    if(vmin){
      const maps=[];
      for(const row of rows){
        if(maps.length%5===0)note('Loading maps… '+maps.length+' / '+rows.length);
        const report=await api('vmin-report',{ids:[row.id],bits:query.bits,monitors:[query.monitor],only:query.only});
        if(rev!==analysisState.revision)return;
        maps.push({...report.maps[0],row,bits:query.bits,only:query.only});
      }
      const count=rows.length+(rows.length===1?' wafer':' wafers');
      analysisState.result={maps,zones,label,scope:{lot_scopes:lotScopes([reference]),category:'Vmin',item:refreshVmin.shortMonitor(query.monitor),
        filename:'Vmin '+similarTo+' FBC1 '+query.bits+'bit '+(query.only?failureNames(query.only.types,3).join(', ')+' ':'')+count}};
      refreshVmin.drawSimilar(analysisState);
      return;
    }
    const results=[];
    for(const [i,row] of rows.entries()){
      if(i%10===0)note('Loading maps… '+i+' / '+rows.length);
      const data=await api('wafer-map',{source:row.id,tno:row.tno,kind:query.kind});
      if(rev!==analysisState.revision)return;
      results.push({source:row,...data});
    }
    const {heading,folders}=analysisState.item;
    analysisState.result={results:arrangeMaps(results,analysisState),kind:query.kind,tno:query.tno,heading,
      folders,zones,label,filename:'TNO'+query.tno+' '+similarTo,scopeSources:[reference]};
    drawDbMap(analysisState);
  }catch(error){
    if(rev===analysisState.revision)note(error.message);
    s.shown.delete('analysis');
  }
}
const gapPercent=row=>row.outside?(row.inside/row.outside-1)*100:null;
const signed=value=>value===null?'—':(value>=0?'+':'')+value.toFixed(1)+'%';
function paintAnalysisHead(){
  const {found,query,item}=analysisState,reference=found.wafers[0],host=$('an-head');
  const matches=found.wafers.filter(row=>row.match&&row.id!==found.source).length;
  const title=el('div',null,'an-title'),fields=el('div',null,'picker-fields'),area=el('select'),direction=el('select');
  title.append(el('strong',item.heading+(item.unit?' ('+item.unit+')':'')),
    el('span','Reference '+lotPrefix(reference.lot)+' '+lotWafer(reference.wafer)+(query.page==='vmin'?'':' · TNO'+query.tno)+' · '+testVersionLabel(reference.version)+' '+lotStageLabel(reference)));
  lotOptions(area,found.names.map((name,i)=>[String(i),name]),String(found.zone));
  area.onchange=safe(()=>{Object.assign(query,{zone:Number(area.value),direction:null});return refreshAnalysis();});
  lotOptions(direction,[['higher','Higher than outside'],['lower','Lower than outside']],found.direction);
  direction.onchange=safe(()=>{query.direction=direction.value;return refreshAnalysis();});
  const labelled=(name,node)=>{const label=el('label',name);label.append(node);return label;};
  fields.append(labelled('Area',area),labelled(query.page==='vmin'?'Vmin in the area':'Readings in the area',direction));
  const count=el('p',null,'an-count');
  count.append(el('strong',matches+(matches===1?' similar wafer':' similar wafers')),
    ' · '+(found.wafers.length-1)+' of '+(found.total-1)+' other wafers in the Lot Database compared');
  const back=el('button','← '+labels[query.page],'secondary');
  back.type='button';
  back.dataset.page=query.page;
  title.append(back);
  const nodes=[title,fields,count];
  if(!reference.match)nodes.push(el('p','On the reference wafer itself, this area does not stand out clearly '+(found.direction==='higher'?'as higher.':'as lower.'),'an-warning'));
  if(found.skipped.length){
    const list=el('details',null,'an-skipped'),reasons=new Map();
    for(const row of found.skipped){if(!reasons.has(row.reason))reasons.set(row.reason,[]);reasons.get(row.reason).push(lotPrefix(row.lot)+' '+lotWafer(row.wafer)+' '+lotStageLabel(row));}
    list.append(el('summary',found.skipped.length+' not compared'));
    for(const [reason,wafers] of reasons)list.append(el('p',reason+' ('+wafers.length+'): '+wafers.join(', ')));
    nodes.push(list);
  }
  host.replaceChildren(...nodes);
  host.hidden=false;
}
// Shown on each map and in the exported images.
analysisState.about=source=>{
  const row=source.row??analysisState.found.wafers.find(row=>row.id===source.id);
  return {badge:row.id===analysisState.found.source?'Reference':'',
    text:'Separation '+(row.separation*100).toFixed(0)+'%'+(row.vmin?'':'  ·  Difference '+signed(gapPercent(row)))};
};
analysisState.sheets=()=>{
  const {found,item,query}=analysisState,factor=unitFactors[query.kind]?.[item.unit]||1,unit=item.unit?' ('+item.unit+')':'';
  const about=row=>[lotPrefix(row.lot),lotWafer(row.wafer),lotStageLabel(row),testVersionLabel(row.version)];
  const note=analysisState.result.label+' · '+found.wafers.length+' of '+found.total+' wafers compared';
  const verdict=row=>row.id===found.source?'Reference':row.match?'Similar':'Not similar',separation=row=>({v:row.separation,percent:true,places:1});
  const sides=['area','outside'].map(side=>['Median Vmin','Exact Vmin','No fail','≤ Lowest step','Fail at highest step','Not judged'].map((name,i)=>name+(i?'':' (V)')+' · '+side));
  const volts=value=>value===null?null:{v:value,places:Math.max(2,(String(+value.toFixed(6)).split('.')[1]??'').length)};
  const sheets=[query.page==='vmin'?{name:'Compared Wafers',title:item.heading+' · Compared Wafers',note:note+' · Medians use chips with an exact Vmin',heads:1,rows:[
    ['Lot','Wafer','WT / Stage','Version','Separation','Result',...sides.flat()],
    ...found.wafers.map(row=>[...about(row),separation(row),verdict(row),
      ...row.vmin.flatMap(side=>[volts(side.median),side.exact,side['no-fail'],side.below,side.upper,side.unknown])])]}:{name:'Compared Wafers',title:item.heading+' · Compared Wafers',note,heads:1,rows:[
    ['Lot','Wafer','WT / Stage','Version','TNO','Dies in area','Dies outside','Median in area'+unit,'Median outside'+unit,'Difference','Separation','Result'],
    ...found.wafers.map(row=>{
      const gap=gapPercent(row);
      return [...about(row),row.tno,...row.dies,{v:row.inside*factor,places:1},{v:row.outside*factor,places:1},
        gap===null?null:{v:gap/100,percent:true,places:1},separation(row),verdict(row)];
    })]}];
  if(found.skipped.length)sheets.push({name:'Not Compared',title:item.heading+' · Not Compared',note,heads:1,rows:[['Lot','Wafer','WT / Stage','Version','Reason'],...found.skipped.map(row=>[...about(row),row.reason])]});
  return sheets;
};
