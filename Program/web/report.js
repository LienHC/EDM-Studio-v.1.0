// Report: one PowerPoint file of the chosen wafers. wafer_report.py makes every slide from the results of the other pages.
const refreshReport=(()=>{
'use strict';
const part=id=>document.getElementById('report-'+id);
const sections=[['yield','Yield and loss'],['maps','Wafer maps'],['tree','Fail Tree'],['chain','Data chain and sweep check'],['correlation','Function and Monitor correlation'],['vmin','Vmin'],['split','Split table and recipe effects'],['wafers','Table of all wafers']];
const saved=(()=>{try{return JSON.parse(pageStore.get('studio.reportSections'))??[];}catch{return [];}})();
const state={catalog:null,lots:new Set(),wafers:new Set(),ready:new Set(),left:new Set(Array.isArray(saved)?saved:[]),revision:0,making:false};
const scope=()=>part('scope').value;
const scopedSources=()=>(state.catalog?.sources??[]).filter(row=>row.scope===scope()).sort(waferRunOrder);
const selectedRows=()=>scopedSources().filter(row=>state.lots.has(row.lot)&&state.wafers.has(row.id));
const plural=(count,word)=>nfmt.format(count)+' '+word+(count===1?'':'s');
function status(text,error=false){
  part('status').textContent=text;
  part('status').classList.toggle('vm-error',error);
}
function paintFilters(){
  const rows=scopedSources(),cards=new Map(rows.map(row=>[row.lot,row])),lots=[...cards.keys()].sort(numericOrder);
  paintRunPicker('report',lots.map((lot,i)=>({...cards.get(lot),tone:lotTone(i)})),lot=>rows.filter(row=>row.lot===lot),state,update);
}
part('sections').append(...sections.map(([key,name])=>{
  const label=el('label'),box=el('input');
  box.type='checkbox';
  box.value=key;
  box.checked=!state.left.has(key);
  box.onchange=()=>{
    state.left[box.checked?'delete':'add'](key);
    pageStore.set('studio.reportSections',JSON.stringify([...state.left]));
  };
  label.append(box,' '+name);
  return label;
}));
// A new choice needs a new report, so the old result goes.
async function update(){
  state.revision++;
  paintFilters();
  part('result').hidden=true;
  if(state.making)return;
  part('create').disabled=!selectedRows().length;
  status(!scopedSources().length?'Import Raw Data into the Database first.':selectedRows().length?'':pickHint);
}
async function create(){
  if(s.busy)throw new Error('Wait for the current operation to finish.');
  const rows=selectedRows(),limits=failureRules(),stop=hardStop(),revision=state.revision,stamp=s.stamp;
  if(!rows.length)return;
  state.making=true;
  part('create').disabled=true;
  part('result').hidden=true;
  try{
    // A wafer that was read before is quick, so only the others are counted.
    const key=row=>[row.id,stamp,JSON.stringify(limits)].join('|'),left=rows.filter(row=>!state.ready.has(key(row)));
    for(let i=0;i<left.length;i+=5){
      status('');progress('Reading the wafers',i,left.length);
      await api('report-prepare',{ids:left.slice(i,i+5).map(row=>row.id),limits,stop});
      for(const row of left.slice(i,i+5))state.ready.add(key(row));
    }
    status('');progress('Making the slides');
    const title=part('title').value.trim(),lots=[...new Set(rows.map(row=>row.lot))];
    const result=await api('report-create',{ids:rows.map(row=>row.id),limits,stop,title,sections:sections.map(([key])=>key).filter(key=>!state.left.has(key)),
      lot_scopes:lotScopes(rows),category:'Report',item:'PowerPoint',filename:title||'Report '+lots.slice(0,3).join(' ')+(lots.length>3?' and '+(lots.length-3)+' more':'')});
    await showSaved(result);
    status('Saved '+plural(result.slides,'slide')+' of '+plural(rows.length,'wafer')+'.');
    if(revision!==state.revision)return;
    part('findings').replaceChildren(...result.findings.map(text=>el('li',text)));
    part('path').textContent=result.paths.length>1?result.path+' and '+plural(result.paths.length-1,'other Lot folder'):result.path;
    part('result').hidden=false;
  }catch(error){
    status(error.message,true);
  }finally{
    state.making=false;
    part('create').disabled=!selectedRows().length;
  }
}
part('create').onclick=safe(create);
part('scope').onchange=()=>{state.lots.clear();state.wafers.clear();void update();};
async function refresh(){
  const token=++state.revision;
  try{
    const [catalog]=await Promise.all([api('fail-catalog'),loadLotSplits()]);
    if(token!==state.revision)return;
    for(const row of catalog.sources)Object.assign(row,{realLot:row.lot,lot:lotName(row)});
    const previous=scope();
    state.catalog=catalog;
    lotOptions(part('scope'),[...new Set(catalog.sources.map(row=>row.scope))].sort(numericOrder).map(name=>[name,stageMenuText(name)]),previous);
    if(scope()!==previous){state.lots.clear();state.wafers.clear();}
    await update();
  }catch(error){
    s.shown.delete('report');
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
