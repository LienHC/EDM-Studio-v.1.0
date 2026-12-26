// Database workspace, using the Studio desktop bridge and chart export controls.
const lotState = {catalog:null,reportTitle:'',reportLines:[],result:null,chart:'box',scale:'linear',request:0,catalogRequest:0,
  lots:[],tones:new Map(),selected:null,waferChoices:new Map(),measurements:new Map(),catalogCache:new Map(),
  timer:null,queued:null,chartBusy:false};
const lotMetric = {PIN:'Pin voltage',CURRENT:'CURRENT',FBC:'FBC',VMIN:'VMIN','FBC by BLK':'FBC by BLK'};
const lotNumber = value => Number(value).toLocaleString('en-US',{maximumSignificantDigits:5});
// Measured values show at most one decimal. Smaller values keep two digits so they never read as 0.
function oneDecimal(value){
  const tiny=value!==0&&Math.abs(value)<.1;
  return Number(value).toLocaleString('en-US',tiny?{maximumSignificantDigits:2}:{maximumFractionDigits:1});
}
// Every number on the compared maps shows the same decimals: none for whole counts, else one.
// Maps of very small values get more, so that most dies keep two digits.
function mapPlaces(results,factor){
  const values=results.flatMap(r=>r.chips||[]).filter(chip=>chip[2]!=null).map(chip=>Math.abs(chip[2]*factor));
  // Values in the millions drop the decimal, so that they still fit in a die.
  if(values.every(Number.isInteger)||values.some(value=>value>=999999.95))return 0;
  const sizes=values.filter(value=>value>0).sort((a,b)=>a-b),middle=sizes[sizes.length>>1];
  return middle<.1?Math.min(12,1-Math.floor(Math.log10(middle))):1;
}
const fixedNumber=(value,places)=>Number(value).toLocaleString('en-US',{minimumFractionDigits:places,maximumFractionDigits:places});
// Voltages in V keep their steps, such as 0.765 V.
const numberFor = unit => unit==='V'?lotNumber:oneDecimal;
const lotWafer = value => '#'+String(value).padStart(2,'0');
// Icon buttons of the Lot and wafer pickers. The name shows on hover.
const pickIcons={
  all:'M3 2.5h10a.5.5 0 0 1 .5.5v10a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5zM5 8.2l2.2 2.2L11 6',
  clear:'M3 2.5h10a.5.5 0 0 1 .5.5v10a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5zM5.7 5.7l4.6 4.6M10.3 5.7l-4.6 4.6',
  fold:'M4 10l4-4 4 4',
  reset:'M3 2.8v3.7h3.7M3.2 6.3a5.2 5.2 0 1 1-.2 3.4',
  split:'M8 14V9.5L3.5 5V2.5M8 9.5 12.5 5V2.5M1.8 4.2 3.5 2.5l1.7 1.7M10.8 4.2l1.7-1.7 1.7 1.7',
};
function iconButton(button,icon,name){
  const svg=exportSvgNode('svg',{viewBox:'0 0 16 16',width:16,height:16,fill:'none',stroke:'currentColor','stroke-width':1.5,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'});
  svg.append(exportSvgNode('path',{d:pickIcons[icon]}));
  button.type='button';
  button.title=name;
  button.setAttribute('aria-label',name);
  button.classList.add('pick-icon');
  button.replaceChildren(svg);
  return button;
}
for(const [id,icon,name] of [['lot-all-lots','all','Select all Lots'],['lot-no-lots','clear','Clear all Lots'],['vm-all-lots','all','Select all Lots'],['vm-clear-lots','clear','Clear all Lots'],
  ['yt-allLots','all','Select all Lots'],['yt-clearLots','clear','Clear all Lots'],['db-all','all','Select all Lots'],['db-none','clear','Clear all Lots'],
  ['fbm-all-lots','all','Select all Lots'],['fbm-clear-lots','clear','Clear all Lots'],
  ['cor-all-lots','all','Select all Lots'],['cor-clear-lots','clear','Clear all Lots'],['mar-all-lots','all','Select all Lots'],['mar-clear-lots','clear','Clear all Lots'],
  ['tree-all-lots','all','Select all Lots'],['tree-clear-lots','clear','Clear all Lots'],
  ['report-all-lots','all','Select all Lots'],['report-clear-lots','clear','Clear all Lots']])
  iconButton($(id),icon,name);
// O and ✕ show what is chosen: ✕ lights up for none, O for all, and a half-filled O for some.
function markChoice(all,clear,chosen,total){
  const some=chosen>0&&chosen<total;
  all.setAttribute('aria-pressed',some?'mixed':String(chosen>0));
  clear.setAttribute('aria-pressed',String(total>0&&!chosen));
  all.title=all.getAttribute('aria-label')+(some?' · '+chosen+' of '+total+' chosen':'');
}
// The 25 wafers of a Lot share one line on every page. Narrow windows leave out the #.
// Longer labels, such as repeated runs, keep the usual lines.
function waferStrip(list){
  const buttons=[...list.children];
  list.classList.add('wafer-list');
  if(!buttons.length||buttons.length>25||buttons.some(button=>!/^#\d\d$/.test(button.textContent)))return list;
  list.classList.add('wafer-strip');
  for(const button of buttons)button.replaceChildren(el('span','#'),button.textContent.slice(1));
  return list;
}
const testVersionLabel = value => value==null?'Version not recorded':value==='Unknown'?'Unknown version':'Ver.'+value;
const lotCardId = (lot,version) => JSON.stringify([lot,version]);
const lotPrefix = value => value.trim().slice(0,6).toUpperCase();
const lotCardTitle = (lot,version) => lot+' · '+testVersionLabel(version);
const lotStageLabel = source => source.wt==null?'STEP '+source.step:'WT'+source.wt;
// The Lots and wafers of every page are chosen here, so they look and work the same everywhere:
// a click turns one on or off, Shift + click keeps only that one, and a Lot opens without wafers.
// Entries: {id,name,title,tone,on,pick(only),every(on),split:[lot,version],runs:[{id,label,title,on,pick(only)}]}. Without runs, the row on screen stays.
const pickerIds={lot:['lot-cards','lot-wafer-cards','lot-wafer-count'],yield:['yt-lots','yt-picks','yt-count'],maps:['db-lots','db-picks','db-count'],
  vmin:['vm-lots','vm-wafers','vm-selection-count'],fbm:['fbm-lots','fbm-wafers','fbm-selection-count'],
  correlation:['cor-lots','cor-wafers','cor-selection-count'],margin:['mar-lots','mar-wafers','mar-selection-count'],tree:['tree-lots','tree-wafers','tree-selection-count'],
  report:['report-lots','report-wafers','report-selection-count']};
const pickHint='Select a Lot, then its wafers.',shownPickers=new Map();
// Lots whose wafers are folded, by name, on all pages at once. They share one line, with the count of their chosen wafers.
const foldedLots=new Set(),foldParts=new Map();
function foldLots(names,fold){
  for(const name of names)foldedLots[fold?'add':'delete'](name);
  for(const page of shownPickers.keys())layPicker(page);
}
function layPicker(page){
  const [,rows,count]=pickerIds[page].map($),items=[...shownPickers.get(page).values()].filter(item=>item.row);
  if(!foldParts.has(page)){
    const all=iconButton(el('button'),'fold','Fold all Lots'),line=el('div',null,'picker-row picker-folded'),list=el('div',null,'picker-list'),name=el('b','Folded');
    name.dataset.name='';
    line.setAttribute('role','group');
    line.setAttribute('aria-label','Folded Lots');
    line.append(name,list);
    const reset=iconButton(el('button'),'reset','Reset chart labels');
    count.after(reset,all);
    foldParts.set(page,{all,line,list,reset});
  }
  const {all,line,list,reset}=foldParts.get(page),folded=items.filter(item=>foldedLots.has(item.lotName)),open=items.filter(item=>!foldedLots.has(item.lotName));
  const put=(host,nodes)=>{
    const keep=new Set(nodes);
    for(const child of [...host.children])if(!keep.has(child))child.remove();
    nodes.forEach((node,i)=>{
      if(host.children[i]!==node)host.insertBefore(node,host.children[i]??null);
    });
  };
  for(const item of folded){
    const {name,tone,runs=[]}=item.entry,chosen=runs.filter(run=>run.on).length;
    if(!item.chip){
      item.chip=el('button',null,'secondary');
      item.chip.type='button';
      item.chip.setAttribute('aria-expanded','false');
      item.chip.onclick=()=>{foldLots([item.lotName],false);item.fold.focus();};
    }
    item.chip.style.setProperty('--accent',tone);
    const label=name+' '+chosen+'/'+runs.length;
    if(item.chip.textContent!==label)item.chip.textContent=label;
    item.chip.title='Show the wafers of '+name+'. '+chosen+' of '+runs.length+' chosen.';
  }
  put(list,folded.map(item=>item.chip));
  put(rows,[...folded.length?[line]:[],...open.map(item=>item.row)]);
  // One Lot has its own button. This one is for many.
  all.hidden=items.length<2;
  all.setAttribute('aria-expanded',String(!!open.length));
  all.title=open.length?'Fold all Lots':'Show all Lots';
  all.setAttribute('aria-label',all.title);
  all.onclick=()=>foldLots(items.map(item=>item.lotName),!!open.length);
  // Chart labels belong to the Database page. The button above is for several Lots or a folded one.
  for(const item of open)paintLabelReset(item.reset,page==='lot'&&hasLabels(item.lotName)?[item.lotName]:[],item.fold);
  const labelled=page==='lot'?[...new Set(items.map(item=>item.lotName))].filter(hasLabels):[];
  paintLabelReset(reset,labelled.length>1||labelled.some(lot=>foldedLots.has(lot))?labelled:[],all);
}
const hasLabels=lot=>lotSplits.labels.has(lot)||sectionsOf(lot).length>0;
// Shown only while there is a label to take away. The focus then moves on to the fold button.
function paintLabelReset(button,lots,next){
  if(!lots.length&&document.activeElement===button)next.focus();
  button.hidden=!lots.length;
  const named=lots.filter(lot=>lotSplits.labels.has(lot)),sections=lots.flatMap(sectionsOf);
  const texts=[...named.map(lot=>chartLot(lot)+' → '+lot),...sections.map(key=>lotSections.get(key)+' → '+sectionName(key))];
  button.title='Reset the chart label'+(texts.length>1?'s':'')+': '+texts.slice(0,8).join(', ')+(texts.length>8?' and '+(texts.length-8)+' more':'')+keyNames('. Ctrl + Z brings them back.');
  button.setAttribute('aria-label',button.title);
  button.onclick=safe(()=>changeLabels({lots:new Map(named.map(lot=>[lot,''])),sections:new Map(sections.map(key=>[key,'']))}));
}
function paintPicker(page,entries){
  const [lots,rows,count]=pickerIds[page].map($),known=shownPickers.get(page)??new Map(),shown=new Map();
  const press=(button,item)=>{
    const state=String(!!item.on),title=item.title+'. Shift + click keeps only this one.';
    if(button.getAttribute('aria-pressed')!==state)button.setAttribute('aria-pressed',state);
    if(button.title!==title)button.title=title;
  };
  const pick=(text,item)=>{
    const button=el('button',text,'pick');
    button.type='button';
    button.onclick=safe(event=>item().pick(event.shiftKey));
    return button;
  };
  for(const entry of entries){
    const old=known.get(entry.id);
    // Buttons that stay the same are kept, and with them the keyboard focus and a Lot that is being moved.
    const item=old?.name===entry.name?old:{name:entry.name};
    // Runs that are being read again keep their buttons.
    if(entry.on&&!entry.runs&&item.entry?.runs){
      entry.runs=item.entry.runs;
      entry.every=item.entry.every;
    }
    const layout=entry.on&&entry.runs?JSON.stringify([entry.name,entry.split,entry.runs.map(run=>[run.id,run.label])]):null;
    item.entry=entry;
    item.lotName=entry.lot??entry.name;
    item.lot??=pick(entry.name,()=>item.entry);
    item.lot.style.setProperty('--accent',entry.tone);
    press(item.lot,entry);
    // A Lot that is closed and opened again shows its wafers.
    if(!entry.on&&item.row)foldedLots.delete(item.lotName);
    if(!entry.on)item.row=null;
    else if(entry.runs&&(!item.row||item.layout!==layout)){
      const row=el('div',null,'picker-row'),list=el('div',null,'picker-list'),actions=[];
      for(const [icon,text,on] of [['all','Select all wafers of ',true],['clear','Clear the wafers of ',false]]){
        const button=iconButton(el('button'),icon,text+entry.name);
        button.onclick=safe(()=>item.entry.every(on));
        actions.push(button);
      }
      item.runs=entry.runs.map((run,i)=>pick(run.label,()=>item.entry.runs[i]));
      list.append(...item.runs);
      row.setAttribute('role','group');
      row.setAttribute('aria-label',entry.name);
      row.append(el('b',entry.name,'pill'),...actions,splitButton(...entry.split),waferStrip(list));
      item.fold=iconButton(el('button'),'fold','Fold '+entry.name);
      item.fold.classList.add('picker-fold');
      item.fold.setAttribute('aria-expanded','true');
      item.fold.onclick=()=>{foldLots([item.lotName],true);item.chip.focus();};
      item.reset=iconButton(el('button'),'reset','Reset the chart label of '+entry.name);
      item.reset.classList.add('picker-reset');
      row.append(item.reset,item.fold);
      Object.assign(item,{row,layout,actions});
    }
    item.row?.style.setProperty('--accent',entry.tone);
    entry.runs?.forEach((run,i)=>{if(item.row)press(item.runs[i],run);});
    if(item.row)markChoice(...item.actions,entry.runs.filter(run=>run.on).length,entry.runs.length);
    shown.set(entry.id,item);
  }
  shownPickers.set(page,shown);
  const fill=(host,nodes)=>{
    if(nodes.length!==host.children.length||nodes.some(node=>node.parentNode!==host))host.replaceChildren(...nodes);
  };
  fill(lots,[...shown.values()].map(item=>item.lot));
  layPicker(page);
  const on=entries.filter(entry=>entry.on),[all,clear]=lots.parentElement.querySelectorAll('.pick-icon');
  markChoice(all,clear,on.length,entries.length);
  const wafers=on.reduce((sum,entry)=>sum+(entry.runs?.filter(run=>run.on).length??0),0);
  count.textContent=on.length+(on.length===1?' lot':' lots')+' · '+wafers+(wafers===1?' wafer':' wafers');
}
// The pickers of the pages that keep the open Lots and the chosen test runs in two sets.
// cards: [{lot,realLot,version,tone}], runsOf(lot): its runs, or nothing while they are not read yet.
function paintRunPicker(page,cards,runsOf,{lots,wafers},update){
  const change=(set,id,only)=>{
    if(only)set.clear();
    toggleCard(set,id);
  };
  const [all,clear]=$(pickerIds[page][0]).parentElement.querySelectorAll('.pick-icon');
  all.onclick=safe(()=>{for(const card of cards)lots.add(card.lot);return update('lots');});
  clear.onclick=safe(()=>{lots.clear();wafers.clear();return update('lots');});
  paintPicker(page,cards.map(({lot,realLot,version,tone})=>{
    const runs=lots.has(lot)?runsOf(lot):undefined;
    return {id:lot,name:lot,tone,on:lots.has(lot),split:[realLot,version],title:lotCardTitle(lot,version)+(lot===realLot?'':' · from '+realLot),
      pick:only=>{change(lots,lot,only);return update('lots');},
      every:on=>{for(const run of runs??[])wafers[on?'add':'delete'](run.id);return update('wafers');},
      runs:runs?.map(run=>({id:run.id,label:lotWafer(run.wafer)+(runs.some(other=>other.id!==run.id&&Number(other.wafer)===Number(run.wafer))?' · R'+run.id:''),
        title:lot+' '+lotWafer(run.wafer)+' · '+lotStageLabel(run),on:wafers.has(run.id),
        pick:only=>{change(wafers,run.id,only);return update('wafers');}}))};
  }));
}
// The Lots and wafers chosen on one page are also chosen on the next one, unless this is turned off in Setting.
// A page takes them over when it is opened and hands its own on only after a change there.
const linkedChoice=(()=>{
  let choice=null;
  const taken=new Map(),scopeOf=row=>row.scope??'Ver.'+row.version+' · '+lotStageLabel(row);
  const on=()=>pageStore.get('studio.linkPages')!=='off';
  const plain=rows=>rows.map(row=>({id:row.id,lot:row.realLot?row.lot:lotName(row),wafer:Number(row.wafer),version:row.version,stage:lotStageLabel(row),scope:scopeOf(row)}));
  const pages={
    yield:()=>refreshYield,vmin:()=>refreshVmin,fbm:()=>refreshFbm,correlation:()=>refreshCorrelation,margin:()=>refreshMargin,tree:()=>refreshTree,report:()=>refreshReport,
    maps:()=>({
      reading:()=>dbMap.readingLots&&{
        sources:[...dbMap.details.values()].flatMap(detail=>detail.sources),
        has:row=>dbMap.selected.has(row.id)&&dbMap.lotKeys.has(row.lot)&&row.version===mapVersion()&&(!$('db-stage').value||row.stage===$('db-stage').value)},
      chosen:()=>({lots:[...dbMap.lotKeys],rows:dbMap.lots.length?mapRuns().filter(run=>dbMap.selected.has(run.id)):[],scope:dbMap.lots.length?scopeOf({version:mapVersion(),wt:null,step:'',...mapRuns()[0]}):''}),
      choose:({lots,rows})=>{
        if(!dbMap.lots.length)return;
        if(rows.length){
          const {version,stage}=rows[0];
          $('db-version').value=JSON.stringify(version);
          lotOptions($('db-stage'),[[stage,stageMenuText(stage)]],stage);
        }
        dbMap.lotKeys=new Set(lots);
        dbMap.selected=new Set(rows.map(row=>row.id));
        return loadDbMap('lots');
      }}),
    lot:()=>({
      reading:()=>lotState.readingLots&&{
        sources:[...lotState.catalogCache.values()].flatMap(detail=>detail.sources),
        has:row=>{
          const id=lotCardId(row.lot,row.version),wafers=lotState.waferChoices.get(id);
          return lotState.selected.has(id)&&(wafers===true||!!wafers?.has(row.wafer));
        }},
      // This page can hold several versions and stages at once, so it has no Flow / Stage of its own.
      chosen:()=>({lots:selectedLots(),rows:lotState.selectedSources??[],scope:null}),
      choose:({lots,rows})=>{
        if(!lotState.lots.length)return;
        const versions=new Set(rows.map(row=>row.version)),cards=lotState.lots.filter(card=>lots.includes(card.lot)&&(!versions.size||versions.has(card.version)));
        lotState.selected=new Set(cards.map(card=>lotCardId(card.lot,card.version)));
        lotState.waferChoices=new Map([...lotState.selected].map(id=>[id,new Set(rows.filter(row=>lotCardId(row.lot,row.version)===id).map(row=>row.wafer))]));
        return loadLotSelection();
      }})
  };
  const selectedLots=()=>lotState.selected?[...new Set(selectedLotCards().map(card=>card.lot))]:[];
  // While a page reads its Lots, their wafers are not listed yet. The chosen ones are then
  // looked up among the Lots read before and the wafers the page was given.
  const read=page=>{
    const view=pages[page](),{lots,rows,scope}=view.chosen(),reading=view.reading?.();
    const known=reading?[...new Map([...choice?.rows??[],...plain(reading.sources)].filter(reading.has).map(row=>[row.id,row])).values()]:plain(rows);
    return {lots:[...lots].sort(numericOrder),rows:known.sort((a,b)=>a.id-b.id),scope:reading&&scope!==null?known[0]?.scope??choice?.scope??scope:scope};
  };
  const mark=({lots,rows})=>JSON.stringify([lots,rows.map(row=>row.id)]),nothing=mark({lots:[],rows:[]});
  return {
    on,
    leave(page){
      if(!pages[page]||!on())return;
      const own=read(page);
      if(mark(own)!==(taken.get(page)?.mark??nothing))choice=own;
    },
    // What a page was given to look something up is not a new choice for the other pages.
    keep(page){if(pages[page]&&on())taken.set(page,{choice,mark:mark(read(page))});},
    async enter(page){
      if(!pages[page]||!on()||!choice)return;
      const own=read(page),before=taken.get(page);
      if(before?.choice===choice&&before.mark===mark(own))return;
      const scope=choice.scope??(choice.rows.some(row=>row.scope===own.scope)?own.scope:choice.rows[0]?.scope??own.scope);
      const next={lots:choice.lots,rows:page==='lot'?choice.rows:choice.rows.filter(row=>row.scope===scope),scope},from=choice;
      if(mark(next)!==mark(own)){
        const work=pages[page]().choose(next);
        // The page can be left, or changed by the user, before it has read its Lots.
        taken.set(page,{choice:from,mark:mark(read(page))});
        await work;
        if(pages[page]().reading?.())return;
      }
      taken.set(page,{choice:from,mark:mark(read(page))});
    }
  };
})();
// Sub-lots: wafers of one archived Lot under Lot IDs typed by the user, stored in Database.
// Every page treats a sub-lot as a Lot of its own.
const lotSplits={entries:new Map(),labels:new Map(),loaded:null};
const splitKey=(lot,version)=>JSON.stringify([lot,version]);
function keepLotSplits({lots}){
  lotSplits.entries=new Map(lots.map(entry=>[splitKey(entry.lot,entry.version),entry.parts]));
  lotSplits.labels=new Map(lots.flatMap(entry=>entry.parts.filter(part=>part.label).map(part=>[part.name,part.label])));
}
// The label of a Lot in the charts of Database, and a text there that begins with its Lot ID.
const chartLot=lot=>lotSplits.labels.get(lot)??lot;
const chartLotText=(text,lot)=>lotSplits.labels.has(lot)&&text.startsWith(lot)?chartLot(lot)+text.slice(lot.length):text;
function loadLotSplits(){
  lotSplits.loaded??=api('lot-splits',{}).then(keepLotSplits).catch(error=>{lotSplits.loaded=null;throw error;});
  return lotSplits.loaded;
}
const splitParts=(lot,version)=>lotSplits.entries.get(splitKey(lot,version))??[{name:lot,wafers:[]}];
function lotName({lot,version,wafer}){
  const parts=splitParts(lotPrefix(lot),version);
  return (parts.slice(1).find(part=>part.wafers.includes(Number(wafer)))??parts[0]).name;
}
// One card per sub-lot. The first part holds the wafers of no other part.
function splitLotCards(lots){
  return lots.flatMap(item=>{
    const parts=splitParts(item.lot,item.version),moved=parts.slice(1).reduce((sum,part)=>sum+part.wafers.length,0);
    return parts.map((part,i)=>({...item,lot:part.name,realLot:item.lot,wafers:i?part.wafers.length:Math.max(0,item.wafers-moved)})).filter(card=>card.wafers);
  }).sort((a,b)=>numericOrder(a.lot,b.lot)||numericOrder(String(a.version??''),String(b.version??'')));
}
const sourceCardId = source => lotCardId(lotName(source),source.version);
const selectedLotCards = () => lotState.lots.filter(item=>lotState.selected.has(lotCardId(item.lot,item.version)));
// One accent per lot, shared by the Yield Table and Vmin pages.
const lotTones = ['#076e68','#365897','#764392','#a75809'];
const lotTone = index => lotTones[index%lotTones.length];
const lotToneMap = rows => new Map([...new Set(rows.map(row=>row.lot))].sort(numericOrder).map((lot,index)=>[lot,lotTone(index)]));
const numericOrder = (a,b) => a.localeCompare(b,'en',{numeric:true});
const waferNumberOrder = (a,b) => Number(a)-Number(b);
const waferRunOrder = (a,b) => waferNumberOrder(a.wafer,b.wafer)
  || numericOrder(lotPrefix(a.lot),lotPrefix(b.lot))
  || numericOrder(String(a.version??''),String(b.version??''))
  || Number(a.step??0)-Number(b.step??0)
  || Number(a.id??0)-Number(b.id??0);

function lotOptions(select, rows, selected) {
  select.replaceChildren(...rows.map(([value,label])=>{
    const option=el('option',label);option.value=value;return option;
  }));
  if(rows.some(([value])=>String(value)===String(selected)))select.value=selected;
}

// The Item menus list tests as FBM info. does: under their group of the Test Flow, currents first.
// Column G of the Flow, Test Cat., sorts the tests into five kinds. The menus use these two with the reading they stand for.
const menuCats={Current:'CURRENT','Fail Bit Count':'FBC'};
const itemIndexes={all:'Current + Fail Bit Count',CURRENT:'Current',FBC:'Fail Bit Count'};
const readingCats={CURRENT:'Current',FBC:'Fail Bit Count',VMIN:'Vmin',PIN:'Power pin'};
// A Flow without Test Cat. takes that of the same test, by number and name, in another Flow. Without one the reading decides.
function testCats(flow,flows=Object.values(s.generalSaved??{})){
  const known=new Map(),same=row=>Number(row.tno)+' '+String(row.name??'').trim().toLowerCase();
  for(const own of [flow,...flows])for(const row of own?.rows??[])if(row.test_cat&&!known.has(same(row)))known.set(same(row),row.test_cat);
  const cats=new Map((flow?.rows??[]).map(row=>[Number(row.tno),row.test_cat??known.get(same(row))]));
  return (tno,kind)=>cats.get(tno)??readingCats[kind];
}
const inItemIndex=(index,kind,cat)=>menuCats[cat]===kind&&(index==='all'||index===kind);
// One voltage as in FBM info. A current names all three supplies when they are not the same.
function itemMenuText(tno,entry,kind){
  const places=value=>Number(value).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:12,useGrouping:false});
  const rails=['vdd','vddc','vddit'].map(key=>entry?.[key]??null),same=new Set(rails.filter(value=>value!=null));
  const volts=kind==='CURRENT'&&same.size>1?rails.map(value=>value==null?'—':places(value)).join(' / '):rails[1]??entry?.voltage??[...same][0];
  return ['TNO '+tno,entry?.name,volts==null?'':(typeof volts==='string'?volts:places(volts))+' V',entry?.type].filter(Boolean).join(' · ');
}
// Fail addresses are kept from test to test until an AFM Reset. Tests that share them name the first and last of them.
function afmSections(flow){
  const rows=flow?.rows??[],catOf=testCats(flow),sections=[[]],names=new Map();
  if(!rows.some(row=>row.afm_reset))return ()=>'';
  for(const row of rows){
    if(row.afm_reset)sections.push([]);
    if((catOf(Number(row.tno))??(row.vddc==null?'':'Fail Bit Count'))==='Fail Bit Count')sections.at(-1).push(Number(row.tno));
  }
  for(const tests of sections)if(tests.length>1)for(const tno of tests)names.set(tno,' · no AFM Reset, TNO '+tests[0]+' to '+tests.at(-1));
  return tno=>names.get(Number(tno))??'';
}
// Tests of one kind stand together whatever their Flow group: a current by its supply, a fail bit test by its pattern.
const itemFamilies={
  CURRENT:[[/\bSTR\]|stress|VDDC\s*\+\s*VDD/i,'Other'],[/VDDIT/i,'ISB_VDDIT'],[/VDDC/i,'ISB_VDDC'],[/VDD/i,'ISB_VDD']],
  FBC:[[/\bSTR\]/i,'Stress'],[/address display/i,'Address display'],[/retention/i,'Retention'],[/bump read/i,'Bump Read'],
    [/pBL\s*W/i,'pBL Write'],[/pBL\s*R/i,'pBL Read'],[/\breg\.?\s*test/i,'Register']]};
function itemFamily(name,kind){
  const known=itemFamilies[kind]?.find(([pattern])=>pattern.test(name??''));
  return known?known[1]:String(name??'').replace(/\s*#/g,'#').replace(/[\s_-]*\d+(\.\d+)?\s*m?V\b/gi,'').replace(/\s+/g,' ').trim()||'Other tests';
}
// Currents of one supply and one stage, read together: the same test over the voltages, high to low, or
// the patterns at one voltage. Rows: {tno, entry} in the order of the Flow.
function currentSweeps(rows){
  const supplies={ISB_VDD:'vdd',ISB_VDDC:'vddc',ISB_VDDIT:'vddit'},overVolts=new Map(),overPatterns=new Map();
  const volts=value=>Number(value).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:12,useGrouping:false});
  const put=(map,key,start,step)=>{if(!map.has(key))map.set(key,{...start,steps:[]});map.get(key).steps.push(step);};
  for(const {tno,entry} of rows){
    const supply=itemFamily(entry?.name,'CURRENT'),voltage=entry?.[supplies[supply]];
    if(voltage==null)continue;
    // ISB Monitor and ISB Monitor1 are one stage. What stands in brackets only numbers a test, such as (Pre_1).
    const stage=String(entry.type??'').replace(/\([^)]*\)/g,'').replace(/([a-z])\d+$/i,'$1').replace(/\s+/g,' ').trim();
    const pattern=entry.name.replace(/\([^)]*\)/g,'').replace(/ISB|VDDIT|VDDC|VDD|_/gi,' ').replace(/\s+/g,' ').trim(),start={supply,stage};
    put(overVolts,[supply,stage,pattern].join('|'),{...start,pattern},{tno,voltage,entry});
    put(overPatterns,[supply,stage,voltage].join('|'),{...start,voltage},{tno,voltage,entry,pattern});
  }
  const result=[],only=(steps,key)=>steps.filter((step,i)=>steps.findIndex(other=>other[key]===step[key])===i);
  for(const [key,sweep] of overVolts){
    const steps=only(sweep.steps,'voltage').sort((a,b)=>b.voltage-a.voltage).map(step=>({...step,name:volts(step.voltage)}));
    if(steps.length>1)result.push({...sweep,key:'voltage|'+key,steps,axis:sweep.supply.slice(4)+' (V)',
      text:[sweep.supply,sweep.pattern,sweep.stage,steps[0].name+' to '+steps.at(-1).name+' V',steps.length+' tests'].filter(Boolean).join(' · ')});
  }
  for(const [key,sweep] of overPatterns){
    const steps=only(sweep.steps,'pattern').map(step=>({...step,name:step.pattern||'No pattern'}));
    if(steps.length>2)result.push({...sweep,key:'pattern|'+key,steps,axis:'Pattern',
      text:[sweep.supply,'Patterns',sweep.stage,volts(sweep.voltage)+' V',steps.length+' tests'].filter(Boolean).join(' · ')});
  }
  const order=Object.keys(supplies);
  return result.sort((a,b)=>order.indexOf(a.supply)-order.indexOf(b.supply));
}
// What an AFM Reset leaves for the steps of a sweep, see sweep_kind in fbm_workspace.py.
const sweepGroups={reset:'Sweep · AFM Reset before every step',own:'Sweep · no AFM Reset, own patterns only',shared:'Sweep · no AFM Reset, with fails of other patterns'};
const sweepPlace=(name,isMonitor,kind)=>({group:sweepGroups[kind]??(isMonitor?'Monitor sweeps':'Function sweeps'),
  text:isMonitor?name.replace(/\s+Monitor\s*$/i,''):name.replace(/^Function · /,'')});
// Fail bit counts of one pattern over the voltages: the sweeps of the Flow with the tests that were measured.
// sweeps: fail_bit_sweeps in fbm_workspace.py. Rows: {tno, entry}.
function failBitSweeps(sweeps,rows){
  const entries=new Map(rows.map(({tno,entry})=>[tno,entry])),order=Object.keys(sweepGroups);
  return sweeps.map(([name,isMonitor,kind,tests])=>{
    const steps=tests.filter(([tno])=>entries.has(tno)).map(([tno,voltage])=>({tno,voltage,entry:entries.get(tno),name:Number(voltage).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:12,useGrouping:false})}));
    const {group,text}=sweepPlace(name,isMonitor,kind);
    return {key:'fbc|'+name,pattern:text,group,at:(order.indexOf(kind)+1||order.length+1),steps,axis:'VDDC (V)',
      text:steps.length>1?[text,steps[0].name+' to '+steps.at(-1).name+' V',steps.length+' tests'].join(' · '):''};
  }).filter(sweep=>sweep.steps.length>1).sort((a,b)=>a.at-b.at);
}
// {family, group, text} of a test in a menu. One family can have several groups, see afmSections.
function itemMenuRow(tno,entry,kind,afm=()=>'',known=true){
  const family=(kind==='CURRENT'?'Current · ':'')+(known||entry?.name?itemFamily(entry?.name,kind):'Not in the Test Flow');
  return {family,group:family+(kind==='CURRENT'?'':afm(tno)),text:itemMenuText(tno,entry,kind)};
}
// Rows: {value, group, text, title, name}. Groups keep the order of the rows. The name is what titles and files use.
function fillItemMenu(select,rows,selected,first){
  const groups=new Map();
  for(const {value,group,text,title='',name=text} of rows){
    if(!groups.has(group))groups.set(group,Object.assign(el('optgroup'),{label:group}));
    const option=el('option',text);
    Object.assign(option,{value,title});
    option.dataset.name=name;
    groups.get(group).append(option);
  }
  select.replaceChildren(...(first===undefined?[]:[new Option(first,'')]),...groups.values());
  if(rows.some(({value})=>String(value)===String(selected)))select.value=selected;
}
// Currents, then fail bits, each in the order of the Test Flow.
const itemMenuOrder=(a,b)=>(b.kind==='CURRENT')-(a.kind==='CURRENT')||a.at-b.at||a.tno-b.tno;
// Rows of one family stand together where the first of them is.
function groupedItems(rows){
  const families=new Map();
  for(const row of rows){
    if(!families.has(row.family))families.set(row.family,[]);
    families.get(row.family).push(row);
  }
  return [...families.values()].flat();
}

function toggleCard(set,id) {
  if(set.has(id))set.delete(id);
  else set.add(id);
}

// The window that splits a Lot: choose a group, then click or drag over its wafers.
const splitTones=['#076e68','#d97a1c','#365897','#b0447a','#6b7480','#764392','#2a9d62','#a75809','#0f8f9c','#8a2f2f','#55703a','#3f4fae'];
function splitButton(lot,version){
  const button=iconButton(el('button',null,'lot-split-open'),'split','Split or rename '+lot);
  button.onclick=safe(()=>editLotSplit(lot,version));
  return button;
}
async function editLotSplit(lot,version){
  const detail=await api('lot-catalog',{keys:[lot],details_only:true});
  const wafers=[...new Set([...detail.sources.filter(row=>row.version===version).map(row=>row.wafer),
    ...detail.outputs.filter(row=>row.version===version).flatMap(row=>row.wafers)].map(Number))].sort(waferNumberOrder);
  let parts=structuredClone(splitParts(lot,version)),active=1,painting=false;
  const nextName=()=>{
    for(const letter of 'BCDEFGHIJKLMNOP')if(!parts.some(part=>part.name===lot+'-'+letter))return lot+'-'+letter;
    return '';
  };
  if(parts.length===1)parts.push({name:nextName(),wafers:[]});
  const box=el('dialog',null,'split-dialog'),list=el('div',null,'split-parts'),grid=el('div',null,'split-wafers'),error=el('p',null,'split-error');
  const partOf=wafer=>Math.max(0,parts.findIndex((part,i)=>i&&part.wafers.includes(wafer)));
  const assign=wafer=>{
    for(const part of parts)part.wafers=part.wafers.filter(value=>value!==wafer);
    if(active)parts[active].wafers.push(wafer);
    paint();
  };
  function paint(){
    [...list.children].forEach((row,i)=>{
      const n=wafers.filter(wafer=>partOf(wafer)===i).length;
      row.querySelector('.split-count').textContent=n+(n===1?' wafer':' wafers');
      row.classList.toggle('active',i===active);
      row.querySelector('[type=radio]').checked=i===active;
    });
    for(const button of grid.children){
      const i=partOf(Number(button.dataset.wafer));
      button.style.setProperty('--accent',splitTones[i]);
      button.title=parts[i].name;
    }
    add.disabled=parts.length>=splitTones.length;
  }
  function build(){
    list.replaceChildren(...parts.map((part,i)=>{
      const row=el('div',null,'split-part'),pick=el('input'),name=el('input'),remove=el('button','✕','quiet');
      row.style.setProperty('--accent',splitTones[i]);
      Object.assign(pick,{type:'radio',name:'split-part',title:'Put the wafers clicked below into this group'});
      pick.setAttribute('aria-label','Choose group '+(i+1));
      Object.assign(name,{type:'text',value:part.name,maxLength:24,spellcheck:false,placeholder:'Lot ID'});
      name.setAttribute('aria-label','Lot ID of group '+(i+1));
      pick.onchange=()=>{active=i;paint();};
      name.onfocus=()=>{active=i;paint();};
      name.oninput=()=>{part.name=name.value;error.textContent='';paint();};
      remove.type='button';
      remove.title='Remove this group. Its wafers return to the first group.';
      remove.hidden=!i;
      remove.onclick=()=>{parts.splice(i,1);active=Math.min(active,parts.length-1);build();};
      row.onclick=event=>{if(event.target===row||event.target.className==='split-count'){active=i;paint();}};
      row.append(pick,el('i'),name,el('span',null,'split-count'),remove);
      return row;
    }));
    paint();
  }
  for(const wafer of wafers){
    const button=el('button',lotWafer(wafer),'split-wafer');
    button.type='button';
    button.dataset.wafer=wafer;
    button.onclick=event=>{if(!event.detail)assign(wafer);};  // Enter or Space
    grid.append(button);
  }
  waferStrip(grid);
  grid.title='Click or drag to move wafers into the chosen group';
  grid.onpointerdown=event=>{
    const wafer=event.target.closest('.split-wafer')?.dataset.wafer;
    if(!wafer||event.button)return;
    event.preventDefault();
    painting=true;
    assign(Number(wafer));
  };
  // Also while a finger holds the pointer on the first wafer.
  grid.onpointermove=event=>{
    if(!painting)return;
    const wafer=document.elementFromPoint(event.clientX,event.clientY)?.closest?.('.split-wafer')?.dataset.wafer;
    if(wafer&&partOf(Number(wafer))!==active)assign(Number(wafer));
  };
  const stop=()=>{painting=false;};
  addEventListener('pointerup',stop);addEventListener('pointercancel',stop);
  const button=(text,look,run)=>{const node=el('button',text,look);node.type='button';node.onclick=run;return node;};
  const add=button('+ Add group','secondary',()=>{parts.push({name:nextName(),wafers:[]});active=parts.length-1;build();});
  const save=async next=>{
    error.textContent='';
    try{await saveLotSplit(lot,version,next);box.close();}
    catch(problem){error.textContent=problem.message;}
  };
  const undo=button('Restore '+lot,'quiet',()=>save([{name:lot,wafers:[]}]));
  undo.title='Put all wafers back into '+lot;
  undo.hidden=!lotSplits.entries.has(splitKey(lot,version));
  const foot=el('div',null,'split-foot'),done=button('Save','primary',()=>save(parts));
  foot.append(undo,button('Cancel','secondary',()=>box.close()),done);
  box.setAttribute('aria-label','Split '+lot);
  box.append(el('h2','Split '+lot+' · '+testVersionLabel(version)),list,add,grid,error,foot);
  box.onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing&&event.target.type==='text'){event.preventDefault();done.click();}};
  box.onclose=()=>{removeEventListener('pointerup',stop);removeEventListener('pointercancel',stop);box.remove();};
  build();
  document.body.append(box);
  box.showModal();
}
// The new groups of a selected Lot are open, and its chosen wafers stay chosen.
async function saveLotSplit(lot,version,parts){
  const before=splitParts(lot,version).map(part=>part.name);
  keepLotSplits(await api('lot-split-save',{lot,version,parts}));
  const after=splitParts(lot,version).map(part=>part.name);
  const ids=before.map(name=>lotCardId(name,version));
  if(lotState.selected&&ids.some(id=>lotState.selected.has(id))){
    const choices=ids.map(id=>lotState.waferChoices.get(id)),chosen=choices.includes(true)||new Set(choices.flatMap(choice=>[...choice??[]]));
    for(const id of ids){lotState.selected.delete(id);lotState.waferChoices.delete(id);}
    for(const name of after){const id=lotCardId(name,version);lotState.selected.add(id);lotState.waferChoices.set(id,chosen);}
  }
  refreshVmin.renameLots(before,after);
  refreshFbm.renameLots(before,after);
  refreshCorrelation.renameLots(before,after);
  refreshMargin.renameLots(before,after);
  refreshTree.renameLots(before,after);
  refreshReport.renameLots(before,after);
  refreshYield.renameLots(before,after);
  if(before.some(name=>dbMap.lotKeys.has(name))){
    for(const name of before)dbMap.lotKeys.delete(name);
    for(const name of after)dbMap.lotKeys.add(name);
  }
  // The other page follows when it is opened.
  for(const page of ['lot','yield','tree','maps','vmin','fbm','correlation','margin','report'])if(page!==s.page)s.shown.delete(page);
  await refreshPage[s.page]();
}

// Names a Lot, or a group of wafers, in the charts of Database only. The Lot ID stays as it is everywhere. Empty takes the label away.
async function labelLots(labels){
  if(!labels.size)return;
  const [catalog]=await Promise.all([api('lot-catalog',{}),loadLotSplits()]);
  // The same Lot tested with several versions has one label.
  for(const {realLot,version} of splitLotCards(catalog.lots).filter(card=>labels.has(card.lot))){
    const parts=structuredClone(splitParts(realLot,version));
    for(const part of parts)if(labels.has(part.name))part.label=labels.get(part.name);
    keepLotSplits(await api('lot-split-save',{lot:realLot,version,parts}));
  }
}
// One bar of a chart: a single wafer, or a Lot at one of several stages or versions. Its label changes no other bar.
// Wafers are kept under the archived Lot, so they keep their label when the Lot is split.
const lotSections=(()=>{try{return new Map(Object.entries(JSON.parse(pageStore.get('studio.lotSections'))??{}));}catch{return new Map();}})();
function sectionKey(group,byWafer){
  const source=group.sources?.[0]??group;
  return JSON.stringify([byWafer?lotPrefix(source.lot):group.batch?.lot??group.lot,group.version,lotStageLabel(source),byWafer?Number(group.wafer):null]);
}
const sectionLot=key=>{const [lot,version,,wafer]=JSON.parse(key);return wafer===null?lot:lotName({lot,version,wafer});};
const sectionName=key=>{const [,,stage,wafer]=JSON.parse(key);return sectionLot(key)+(wafer===null?' '+stage:lotWafer(wafer));};
const sectionsOf=lot=>[...lotSections.keys()].filter(key=>sectionLot(key)===lot);
// Every change of labels can be taken back with Ctrl + Z, the last one first. lots and sections: Maps of the new texts, empty for none.
const labelSteps=[];
let labelTurn=Promise.resolve();
function changeLabels({lots=new Map(),sections=new Map()},undo=false){
  const run=async()=>{
    await loadLotSplits();
    const before={lots:new Map([...lots.keys()].map(lot=>[lot,lotSplits.labels.get(lot)??''])),sections:new Map([...sections.keys()].map(key=>[key,lotSections.get(key)??'']))};
    await labelLots(new Map([...lots].map(([lot,text])=>[lot,cleanLabel(text)])));
    for(const [key,text] of sections){
      if(cleanLabel(text))lotSections.set(key,cleanLabel(text));
      else lotSections.delete(key);
    }
    if(sections.size)pageStore.set('studio.lotSections',JSON.stringify(Object.fromEntries(lotSections)));
    if(!undo)labelSteps.push(before);
    layPicker('lot');
    renderLotResult();
  };
  return labelTurn=labelTurn.catch(()=>{}).then(run);
}
const cleanLabel=text=>text.replace(/\s+/g,' ').trim();
addEventListener('keydown',safe(async event=>{
  if(!(event.ctrlKey||event.metaKey)||event.shiftKey||event.altKey||event.code!=='KeyZ'||s.page!=='lot'||!labelSteps.length)return;
  // While something is typed, the keys take back the typing.
  if(event.target.closest?.('input:not([type=checkbox]),textarea,[contenteditable]')||document.querySelector('dialog[open]'))return;
  event.preventDefault();
  await changeLabels(labelSteps.pop(),true);
}));
// The Lot labels of the charts and legends are typed over in place.
function openLotLabel(node){
  document.querySelector('input.lot-label-edit')?.dispatchEvent(new Event('blur'));  // One box at a time.
  const lot=node.dataset.lotLabel,section=node.dataset.lotSection,usual=section?node.dataset.usual:lot,now=section?lotSections.get(section)??usual:chartLot(lot);
  const box=node.getBoundingClientRect(),input=el('input',null,'lot-label-edit'),wide=Math.min(280,Math.max(160,box.width));
  Object.assign(input,{type:'text',value:now,maxLength:24,spellcheck:false,title:'Enter saves the label for the charts of Database, Esc cancels. Empty brings back '+usual+keyNames('. Ctrl + Z takes back the last saved label.')});
  input.setAttribute('aria-label','Chart label of '+usual);
  // A wide bar can reach beyond the visible part of its chart.
  const view=node.closest('.lot-plot-scroll,.vm-box-scroll')?.getBoundingClientRect(),from=Math.max(box.left,view?.left??0,8),to=Math.min(box.right,view?.right??innerWidth,innerWidth-8);
  Object.assign(input.style,{width:wide+'px',left:Math.max(8,Math.min(innerWidth-wide-8,(from+to-wide)/2))+'px',top:box.top+box.height/2-15+'px'});
  // Brings back the Lot ID at once.
  const reset=iconButton(el('button'),'reset','Back to '+usual),place=parseFloat(input.style.left)+wide+6;
  reset.classList.add('lot-label-reset');
  reset.hidden=now===usual;
  Object.assign(reset.style,{left:(place+30>innerWidth-8?place-wide-42:place)+'px',top:input.style.top});
  reset.onpointerdown=event=>event.preventDefault();  // The box keeps the focus until the click.
  reset.onclick=()=>{input.value='';void save();};
  let done=false;
  // A scrolled page takes the label away from the box: like a click elsewhere, this saves what was typed.
  const leave=()=>input.blur();
  const close=()=>{done=true;removeEventListener('scroll',leave,true);removeEventListener('resize',leave);reset.remove();input.remove();};
  const save=safe(async()=>{
    if(done)return;
    const typed=cleanLabel(input.value),label=typed===usual?'':typed;
    close();
    if((label||usual)!==now)await changeLabels(section?{sections:new Map([[section,label]])}:{lots:new Map([[lot,label]])});
  });
  input.onkeydown=event=>{
    if(event.isComposing)return;  // Enter also confirms Chinese input.
    if(event.key==='Enter')void save();
    if(event.key==='Escape')close();
  };
  input.onblur=()=>void save();
  document.body.append(input,reset);
  lotTip.hidden=true;
  input.focus({preventScroll:true});
  input.select();
  addEventListener('scroll',leave,true);
  addEventListener('resize',leave);
}
document.addEventListener('click',event=>{
  const node=event.target.closest?.('[data-lot-label]');
  if(node)openLotLabel(node);
});

async function refreshLot(preferred) {
  const revision=++lotState.catalogRequest;
  const [overview]=await Promise.all([api('lot-catalog',{}),loadLotSplits()]);
  if(revision!==lotState.catalogRequest)return;
  $('lot-empty').hidden=!!overview.lots.length;
  $('lot-workspace').hidden=!overview.lots.length;
  lotState.lots=splitLotCards(overview.lots);
  lotState.catalogCache.clear();
  lotState.tones=lotToneMap(lotState.lots);
  if(revision!==lotState.catalogRequest||!overview.lots.length)return;
  const keys=lotState.lots.map(item=>lotCardId(item.lot,item.version));
  const active=preferred?lotState.lots.filter(item=>item.realLot===lotPrefix(preferred.lot)&&item.version===preferred.version).map(item=>lotCardId(item.lot,item.version)):[];
  lotState.selected=new Set(lotState.selected===null?active:[...lotState.selected].filter(id=>keys.includes(id)));
  if(preferred)for(const id of active){lotState.selected.add(id);lotState.waferChoices.set(id,true);}
  await loadLotSelection();
}

// Lots of all versions share this page, so their picker names the version when there are several.
function paintLotPicker(groups=[]){
  const mixed=new Set(lotState.lots.map(item=>item.version)).size>1,choices=lotState.waferChoices;
  const found=new Map(groups.map(group=>[group.id,group]));
  paintPicker('lot',lotState.lots.map(item=>{
    const id=lotCardId(item.lot,item.version),group=found.get(id),chosen=new Set(group?.chosen),title=lotCardTitle(item.lot,item.version);
    return {id,lot:item.lot,name:mixed?title:item.lot,tone:lotState.tones.get(item.lot),on:lotState.selected.has(id),split:[item.realLot,item.version],
      title:title+(item.lot===item.realLot?'':' · from '+item.realLot),
      pick:only=>{
        if(only)lotState.selected.clear();
        toggleCard(lotState.selected,id);
        return loadLotSelection();
      },
      every:on=>{choices.set(id,new Set(on?group.wafers:[]));return changeLotWafers();},
      runs:group?.wafers.map(wafer=>({id:wafer,label:lotWafer(wafer),title:item.lot+' '+lotWafer(wafer),on:chosen.has(wafer),pick:only=>{
        if(only)choices.clear();
        const own=only?new Set():chosen;
        toggleCard(own,wafer);
        choices.set(id,own);
        return changeLotWafers();
      }}))};
  }));
}

function cacheLotDetails(keys,detail,cache=lotState.catalogCache){
  const stores=new Map(keys.map(key=>[key,{sources:[],outputs:[],series:[]}]));
  const sources=new Map();
  for(const source of detail.sources){
    const bucket=stores.get(lotPrefix(source.lot));
    if(bucket){bucket.sources.push(source);sources.set(source.id,bucket);}
  }
  for(const row of detail.series)sources.get(row.source)?.series.push(row);
  for(const row of detail.outputs)stores.get(row.lot_key)?.outputs.push(row);
  for(const [key,bucket] of stores)cache.set(key,bucket);
}

async function loadLotSelection(refresh=false){
  const revision=++lotState.catalogRequest;
  ++lotState.request;
  if(refresh)lotState.catalogCache.clear();
  const cards=selectedLotCards();
  const keys=[...new Set(cards.map(card=>card.realLot))];
  const missing=keys.filter(key=>!lotState.catalogCache.has(key));
  lotState.readingLots=missing.length>0;
  if(missing.length){
    paintLotPicker(lotState.waferGroups?.map(group=>({...group,chosen:chosenWafers(group)})));
    $('lot-wafer-cards').setAttribute('aria-busy','true');
    updatingLotChart(true);
    try{
      const detail=await api('lot-catalog',{keys:missing,details_only:true});
      if(revision!==lotState.catalogRequest)return;
      cacheLotDetails(missing,detail);
      lotState.readingLots=false;
    }catch(error){
      if(revision!==lotState.catalogRequest)return;
      $('lot-wafer-cards').removeAttribute('aria-busy');
      updatingLotChart(false);
      throw error;
    }
  }
  const entries=keys.map(key=>lotState.catalogCache.get(key));
  lotState.catalog={};
  for(const field of ['sources','outputs','series'])lotState.catalog[field]=[].concat(...entries.map(entry=>entry[field]));
  lotState.catalog.outputs.sort((a,b)=>b.id-a.id);
  lotState.waferGroups=lotWaferGroups();
  $('lot-wafer-cards').removeAttribute('aria-busy');
  await changeLotWafers();
}

function lotWaferGroups(){
  const sources=new Map(),outputs=new Map();
  for(const row of lotState.catalog.sources){
    const id=sourceCardId(row);
    if(!sources.has(id))sources.set(id,new Set());
    sources.get(id).add(row.wafer);
  }
  for(const row of lotState.catalog.outputs){
    for(const wafer of row.wafers){
      const id=sourceCardId({lot:row.lot_key,version:row.version,wafer});
      if(!outputs.has(id))outputs.set(id,new Set());
      outputs.get(id).add(wafer);
    }
  }
  return selectedLotCards().map(card=>{
    const id=lotCardId(card.lot,card.version);
    const wafers=[...new Set([...(sources.get(id)||[]),...(outputs.get(id)||[])])].sort(waferNumberOrder);
    return {card,id,wafers};
  });
}

function paintLotFiles(chosen){
  if($('lot-sources').parentElement.open){
    const sources=lotState.catalog.sources.filter(source=>chosen.get(sourceCardId(source))?.has(source.wafer)).sort(waferRunOrder).map(source=>{
      const row=el('div',null,'lot-source-row'),identity=el('div');
      identity.append(el('strong',lotName(source)+lotWafer(source.wafer)+(lotName(source)===lotPrefix(source.lot)?'':' · '+lotPrefix(source.lot))+' · STEP '+source.step+' · #'+source.id),el('small',[
        lotStageLabel(source),testVersionLabel(source.version),lotNumber(source.size/1024)+' KiB'
      ].filter(Boolean).join(' · ')));
      const button=el('button','Export original','quiet');
      button.onclick=safe(async()=>{
        const result=await api('lot-export-source',{id:source.id});
        notice('Saved '+result.path);
        await loadLotSelection(true);
      });
      const audit=el('button','Raw audit','secondary');
      audit.onclick=safe(async()=>{
        await run('raw-audit',{id:source.id});
        await loadLotSelection(true);
      });
      const actions=el('div',null,'actions');
      actions.append(audit,button);
      row.append(identity,actions);
      return row;
    });
    put('lot-sources',...(sources.length?sources:[el('p','No archived raw data for the selected wafers.','lot-chart-note')]));
  }
  if($('lot-outputs').parentElement.open){
    const outputs=lotState.catalog.outputs.filter(report=>{
      return report.wafers.some(wafer=>chosen.get(sourceCardId({lot:report.lot_key,version:report.version,wafer}))?.has(wafer));
    }).map(report=>{
      const row=el('div',null,'lot-source-row'),identity=el('div');
      identity.append(el('strong',report.kind==='original'&&report.name.toLowerCase().endsWith('.asc')?report.lot_key+' · Raw Data #'+report.id:report.name),el('small',[report.lot_key,report.function.replaceAll('_',' '),
        report.version?testVersionLabel(report.version):'',[...report.wafers].sort(waferNumberOrder).map(lotWafer).join(', ')].filter(Boolean).join(' · ')));
      const button=el('button','Open file','quiet');
      button.onclick=safe(()=>api('lot-output-open',{id:report.id}));
      row.append(identity,button);
      return row;
    });
    put('lot-outputs',...(outputs.length?outputs:[el('p','No saved output for the selected wafers.','lot-chart-note')]));
  }
}
// true stands for all wafers of the Lot, also those that are not read yet.
function chosenWafers({id,wafers}){
  const chosen=lotState.waferChoices.get(id);
  return chosen===true?wafers:wafers.filter(wafer=>chosen?.has(wafer));
}
async function changeLotWafers(){
  const groups=lotState.waferGroups.map(group=>({...group,chosen:chosenWafers(group)}));
  const chosen=new Map(groups.map(group=>[group.id,new Set(group.chosen)]));
  lotState.chosen=chosen;
  paintLotPicker(groups);
  paintLotFiles(chosen);
  lotState.selectedSources=lotState.catalog.sources.filter(source=>chosen.get(sourceCardId(source))?.has(source.wafer));
  const stages=[...new Set(lotState.selectedSources.map(lotStageLabel))].sort(numericOrder);
  // Stages are only a choice when the selected wafers have more than one.
  $('lot-step-label').hidden=stages.length<2;
  lotOptions($('lot-step'),[['','All stages'],...(stages.length<2?[]:stages.map(stage=>[stage,stageMenuText(stage)]))],lotState.target?.stage??$('lot-step').value);
  await updateLotSeries();
}

function supplyText(entry){
  if(!entry||!('vdd' in entry))return entry?.voltage!=null?entry.voltage+' V':'';
  return ['vdd','vddc','vddit'].map(k=>k.toUpperCase()+' '+(entry[k]==null?'—':entry[k]+' V')).join(' / ');
}

function mapMeasurementLabel(row,entry){
  const rails=['vdd','vddc','vddit'];
  const voltage=rails.some(k=>entry?.[k]!=null)
    ?rails.map(k=>entry[k]??'—').join('/')+' V'
    :entry?.voltage!=null?entry.voltage+' V':'';
  return ['TNO'+row.tno,entry?.name,voltage].filter(Boolean).join('  ');
}

function matchesReading(kind,entry){
  const info=itemInfo(entry);
  if(info.marker)return false;
  if(info.isb)return kind==='CURRENT';
  if(info.expected==='Pin voltage')return kind==='PIN';
  return kind!=='PIN'||!entry;
}

// Wafer zones, shared by Maps and Vmin info. The switch starts off; its settings are kept.
const zoneModes={ring:'Center / Middle ring / Edge',quadrant:'Cartesian quadrants (rotatable)',custom:'Custom (A, B, C…)'};
const zoneShort={ring:['C','M','E'],quadrant:['Q1','Q2','Q3','Q4'],custom:[...'ABCDEFG']};
const zoneColors=['#2563a8','#2a9d62','#d97a1c','#7b4bb3','#0f8f9c','#b0447a','#6b7480'];
const areaLimit=6;
const zoneParts={2:'Q1–Q2',3:'Q1–Q3',4:'Q1–Q4'};
const zoneFields={center:'Center %',edge:'Edge %',cx:'Center X',cy:'Center Y'};
const zoneState={on:false,mode:'ring',center:'',edge:'',cx:'',cy:'',parts:4,angle:0,areas:[],names:[],rest:''};
// The area being drawn on the simulated wafer. Undo keeps earlier areas.
let zoneArea=0,zoneUndo=[];
try{
  const saved=JSON.parse(pageStore.get('studio.zones')||'{}');
  if(zoneModes[saved.mode])zoneState.mode=saved.mode;
  if(Array.isArray(saved.areas))zoneState.areas=saved.areas.slice(0,areaLimit);
  if(Array.isArray(saved.names))zoneState.names=saved.names.map(String);
  zoneState.rest=String(saved.rest??'');
  if(zoneParts[saved.parts])zoneState.parts=saved.parts;
  if(Number.isFinite(saved.angle))zoneState.angle=saved.angle;
  for(const key of Object.keys(zoneFields))if(Number.isFinite(saved[key]))zoneState[key]=saved[key];
}catch{}
// The simulated wafer can be folded away on both pages. The zones stay in use.
// The border lines of the zones: a chosen color, or the one that differs most from the chips on screen.
const zoneLine={custom:'',shown:'#f00000'};
if(/^#[0-9a-f]{6}$/.test(pageStore.get('studio.zoneLine')??''))zoneLine.custom=pageStore.get('studio.zoneLine');
const lineChoices=['#f00000','#111111','#0033ff','#e000d0','#00a000','#ff7a00','#7a00ff'];
const colorReader=document.createElement('canvas').getContext('2d');
const labColors=new Map();
// OKLab, where equal distances look about equally different.
function labColor(color){
  if(!labColors.has(color)){
    colorReader.fillStyle='#000';colorReader.fillStyle=color;
    const [r,g,b]=[1,3,5].map(i=>parseInt(colorReader.fillStyle.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),n=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
    labColors.set(color,[.2104542553*l+.793617785*m-.0040720468*n,1.9779984951*l-2.428592205*m+.4505937099*n,.0259040371*l+.7827717662*m-.808675766*n]);
  }
  return labColors.get(color);
}
// [color, width] of the edge and the line drawn over it, for maps with these chip colors.
function zoneLineLooks(chips,width=4){
  const used=[...new Set(chips)].map(labColor);
  const clear=color=>Math.min(...used.map(other=>Math.hypot(...labColor(color).map((v,i)=>v-other[i]))));
  const line=zoneLine.custom||(used.length?lineChoices.reduce((best,color)=>clear(color)>clear(best)+.01?color:best):lineChoices[0]);
  return [[labColor(line)[0]>.75?'#17324d':'#fff',width+2],[line,width]];
}
const zoneLineOf=looks=>zoneLine.shown=looks[1][0];
let zoneLineTimer=0;
function setZoneLine(color,host){
  zoneLine.custom=color;
  pageStore.set('studio.zoneLine',color);
  // The page not on screen follows when it opens.
  for(const page of ['maps','analysis'])if(page!==s.page)s.shown.delete(page);
  clearTimeout(zoneLineTimer);
  zoneLineTimer=setTimeout(()=>{
    paintZoneWafer();
    if(s.page==='vmin')refreshVmin.paintZoneLines();
    else if(s.page==='maps'&&dbMap.result)paintMapZones();
    paintZoneTools(host);
  },120);
}
function zoneLineTools(host){
  const label=el('label','Border '),pick=el('select'),color=el('input');
  options(pick,{auto:'Auto color',custom:'Custom color'},zoneLine.custom?'custom':'auto');
  pick.title='Auto: the line color that stands out most from the chips on screen';
  pick.setAttribute('aria-label','Zone border color');
  Object.assign(color,{type:'color',value:zoneLine.custom||zoneLine.shown,hidden:!zoneLine.custom,title:'Choose the border color'});
  color.setAttribute('aria-label',color.title);
  pick.onchange=()=>{
    const own=pick.value==='custom';
    color.value=zoneLine.shown;
    color.hidden=!own;
    setZoneLine(own?zoneLine.shown:'',host);
  };
  color.oninput=()=>setZoneLine(color.value,host);
  label.append(pick,color);
  return label;
}
let zoneFolded=false;
zoneFolded=pageStore.get('studio.zoneFold')==='true';
function foldZones(folded){
  zoneFolded=folded;
  pageStore.set('studio.zoneFold',String(folded));
  paintZoneTools();
  paintZoneWafer();
}
const zoneQuery=()=>{
  const {on,areas,names,rest,...settings}=zoneState;
  if(!on)return null;
  // Areas without dies are left out by the calculation, together with their names.
  return settings.mode!=='custom'?settings:areas.some(area=>area.length)?{mode:'custom',areas,names:areas.map((_,i)=>names[i]??''),rest}:null;
};
let zoneTimer=0;
async function changeZones(change,wait=0,repaint=true){
  Object.assign(zoneState,change);
  // Without any area yet, the wafer is needed to draw one.
  if(zoneFolded&&(change.on||change.mode)&&zoneState.mode==='custom'&&!zoneState.areas.some(area=>area.length))foldZones(false);
  const {on,...settings}=zoneState;
  pageStore.set('studio.zones',JSON.stringify(settings));
  // The settings are valid again, so an earlier error is out of date.
  if($('notice').className==='failure')notice('');
  // Vmin info. draws its zones again when it opens, without calculating Vmin.
  if(s.page!=='maps')s.shown.delete('maps');
  clearTimeout(zoneTimer);
  if(wait){
    // While areas are drawn, the maps and charts follow after a short pause.
    if(repaint)paintZoneWafer();
    zoneTimer=setTimeout(safe(applyZones),wait);
    return;
  }
  paintZoneTools();
  void refreshZoneWafer();
  await applyZones();
}
async function applyZones(){
  // Redrawing would drop a map that is being moved.
  if(document.querySelector('.wm-moving')){zoneTimer=setTimeout(safe(applyZones),200);return;}
  if(s.page==='vmin')await refreshVmin.paintZones();
  else await refreshMapZones();
}
// The simulated wafer: the dies of the selected Lots without readings, on which zones are defined.
const zoneWafer={lots:[],names:[],dies:[],request:0};
// Zone settings saved in Database. set is the name in use.
const zoneSets={list:null,name:''};
function zoneBounds(){
  const {dies}=zoneWafer;
  if(!dies.length)return null;
  const xs=dies.map(die=>die[0]),ys=dies.map(die=>die[1]);
  return [Math.min(...xs),Math.max(...xs),Math.min(...ys),Math.max(...ys)];
}
async function refreshZoneWafer(){
  const request=++zoneWafer.request;
  if(!zoneState.on)return paintZoneWafer();
  const lots=s.page==='vmin'?refreshVmin.lots():[...dbMap.lotKeys];
  try{
    const wafer=await api('simulated-wafer',{lots,zones:zoneState.mode==='custom'?null:zoneQuery()});
    if(request!==zoneWafer.request)return;
    zoneSets.list??=(await api('zone-sets',{})).sets;
    if(request!==zoneWafer.request)return;
    const bounds=String(zoneBounds());
    Object.assign(zoneWafer,wafer);
    // The center sliders cover the dies of the chosen Lots.
    if(String(zoneBounds())!==bounds)paintZoneTools();
    // Keep the keyboard on the rotation handle when the wafer is drawn again.
    const host=document.activeElement?.closest?.('.zone-turn')?.closest('.zone-wafer');
    paintZoneWafer();
    host?.querySelector('.zone-turn')?.focus();
  }catch(error){if(request===zoneWafer.request)notice(error.message,'failure');}
}
// Dies drawn into the current area leave any other area. Dies already in it are taken out again.
function drawZone(dies){
  const picked=new Set(dies.map(String)),drawn=zoneState.areas.length?zoneState.areas:[[]];
  zoneArea=Math.min(zoneArea,drawn.length-1);
  const own=new Set(drawn[zoneArea].map(String)),erase=dies.every(die=>own.has(String(die)));
  const areas=drawn.map(area=>area.filter(die=>!picked.has(String(die))));
  if(!erase)areas[zoneArea].push(...dies);
  keepZones();
  // Letters stay in order: an area that lost all its dies disappears, unless it is the newest one.
  const current=areas[zoneArea],stays=(area,i)=>area.length||area===current&&i===areas.length-1;
  const kept=areas.filter(stays),names=areas.map((_,i)=>zoneState.names[i]??'').filter((_,i)=>stays(areas[i],i));
  zoneArea=Math.max(0,kept.includes(current)?kept.indexOf(current):Math.min(zoneArea,kept.length-1));
  // A few maps, the one next to the simulated wafer included, show the new area at once.
  liveZones({areas:kept,names});
}
function keepZones(){zoneUndo.push([zoneState.areas,zoneState.names,zoneArea]);}
function paintZoneWafer(){
  for(const host of document.querySelectorAll('.zone-wafer')){
    host.hidden=!zoneState.on||zoneFolded||host.closest('.page').hidden;
    if(host.hidden){host.replaceChildren();continue;}
    const {dies,lots}=zoneWafer,page=host.closest('.page').id.slice(5);
    if(!dies.length){host.replaceChildren(el('p','Import Raw Data first. The simulated wafer uses the die layout of your Lots.','zone-hint'));continue;}
    const custom=zoneState.mode==='custom',{areas}=zoneState,areaOf=new Map(areas.flatMap((area,i)=>area.map(die=>[String(die),i])));
    // An area that was just added is still empty, and the rest comes after it.
    const last=areas.some(area=>area.length)?areas.length:0;
    const zoneOf=([x,y,zone])=>custom?areaOf.get(x+','+y)??(last||null):zone;
    const letters=zoneShort[zoneState.mode],counts=new Map();
    for(const die of dies){const zone=zoneOf(die);counts.set(zone,(counts.get(zone)??0)+1);}
    const side=el('div',null,'zone-side'),list=el('div',null,'zone-list');
    const count=zone=>{const n=counts.get(zone)??0;return n+(n===1?' die':' dies');};
    const act=(name,title,fn,off)=>{const button=el('button',name,'quiet');button.type='button';button.title=title;button.disabled=!!off;button.onclick=safe(fn);return button;};
    const row=(tag,zone,name)=>{const node=el(tag,null,'zone-area'),mark=el('i');mark.style.background=zoneColors[zone];node.append(mark,el('b',name),el('span',count(zone)));return node;};
    // Names are stored while typing, without redrawing the field.
    const named=(node,value,label,save)=>{
      const line=el('div',null,'zone-row'),input=el('input');
      Object.assign(input,{type:'text',value,maxLength:24,placeholder:'Name (optional)'});
      input.setAttribute('aria-label',label);
      input.oninput=safe(()=>changeZones(save(input.value),600,false));
      line.append(node,input);
      return line;
    };
    side.append(el('strong','Simulated wafer'),el('p','Dies of '+lots.join(', '),'zone-hint'));
    if(custom){
      const shown=areas.length?areas:[[]],active=Math.min(zoneArea,shown.length-1);
      shown.forEach((_,i)=>{
        const button=row('button',i,'Area '+letters[i]);
        button.type='button';
        button.title='Draw area '+letters[i];
        button.setAttribute('aria-pressed',String(i===active));
        button.onclick=()=>{zoneArea=i;paintZoneWafer();};
        list.append(named(button,zoneState.names[i]??'','Name of area '+letters[i],value=>{
          const names=shown.map((_,k)=>zoneState.names[k]??'');names[i]=value;return {names};
        }));
      });
      const next=shown.length,full=next>=areaLimit;
      if(!full&&shown.at(-1).length)list.append(act('＋ Area '+letters[next],'Start the next area',()=>{
        keepZones();zoneArea=next;Object.assign(zoneState,{areas:[...areas,[]]});paintZoneWafer();
      }));
      if(last)list.append(named(row('div',last,letters[last]+' (rest)'),zoneState.rest,'Name of the remaining dies',rest=>({rest})));
      side.append(list);
      const actions=el('div',null,'zone-actions');
      actions.append(act('Undo','Go back one step',()=>{const [before,names,area]=zoneUndo.pop();zoneArea=area;return changeZones({areas:before,names},350);},!zoneUndo.length),
        act('Clear','Remove all areas',()=>{keepZones();zoneArea=0;return changeZones({areas:[],names:[],rest:''},350);},!areas.length));
      side.append(actions);
    }else{
      zoneWafer.names.forEach((name,zone)=>list.append(row('div',zone,name)));
      side.append(list);
    }
    if(zoneRefs[page])side.append(similarButton(page));
    side.append(zoneSetTools(act));
    host.replaceChildren(zoneWaferMap(dies,zoneOf,letters,custom),...(zoneRefs[page]?[zoneRefs[page].node]:[]),side);
  }
}
// One measured map can stand next to the simulated wafer, to draw the zones along with its values.
// Each page lists its own maps as [key, name, tile].
const zoneRefs={
  maps:{key:'',node:el('div',null,'zone-ref'),pane:'.wm-pane',tiles:()=>[...$('db-view').querySelectorAll('.wm-tile')]
    .filter(tile=>tile.querySelector('svg')).map(tile=>[tile.dataset.source,tile.mapInfo.name,tile])},
  vmin:{key:'',node:el('div',null,'zone-ref'),pane:'.vm-plane-scroll',tiles:()=>refreshVmin.tiles()}
};
for(const ref of Object.values(zoneRefs))ref.node.onpointerdown=down=>drawOnReference(ref,down);
// Areas can be drawn on the measured map too. The map may be drawn again meanwhile, so its cells are read at the end.
function drawOnReference({node,pane},down){
  const frame=node.querySelector(pane);
  if(down.button||zoneState.mode!=='custom'||!frame||down.target===frame||!frame.contains(down.target))return;
  down.preventDefault();
  const limits=frame.getBoundingClientRect(),box=el('div',null,'zone-drag');
  const within=(value,low,high)=>Math.max(low,Math.min(high,value));
  let area={left:down.clientX,right:down.clientX,top:down.clientY,bottom:down.clientY};
  const move=event=>{
    if(!box.isConnected){
      if(Math.hypot(event.clientX-down.clientX,event.clientY-down.clientY)<5)return;
      document.body.append(box);
    }
    const x=within(event.clientX,limits.left,limits.right),y=within(event.clientY,limits.top,limits.bottom);
    area={left:Math.min(x,down.clientX),right:Math.max(x,down.clientX),top:Math.min(y,down.clientY),bottom:Math.max(y,down.clientY)};
    Object.assign(box.style,{left:area.left+'px',top:area.top+'px',width:area.right-area.left+'px',height:area.bottom-area.top+'px'});
  };
  const finish=event=>{
    removeEventListener('pointermove',move);
    for(const name of ['pointerup','pointercancel','blur'])removeEventListener(name,finish);
    removeEventListener('keydown',escape,true);
    box.remove();
    if(event.type!=='pointerup')return;
    const picked=new Set([...node.querySelectorAll(pane+' [data-die]')].filter(cell=>{
      const at=cell.getBoundingClientRect();
      return at.left<=area.right&&at.right>=area.left&&at.top<=area.bottom&&at.bottom>=area.top;
    }).map(cell=>cell.dataset.die));
    // Only dies of the simulated wafer can belong to an area.
    const dies=zoneWafer.dies.filter(([x,y])=>picked.has(x+','+y)).map(([x,y])=>[x,y]);
    if(dies.length)safe(drawZone)(dies);
  };
  const escape=event=>{if(event.key==='Escape'){event.preventDefault();finish(event);}};
  addEventListener('pointermove',move);
  for(const name of ['pointerup','pointercancel','blur'])addEventListener(name,finish);
  addEventListener('keydown',escape,true);
}
function setZoneReference(page,key){
  zoneRefs[page].key=key;
  paintZoneReference(page);
}
function paintZoneReference(page){
  updateSimilarButton(page);
  const ref=zoneRefs[page],{node}=ref,tiles=ref.tiles(),tile=tiles.find(([key])=>key===ref.key)?.[2];
  const pick=el('select');
  pick.setAttribute('aria-label','Wafer map next to the simulated wafer');
  lotOptions(pick,[['','Compare with a wafer…'],...tiles.map(([key,name])=>[key,name])],tile?ref.key:'');
  pick.disabled=!tiles.length;
  pick.onchange=()=>setZoneReference(page,pick.value);
  const head=el('div',null,'zone-ref-head'),old=node.querySelector(ref.pane),at=old&&[old.scrollLeft,old.scrollTop];
  head.append(pick);
  node.classList.toggle('wm-values',page==='maps'&&$('db-values').checked);
  node.classList.toggle('filled',!!tile);
  node.classList.toggle('draw',zoneState.mode==='custom');
  if(!tile){
    node.style.width='';
    node.replaceChildren(head,el('p',tiles.length?'Or drag a wafer map here.':pickHint,'zone-hint'));
    return;
  }
  const close=el('button','✕','quiet');
  close.type='button';close.title='Remove this wafer map from here';close.setAttribute('aria-label',close.title);
  close.onclick=()=>setZoneReference(page,'');
  head.append(close);
  const pane=tile.querySelector(ref.pane).cloneNode(true),medians=tile.querySelector('.wm-zones');
  for(const cell of pane.querySelectorAll('[data-open]'))cell.removeAttribute('data-open');
  for(const cell of pane.querySelectorAll('[data-die]'))cell.removeAttribute('stroke');
  // The copy is for drawing areas. The map below stays the one to open a die from.
  for(const cell of pane.querySelectorAll('button')){cell.tabIndex=-1;cell.setAttribute('aria-pressed','false');}
  const card=el('div',null,'wm-tile');
  card.append(pane,...(medians?[medians.cloneNode(true)]:[]));
  if(tile.offsetWidth)node.style.width=tile.offsetWidth+'px';
  node.replaceChildren(head,card);
  if(at)[pane.scrollLeft,pane.scrollTop]=at;
}
function zoneDock(page,key){
  const card=$('page-'+page).querySelector('.zone-card');
  const ready=()=>zoneState.on;
  return {
    ready,
    over(x,y){
      const box=card.getBoundingClientRect();
      return ready()&&x>=box.left&&x<=box.right&&y>=box.top&&y<=box.bottom;
    },
    show(on){card.classList.toggle('dock',on&&ready());if(!on)card.classList.remove('dock-over');},
    mark(on){card.classList.toggle('dock-over',on);},
    drop(){if(zoneFolded)foldZones(false);setZoneReference(page,key);},
    // The same from the menu of the map, where the zones can still be off.
    menu(){
      const ref=zoneRefs[page];
      if(!ref.tiles().some(([name])=>name===key))return [];
      if(ready()&&ref.key===key)return [['Remove from Wafer zones',()=>setZoneReference(page,'')]];
      return [['Add to Wafer zones',safe(async()=>{
        if(!ready())await changeZones({on:true});
        this.drop();
        const top=card.getBoundingClientRect().top,bar=document.querySelector('.top').getBoundingClientRect().bottom+12;
        if(top<bar||top>innerHeight/2)scrollBy({top:top-bar,behavior:document.documentElement.classList.contains('calm')?'auto':'smooth'});
      })]];
    }
  };
}
function zoneSetTools(act){
  const box=el('div',null,'zone-sets'),sets=zoneSets.list??[],pick=el('select'),input=el('input');
  const find=name=>sets.find(set=>set.name.toLowerCase()===name.trim().toLowerCase());
  lotOptions(pick,[['',sets.length?'Choose saved zones…':'No saved zones yet'],...sets.map(set=>[set.name,set.name])],find(zoneSets.name)?.name??'');
  pick.setAttribute('aria-label','Saved zones');
  pick.disabled=!sets.length;
  pick.onchange=safe(()=>{
    const set=find(pick.value);
    if(!set)return;
    keepZones();
    zoneSets.name=set.name;
    zoneArea=0;
    const blank=value=>value??'';
    return changeZones(set.mode==='custom'?{mode:'custom',areas:set.areas,names:set.names,rest:set.rest}:
      {mode:set.mode,center:blank(set.center),edge:blank(set.edge),cx:blank(set.cx),cy:blank(set.cy),parts:set.parts??4,angle:set.angle??0});
  });
  Object.assign(input,{type:'text',value:zoneSets.name,maxLength:40,placeholder:'Name of these zones'});
  input.setAttribute('aria-label','Name of these zones');
  const save=act('Save','Save these zones in Database',async()=>{
    const name=input.value.trim().replace(/\s+/g,' ');
    zoneSets.list=(await api('zone-set-save',{name,zones:zoneQuery()})).sets;
    zoneSets.name=name;
    paintZoneWafer();
    notice('Saved zones "'+name+'" in Database.');
  });
  save.className='secondary';
  // Deleting takes a second click.
  const remove=act('Delete','Delete the saved zones with this name',async()=>{
    if(!remove.armed){remove.armed=true;remove.textContent='Confirm delete';return;}
    zoneSets.list=(await api('zone-set-delete',{name:find(input.value).name})).sets;
    zoneSets.name='';
    paintZoneWafer();
  });
  const refresh=()=>{
    const known=find(input.value);
    save.textContent=known?'Replace saved':'Save';
    save.disabled=!input.value.trim();
    remove.hidden=!known;
    remove.armed=false;remove.textContent='Delete';
  };
  input.oninput=()=>{zoneSets.name=input.value;refresh();};
  refresh();
  box.append(el('strong','Saved zones'),pick,input,save,remove);
  return box;
}
const wrapAngle=angle=>Math.round((angle%360+360)%360*10)/10%360;
// The axes turn at once, the dies follow, and the charts wait for a short pause.
function rotateZones(angle){
  const next=wrapAngle(angle);
  if(next===zoneState.angle)return;
  liveZones({angle:next});
  paintZoneTools();
}
function turnZones(event,host,center){
  if(event.button)return;
  event.preventDefault();
  const move=event=>{
    // The wafer is drawn again while it turns, so always measure the current one.
    const box=host.querySelector('svg').getBoundingClientRect();
    const dx=event.clientX-box.left-box.width*center,dy=event.clientY-box.top-box.width*center;
    if(Math.hypot(dx,dy)>8)rotateZones(Math.round(Math.atan2(dx,-dy)*36/Math.PI)*5);
  };
  const stop=()=>{
    window.removeEventListener('pointermove',move);
    window.removeEventListener('pointerup',stop);
    window.removeEventListener('pointercancel',stop);
    document.body.classList.remove('zone-turning');
  };
  document.body.classList.add('zone-turning');
  window.addEventListener('pointermove',move);
  window.addEventListener('pointerup',stop);
  window.addEventListener('pointercancel',stop);
}
function zoneWaferMap(dies,zoneOf,letters,custom){
  const xs=dies.map(die=>die[0]),ys=dies.map(die=>die[1]),x0=Math.min(...xs),y0=Math.min(...ys);
  const nx=Math.max(...xs)-x0+1,ny=Math.max(...ys)-y0+1,size=420,edge=30,middle=edge+size/2;
  // Cells are stretched so that the dies fill a round wafer, whatever their real shape.
  const far=Math.max(...dies.flatMap(([x,y])=>[0,1].flatMap(a=>[0,1].map(b=>Math.hypot((x-x0+a)/nx-.5,(y-y0+b)/ny-.5)))));
  const span=(size/2-8)/far,w=span/nx,h=span/ny,left=middle-span/2,top=middle-span/2;
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+(size+edge+14)+' '+(size+edge+14),role:'img','aria-label':'Simulated wafer',class:custom?'draw':''});
  const add=(tag,attrs,text)=>{const node=exportSvgNode(tag,attrs,text);svg.append(node);return node;};
  add('circle',{cx:middle,cy:middle,r:size/2,class:'wafer-disc'});
  const text=(x,y,value,attrs={})=>add('text',{x,y,'text-anchor':'middle','pointer-events':'none',...attrs},value);
  const cells=dies.map(die=>{
    const [x,y]=die,zone=zoneOf(die),px=left+(x-x0)*w,py=top+(y-y0)*h;
    const cell=add('rect',{x:px+.75,y:py+.75,width:Math.max(1,w-1.5),height:Math.max(1,h-1.5),rx:Math.min(3,w/8),fill:zone==null?'#e3eaf0':zoneColors[zone],class:'zone-die','data-die':x+','+y});
    cell.append(exportSvgNode('title',{},'X '+x+' · Y '+y+(zone==null?'':' · '+letters[zone])));
    if(zone!=null&&Math.min(w,h)>=15)text(px+w/2,py+h/2+4,letters[zone],{class:'zone-letter'});
    return {die:[x,y],px,py};
  });
  for(let i=0,step=Math.ceil(20/w);i<nx;i+=step)text(left+(i+.5)*w,14,x0+i,{class:'zone-axis'});
  for(let j=0,step=Math.ceil(16/h);j<ny;j+=step)text(14,top+(j+.5)*h+4,y0+j,{class:'zone-axis'});
  // The zones and the wafer are outlined as on the maps. The axes below show the exact angles of the quadrants.
  const turned=zoneState.mode==='quadrant',looks=zoneLineLooks(dies.map(die=>zoneColors[zoneOf(die)]??'#e3eaf0'));
  const outline=zoneBorders(dies,new Map(dies.map(die=>[die[0]+','+die[1],turned?0:zoneOf(die)??-1])))
    .map(([x1,y1,x2,y2])=>'M'+(left+(x1-x0)*w)+' '+(top+(y1-y0)*h)+'L'+(left+(x2-x0)*w)+' '+(top+(y2-y0)*h)).join('');
  svg.style.setProperty('--zone-line',looks[1][0]);
  for(const [stroke,width] of looks)add('path',{d:outline,stroke,'stroke-width':width,'stroke-linecap':'round',fill:'none','pointer-events':'none','data-zone-line':''});
  if(turned){
    // One line from the wafer center to the edge per quadrant. The first one carries the handle.
    const at=(turn,radius)=>[middle+radius*Math.sin(turn*Math.PI/180),middle-radius*Math.cos(turn*Math.PI/180)];
    for(let i=0;i<zoneState.parts;i++){
      const [x2,y2]=at(zoneState.angle+i*360/zoneState.parts,size/2);
      add('line',{x1:middle,y1:middle,x2,y2,class:'zone-cross'});
    }
    const [x,y]=at(zoneState.angle,size/2);
    const handle=add('g',{class:'zone-turn',transform:'translate('+x+' '+y+')',tabindex:0,role:'slider','aria-label':'Rotate the axes',
      'aria-valuemin':0,'aria-valuemax':359,'aria-valuenow':zoneState.angle,'aria-valuetext':zoneState.angle+'°'});
    handle.append(exportSvgNode('title',{},'Drag to rotate, or use the arrow keys'),exportSvgNode('circle',{r:11}),
      exportSvgNode('path',{d:'M4.6 -2.6A5.3 5.3 0 1 0 5.2 1.4M5.4 -6V-2.2H1.6'}));
    handle.onpointerdown=event=>turnZones(event,svg.parentElement,middle/svg.viewBox.baseVal.width);
    handle.onkeydown=safe(async event=>{
      const step={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1}[event.key];
      if(!step)return;
      event.preventDefault();
      const host=svg.parentElement;
      rotateZones(zoneState.angle+step*(event.shiftKey?1:5));
      host.querySelector('.zone-turn')?.focus();
    });
  }
  if(custom)boxDies(svg,({x,y,width,height})=>cells.filter(({px,py})=>px<x+width&&px+w>x&&py<y+height&&py+h>y).map(cell=>cell.die),safe(drawZone));
  return svg;
}
// Drag a box over dies, or click a single die.
function boxDies(svg,hit,done){
  svg.addEventListener('pointerdown',down=>{
    if(down.button)return;
    down.preventDefault();
    svg.setPointerCapture(down.pointerId);
    const matrix=svg.getScreenCTM().inverse(),point=event=>new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix);
    const from=point(down);
    let box=null,dies=hit({x:from.x,y:from.y,width:.01,height:.01});
    const move=event=>{
      if(!box){
        if(Math.hypot(event.clientX-down.clientX,event.clientY-down.clientY)<5)return;
        box=exportSvgNode('rect',{class:'zone-box'});
        svg.append(box);
      }
      const to=point(event),area={x:Math.min(from.x,to.x),y:Math.min(from.y,to.y),width:Math.abs(from.x-to.x),height:Math.abs(from.y-to.y)};
      for(const [key,value] of Object.entries(area))box.setAttribute(key,value);
      dies=hit(area);
    };
    const finish=event=>{
      svg.removeEventListener('pointermove',move);
      for(const name of ['pointerup','pointercancel'])svg.removeEventListener(name,finish);
      box?.remove();
      if(event.type==='pointerup'&&dies.length)void done(dies);
    };
    svg.addEventListener('pointermove',move);
    for(const name of ['pointerup','pointercancel'])svg.addEventListener(name,finish);
  });
}
// While a zone control moves, the simulated wafer and a few maps follow at once. Everything else waits for a pause.
const liveMapLimit=8,zoneLive={busy:false,again:false};
function liveZones(change){
  safe(()=>changeZones(change,350))();
  safe(async()=>{
    if(zoneLive.busy){zoneLive.again=true;return;}
    zoneLive.busy=true;
    try{
      do{
        zoneLive.again=false;
        await refreshZoneWafer();
        const few=s.page==='vmin'?refreshVmin.tiles().length<=liveMapLimit:s.page==='maps'&&dbMap.result?.results.length<=liveMapLimit;
        if(few&&!zoneLive.again){
          // Drawn now, so the later drawing is not needed.
          clearTimeout(zoneTimer);
          await applyZones();
        }
      }while(zoneLive.again);
    }finally{zoneLive.busy=false;}
  })();
}
function zoneSlider(host,key,name,{min,max,step,auto,unit='',limit=()=>max,title}){
  const label=el('label',name,'zone-slider'),input=el('input'),shown=el('b');
  const show=()=>{shown.textContent=zoneState[key]===''?'Auto':zoneState[key]+unit;};
  Object.assign(input,{type:'range',min,max,step,title});
  input.value=zoneState[key]===''?auto:zoneState[key];
  input.oninput=()=>{
    const value=Math.min(Number(input.value),limit());
    input.value=value;
    if(value===zoneState[key])return;
    liveZones({[key]:value});
    show();
    host.querySelector('.zone-reset').hidden=false;
  };
  // This row keeps the pointer; the one on the other page is drawn again.
  input.onchange=()=>paintZoneTools(host);
  show();
  label.append(input,shown);
  return label;
}
function paintZoneTools(except){
  for(const host of document.querySelectorAll('.zone-tools')){
    if(host===except)continue;
    // Keep focus and the native switch transition when the controls beside it change.
    if(!host.firstElementChild){
      const toggle=el('label',null,'zone-switch'),box=el('input');
      box.type='checkbox';
      box.onchange=safe(()=>changeZones({on:box.checked}));
      toggle.append(box,'Wafer zones');
      host.append(toggle);
    }
    host.firstElementChild.querySelector('input').checked=zoneState.on;
    const parts=[];
    if(zoneState.on){
      const mode=el('select');
      mode.setAttribute('aria-label','Zone mode');
      options(mode,zoneModes,zoneState.mode);
      mode.onchange=safe(()=>{
        // Another mode is not the saved set any more, so Save must not replace it by accident.
        zoneSets.name='';
        return changeZones({mode:mode.value});
      });
      parts.push(mode);
      if(zoneState.mode==='quadrant'){
        const count=el('select');
        count.setAttribute('aria-label','Number of quadrants');
        options(count,zoneParts,zoneState.parts);
        count.onchange=safe(()=>changeZones({parts:Number(count.value)}));
        parts.push(count,zoneSlider(host,'angle','Rotation',{min:0,max:359,step:1,unit:'°',title:'Clockwise. You can also drag the round handle on the simulated wafer.'}));
      }
      if(zoneState.mode==='ring'){
        const share=key=>zoneState[key]===''?100/3:zoneState[key],third=Math.round(100/3);
        const title='Percent of the chips. The Middle ring takes the rest. Auto: one third each.';
        parts.push(zoneSlider(host,'center',zoneFields.center,{min:5,max:90,step:1,auto:third,unit:'%',title,limit:()=>Math.floor(95-share('edge'))}),
          zoneSlider(host,'edge',zoneFields.edge,{min:5,max:90,step:1,auto:third,unit:'%',title,limit:()=>Math.floor(95-share('center'))}));
        const bounds=zoneBounds();
        if(bounds)for(const [key,min,max] of [['cx',bounds[0],bounds[1]],['cy',bounds[2],bounds[3]]])
          parts.push(zoneSlider(host,key,zoneFields[key],{min,max,step:.5,auto:(min+max)/2,title:'Die coordinate of the wafer center. Auto: the middle of the Lot’s dies.'}));
      }
      if(zoneState.mode!=='custom'){
        const turned=zoneState.mode==='quadrant',reset=el('button',turned?'Reset':'Auto','quiet zone-reset');
        reset.type='button';reset.title=turned?'Turn the axes back to 0°':'Size the zones by chip count again';
        reset.hidden=turned?!zoneState.angle:Object.keys(zoneFields).every(key=>zoneState[key]==='');
        reset.onclick=safe(()=>changeZones(turned?{angle:0}:{center:'',edge:'',cx:'',cy:''}));
        parts.push(reset);
      }
      parts.push(zoneLineTools(host));
      const fold=el('button',zoneFolded?'▾ Show wafer':'▴ Hide wafer','quiet zone-fold');
      fold.type='button';fold.title=zoneFolded?'Show the simulated wafer and saved zones':'Hide the simulated wafer. The zones stay in use.';
      fold.setAttribute('aria-expanded',String(!zoneFolded));
      fold.onclick=()=>{foldZones(!zoneFolded);host.querySelector('.zone-fold').focus();};
      parts.push(fold);
    }
    while(host.childElementCount>1)host.lastElementChild.remove();
    host.append(...parts);
  }
}
paintZoneTools();
const seriesKey=(tno,kind,version)=>JSON.stringify([tno,kind,version]);
lotOptions($('lot-index'),Object.entries(itemIndexes),pageStore.get('studio.lotIndex'));
lotOptions($('db-index'),Object.entries(itemIndexes),pageStore.get('studio.mapIndex'));
async function updateLotSeries(){
  const stage=$('lot-step').value;
  const sources=new Map(lotState.selectedSources.filter(source=>!stage||lotStageLabel(source)===stage).map(source=>[source.id,source]));
  // Every test version uses its own saved Flow for names, order and voltages. Other TNOs follow without a name.
  const flows=new Map(Object.entries(s.generalSaved||{}).filter(([,config])=>config.rows.length)
    .map(([key,config])=>[key,new Map(config.rows.map((row,index)=>[Number(row.tno),{...row,index}]))]));
  const measurements=new Map(),index=$('lot-index').value,cats=new Map(Object.entries(s.generalSaved||{}).map(([key,flow])=>[key,testCats(flow)])),noFlow=testCats();
  for(const row of lotState.catalog.series){
    const source=sources.get(row.source);
    if(!source)continue;
    // The fail bits of the blocks belong to the test. They are chosen with Block, not in the menu.
    const kind=row.kind==='FBC by BLK'?'FBC':row.kind;
    if(!inItemIndex(index,kind,(cats.get(testVersionLabel(source.version))??noFlow)(row.tno,kind)))continue;
    const flow=flows.get(testVersionLabel(source.version)),entry=flow?.get(row.tno);
    const info=itemInfo(entry);
    if(!matchesReading(row.kind,entry))continue;
    const mismatch=info.expected&&info.expected!==lotMetric[row.kind]&&row.kind!=='FBC by BLK';
    const group=info.group==='ISB Judge'&&row.kind!=='CURRENT'?'Check item':info.group;
    const warning=mismatch?'Expected '+info.expected:flow&&!entry?'Not in Flow':'';
    const key=seriesKey(row.tno,row.kind,source.version);
    if(!measurements.has(key))measurements.set(key,{tno:row.tno,kind:row.kind,entry,group,warning,sources:[]});
    measurements.get(key).sources.push(source);
  }
  lotState.measurements=measurements;
  const count=[...lotState.chosen.values()].filter(wafers=>wafers.size).length;
  const available=row=>new Set(row.sources.map(sourceCardId)).size;
  const versionOf=row=>testVersionLabel(row.sources[0].version),mixed=new Set([...measurements.values()].map(versionOf)).size>1;
  // A sweep reads several currents or fail bit counts at once. It is offered for the tests that the chosen wafers have.
  lotState.sweeps=new Map();
  const swept=[...measurements.values()].filter(row=>['CURRENT','FBC'].includes(row.kind)&&row.entry).sort((a,b)=>a.entry.index-b.entry.index);
  const sweepRows=[...Map.groupBy(swept,row=>versionOf(row)+'|'+row.kind).values()].flatMap(tests=>{
    const version=versionOf(tests[0]),{kind}=tests[0];
    return (kind==='FBC'?failBitSweeps(s.flowSweeps?.[version]??[],tests):currentSweeps(tests)).map((sweep,i)=>{
      const value='sweep|'+version+'|'+sweep.key,group=(mixed?version+' · ':'')+(sweep.group??'Current sweep'),byTno=new Map(tests.map(row=>[row.tno,row.sources]));
      const sources=[...new Map(sweep.steps.flatMap(step=>byTno.get(step.tno)).map(source=>[source.id,source])).values()];
      lotState.sweeps.set(value,{...sweep,kind,value,sources,version});
      return {value,version,kind,tno:0,at:i-1e3,family:group,group,text:sweep.text,title:sweep.steps.map(step=>'TNO '+step.tno+' · '+step.name).join('\n')};
    });
  });
  const afm=new Map([...measurements.values()].map(versionOf).map(version=>[version,afmSections(s.generalSaved?.[version])]));
  const rows=[...measurements].filter(([,row])=>row.kind!=='FBC by BLK').map(([value,row])=>{
    const lots=available(row),known=!!row.entry||!flows.has(versionOf(row)),lead=mixed?versionOf(row)+' · ':'';
    const place=itemMenuRow(row.tno,row.entry,row.kind,afm.get(versionOf(row)),known),text=[place.text,row.entry?row.warning:'',lots<count?lots+'/'+count+' Lots':''].filter(Boolean).join(' · ');
    return {value,tno:row.tno,kind:row.kind,at:row.entry?.index??1e6,version:versionOf(row),text,
      family:lead+place.family,group:lead+place.group,title:[text,supplyText(row.entry)].filter(Boolean).join('\n')};
  }).concat(sweepRows).sort((a,b)=>numericOrder(a.version,b.version)||itemMenuOrder(a,b));
  fillItemMenu($('lot-series'),groupedItems(rows),lotState.target?.series??$('lot-series').value);
  await loadLotDistribution();
}

function updatingLotChart(value){
  $('lot-chart-updating').hidden=!value;
  const jump=$('lot-to-maps'),reason=value?'Wait for the chart to finish updating':
    mapJumpReason(lotState.result&&lotState.query,lotState.sources);
  jump.disabled=!!reason;
  jump.title=reason||'Open this item and its wafers in Maps';
  for(const button of $('lot-result').querySelectorAll('.chart-export-actions button'))button.disabled=value;
}

async function runLatestLotChart(){
  if(lotState.chartBusy||lotState.timer!==null||!lotState.queued)return;
  const request=lotState.queued;
  lotState.queued=null;
  lotState.chartBusy=true;
  try{await request();}
  finally{
    lotState.chartBusy=false;
    if(lotState.queued)void runLatestLotChart();
  }
}

async function loadLotDistribution(){
  const revision=++lotState.request;
  const chosen=lotState.measurements.get($('lot-series').value),sweep=lotState.sweeps.get($('lot-series').value);
  lotState.sweep=null;
  const blocks=chosen?.kind==='FBC'?lotState.measurements.get(seriesKey(chosen.tno,'FBC by BLK',chosen.sources[0].version)):null;
  const measurement=blocks&&$('lot-blk').value!=='chip'?blocks:chosen;
  lotState.result=null;
  clearTimeout(lotState.timer);
  lotState.timer=null;
  lotState.queued=null;
  $('lot-pin-label').hidden=measurement?.kind!=='PIN';
  $('lot-blk-label').hidden=!blocks;
  if(sweep){
    lotState.target=null;
    updatingLotChart(true);
    lotState.queued=()=>loadLotSweep(sweep,revision);
    lotState.timer=setTimeout(()=>{lotState.timer=null;void runLatestLotChart();},75);
    return;
  }
  if(!measurement){
    updatingLotChart(false);
    lotState.target=null;
    put('lot-result',el('p',[...lotState.chosen.values()].some(wafers=>wafers.size)?'No measurements match this selection. Choose another Index.':pickHint,'card empty'));
    return;
  }
  const {tno,kind,sources}=measurement;
  const pin=kind==='PIN'?$('lot-pin').value:'';
  const blk=kind==='FBC by BLK'?$('lot-blk').value:'';
  const cards=new Map();
  for(const source of sources){
    const id=sourceCardId(source);
    if(!cards.has(id))cards.set(id,{lot_key:lotName(source),version:source.version,wafers:new Set(),stages:new Set()});
    const group=cards.get(id);
    group.wafers.add(source.wafer);
    group.stages.add(lotStageLabel(source));
  }
  const scopes=[...cards.values()].sort((a,b)=>a.lot_key.localeCompare(b.lot_key)||a.version.localeCompare(b.version));
  // Wafer labels show the version only when versions are mixed.
  const mixed=new Set(scopes.map(group=>group.version)).size>1;
  const describeScopes=()=>scopes.map(group=>{
    const waferLabel=group.wafers.size===1?group.lot_key+lotWafer([...group.wafers][0]):group.lot_key+' · '+group.wafers.size+' wafers';
    return [waferLabel,stagesText(group.stages),testVersionLabel(group.version)].join(' ');
  }).join(' | ');
  // Every chart and table: ISB VDDIT 0.90V (µA), then TNO110 · 5 wafers WT1 Ver.EA and the three supplies.
  const vddc=measurement.entry&&('vdd' in measurement.entry?measurement.entry.vddc:measurement.entry.voltage);
  const reportTitle=[measurement.entry?.name||'TNO'+tno,pin,kind==='FBC by BLK'&&(blk?'BLK '+blk:'All blocks'),vddc==null?'':Number(vddc).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:12})+'V'].filter(Boolean).join(' ');
  const alike=new Set(scopes.map(group=>JSON.stringify([group.version,[...group.stages].sort(numericOrder)]))).size===1;
  const waferCount=scopes.reduce((sum,group)=>sum+group.wafers.size,0),{stages,version}=scopes[0];
  const reportScope=alike?waferCount+(waferCount===1?' wafer ':' wafers ')+stagesText(stages)+' '+testVersionLabel(version):describeScopes();
  const reportLines=['TNO'+tno+' · '+reportScope,[supplyText(measurement.entry),measurement.warning].filter(Boolean).join(' · ')].filter(Boolean);
  updatingLotChart(true);
  lotState.queued=async()=>{
    if(revision!==lotState.request)return;
    try{
      const [result]=await Promise.all([api('lot-distribution',{sources:sources.map(source=>source.id),tno,kind,blk,pin}),loadBoxOptions()]);
      if(revision!==lotState.request)return;
      Object.assign(lotState,{reportTitle,reportLines});
      lotState.chartScope={lot_scopes:lotScopes(sources),...chartFolders(kind,measurement.entry,tno)};
      lotState.filename=['TNO'+tno,pin,blk&&'BLK '+blk].filter(Boolean).join(' ');
      const sourceKey=(lot,row)=>JSON.stringify([lot,row.version,row.wafer,row.step]);
      const byRun=Map.groupBy(sources,source=>sourceKey(source.lot,source));
      lotState.query={tno,kind,blk,pin};
      lotState.sources=sources;
      const labels=new Map();
      for(const group of result.groups){
        const runs=byRun.get(sourceKey(group.source_lot,group))??[],source=runs.at(-1);
        group.sources=runs;
        const wt=source?.wt??group.wt;
        const wafer=group.lot+lotWafer(group.wafer);
        group.run=[wafer,wt==null?'':stageText('WT'+wt),mixed?testVersionLabel(group.version):''].filter(Boolean).join(' · ');
        const matches=labels.get(group.run)??[];
        matches.push({group,id:source?.id});
        labels.set(group.run,matches);
      }
      // Tell repeated runs of one wafer apart.
      for(const matches of labels.values()){
        if(new Set(matches.map(match=>match.id)).size>1)for(const {group,id} of matches)group.run+=' · #'+id;
      }
      for(const group of result.groups)group.label=group.run;
      lotState.result=result;
      renderLotResult();
      updatingLotChart(false);
      showTarget();
    }catch(error){
      if(revision!==lotState.request)return;
      put('lot-result',el('p',error.message,'card empty'));
      updatingLotChart(false);
      notice(error.message,'failure');
    }
  };
  lotState.timer=setTimeout(()=>{
    lotState.timer=null;
    void runLatestLotChart();
  },75);
}

// The tests of a sweep that are turned off, by sweep. They stay off while the program is open.
const sweepOff=new Map();
function sweepItems({value,all,axis}){
  const off=sweepOff.get(value)??new Set(),row=el('div',null,'picker-row lot-sweep-items'),list=el('div',null,'picker-list');
  const [every,none]=[['all','Select all items'],['clear','Clear all items']].map(([icon,text])=>iconButton(el('button'),icon,text));
  const show=()=>{
    all.forEach((step,i)=>list.children[i].setAttribute('aria-pressed',String(!off.has(step.tno))));
    markChoice(every,none,all.length-off.size,all.length);
  };
  const change=run=>safe(event=>{run(event);sweepOff.set(value,off);show();return loadLotDistribution();});
  list.append(...all.map(step=>{
    const pick=el('button',step.name+(axis==='Pattern'?'':' V'),'pick');
    pick.type='button';
    pick.dataset.tno=step.tno;
    pick.title='TNO '+step.tno+' · '+step.entry.name+'. Shift + click keeps only this one.';
    pick.onclick=change(event=>{
      if(event.shiftKey){off.clear();for(const other of all)if(other!==step)off.add(other.tno);}
      else if(!off.delete(step.tno))off.add(step.tno);
    });
    return pick;
  }));
  every.onclick=change(()=>off.clear());
  none.onclick=change(()=>{for(const step of all)off.add(step.tno);});
  row.setAttribute('role','group');
  row.setAttribute('aria-label','Items of this sweep');
  row.append(el('b','Items'),every,none,list);
  show();
  return row;
}
async function loadLotSweep(whole,revision){
  if(revision!==lotState.request)return;
  const off=sweepOff.get(whole.value),sweep={...whole,all:whole.steps,steps:whole.steps.filter(step=>!off?.has(step.tno))};
  try{
    const [raw]=await Promise.all([!sweep.steps.length?null:api('lot-sweep',{sources:sweep.sources.map(source=>source.id),tnos:sweep.steps.map(step=>step.tno),kind:sweep.kind}),loadBoxOptions()]);
    if(revision!==lotState.request)return;
    const name=[sweep.supply,sweep.pattern,sweep.stage].filter(Boolean).join(' '),wafers=new Set(sweep.sources.map(source=>sourceCardId(source)+'/'+source.wafer)).size;
    lotState.reportTitle=name+(sweep.pattern===undefined?' '+sweep.voltage.toFixed(2)+'V patterns':' sweep');
    lotState.reportLines=['TNO'+sweep.steps.map(step=>step.tno).join(', ')+' · '+wafers+(wafers===1?' wafer ':' wafers ')+stagesText(sweep.sources.map(lotStageLabel))+' '+sweep.version];
    lotState.chartScope={lot_scopes:lotScopes(sweep.sources),category:sweep.kind==='FBC'?'FBC':'ISB',item:lotState.reportTitle};
    lotState.filename=lotState.reportTitle;
    lotState.sources=sweep.sources;
    lotState.sweep={...sweep,raw};
    renderLotResult();
  }catch(error){
    if(revision!==lotState.request)return;
    put('lot-result',el('p',error.message,'card empty'));
    notice(error.message,'failure');
  }
  if(revision===lotState.request)updatingLotChart(false);
}
// Every Lot or wafer has one box per test of the sweep, and a line through the medians shows how they change.
function renderLotSweep(){
  // The buttons are drawn again with the chart, so the keyboard stays on the one that was used.
  const used=document.activeElement?.closest('.lot-sweep-items')&&document.activeElement;
  const items=sweepItems(lotState.sweep),shown=text=>{const card=el('section',null,'card lot-plot');card.append(items,el('p',text,'empty'));put('lot-result',card);};
  drawLotSweep(items,shown);
  if(used)[...items.querySelectorAll('button')].find(button=>used.dataset.tno?button.dataset.tno===used.dataset.tno:button.getAttribute('aria-label')===used.getAttribute('aria-label'))?.focus({preventScroll:true});
}
function drawLotSweep(items,showText){
  if(!lotState.sweep.raw){lotState.redraws=[];lotState.markViews=[];return showText('Select an item of this sweep.');}
  const {raw,steps,axis,sources}=lotState.sweep,byWafer=lotState.by==='wafer',unit=lotUnits[raw.kind]||raw.unit,factor=unitFactors[raw.kind]?.[unit]??1;
  const places=new Map(steps.map((step,i)=>[step.tno,i])),number=numberFor(unit);
  const groups=structuredClone(raw[byWafer?'wafer':'lot']).sort((a,b)=>places.get(a.tno)-places.get(b.tno)),lots=shortLots(groups.map(g=>g.lot),typedLots());
  const stages=byWafer&&new Set(groups.map(g=>g.step)).size>1,batches=[...new Map(groups.map(g=>[g.lot+'|'+g.version,{lot:g.lot,version:g.version}])).values()];
  for(const g of groups){
    for(const key of ['min','max','low','high','mean','sd','median','q1','q3','p95'])g[key]*=factor;
    for(const pair of [...g.markers,...(g.points??[])])scalePair(pair,factor);
    const step=steps[places.get(g.tno)];
    g.batch={lot:g.lot,version:g.version};
    g.sources=sources.filter(source=>lotName(source)===g.lot&&source.version===g.version&&(!byWafer||source.wafer===g.wafer&&source.step===g.step));
    const part=byWafer?lotWafer(g.wafer)+(stages?' '+stageText(g.wt==null?'STEP '+g.step:'WT'+g.wt):''):'';
    if(byWafer)g.section=sectionKey(g,true);
    else if(lotSplits.labels.has(g.lot))g.bar=chartLot(g.lot);
    g.run=g.lot=byWafer?lots.get(g.lot)+part:g.lot;
    Object.assign(g,{label:g.lot+' · TNO '+g.tno+' · '+step.entry.name+(axis==='Pattern'?'':' · '+step.name+' V'),caption:step.name,under:axis,oneWafer:byWafer,query:{tno:g.tno,kind:raw.kind,blk:'',pin:''}});
  }
  if(!groups.length)return showText('No numeric observations for this selection.');
  const stats={n:groups.reduce((sum,g)=>sum+g.n,0),min:Math.min(...groups.map(g=>g.min)),max:Math.max(...groups.map(g=>g.max))},middles=groups.map(g=>g.median);
  // Only where a new line starts: halfway between the lowest and the highest box.
  stats.median=(Math.min(...middles)+Math.max(...middles))/2;
  const result={unit,kind:raw.kind,groups,batches:[],stats,trend:true,title:'Sweep box plot',tone:g=>lotBatchColor(g.batch,batches),marks:shown=>shown.map(()=>null)};
  lotState.query={tnos:steps.map(step=>step.tno),kind:raw.kind,blk:'',pin:''};
  lotState.sweep.view=result;
  const draw=()=>{const drawn=lotGroupPlot(result);paintMarks(drawn,result);return drawn;};
  const chart=draw(),card=el('section',null,'card lot-plot'),header=el('div',null,'toolbar'),frame=el('div',null,'lot-plot-wide'),scroll=el('div',null,'lot-plot-scroll');
  lotState.drawnTall=lotTall();
  lotState.redraws=[];
  lotState.markViews=[];
  chart.dataset.lotContext=lotState.reportLines.join('\n');
  chart.dataset.lotExport=JSON.stringify({...lotState.chartScope,filename:lotState.filename});
  const picker=chipPicker(chart,result),pinAxis=()=>{for(const part of chart.querySelectorAll('[data-value-axis],.lot-mark-notes'))part.style.transform='translateX('+scroll.scrollLeft+'px)';};
  const redraw=()=>{swapChart(chart,draw());picker.clear();pinAxis();};
  // The medians side by side, and how far the last one is from the first.
  const rows=[...Map.groupBy(groups,g=>g.lot)].sort(([a],[b])=>numericOrder(a,b)).map(([name,own])=>{
    const medians=steps.map(step=>own.find(g=>g.tno===step.tno)?.median??null);
    return [name,...medians];
  });
  const heads=[byWafer?'Wafer':'Lot',...steps.map(step=>step.name+(axis==='Pattern'?'':' V'))],table=el('table'),head=table.createTHead().insertRow(),body=table.createTBody();
  for(const text of heads)head.append(el('th',text));
  for(const row of rows){const line=body.insertRow();row.forEach((value,i)=>line.append(el('td',i?value==null?'—':number(value):value)));}
  const values=el('details',null,'table-scroll lot-summary-table');
  values.open=lotState.medianOpen??false;
  values.ontoggle=()=>{lotState.medianOpen=values.open;};
  values.append(el('summary','Median ('+unit+')'),table);
  const actions=chartExportActions(chart,lotHeading(result)),note=lotState.reportLines.join(' · '),title=lotHeading(result);
  actions.append(exportButton('Export Excel','Save the data of this chart as Excel tables',async()=>saveTables([
    {name:'Median',title:title+' · Median',note,decimal:true,heads:1,fixed:1,rows:[heads,...rows]},
    {name:'Summary',title:title+' · Summary',note,decimal:true,heads:1,fixed:4,rows:[[byWafer?'Wafer':'Lot','TNO','Item',axis,'N','Min','Q1','Median','Q3','P95','Max','Mean','SD','Outliers'],
      ...groups.toSorted((a,b)=>numericOrder(a.lot,b.lot)).map(g=>[g.lot,g.tno,steps[places.get(g.tno)].entry.name,axis==='Pattern'?g.caption:Number(g.caption),g.n,g.min,g.q1,g.median,g.q3,g.p95,g.max,g.mean,g.sd,g.outliers])]},
    ...await markTables(result)],
    {...lotState.chartScope,filename:lotState.filename+' tables'})));
  header.append(lotBySwitch(),...scaleControls(result),limitControl(result),markButton(result),chartSide(medianSwitch(redraw),chartWidthControl(frame,redraw),lotHeightInput(),shortExports(actions)));
  const heading=el('div',null,'lot-chart-heading'),text=el('div'),wafers=new Set(sources.map(source=>sourceCardId(source)+'/'+source.wafer)).size;
  text.append(titleEditor(lotTitleKey(result),lotState.reportTitle+' ('+unit+')',renderLotResult),...lotState.reportLines.map(line=>el('p',line,'lot-chart-subtitle')));
  heading.append(text,el('span',wafers+(wafers===1?' wafer':' wafers'),'lot-count'));
  scroll.append(chart);
  scroll.onscroll=pinAxis;
  bindMarks(chart,result);
  const lines=markRows(result),listed=el('div',null,'lot-picked lot-mark-list');
  listed.hidden=true;
  lotState.markViews.push(()=>{paintMarks(chart,result);pinAxis();});
  frame.append(scroll,lotHeightGrip());
  lotState.redraws.push(redraw);
  const above=lotLimitNote(result).trim(),excluded=Object.entries(raw.excluded).map(([reason,count])=>reason+' '+nfmt.format(count));
  card.append(header,items,heading,lines,frame,...(above?[el('p',above,'lot-chart-note')]:[]),listed,picker.panel,values,...(excluded.length?[el('p','Excluded codes · '+excluded.join(' · '),'lot-chart-note')]:[]));
  put('lot-result',card);
  showMarks();
  void openMarkList();
}

// One tooltip follows the pointer over the wafer columns and chip dots.
const lotTip=el('div');
lotTip.id='lot-tip';
lotTip.role='tooltip';
lotTip.hidden=true;
document.body.append(lotTip);
// Lot, wafer and X / Y of the chips behind one dot, loaded when the pointer rests on it.
const locateReading=({value,sources,query},limit)=>
  api('lot-readings',{...query,value,limit,sources:sources.map(source=>source.id)});
async function findChips(node){
  const {sources,oneWafer}=node.reading;
  const {total,places}=await locateReading(node.reading,8);
  const byId=new Map(sources.map(source=>[source.id,source]));
  const stages=new Set(sources.map(lotStageLabel)).size>1;
  const lines=places.map(([id,x,y,blk])=>{
    const source=byId.get(id);
    return [!oneWafer&&lotName(source)+lotWafer(source.wafer),stages&&lotStageLabel(source),'X '+x+' Y '+y,blk!=null&&'BLK '+blk].filter(Boolean).join(' · ');
  });
  if(total>places.length)lines.push('+ '+nfmt.format(total-places.length)+' more');
  return lines.join('\n');
}
// A click lists the chips of a dot below the chart. Dots are small, so the nearest one within 8 px counts.
function nearestDot(svg,event){
  const direct=event.target.closest('.lot-dot');
  if(direct)return direct;
  let best=null,reach=8;
  for(const dot of svg.querySelectorAll('.lot-dot')){
    const box=dot.getBoundingClientRect();
    const distance=Math.hypot(box.x+box.width/2-event.clientX,box.y+box.height/2-event.clientY);
    if(distance<reach){best=dot;reach=distance;}
  }
  return best;
}
function chipPicker(svg,result){
  const panel=el('div',null,'lot-picked'),number=numberFor(result.unit);
  panel.hidden=true;
  let request=0,picked=null;
  const clear=()=>{request++;picked?.classList.remove('picked');picked=null;panel.hidden=true;panel.replaceChildren();};
  // chip is the die opened from a Wafer Map: it leads the list and is marked.
  const open=async(dot,chip)=>{
    clear();
    const current=request,reading=dot.reading;
    picked=dot;
    dot.classList.add('picked');
    let found;
    try{found=await locateReading(reading,200);}
    catch(error){if(current===request)clear();throw error;}
    if(current!==request)return;
    const {total}=found,byId=new Map(reading.sources.map(source=>[source.id,source]));
    const here=place=>chip&&place[0]===chip.source&&place[1]===chip.x&&place[2]===chip.y;
    const places=chip?[[chip.source,chip.x,chip.y,null],...found.places.filter(place=>!here(place))].slice(0,200):found.places;
    const blocks=places.some(place=>place[3]!=null),shown=number(reading.shown);
    const bar=el('div',null,'lot-picked-bar'),close=el('button','Close','quiet');
    close.type='button';
    close.onclick=clear;
    bar.append(el('strong',shown+' '+result.unit),
      el('span',nfmt.format(total)+(blocks?' BLK':' chip')+(total===1?'':'s')+(total>places.length?' · first '+places.length+' listed':'')));
    if(chip){
      const from=chip.from??'maps',back=el('button','← '+labels[from],'secondary');
      back.type='button';
      back.onclick=safe(()=>navigate(from));
      bar.append(back);
    }
    bar.append(close);
    const table=el('table'),head=el('thead'),row=el('tr'),body=el('tbody'),scroll=el('div',null,'table-scroll lot-summary-table');
    for(const name of ['Lot','Wafer','WT','X','Y',...(blocks?['BLK']:[]),'Value ('+result.unit+')'])row.append(el('th',name));
    const canMap=mapKinds[reading.query.kind]&&reading.query.tno!=null;
    if(canMap)row.append(el('th','Wafer Maps'));
    head.append(row);
    for(const place of places){
      const [id,x,y,blk]=place,source=byId.get(id),line=el('tr',null,here(place)?'here':'');
      for(const value of [lotName(source),lotWafer(source.wafer),lotStageLabel(source),x,y,...(blocks?[blk]:[]),shown])line.append(el('td',String(value)));
      if(canMap&&source){
        const cell=el('td'),jump=el('button','Show die →','quiet');
        jump.type='button';
        jump.onclick=safe(()=>jumpToMaps(reading.query,[source],{x,y}));
        cell.append(jump);
        line.append(cell);
      }
      body.append(line);
    }
    table.append(head,body);
    scroll.append(table);
    panel.replaceChildren(bar,scroll);
    panel.hidden=false;
    if(!chip)panel.scrollIntoView({block:'nearest'});
  };
  svg.addEventListener('click',safe(event=>{
    const dot=nearestDot(svg,event);
    if(dot?.reading&&dot!==picked)return open(dot);
  }));
  return {panel,clear,open};
}
function bindLotTip(svg){
  let current=null,timer=0,x=0,y=0;
  const hide=()=>{current=null;clearTimeout(timer);lotTip.hidden=true;};
  const show=()=>{
    lotTip.textContent=current.dataset.tip+(current.reading?'\n'+(current.chips??'Finding chip…'):'');
    lotTip.hidden=false;
    place();
  };
  const load=async node=>{
    try{node.chips=await findChips(node);}
    catch{node.chips='Chip location unavailable';}
    if(node===current&&!lotTip.hidden)show();
  };
  svg.addEventListener('pointermove',event=>{
    const node=event.target.closest('[data-tip]');
    if(!node)return hide();
    x=event.clientX;y=event.clientY;
    if(node!==current){
      clearTimeout(timer);
      current=node;
      if(node.reading&&node.chips==null)timer=setTimeout(load,80,node);
    }
    show();
  });
  const place=()=>{
    lotTip.style.left=Math.max(4,Math.min(x+12,innerWidth-lotTip.offsetWidth-8))+'px';
    lotTip.style.top=Math.max(4,y+14+lotTip.offsetHeight<innerHeight?y+14:y-lotTip.offsetHeight-9)+'px';
  };
  svg.addEventListener('pointerleave',hide);
}
addEventListener('scroll',()=>{lotTip.hidden=true;},true);

// A die clicked on a Wafer Map: show the same lots, wafers and measurement here and mark its reading.
async function openInLotDatabase(chip,view=dbMap){
  // Maps of the Analysis page can come from several Flow versions, where the item has its own TNO.
  const {results,kind}=view.result,own=results.find(({source})=>source.id===chip.source).source;
  const {version}=own,tno=own.tno??view.result.tno,cards=new Map();
  await loadLotSplits();
  for(const {source} of results){
    if(source.version!==version)continue;
    const id=sourceCardId(source);
    if(!cards.has(id))cards.set(id,new Set());
    cards.get(id).add(source.wafer);
  }
  lotState.selected=new Set(cards.keys());
  lotState.waferChoices=cards;
  // The chosen Index stays when it lists the test.
  if(![kind,'all'].includes($('lot-index').value))$('lot-index').value='all';
  $('lot-blk').value='chip';
  if(lotState.side==='box')lotState.side=lotState.chart;
  lotState.chart='box';
  if(unitFactors[kind])lotUnits[kind]=view.unit();
  const target={...chip,from:view.page,stage:view===dbMap?$('db-stage').options.length>1?$('db-stage').value:'':new Set(results.map(row=>lotStageLabel(row.source))).size>1?lotStageLabel(own):'',series:seriesKey(tno,kind,version)};
  lotState.target=target;
  const loads=s.shown.get('lot')!==s.stamp;
  try{
    await navigate('lot',{own:true});
    if(!loads)await loadLotSelection();
    linkedChoice.keep('lot');
  }catch(error){if(lotState.target===target)lotState.target=null;throw error;}
}
function showTarget(){
  const target=lotState.target;
  lotState.target=null;
  if(!target||$('lot-series').value!==target.series)return;
  const card=$('lot-result').querySelector('.lot-plot');
  if(!card?.openReading)return;
  if(s.page==='lot')card.scrollIntoView({block:'start'});
  safe(()=>card.openReading(target))();
}
function lotSvg(label,width,height){
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+width+' '+height,role:'img','aria-label':label});
  svg.dataset.lotExport=JSON.stringify(lotState.chartScope);
  const add=(tag,attrs,text,parent=svg)=>{
    const node=exportSvgNode(tag,attrs,text);parent.append(node);return node;
  };
  return {svg,add};
}

// Charts are drawn at the available width, so their text keeps the page size.
function lotRoom(){
  const room=$('lot-result').clientWidth||pageWidth();
  return lotState.pane<1?Math.max(360,(room-splitGap)*lotState.pane-36):Math.max(720,room-36);
}

// Every kind of chart has the same height, so two of them line up. It is dragged or typed;
// until then the chart is of medium height, or lower when the window is.
const leastHeight=260,mostHeight=900,usualHeight=460,lotAround=270;
function lotTall(){
  if(lotState.chartHeight)return lotState.chartHeight;
  return Math.round(Math.min(usualHeight,Math.max(360,lotState.side&&lotStacked()?innerHeight*.5:innerHeight-lotAround)));
}
addEventListener('resize',()=>{
  clearTimeout(lotState.fitTimer);
  lotState.fitTimer=setTimeout(()=>{
    if(s.page==='lot'&&lotState.drawnTall&&lotState.drawnTall!==lotTall())renderLotResult();
  },250);
});

function lotTicks({min,max,forward,inverse,name}){
  if(name!=='Linear')return Array.from({length:6},(_,i)=>inverse(min+(max-min)*i/5));
  const rough=(max-min)/6, decade=10**Math.floor(Math.log10(rough));
  const step=[1,2,2.5,5,10].map(n=>n*decade).find(n=>n>=rough);
  const first=Math.ceil(min/step-1e-9);
  return Array.from({length:Math.floor(max/step+1e-9)-first+1},(_,i)=>Number(((first+i)*step).toPrecision(12)));
}

// Axis labels keep more digits only when one decimal would show a wrong or repeated step.
function tickFormat(ticks,range,unit){
  const text=ticks.map(oneDecimal);
  const exact=ticks.every(v=>Math.abs(v*10-Math.round(v*10))<1e-6);
  return new Set(text).size===ticks.length&&(exact||range.name!=='Linear')?numberFor(unit):lotNumber;
}

function lotCanvas(label,height,unit,range,left=64) {
  const width=Math.max(lotState.pane<1?360:420,Math.round(lotRoom()*lotChartShare())),right=width-24,top=26,bottom=height-52;
  const {svg,add}=lotSvg(label,width,height);
  const {min,max,forward}=range;
  const x=value=>left+(forward(value)-min)/(max-min)*(right-left);
  const ticks=lotTicks(range),format=tickFormat(ticks,range,unit);
  for(const value of ticks){
    const px=x(value);
    add('line',{x1:px,y1:top,x2:px,y2:bottom,class:'chart-grid'});
    add('text',{x:px,y:bottom+18,'text-anchor':'middle',class:'chart-label'},format(value));
  }
  add('line',{x1:left,x2:left,y1:top,y2:bottom,class:'chart-axis'});
  add('line',{x1:left,x2:right,y1:bottom,y2:bottom,class:'chart-axis'});
  add('text',{x:(left+right)/2,y:height-10,'text-anchor':'middle',class:'chart-label chart-axis-title'},unit);
  svg.markAxis={across:false,at:x,value:px=>range.inverse(min+(px-left)/(right-left)*(max-min)),low:left,high:right,from:top,to:bottom};
  return {svg,add,x,left,right,top,bottom,min,max};
}

function lotRange(min,max,extra=.04){
  const scale=measurementScale(min,max,lotState.scale);
  const a=scale.forward(min),b=scale.forward(max);
  const pad=a===b?(lotState.scale==='log' ? .05:Math.max(Math.abs(a)*.04,.001)):(b-a)*extra;
  return {...scale,min:a-pad,max:b+pad};
}

// The largest reading on the value axis, chosen per item, so a few far outliers do not flatten
// the rest. It is kept in the unit of the database. Statistics always use every reading.
const lotLimits=JSON.parse(pageStore.get('studio.lotMax')||'{}');
const unitFactor=result=>unitFactors[result.kind]?.[result.unit]??1;
function lotLimit(result){
  if(result.span)return Infinity;
  const limit=lotLimits[lotItem()]*unitFactor(result);
  return limit>result.stats.min?limit:Infinity;
}
function lotLimitedRange(result,min,max,extra){
  const limit=lotLimit(result);
  if(limit===Infinity)return lotRange(min,max,extra);
  const range=lotRange(min,limit,extra);
  return {...range,max:range.forward(limit)};
}
const lotAbove=(result,group)=>{
  const limit=lotLimit(result);
  return (group.points??group.markers).reduce((sum,[value,count])=>sum+(value>limit?count:0),0);
};
function lotLimitNote(result){
  const limit=lotLimit(result);
  if(!(result.stats.max>limit))return '';
  const above=result.groups.reduce((sum,group)=>sum+lotAbove(result,group),0),number=numberFor(result.unit);
  return ' '+(result.groups.every(group=>group.points)?nfmt.format(above)+(above===1?' reading':' readings'):'Readings')+' above '+number(limit)+' '+result.unit+
    (above===1?' is':' are')+' not drawn. The highest is '+number(result.stats.max)+' '+result.unit+'. Statistics use every reading.';
}
function limitControl(result){
  const label=el('label','Max value ','chart-width chart-max'),input=el('input'),item=lotItem(),limit=lotLimit(result);
  Object.assign(input,{id:'lot-max',type:'number',step:'any',placeholder:'Auto',title:'Largest reading on the axis, in '+result.unit+'. Leave blank for automatic.'});
  if(limit<Infinity)input.value=Number(limit.toPrecision(12));
  input.onchange=()=>{
    const value=input.value===''?null:Number(input.value);
    if(value!=null&&!(value>result.stats.min)){
      input.value=limit<Infinity?Number(limit.toPrecision(12)):'';
      notice('Enter a maximum above the lowest reading, '+numberFor(result.unit)(result.stats.min)+' '+result.unit+'.','warning');
      return;
    }
    if(value==null)delete lotLimits[item];
    else lotLimits[item]=value/unitFactor(result);
    pageStore.set('studio.lotMax',JSON.stringify(lotLimits));
    notice('');
    renderLotResult();
  };
  label.append(input);
  return label;
}
// Bins of the readings up to the limit. The server spreads its bins over every reading.
function limitedHistogram(result){
  const limit=lotLimit(result),{bins,exact}=result.histogram;
  if(!(result.stats.max>limit))return result;
  const keep=set=>({...set,histogram:{...set.histogram,bins:set.histogram.bins.filter(bin=>(exact?bin.x:bin.right)<=limit),
    curve:set.histogram.curve?.filter(([value])=>value<=limit)}});
  if(result.byWafer)return {...result,...limitedHistogram({...result,batches:[],byWafer:false}),batches:result.batches,byWafer:true};
  if(exact||!result.groups.every(group=>group.points))return {...result,...keep(result),batches:result.batches.map(keep)};
  const low=bins[0].left,step=(limit-low)/bins.length,old=bins[0].right-bins[0].left;
  const count=(set,groups)=>{
    const next=bins.map((_,i)=>({left:low+i*step,right:low+(i+1)*step,count:0}));
    for(const group of groups)for(const [value,n] of group.points)
      if(value<=limit)next[Math.max(0,Math.min(next.length-1,Math.floor((value-low)/step)))].count+=n;
    return {...set,histogram:{...set.histogram,bins:next,curve:set.histogram.curve?.filter(([value])=>value<=limit).map(([value,n])=>[value,n*step/old])}};
  };
  const own=batch=>result.groups.filter(group=>group.lot===batch.lot&&group.version===batch.version);
  return {...result,...count(result,result.groups),batches:result.batches.map(batch=>count(batch,own(batch)))};
}

function lotPoint(graph,tag,attrs,label) {
  const node=graph.add(tag,{...attrs,tabindex:0,'aria-label':label});
  graph.add('title',{},label,node);
}

const batchTitle=batch=>lotCardTitle(batch.lot,batch.version);
const batchOrder=(a,b)=>numericOrder(batchTitle(a),batchTitle(b));
function lotBatchColor(batch,batches){
  const index=batches.findIndex(item=>item.lot===batch.lot&&item.version===batch.version);
  const prior=batches.slice(0,index).filter(item=>item.lot===batch.lot).length;
  // Other versions of the same lot use a lighter tone.
  const mix=Math.max(.35,1-prior*.35), tone=lotState.tones.get(batch.lot)??lotTone(0);
  return 'rgb('+[1,3,5].map(i=>Math.round(parseInt(tone.slice(i,i+2),16)*mix+255*(1-mix))).join(', ')+')';
}

// The Width slider of the box plots sets the pixels of one wafer, up to the full page.
const usualColumn=96;
const columnLimit=(room,count)=>Math.min(320,Math.floor(room/count));
const boxHalf=column=>Math.min(column*.36,Math.max(24,Math.min(60,column*.25)));
function savedColumn(key){
  return Number(pageStore.get(key))||usualColumn;
}
function widthSlider(key,state,redraw){
  const label=el('label','Width ','box-width'),input=el('input');
  let frame=0;
  const change=value=>{
    state.column=value;
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(redraw);
    pageStore.set(key,value);
  };
  input.type='range';
  input.title='Width of each wafer. Double-click to reset.';
  input.oninput=()=>change(Number(input.value));
  input.ondblclick=()=>{input.value=usualColumn;change(usualColumn);};
  label.append(input);
  // Hidden when the wafers already fill the page.
  label.fit=(min,max)=>{
    label.hidden=max-min<8;
    input.min=min;input.max=max;input.value=state.column;
  };
  return label;
}

// Histogram, Gaussian, ECDF and Sigma share one saved width, in percent of the page.
// It is set by dragging the right edge of the chart or by typing the percentage.
const leastWidth=30;
function chartWidthControl(frame,redraw){
  const label=el('label','Width ','chart-width'),input=el('input'),grip=el('div',null,'chart-grip');
  Object.assign(input,{type:'number',min:leastWidth,max:100,step:1,title:'Chart width in percent, '+leastWidth+' to 100'});
  Object.assign(grip,{tabIndex:0,role:'separator',title:'Drag to change the width. Double-click for 100%.'});
  grip.setAttribute('aria-label','Chart width');
  grip.setAttribute('aria-orientation','vertical');
  grip.setAttribute('aria-valuemin',leastWidth);
  grip.setAttribute('aria-valuemax',100);
  let request=0;
  const show=()=>{
    input.value=lotState.chartWidth;
    grip.setAttribute('aria-valuenow',lotState.chartWidth);
    frame.style.width='calc((100% - 20px) * '+lotState.chartWidth/100+')';
  };
  const change=value=>{
    const next=Math.min(100,Math.max(leastWidth,Math.round(value)));
    const same=next===lotState.chartWidth;
    lotState.chartWidth=next;
    show();
    if(same)return;
    pageStore.set('studio.lotChartWidth',next);
    cancelAnimationFrame(request);
    request=requestAnimationFrame(redraw);
  };
  input.onchange=()=>change(input.value===''?lotState.chartWidth:Number(input.value));
  grip.ondblclick=()=>change(100);
  grip.onkeydown=event=>{
    const step={ArrowLeft:-1,ArrowRight:1}[event.key];
    if(!step)return;
    event.preventDefault();
    change(lotState.chartWidth+step);
  };
  grip.onpointerdown=event=>{
    if(event.button)return;
    event.preventDefault();
    grip.focus({focusVisible:false});
    grip.setPointerCapture(event.pointerId);
    const from=event.clientX,first=lotState.chartWidth,room=frame.parentElement.clientWidth-20;
    grip.onpointermove=move=>change(first+(move.clientX-from)/room*100);
  };
  grip.onpointerup=grip.onpointercancel=()=>{grip.onpointermove=null;};
  label.append(input,'%');
  frame.append(grip);
  show();
  return label;
}

// The height of every chart in Database, set at the lower edge of a chart or typed.
function setLotHeight(value){
  const next=value==null?null:Math.min(mostHeight,Math.max(leastHeight,Math.round(value)));
  if(next===lotState.chartHeight)return;
  lotState.chartHeight=next;
  pageStore.set('studio.lotChartHeight',next??'');
  cancelAnimationFrame(lotState.heightRequest);
  lotState.heightRequest=requestAnimationFrame(()=>{
    lotState.drawnTall=lotTall();
    for(const redraw of lotState.redraws??[])redraw();
    dispatchEvent(new Event('chartheight'));
    showLotHeight();
  });
}
function showLotHeight(){
  for(const input of document.querySelectorAll('.chart-height input'))input.value=lotTall();
  for(const grip of document.querySelectorAll('.chart-grip-down'))grip.setAttribute('aria-valuenow',lotTall());
}
function lotHeightInput(){
  const label=el('label','Height ','chart-width chart-height'),input=el('input');
  Object.assign(input,{type:'number',min:leastHeight,max:mostHeight,step:10,value:lotTall(),title:'Chart height in pixels, '+leastHeight+' to '+mostHeight+'. Leave blank for the usual height.'});
  input.onchange=()=>{setLotHeight(input.value===''?null:Number(input.value));showLotHeight();};
  label.append(input,'px');
  return label;
}
function lotHeightGrip(){
  const grip=el('div',null,'chart-grip-down');
  Object.assign(grip,{tabIndex:0,role:'separator',title:'Drag to change the height. Double-click for the usual height.'});
  for(const [name,value] of [['label','Chart height'],['orientation','horizontal'],['valuemin',leastHeight],['valuemax',mostHeight],['valuenow',lotTall()]])grip.setAttribute('aria-'+name,value);
  grip.ondblclick=()=>setLotHeight(null);
  grip.onkeydown=event=>{
    const step={ArrowUp:-10,ArrowDown:10}[event.key];
    if(!step)return;
    event.preventDefault();
    setLotHeight(lotTall()+step);
  };
  grip.onpointerdown=event=>{
    if(event.button)return;
    event.preventDefault();
    grip.focus({focusVisible:false,preventScroll:true});
    grip.setPointerCapture(event.pointerId);
    const from=event.pageY,first=lotTall();
    grip.onpointermove=move=>{if(Math.abs(move.pageY-from)>2||lotState.chartHeight)setLotHeight(first+move.pageY-from);};
  };
  grip.onpointerup=grip.onpointercancel=()=>{grip.onpointermove=null;};
  return grip;
}

// Wafers of one lot stay together under a lot bar, as in the Vmin Box Plot.
// The statistics are drawn in local coordinates, with the measured value
// increasing along local x, and place() turns each wafer upright.
// Vmin info. draws its voltage steps here too. Its result brings its own span, ticks, format, room, tone and marks,
// and its groups a caption, a name below several captions (under) and a note.
function lotGroupCanvas(result,title){
  const detail=g=>g.run.split(' · ').slice(1).join(' · ');
  // The subtitle already shows the WT and version when every wafer shares them.
  const compact=new Set(result.groups.map(detail)).size===1;
  const name=g=>compact?g.lot:g.lot+' · '+detail(g);
  const groups=result.groups.map((g,i)=>({g,i})).sort((a,b)=>numericOrder(name(a.g),name(b.g))||a.i-b.i).map(({g})=>g);
  const bars=[];
  groups.forEach((g,i)=>{
    if(bars.at(-1)?.name!==name(g)){
      // A bar for a whole Lot has the label of the Lot. Any other one has its own.
      const usual=g.bar??(result.fixedLots||g.section?name(g):chartLotText(name(g),g.lot)),section=result.fixedLots?null:g.section??(compact?null:sectionKey(g));
      bars.push({name:name(g),text:lotSections.get(section)??usual,usual,section,group:g,from:i,count:0});
    }
    bars.at(-1).count++;
  });
  const lots=result.batches;
  const color=bar=>result.tone?result.tone(bar.group,true):lots.length?lotBatchColor(bar.group,lots):lotTone(0);
  const span=result.span??lotLimitedRange(result,result.stats.min,result.stats.max), ticks=result.ticks??lotTicks(span),format=result.format??tickFormat(ticks,span,result.unit);
  const barLength=bar=>bar.text.length*8+14;
  const {min,max,forward}=span, top=46, height=lotTall(), bottom=height-(groups.some(g=>g.under)?48:28);
  const left=Math.max(64,...ticks.map(v=>format(v).length*8+18));
  // The wafers share the chosen chart width and scroll when they need more room.
  const room=(result.room??Math.max(lotState.pane<1?330:396,(lotRoom()+16)*lotChartShare()-22))-left-8;
  const named=Math.max(...bars.map(bar=>barLength(bar)/bar.count),...groups.map(g=>(g.caption??'').replace(/[^\x00-\xff]/g,'xx').length*8+6));
  const column=Math.max(room/groups.length,20,named);
  const width=Math.floor(left+groups.length*column+8);
  const graph=lotSvg(title,width,height);
  const {add,svg}=graph, right=width-8;
  svg.style.width=width+'px';
  svg.style.minWidth='0';
  const x=value=>(forward(value)-min)/(max-min)*(bottom-top);
  for(const value of ticks)add('line',{x1:left,x2:right,y1:bottom-x(value),y2:bottom-x(value),class:'chart-grid'});
  add('line',{x1:left,x2:right,y1:bottom,y2:bottom,class:'chart-axis'});
  for(const bar of bars){
    const at=left+bar.from*column, wide=bar.count*column;
    const lot=bar.group.batch?.lot??bar.group.lot,label=result.fixedLots?{}:{'data-lot-label':lot,...(bar.section?{'data-lot-section':bar.section,'data-usual':bar.usual}:{}),'data-tip':(bar.section?sectionName(bar.section):lot)+'\nClick to change '+(bar.section?'only this label':'the label of this Lot')+keyNames(' · Ctrl + Z takes it back')};
    add('rect',{x:at+1,y:4,width:wide-2,height:22,rx:5,fill:color(bar),...label});
    add('text',{x:at+wide/2,y:20,'text-anchor':'middle',class:'chart-label lot-bar-label',...label},bar.text);
    if(bar.from)add('line',{x1:at,x2:at,y1:32,y2:height,class:'chart-axis'});
  }
  for(let i=0,from=0;i<groups.length;i++){
    const {under,lot}=groups[i],next=groups[i+1];
    if(!under||next?.under===under&&next.lot===lot)continue;
    add('text',{x:left+(from+i+1)*column/2,y:bottom+37,'text-anchor':'middle',class:'chart-label'},under);
    if(next?.lot===lot)add('line',{x1:left+(i+1)*column,x2:left+(i+1)*column,y1:top-14,y2:height,class:'chart-grid'});
    from=i+1;
  }
  // Keep the value axis in view while scrolling. The export strips inline
  // positioning, so the axis always returns to the left edge of the full SVG.
  const axis=add('g',{'data-value-axis':''});
  add('rect',{width:left,height,fill:'white'},null,axis);
  add('line',{x1:left,x2:left,y1:top-14,y2:bottom,class:'chart-axis'},null,axis);
  add('text',{x:4,y:20,class:'chart-label chart-axis-title'},result.unit,axis);
  for(const value of ticks)
    add('text',{x:left-9,y:bottom-x(value)+4,'text-anchor':'end',class:'chart-label'},format(value),axis);
  svg.markAxis={across:true,at:value=>bottom-x(value),value:py=>span.inverse(min+(bottom-py)/(bottom-top)*(max-min)),low:top-14,high:bottom,from:left,to:right};
  return {...graph,groups,bars,x,half:boxHalf(column),column,centerOf:i=>left+(i+.5)*column,levelOf:value=>bottom-x(value),from:0,to:bottom-top+14,place(g,i,mark){
    const cx=left+(i+.5)*column;
    const name=(text,x,y,narrow,mark)=>{
      const wide=Math.min(column-2,text.length*8+10);
      if(mark)add('rect',{x:x-wide/2,y:y-13,width:wide,height:17,rx:4,fill:betterColors[mark]});
      add('text',{x,y,'text-anchor':'middle',class:'chart-label'+(narrow?' lot-narrow':''),...(mark?{style:'fill:#fff'}:{})},text);
    };
    name(g.caption??lotWafer(g.wafer),cx,bottom+17,column<28,mark);
    return 'translate('+cx+' '+bottom+') rotate(-90)';
  }};
}

// The wafers with the lowest and the highest median stand out: blue is better, red is worse.
// Lower is better unless the item was switched. The choice is saved per item.
const betterColors={better:'#1565d8',worse:'#d32f2f'};
const higherItems=new Set(),medianLabels={on:true},splitMonitors={on:false};
let boxOptions;
const loadBoxOptions=()=>boxOptions??=api('box-options',{}).then(({higher,labels,split})=>{
  higher.forEach(item=>higherItems.add(item));
  medianLabels.on=labels;
  splitMonitors.on=split;
},()=>{boxOptions=null;});
const sameValue=(a,b)=>Math.abs(a-b)<=1e-9*Math.max(Math.abs(a),Math.abs(b));
// Returns better, worse or null for every {median, mean}. Stepped Vmin readings often share
// a median, so the mean decides between equal medians. Nothing is marked when all are equal.
function medianMarks(sets,item){
  const known=sets.map(set=>set.median).filter(Number.isFinite),marks=sets.map(()=>null);
  const low=Math.min(...known),high=Math.max(...known),higher=higherItems.has(item);
  if(known.length<2||sameValue(low,high))return marks;
  for(const [end,pick,mark] of [[low,Math.min,higher?'worse':'better'],[high,Math.max,higher?'better':'worse']]){
    const equal=sets.filter(set=>Number.isFinite(set.median)&&sameValue(set.median,end)),mean=pick(...equal.map(set=>set.mean));
    sets.forEach((set,i)=>{if(equal.includes(set)&&sameValue(set.mean,mean))marks[i]=mark;});
  }
  return marks;
}
function markLegend(marks,names,sets,format,item){
  const labels=[],colors=[];
  for(const mark of ['better','worse']){
    const found=marks.flatMap((value,i)=>value===mark?[i]:[]);
    if(!found.length)continue;
    const end=(mark==='better')===higherItems.has(item)?'highest':'lowest',{median}=sets[found[0]];
    const equal=sets.filter(set=>Number.isFinite(set.median)&&sameValue(set.median,median)).length;
    labels.push((mark==='better'?'Better':'Worse')+' · '+found.slice(0,3).map(i=>names[i]).join(', ')+(found.length>3?' and '+(found.length-3)+' more':'')+
      ' · '+end+' median '+format(median)+(equal>found.length?' ('+end+' mean of '+equal+' equal medians)':''));
    colors.push(betterColors[mark]);
  }
  return chartLegend(labels,colors);
}
function betterSwitch(item,redraw){
  const button=el('button',null,'better-switch');
  button.type='button';
  const show=()=>{
    const higher=higherItems.has(item);
    button.replaceChildren(el('i'),(higher?'Higher':'Lower')+' is better',el('b','⇄'));
    button.title='Blue: '+(higher?'highest':'lowest')+' median. Red: '+(higher?'lowest':'highest')+' median. Click to swap.';
  };
  button.onclick=safe(async()=>{
    const higher=!higherItems.has(item);
    if(higher)higherItems.add(item);else higherItems.delete(item);
    show();redraw();
    await api('box-options',{item,higher});
  });
  button.show=show;
  show();
  return button;
}
// One switch for the median labels of every box plot.
function medianSwitch(redraw){
  const label=el('label',null,'median-switch'),input=el('input');
  input.type='checkbox';
  label.show=()=>{input.checked=medianLabels.on;};
  input.onchange=safe(async()=>{
    medianLabels.on=input.checked;
    redraw();
    await api('box-options',{labels:input.checked});
  });
  label.append(input,'Median labels');
  label.show();
  return label;
}
// All labels of a chart stand beside the boxes where every one fits, else on the median lines,
// and upright in narrow columns.
function drawMedianLabels(add,labels,half,column){
  const wide=Math.max(...labels.map(({text})=>text.length))*6.3;
  for(const {text,x,y} of labels){
    const place=half+5+wide<=column/2?{x:x+half+5,y:y+4}:wide+2<=column?{x,y:y-5,'text-anchor':'middle'}:
      {x:0,y:4,'text-anchor':'middle',transform:'translate('+x+' '+y+') rotate(-90)'};
    add('text',{...place,class:'median-label'},text);
  }
}
const lotItem=()=>lotState.chartScope.category+' / '+lotState.chartScope.item;

// Above this many dots, only outliers are drawn, so large selections stay responsive.
const lotDotLimit=12000;
const lotDots=result=>result.groups.every(g=>g.points)&&result.stats.n<=lotDotLimit;

// The parts of a line on the axis, cut where it leaves the top. Smaller y is higher.
function linesBelow(points,top){
  const lines=[];
  let line=[];
  points.forEach(([x,y],i)=>{
    const [px,py]=points[i-1]??[x,y],cut=()=>[px+(x-px)*(top-py)/(y-py),top];
    if(py<top&&y>=top)line.push(cut());
    if(y>=top)line.push([x,y]);
    else if(py>=top&&i)line.push(cut());
    if(y<top&&line.length){lines.push(line);line=[];}
  });
  return [...lines,line].filter(part=>part.length>1);
}

function lotGroupPlot(result){
  const number=result.format??numberFor(result.unit);
  const graph=lotGroupCanvas(result,result.title??'Box plot');
  const {x,svg,half,column}=graph, dots=lotDots(result);
  const word=result.kind==='FBC by BLK'?'BLK':'chip',limit=lotLimit(result);
  const radius=column<30?1.3:column<50?1.6:2, pitch=radius*2.6;
  const medianMark=result.marks?.(graph.groups)??medianMarks(graph.groups,lotItem());
  // A sweep joins the medians of one Lot or wafer.
  if(result.trend)for(const bar of graph.bars){
    const points=graph.groups.slice(bar.from,bar.from+bar.count).map((g,i)=>[graph.centerOf(bar.from+i),graph.levelOf(g.median)]);
    for(const line of linesBelow(points,limit===Infinity?-Infinity:graph.levelOf(limit)))
      graph.add('polyline',{fill:'none',stroke:result.tone(bar.group,true),'stroke-width':1.6,'stroke-opacity':.55,points:line.map(([px,py])=>px.toFixed(1)+','+py.toFixed(1)).join(' ')});
  }
  graph.groups.forEach((g,i)=>{
    const mark=medianMark[i];
    const values='Median '+number(g.median)+' '+result.unit+' · Q1 '+number(g.q1)+' · Q3 '+number(g.q3)+
      '\nWhiskers '+number(g.low)+' to '+number(g.high)+' '+result.unit+' · '+nfmt.format(g.outliers)+(g.outliers===1?' outlier':' outliers')+
      '\nMean '+number(g.mean)+' '+result.unit+' · Min '+number(g.min)+' · Max '+number(g.max);
    const note=g.note??g.label+(mark?' · '+(mark==='better'?'Better':'Worse')+' median':'')+'\n'+values+'\nn '+nfmt.format(g.n);
    const marks=graph.add('g',{transform:graph.place(g,i,mark),'data-mark':mark??'','data-wafer':g.label,role:'img',tabindex:0,'aria-label':note.replaceAll('\n',' · ')});
    const add=(tag,attrs,text,parent=marks)=>graph.add(tag,attrs,text,parent);
    const color=mark?betterColors[mark]:result.tone?result.tone(g):result.batches.length?lotBatchColor(g,result.batches):lotTone(0);
    const cut=value=>x(Math.min(value,limit)),lo=cut(g.low),hi=cut(g.high),above=lotAbove(result,g);
    const attrs={stroke:color,'stroke-width':1.3,'pointer-events':'none'};
    add('rect',{x:graph.from,y:-column/2,width:graph.to-graph.from,height:column,class:'lot-hit','data-tip':note});
    const whisker=(from,to)=>add('line',{...attrs,x1:from,x2:to,y1:0,y2:0});
    whisker(lo,cut(g.q1));
    whisker(cut(g.q3),hi);
    for(const end of [g.low,g.high].filter(value=>value<=limit).map(x))add('line',{...attrs,x1:end,x2:end,y1:-half*.45,y2:half*.45});
    if(g.q1<=limit)add('rect',{...attrs,x:x(g.q1),y:-half,width:Math.max(1,cut(g.q3)-x(g.q1)),height:half*2,rx:2.5,fill:color,'fill-opacity':mark?.34:.16});
    const outlier=value=>value<g.low||value>g.high;
    const tip=(value,count)=>g.label+'\n'+number(value)+' '+result.unit+' · '+nfmt.format(count)+' '+word+(count===1?'':'s')+(outlier(value)?' · Outlier':'');
    // pair[2]: the chip of this dot, when it is known already. Else it is looked up by its reading.
    const dot=(pair,attrs)=>{
      const [value,count,chip]=pair,node=add('circle',{...attrs,class:'lot-dot','data-tip':chip?.tip??tip(value,count),...(chip?{'data-chip':chip.key}:{})});
      if(chip)node.chip=chip;
      else node.reading=lotReading(pair,g.sources,g.oneWafer??true,g.query);
    };
    if(dots){
      // Dots keep their true value. Dots at the same height spread sideways.
      const rows=new Map();
      for(const pair of g.points){
        if(pair[0]>limit)continue;
        const [value,count]=pair,row=Math.round(x(value)/(radius*2));
        if(!rows.has(row))rows.set(row,[]);
        for(let k=0;k<count;k++)rows.get(row).push(pair);
      }
      for(const row of rows.values()){
        const gap=Math.min(pitch,(half*2-2)/row.length);
        row.forEach((pair,k)=>{const [value]=pair;dot(pair,{cx:x(value).toFixed(1),cy:((k-(row.length-1)/2)*gap).toFixed(1),r:radius,
          fill:outlier(value)?'#d0312d':color,'fill-opacity':outlier(value)?.9:.42});});
      }
    }else for(const pair of g.markers){
      if(pair[0]<=limit)dot(pair,{cx:x(pair[0]),cy:0,r:2.6,fill:'#d0312d','fill-opacity':.9});
    }
    if(g.median<=limit)add('line',{...attrs,x1:x(g.median),x2:x(g.median),y1:-half,y2:half,'stroke-width':3.5,'stroke-linecap':'round'});
    // Readings above the axis are counted over their wafer.
    // Large selections hold only the outliers one by one, so a count is known only while the whiskers stay below.
    const counted=!!g.points||g.high<=limit;
    if(above||g.max>limit)add('text',{transform:'translate('+(graph.to-11)+' 0) rotate(90)','text-anchor':'middle',class:'chart-label lot-above','data-tip':
      g.label+'\n'+(counted?nfmt.format(above)+' '+word+(above===1?'':'s'):'Some '+word+'s')+' above '+number(limit)+' '+result.unit+'\nMax '+number(g.max)+' '+result.unit},'▲'+(column<34||!counted?'':above));
  });
  // Drawn last, so no dot covers a label.
  if(medianLabels.on){
    const texts=graph.groups.map(g=>number(g.median)),decimal=result.unit!=='V'&&texts.some(text=>text.includes('.'));
    drawMedianLabels(graph.add,graph.groups.flatMap((g,i)=>g.median>limit?[]:[{text:texts[i]+(decimal&&!texts[i].includes('.')?'.0':''),x:graph.centerOf(i),y:graph.levelOf(g.median)}]),half,column);
  }
  bindLotTip(svg);
  const axis=svg.querySelector('[data-value-axis]');
  if(axis)svg.append(axis);
  // The dot of one reading. It is added when the chart does not draw every reading.
  svg.dotOf=({source,value})=>{
    const i=graph.groups.findIndex(g=>g.sources.some(row=>row.id===source));
    if(i<0)return null;
    const g=graph.groups[i],marks=svg.querySelectorAll('[data-wafer]')[i];
    const drawn=[...marks.querySelectorAll('.lot-dot')].find(dot=>dot.reading.value===value);
    if(drawn)return drawn;
    const pair=[value,1];
    scalePair(pair,unitFactor(result));
    // A reading above the axis is shown at its upper edge.
    const dot=graph.add('circle',{cx:x(Math.min(pair[0],limit)).toFixed(1),cy:0,r:2.6,fill:'#08756b',class:'lot-dot'},null,marks);
    dot.reading=lotReading(pair,g.sources,true);
    return dot;
  };
  return svg;
}

// Tables behind the Database charts. Cells keep the full value.
function lotTables(result,curves=result){
  // Lots stay together, then wafers in order.
  const byLot=(a,b)=>numericOrder(a.lot,b.lot)||numericOrder(String(a.version??''),String(b.version??''))||waferRunOrder(a,b);
  const {unit,stats}=result,groups=[...result.groups].sort(byLot);
  const batches=[...result.batches].sort(batchOrder);
  const decimal=unit!=='V',title=lotHeading(result),note=lotState.reportLines.join(' · ');
  const heads=['Lot','Version','Wafer','WT / Stage','N','Min','Q1','Median','Q3','IQR','P95','Max','Mean','SD','Low whisker','High whisker','Outliers'];
  const line=g=>[g.n,g.min,g.q1,g.median,g.q3,g.q3-g.q1,g.p95,g.max,g.mean,g.sd,g.low,g.high,g.outliers];
  const stage=g=>g.wt==null?'STEP '+g.step:'WT'+g.wt;
  const marks=medianMarks(groups,lotItem()),median=heads.indexOf('Median'),higher=higherItems.has(lotItem());
  const marked=(row,i)=>{if(marks[i])row[median]={v:row[median],fill:betterColors[marks[i]],ink:'#ffffff',bold:true};return row;};
  const markNote=marks.some(Boolean)?' · Blue: better ('+(higher?'highest':'lowest')+' median) · Red: worse ('+(higher?'lowest':'highest')+' median)':'';
  const sheets=[{name:'Summary',title:title+' · Summary',note:note+markNote,decimal,heads:1,fixed:4,
    rows:[heads,...groups.map((g,i)=>marked([g.lot,testVersionLabel(g.version),lotWafer(g.wafer),stage(g),...line(g)],i)),['All','','','',...line(stats)]]}];
  const listed=groups.filter(g=>g.points);
  if(listed.length){
    const columns=listed.map(g=>g.points.flatMap(([value,count])=>Array(count).fill(value)));
    const rows=[listed.map(g=>g.lot),listed.map(g=>lotWafer(g.wafer)),listed.map(stage)];
    const length=Math.max(...columns.map(c=>c.length));
    for(let i=0;i<length;i++)rows.push(columns.map(c=>c[i]??null));
    sheets.push({name:'Values',title:title+' · Every reading, low to high',decimal,heads:3,rows,
      note:listed.length<groups.length?'Wafers with more than 1,024 readings are in Summary only.':note});
  }
  const sets=batches.length?batches:[result],names=batches.length?batches.map(batchTitle):['Count'];
  const bins=result.histogram.bins,exact=result.histogram.exact;
  sheets.push({name:'Histogram',title:title+' · Histogram',note,decimal:false,heads:1,
    rows:[[...(exact?['Value']:['From','To']),...names],...bins.map((bin,i)=>[...(exact?[bin.x]:[bin.left,bin.right]),...sets.map(set=>set.histogram.bins[i]?.count??0)])]});
  const own=curves.byWafer?curves.batches:sets,ownNames=curves.byWafer?own.map(set=>set.name):batches.length?names:['Value'],unitOf=curves.byWafer?'Wafer':'Lot';
  const steps=own.map(set=>set.ecdf),rows=[ownNames.flatMap(name=>[name,'Cumulative'])];
  for(let i=0;i<Math.max(...steps.map(c=>c.length));i++)
    rows.push(steps.flatMap(c=>c[i]?[c[i][0],{v:c[i][1],percent:true}]:[null,null]));
  sheets.push({name:'Reach',title:title+' · Value that '+lotState.reach+'% of readings are at or below',note,decimal,heads:1,
    rows:[[unitOf,'N','Reach (%)','Value ('+unit+')'],...reachSets(curves).map(set=>[set.name,set.n,{v:lotState.reach,places:1},reachedAt(set,lotState.reach)[0]])]});
  sheets.push({name:'ECDF',title:title+' · Empirical cumulative distribution',decimal,heads:1,rows,
    note:own.some(set=>set.ecdf_reduced)?'A subset of the exact ECDF points.':note});
  sheets.push({name:'Gaussian',title:title+' · Readings inside mean ± sigma',note,decimal,heads:1,
    rows:[[unitOf,'N','Mean','SD','Sigma','Low limit','High limit','Below','Inside','Above','Inside %','Normal %'],
      ...lotSets(curves).flatMap(set=>set.beyond.map(([sigma])=>{
        const {low,high,below,above,inside,share}=insideSigma(set,sigma);
        return [set.name,set.n,set.mean,set.sd,sigma,low,high,below,inside,above,{v:share,percent:true},normalInside[sigma]+'%'];
      }))]});
  const plots=own.map(set=>set.sigma),lines=[ownNames.flatMap(name=>[name,'Sigma','Readings'])];
  for(let i=0;i<Math.max(...plots.map(points=>points.length));i++)
    lines.push(plots.flatMap(points=>points[i]?[points[i][0],{v:points[i][1],places:3},points[i][2]]:[null,null,null]));
  sheets.push({name:'Sigma',title:title+' · Normal probability plot',decimal,heads:1,rows:lines,
    note:own.some(set=>set.sigma_reduced)?'Close neighbors in the middle are thinned.':note});
  return sheets;
}

function lotY(graph,max,label,fmt){
  const {add,left,right,top,bottom}=graph;
  const y=value=>bottom-value/max*(bottom-top);
  add('text',{x:4,y:top-10,'text-anchor':'start',class:'chart-label chart-axis-title'},label);
  const ticks=max<5?max:5;
  for(let i=0;i<=ticks;i++){
    const value=max*i/ticks;
    add('line',{x1:left,y1:y(value),x2:right,y2:y(value),class:'chart-grid'});
    add('text',{x:left-12,y:y(value)+4,'text-anchor':'end',class:'chart-label'},fmt(value));
  }
  return y;
}

// Share of a normal distribution inside plus or minus each sigma, in percent.
const normalInside={1:68.27,1.5:86.64,2:95.45,2.5:98.76,3:99.73,3.5:99.95,4:99.9937,4.5:99.9993,5:99.99994,5.5:99.999996,6:99.9999998};
const lotSetName=result=>{
  const first=result.groups[0];
  return first?lotCardTitle(first.lot,first.version):'All readings';
};
// Lots in a wafer legend: FAX000 is X000. Lots that would read the same keep their name.
// typed: Lot IDs given by the user, which are shown as they are.
function shortLots(lots,typed=new Set()){
  const every=[...new Set(lots)],usual=lot=>!typed.has(lot)&&/^[A-Z0-9]{3}\d{3}$/.test(lot),short=lot=>usual(lot)?lot.slice(2):lot;
  return new Map(every.map(lot=>[lot,every.every(other=>other===lot||short(other)!==short(lot)&&other!==short(lot))?short(lot):lot]));
}
const typedLots=()=>new Set([...lotSplits.entries].flatMap(([key,parts])=>parts.map(part=>part.name).filter(name=>name!==JSON.parse(key)[0])));
// In the Sigma chart the wafers of one Lot share its hue, from dark to light.
function shadeTone(tone,at,count){
  const [r,g,b]=[1,3,5].map(i=>parseInt(tone.slice(i,i+2),16)/255),high=Math.max(r,g,b),low=Math.min(r,g,b),span=high-low||1;
  const hue=60*(high===r?((g-b)/span+6)%6:high===g?(b-r)/span+2:(r-g)/span+4),part=count>1?at/(count-1):.3;
  return 'hsl('+Math.round(hue-18+36*part)+' '+Math.round(72-14*part)+'% '+Math.round(27+31*part)+'%)';
}
// An OKLCH color as hex, with as much of its chroma as a screen can show.
function vividColor(light,chroma,hue){
  const turn=hue*Math.PI/180;
  for(let c=chroma;;c-=.005){
    const a=c*Math.cos(turn),b=c*Math.sin(turn),l=(light+.3963377774*a+.2158037573*b)**3,m=(light-.1055613458*a-.0638541728*b)**3,n=(light-.0894841775*a-1.291485548*b)**3;
    const parts=[4.0767416621*l-3.3077115913*m+.2309699292*n,-1.2684380046*l+2.6097574011*m-.3413193965*n,-.0041960863*l-.7034186147*m+1.707614701*n];
    if(c<=0||parts.every(part=>part>=0&&part<=1))return '#'+parts.map(part=>Math.round(255*(part<=.0031308?12.92*part:1.055*part**(1/2.4)-.055)).toString(16).padStart(2,'0')).join('');
  }
}
// Every wafer has a color of its own, and wafers next to each other are far apart: all hues for one Lot, a part of them for each of several.
// Red and blue are left out: they mark the worst and the best wafer.
function waferTone(at,count,lot,lots){
  const levels=count>16?[.44,.57,.7]:count>8?[.48,.72]:[.6],hues=count>8?Math.ceil(count/levels.length)|1:count,gcd=(a,b)=>b?gcd(b,a%b):a;
  let stride=Math.max(1,Math.round(hues*.38));
  while(gcd(stride,hues)>1)stride++;
  const place=(at*stride%hues+Math.floor(at/hues)/levels.length)/hues;
  const turn=274*(lot+place*(lots>1?.8:1))/lots;
  return vividColor(levels[Math.floor(at/hues)],.2,turn<188?47+turn:92+turn);
}
// Gaussian, ECDF and Sigma can show one curve per wafer instead of one per Lot.
const waferModes=['gauss','ecdf','sigma'];
function waferResult(result,mode){
  const lots=shortLots(result.groups.map(group=>group.lot),typedLots()),counts=Map.groupBy(result.groups,group=>group.lot),order=[...counts.keys()].sort(numericOrder);
  const names=result.groups.map(group=>lots.get(group.lot)+lotWafer(group.wafer));
  const batches=result.wafers.map((set,i)=>{
    const group=result.groups[i],own=counts.get(group.lot),twin=names.indexOf(names[i])!==names.lastIndexOf(names[i]);
    // Another stage, version or run of the same wafer is told apart.
    const section=sectionKey(group,true),usual=names[i]+(twin?' · '+group.run.split(' · ').slice(1).join(' · '):'');
    return {...set,group,name:group.run,section,usual,short:lotSections.get(section)??usual,histogram:{bins:[]},
      color:mode==='sigma'?shadeTone(lotState.tones.get(group.lot)??lotTone(0),own.indexOf(group),own.length):waferTone(own.indexOf(group),own.length,order.indexOf(group.lot),order.length)};
  }).sort((a,b)=>numericOrder(a.lot,b.lot)||a.wafer-b.wafer||numericOrder(a.name,b.name));
  // The best and the worst wafer stand out, the same ones as in the Box plot.
  medianMarks(batches.map(set=>set.group),lotItem()).forEach((mark,i)=>{if(mark)Object.assign(batches[i],{mark,color:betterColors[mark],short:batches[i].short+(mark==='better'?' · Best':' · Worst')});});
  return {...result,batches,byWafer:true};
}
const medianNote=set=>set.mark?' · '+(set.mark==='better'?'Best':'Worst')+' median':'';
// The best and the worst wafer are drawn last, on top of the others.
const drawOrder=sets=>[...sets.entries()].sort(([,a],[,b])=>Boolean(a.mark)-Boolean(b.mark));
const shownResult=(result,mode)=>lotState.by==='wafer'&&waferModes.includes(mode)?waferResult(result,mode):result;
// The group of one curve. Without By wafer everything stays in the chart itself.
const seriesGroup=(graph,result,at)=>result.byWafer?graph.add('g',{class:'lot-series','data-series':at}):undefined;
const more=result=>result.byWafer?{class:'lot-more',visibility:'hidden'}:{};
const seriesFocus=new WeakMap();
function focusSeries(chart,at){
  const key=at==null?null:String(at);
  if((seriesFocus.get(chart)??null)===key)return;
  seriesFocus.set(chart,key);
  chart.classList.toggle('lot-focus',key!==null);
  for(const node of chart.querySelectorAll('.lot-series'))node.classList.toggle('hot',node.dataset.series===key);
}
const lotSets=result=>result.byWafer?result.batches:result.batches.length?
  result.batches.map(batch=>({...batch,name:batchTitle(batch),color:lotBatchColor(batch,result.batches)}))
    .sort(batchOrder):
  [{...result.stats,histogram:result.histogram,sigma:result.sigma,ecdf:result.ecdf,ecdf_reduced:result.ecdf_reduced,beyond:result.beyond,name:lotSetName(result),color:lotTone(0)}];
function insideSigma(set,limit=lotState.sigma){
  const [,below,above]=set.beyond.find(row=>row[0]===limit),inside=set.n-below-above;
  return {low:set.mean-limit*set.sd,high:set.mean+limit*set.sd,below,above,inside,share:inside/set.n};
}
const sharePercent=value=>(Math.floor(value*10000)/100).toFixed(2)+'%';
function gaussianTable(result){
  const number=numberFor(result.unit),table=el('table'),head=el('thead'),row=el('tr'),body=el('tbody'),n=lotState.sigma;
  for(const name of [result.byWafer?'Wafer':'Lot','N','Mean','SD','−'+n+'σ','+'+n+'σ','Inside ±'+n+'σ','Inside %','Normal %','Below','Above'])row.append(el('th',name));
  head.append(row);
  for(const set of lotSets(result)){
    const line=el('tr'),{low,high,below,above,inside,share}=insideSigma(set);
    for(const value of [set.name,nfmt.format(set.n),number(set.mean),number(set.sd),number(low),number(high),nfmt.format(inside),sharePercent(share),normalInside[n]+'%',nfmt.format(below),nfmt.format(above)])
      line.append(el('td',value));
    body.append(line);
  }
  table.append(head,body);
  return table;
}

// The Gaussian chart is the histogram with a fitted normal curve and lines at the mean and ±nσ.
function lotHistogram(all,gaussian=false){
  const result=limitedHistogram(all);
  const {histogram,stats,batches}=result,sets=lotSets(result),limit=lotState.sigma;
  let {min,max}=stats;
  if(gaussian){
    const low=Math.min(min,...sets.map(set=>set.mean-limit*set.sd));
    // A log axis of positive data cannot reach zero, so such a line is left out.
    if(!(lotState.scale==='log'&&min>0&&low<=0))min=low;
    max=Math.max(max,...sets.map(set=>set.mean+limit*set.sd));
  }
  const range=lotLimitedRange(result,min,max,.055),graph=lotCanvas(gaussian?'Gaussian distribution':'Histogram',lotTall(),result.unit,range);
  const datasets=sets.map(set=>({...set}));
  if(gaussian){
    const {bins,exact}=histogram,gaps=exact?bins.slice(1).map((bin,i)=>bin.x-bins[i].x):bins.slice(0,1).map(bin=>bin.right-bin.left);
    const step=gaps.length?gaps.reduce((a,b)=>Math.min(a,b)):0;
    for(const set of datasets){
      const scale=set.sd&&step*set.n/(set.sd*Math.sqrt(2*Math.PI));
      set.histogram={...set.histogram,curve:!scale?[]:Array.from({length:241},(_,i)=>{
        const value=range.inverse(range.min+(range.max-range.min)*i/240);
        return [value,scale*Math.exp(-.5*((value-set.mean)/set.sd)**2)];
      })};
    }
  }
  const peak=datasets.reduce((max,set)=>Math.max(max,...set.histogram.bins.map(bin=>bin.count),...(set.histogram.curve||[]).map(pair=>pair[1])),1);
  const cap=peak<5?Math.ceil(peak):Math.ceil(peak/5)*5;
  const y=lotY(graph,cap,result.byWafer?'Expected count':'Count',value=>lotNumber(value));
  let exactWidth=Math.min(16*datasets.length,52);
  if(histogram.exact){
    const centers=histogram.bins.map(bin=>graph.x(bin.x));
    for(let i=1;i<centers.length;i++)exactWidth=Math.min(exactWidth,(centers[i]-centers[i-1])*.84);
  }
  if(result.byWafer)drawOrder(sets).forEach(([index,set])=>{
    const {curve}=datasets[index].histogram;
    if(!curve.length)return;
    const place=seriesGroup(graph,result,index),points=curve.map(([value,count])=>graph.x(value).toFixed(1)+','+y(count).toFixed(1)).join(' '),number=numberFor(result.unit);
    graph.add('polyline',{points,class:'lot-curve',fill:'none',stroke:set.color,'stroke-width':set.mark?3:1.6,'aria-label':'Normal fit · '+set.name},null,place);
    graph.add('polyline',{points,fill:'none',stroke:'transparent','stroke-width':11,'pointer-events':'stroke','data-tip':set.name+medianNote(set)+'\nn='+nfmt.format(set.n)+' · Mean '+number(set.mean)+' '+result.unit+' · SD '+number(set.sd)+
      '\nInside ±'+limit+'σ '+sharePercent(insideSigma(set).share)},null,place);
  });
  else datasets.forEach((set,index)=>{
    const {bins,exact,curve=[]}=set.histogram;
    const name=batches.length?lotCardTitle(set.lot,set.version):'';
    for(const bin of bins){
      if(!bin.count)continue;
      const slot=exact?exactWidth:graph.x(bin.right)-graph.x(bin.left);
      const width=slot/datasets.length;
      const x=(exact?graph.x(bin.x)-slot/2:graph.x(bin.left))+width*index;
      const number=exact||oneDecimal(bin.left)!==oneDecimal(bin.right)?numberFor(result.unit):lotNumber;
      const label=exact?number(bin.x):number(bin.left)+' to '+number(bin.right);
      lotPoint(graph,'rect',{x,y:y(bin.count),width:width*.94,height:graph.bottom-y(bin.count),rx:1.5,fill:set.color,'fill-opacity':.75},
        [name,label,bin.count].filter(Boolean).join(' · '));
    }
    if(curve.length)graph.add('polyline',{points:curve.map(([value,count])=>graph.x(value)+','+y(count)).join(' '),
      fill:'none',stroke:batches.length?set.color:'#d0312d','stroke-width':2,
      'stroke-dasharray':batches.length?'5 3':'','aria-label':name?'Normal fit · '+name:'Normal fit'});
  });
  if(gaussian)for(const [index,set] of sets.entries()){
    if(!set.sd)continue;
    const place=result.byWafer?graph.svg.querySelector('[data-series="'+index+'"]'):undefined;
    const {low,high}=insideSigma(set),number=numberFor(result.unit);
    for(const [value,text,anchor] of [[low,'−'+limit+'σ','end'],[set.mean,'Mean','middle'],[high,'+'+limit+'σ','start']]){
      const at=range.forward(value);
      if(!(at>=range.min&&at<=range.max))continue;
      const x=graph.x(value),color=batches.length?set.color:'#17324d';
      graph.add('line',{x1:x,x2:x,y1:graph.top-6,y2:graph.bottom,stroke:color,'stroke-width':1.6,'stroke-dasharray':text==='Mean'?'':'6 4',...more(result)},null,place);
      // Several Lots list their values in the table below instead.
      if(sets.length!==1&&!result.byWafer)continue;
      // In a narrow chart, an outer label without room moves inside the plot, next to its line.
      const words=text+' '+number(value),room=words.length*7.5;
      const label={...more(result),class:'chart-label'+(result.byWafer?' lot-more':'')};
      const inside=anchor==='end'?x-room<54:anchor==='start'&&x+room>graph.right+20;
      graph.add('text',inside?{x:anchor==='end'?x+6:x-6,y:graph.top+11,'text-anchor':anchor==='end'?'start':'end',...label}:
        {x,y:14,'text-anchor':anchor,...label},words,place);
    }
  }
  if(result.byWafer)bindLotTip(graph.svg);
  return graph.svg;
}

// The value where a curve reaches a percentage: the lowest reading that at least this share is at or below.
const reachedAt=(set,percent)=>set.ecdf.find(([,share])=>share*100>=percent-1e-9)??set.ecdf.at(-1);
// Curves of many readings arrive thinned. Their exact points come from the readings of the wafers, when those are listed.
const wholeCurves=new WeakMap();
function reachSets(result){
  return lotSets(result).map(set=>{
    if(!set.ecdf_reduced)return set;
    if(!wholeCurves.has(set.ecdf)){
      const own=result.byWafer?[set.group]:result.batches.length?result.groups.filter(group=>group.lot===set.lot&&group.version===set.version):result.groups;
      const counts=new Map();
      let n=0,sum=0;
      if(own.every(group=>group.points))for(const {points} of own)for(const [value,count] of points){counts.set(value,(counts.get(value)??0)+count);n+=count;}
      wholeCurves.set(set.ecdf,n===set.n?[...counts].sort((a,b)=>a[0]-b[0]).map(([value,count])=>[value,(sum+=count)/n]):null);
    }
    const ecdf=wholeCurves.get(set.ecdf);
    return ecdf?{...set,ecdf,ecdf_reduced:false}:set;
  });
}
function setLotReach(value){
  lotState.reach=Math.min(100,Math.max(.1,Math.round((Number(value)||lotState.reach)*10)/10));
  pageStore.set('studio.lotReach',lotState.reach);
  for(const control of $('lot-result').querySelectorAll('.lot-reach'))control.show();
  cancelAnimationFrame(lotState.reachRequest);
  lotState.reachRequest=requestAnimationFrame(()=>{for(const redraw of lotState.redraws??[])redraw();});
}
function lotReachControl(){
  const label=el('label','Reach ','box-width vm-reach lot-reach'),slider=el('input'),input=el('input'),title='Percent of readings. The chart shows the value where each curve reaches it.';
  Object.assign(slider,{type:'range',min:1,max:100,step:1,title});
  Object.assign(input,{type:'number',min:.1,max:100,step:'any',title});
  input.setAttribute('aria-label','Percent of readings');
  label.show=()=>{slider.value=input.value=lotState.reach;};
  slider.oninput=()=>setLotReach(slider.value);
  input.onchange=()=>setLotReach(input.value);
  label.append(slider,input,'%');
  label.show();
  return label;
}
// Pointing at a height reads the value of every curve there, and a click keeps that percentage.
function ecdfReader(graph,y,sets,limit,number,unit,byWafer=false){
  const {left,right,top,bottom,x,add,svg}=graph,guide=add('g',{visibility:'hidden','pointer-events':'none'});
  const line=add('line',{x1:left,x2:right,stroke:'#48657b','stroke-width':1},null,guide),dots=sets.map(set=>add('circle',{r:4,fill:set.color,stroke:'#fff','stroke-width':1.3},null,guide));
  const area=add('rect',{x:left,y:top,width:right-left,height:bottom-top,fill:'none','pointer-events':'all'});
  area.style.cursor='crosshair';
  const percentAt=event=>{
    const box=area.getBoundingClientRect();
    return Math.min(100,Math.max(.1,Math.round((1-(event.clientY-box.top)/box.height)*1000)/10));
  };
  const hide=()=>{guide.setAttribute('visibility','hidden');lotTip.hidden=true;if(byWafer)focusSeries(area.ownerSVGElement,null);};
  area.onpointermove=event=>{
    const percent=percentAt(event);
    // Of many wafers only the nearest curve is read.
    const at=byWafer?(event.clientX-area.getBoundingClientRect().left)/area.getBoundingClientRect().width*(right-left)+left:0;
    const near=byWafer?sets.reduce((best,set,i)=>{const far=Math.abs(x(Math.min(reachedAt(set,percent)[0],limit))-at);return far<best[1]?[i,far]:best;},[0,Infinity])[0]:null;
    if(byWafer)focusSeries(area.ownerSVGElement,near);
    for(const end of ['y1','y2'])line.setAttribute(end,y(percent));
    sets.forEach((set,i)=>{
      const [value]=reachedAt(set,percent);
      dots[i].setAttribute('visibility',value<=limit&&(near==null||near===i)?'inherit':'hidden');
      if(value<=limit){dots[i].setAttribute('cx',x(value));dots[i].setAttribute('cy',y(percent));}
    });
    guide.setAttribute('visibility','visible');
    lotTip.textContent=percent+'% of readings\n'+(near==null?sets:[sets[near]]).map(set=>(sets.length>1?set.name+' · ':'')+'≤ '+number(reachedAt(set,percent)[0])+' '+unit).join('\n');
    lotTip.hidden=false;
    lotTip.style.left=Math.max(4,Math.min(event.clientX+14,innerWidth-lotTip.offsetWidth-8))+'px';
    lotTip.style.top=Math.max(4,event.clientY+16+lotTip.offsetHeight<innerHeight?event.clientY+16:event.clientY-lotTip.offsetHeight-9)+'px';
  };
  area.onpointerleave=hide;
  area.onclick=event=>{hide();setLotReach(percentAt(event));};
}
function lotEcdf(result){
  const graph=lotCanvas('Empirical cumulative distribution',lotTall(),result.unit,lotLimitedRange(result,result.stats.min,result.stats.max)),limit=lotLimit(result);
  const y=lotY(graph,100,'Cumulative',value=>value+'%');
  for(const [index,batch] of drawOrder(lotSets(result))){
    const place=seriesGroup(graph,result,index);
    let path='M '+graph.left+' '+graph.bottom;
    for(const [value,probability] of batch.ecdf)if(value<=limit)path+=' H '+graph.x(value)+' V '+y(probability*100);
    path+=' H '+graph.right;
    graph.add('path',{d:path,fill:'none',stroke:batch.color,'stroke-width':batch.mark?3:result.byWafer?1.5:2,class:'lot-curve',
      'aria-label':result.batches.length?batch.name:'ECDF'},null,place);
  }
  // The chosen percentage and the value of every curve there. The legend repeats the values.
  const sets=reachSets(result),number=numberFor(result.unit),level=y(lotState.reach),{left,right,top,bottom,add}=graph;
  add('line',{x1:left,x2:right,y1:level,y2:level,stroke:'#143550','stroke-width':1.4,'stroke-dasharray':'6 4'});
  add('text',{x:left+6,y:level<top+18?level+16:level-6,class:'median-label'},lotState.reach+'%');
  const rows=[],ranked=[...sets].sort((p,q)=>reachedAt(p,lotState.reach)[0]-reachedAt(q,lotState.reach)[0]);
  for(const set of ranked){
    const [value]=reachedAt(set,lotState.reach);
    if(value>limit)continue;
    // Of many wafers the lowest and the highest are named. The others show when they are pointed at.
    const named=!result.byWafer||set===ranked[0]||set===ranked.at(-1),place=result.byWafer?graph.svg.querySelector('[data-series="'+sets.indexOf(set)+'"]'):undefined,look=named?{}:more(result);
    const at=graph.x(value),text=(sets.length>1?(result.byWafer?set.short:set.lot&&new Set(sets.map(other=>other.lot)).size===sets.length?chartLot(set.lot):chartLotText(set.name,set.lot))+'  ':'')+number(value),wide=text.length*7.6+8,flip=at+wide>right,from=flip?at-wide:at;
    // Values close together stand one above the other.
    let row=named?rows.findIndex(end=>from>=end):2;
    if(row<0)row=rows.push(0)-1;
    if(named)rows[row]=from+wide;
    add('line',{x1:at,x2:at,y1:level,y2:bottom,stroke:set.color,'stroke-width':1.6,'stroke-dasharray':'5 4',...look},null,place);
    add('circle',{cx:at,cy:level,r:named?5:3.5,fill:set.color,stroke:'#fff','stroke-width':1.3},null,place);
    add('text',{x:flip?at-6:at+6,y:Math.max(top+12,bottom-8-row*16),'text-anchor':flip?'end':'start',...look,class:'median-label'+(named?'':' lot-more')},text,place);
  }
  ecdfReader(graph,y,sets,limit,number,result.unit,result.byWafer);
  return graph.svg;
}

const sigmaText=value=>(value>0?'+':'')+value+'σ';

// Normal probability plot. Normal data follow a straight line, and tails bend away from it.
function lotSigma(result){
  const {batches}=result,limit=lotState.sigma,number=numberFor(result.unit);
  const sets=lotSets(result).map(set=>({...set,
    shown:set.sigma.filter(point=>Math.abs(point[1])<=limit&&point[0]<=lotLimit(result))}));
  const values=sets.flatMap(set=>set.shown.map(point=>point[0]));
  const lowest=values.reduce((a,b)=>Math.min(a,b),Infinity),highest=values.reduce((a,b)=>Math.max(a,b),-Infinity);
  const span=values.length?lotLimitedRange(result,lowest,highest):lotLimitedRange(result,result.stats.min,result.stats.max);
  const graph=lotCanvas('Sigma distribution',lotTall(),result.unit,span);
  const {add,left,right,top,bottom,x}=graph,middle=(top+bottom)/2;
  // The outer sigma keeps a little room for its dots.
  const y=sigma=>middle-sigma/limit*(bottom-top-16)/2;
  add('text',{x:4,y:top-10,'text-anchor':'start',class:'chart-label chart-axis-title'},'Sigma');
  for(let sigma=-Math.floor(limit);sigma<=limit;sigma++){
    add('line',{x1:left,y1:y(sigma),x2:right,y2:y(sigma),class:sigma?'chart-grid':'chart-axis'});
    add('text',{x:left-12,y:y(sigma)+4,'text-anchor':'end',class:'chart-label'},sigmaText(sigma));
  }
  for(const [index,set] of drawOrder(sets)){
    const place=seriesGroup(graph,result,index);
    const {color}=set,name=batches.length?set.name+medianNote(set)+'\n':'';
    const a=span.forward(set.q1),b=span.forward(set.q3),slope=(b-a)/(2*.67449);
    if(slope>0){
      // Cut the reference line at the edges of the plot.
      const at=sigma=>(a+b)/2+slope*sigma,cut=sigma=>Math.max(-limit,Math.min(limit,sigma));
      const from=cut((span.min-(a+b)/2)/slope),to=cut((span.max-(a+b)/2)/slope);
      const px=sigma=>left+(at(sigma)-span.min)/(span.max-span.min)*(right-left);
      add('line',{x1:px(from),y1:y(from),x2:px(to),y2:y(to),stroke:color,'stroke-width':1.4,'stroke-opacity':.55,'stroke-dasharray':'6 4',...more(result)},null,place);
    }
    if(result.byWafer)add('polyline',{points:set.shown.map(([value,sigma])=>x(value).toFixed(1)+','+y(sigma).toFixed(1)).join(' '),class:'lot-curve',fill:'none',stroke:color,'stroke-width':set.mark?2.8:1.5,'aria-label':set.name},null,place);
    const sources=result.byWafer?set.group.sources:batches.length?lotState.sources.filter(source=>lotName(source)===set.lot&&source.version===set.version):lotState.sources;
    for(const pair of set.shown){
      const [value,sigma,count]=pair;
      add('circle',{cx:x(value).toFixed(1),cy:y(sigma).toFixed(1),r:set.mark?2.6:result.byWafer?1.9:2.3,fill:color,'fill-opacity':.75,class:'lot-dot',
        'data-tip':name+number(value)+' '+result.unit+' · '+sigmaText(Number(sigma.toFixed(2)))+' · '+nfmt.format(count)+(count===1?' reading':' readings')},null,place).reading=lotReading(pair,sources,!!result.byWafer);
    }
  }
  bindLotTip(graph.svg);
  graph.svg.hiddenTails=sets.some(set=>set.sigma.some(point=>Math.abs(point[1])>limit));
  return graph.svg;
}
const sigmaLeftOut=(chart,result)=>
  (chart.hiddenTails?' Readings beyond ±'+lotState.sigma+'σ are not drawn.':'')+
  (!result.byWafer&&result.sigma_reduced||result.batches.some(batch=>batch.sigma_reduced)?' Close neighbors in the middle are thinned.':'');
function sigmaSlider(redraw){
  const label=el('label','Sigma range ','box-width'),input=el('input'),shown=el('b');
  const show=()=>{shown.textContent='±'+lotState.sigma+'σ';};
  let frame=0;
  Object.assign(input,{type:'range',min:1,max:6,step:.5,title:'Sigma shown on the vertical axis'});
  input.value=lotState.sigma;
  input.oninput=()=>{
    lotState.sigma=Number(input.value);
    pageStore.set('studio.lotSigma',lotState.sigma);
    show();
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(redraw);
  };
  show();
  label.append(input,shown);
  return label;
}
// Sliders replace only the drawing, so they keep the pointer while dragging.
function swapChart(chart,next){
  focusSeries(chart,null);
  for(const name of ['viewBox','style','width','height'])if(next.hasAttribute(name))chart.setAttribute(name,next.getAttribute(name));
  chart.hiddenTails=next.hiddenTails;
  chart.markAxis=next.markAxis;
  chart.markObstacles=null;
  chart.replaceChildren(...next.childNodes);
}

const lotTitleKey=result=>'lot/'+lotState.reportTitle+' ('+result.unit+')';
const lotHeading=result=>chartTitles.get(lotTitleKey(result))??lotState.reportTitle+' ('+result.unit+')';
// Two charts of different kinds side by side. The second is dragged down from the tabs, and the bar
// between them sets their widths. Pushed to an edge, it closes the chart there, as on a tablet.
const splitGap=20,splitLeast=25;
const lotModes=[['box','Box plot'],['hist','Histogram'],['gauss','Gaussian'],['ecdf','ECDF'],['sigma','Sigma']];
lotState.side=null;lotState.pane=1;
lotState.split=Math.min(100-splitLeast,Math.max(splitLeast,Number(pageStore.get('studio.lotSplit'))||50));
// In a narrow window the two charts stand one above the other.
const lotStacked=()=>($('lot-result').clientWidth||pageWidth())<820;
const lotPaneShare=pane=>!lotState.side||lotStacked()?1:(pane==='side'?100-lotState.split:lotState.split)/100;
const lotChartShare=()=>lotState.side?1:lotState.chartWidth/100;
function showLotMode(pane,mode){
  const other=pane==='side'?'chart':'side';
  if(lotState[other]===mode)lotState[other]=lotState[pane];
  lotState[pane]=mode;
  renderLotResult();
}
function closeLotPane(pane){
  if(pane==='chart')lotState.chart=lotState.side;
  lotState.side=null;
  renderLotResult();
}
function dragLotMode(button,mode){
  let started=false;
  button.title='Drag down to compare two charts';
  button.addEventListener('pointerdown',down=>{
    if(down.button)return;
    started=false;
    const ghost=el('div',button.textContent,'lot-tab-ghost'),drop=el('div',null,'lot-drop');
    let place=null;
    const area=()=>$('lot-result').querySelector('.lot-split,.lot-plot').getBoundingClientRect();
    const move=event=>{
      if(!started){
        if(Math.hypot(event.clientX-down.clientX,event.clientY-down.clientY)<8)return;
        started=true;
        button.setPointerCapture(down.pointerId);
        document.body.append(drop,ghost);
      }
      ghost.style.left=event.clientX+'px';ghost.style.top=event.clientY+'px';
      const box=area(),{clientX:x,clientY:y}=event,tabs=button.getBoundingClientRect().bottom;
      const inside=x>=box.left&&x<=box.right&&y>tabs+6&&y<=box.bottom;
      const stacked=lotStacked(),cut=lotState.side&&!stacked?lotState.split/100:.5;
      const first=stacked?y<Math.max(box.top,52)+(Math.min(box.bottom,innerHeight)-Math.max(box.top,52))/2:x<box.left+box.width*cut;
      place=inside&&(lotState.side||mode!==lotState.chart)?first?'chart':'side':null;
      drop.hidden=!place;
      if(!place)return;
      const top=Math.max(box.top,56),bottom=Math.min(box.bottom,innerHeight-6),middle=(top+bottom)/2;
      const edge=box.left+box.width*cut;
      Object.assign(drop.style,stacked?{left:box.left+'px',width:box.width+'px',top:(first?top:middle)+'px',height:(bottom-top)/2+'px'}:
        {left:(first?box.left:edge)+'px',width:(first?edge-box.left:box.right-edge)+'px',top:top+'px',height:bottom-top+'px'});
      drop.textContent=button.textContent;
    };
    const finish=event=>{
      removeEventListener('pointermove',move);removeEventListener('pointerup',finish);removeEventListener('pointercancel',finish);
      removeEventListener('keydown',cancel,true);
      ghost.remove();drop.remove();
      if(event.type!=='pointerup'||!started||!place)return;
      if(lotState.side)showLotMode(place,mode);
      else{
        lotState.side=place==='side'?mode:lotState.chart;
        if(place==='chart')lotState.chart=mode;
        renderLotResult();
      }
    };
    const cancel=event=>{if(event.key==='Escape')finish(event);};
    addEventListener('pointermove',move);addEventListener('pointerup',finish);addEventListener('pointercancel',finish);
    addEventListener('keydown',cancel,true);
  });
  // The click that ends a drag must not switch the tab.
  button.addEventListener('click',event=>{if(started&&event.detail){started=false;event.stopImmediatePropagation();}},true);
}
function lotSplitView(result){
  const box=el('div',null,'lot-split'),bar=el('div',null,'lot-split-bar');
  const cards=['chart','side'].map(pane=>lotChartCard(result,pane));
  const show=share=>{
    box.style.setProperty('--split',share/100);
    bar.setAttribute('aria-valuenow',Math.round(share));
    cards.forEach((card,i)=>card.classList.toggle('lot-closing',(i?100-share:share)<splitLeast*.6));
  };
  const settle=share=>{
    if(share<splitLeast*.6)return closeLotPane('chart');
    if(share>100-splitLeast*.6)return closeLotPane('side');
    lotState.split=Math.round(Math.min(100-splitLeast,Math.max(splitLeast,Math.abs(share-50)<1.5?50:share))*10)/10;
    pageStore.set('studio.lotSplit',lotState.split);
    renderLotResult();
  };
  Object.assign(bar,{tabIndex:0,role:'separator',title:'Drag to change the widths. Drag to an edge to close that chart. Double-click for equal widths.'});
  bar.setAttribute('aria-label','Width of the two charts');
  bar.setAttribute('aria-orientation','vertical');
  bar.setAttribute('aria-valuemin',splitLeast);bar.setAttribute('aria-valuemax',100-splitLeast);
  bar.onpointerdown=event=>{
    if(event.button)return;
    event.preventDefault();
    bar.setPointerCapture(event.pointerId);
    const {left,width}=box.getBoundingClientRect(),from=event.clientX;
    let share=lotState.split,moved=false;
    box.classList.add('lot-splitting');
    bar.onpointermove=move=>{
      if(!moved&&Math.abs(move.clientX-from)<3)return;
      moved=true;
      share=Math.min(97,Math.max(3,(move.clientX-left)/width*100));
      show(share);
    };
    bar.onpointerup=bar.onpointercancel=done=>{
      bar.onpointermove=bar.onpointerup=bar.onpointercancel=null;
      box.classList.remove('lot-splitting');
      if(!moved)return;
      if(done.type==='pointerup')settle(share);
      else show(lotState.split);
    };
  };
  bar.ondblclick=()=>settle(50);
  bar.onkeydown=event=>{
    const step={ArrowLeft:-5,ArrowRight:5}[event.key];
    if(!step)return;
    event.preventDefault();
    settle(Math.min(100-splitLeast,Math.max(splitLeast,lotState.split+step)));
    $('lot-result').querySelector('.lot-split-bar').focus();
  };
  box.classList.toggle('stacked',lotStacked());
  box.append(cards[0],bar,cards[1]);
  show(lotState.split);
  return box;
}
function scaleControls(result){
  const scale=el('select'),scaleLabel=el('label','Scale ');
  scale.id='lot-scale';
  options(scale,{linear:'Linear',log:'Log'},lotState.scale);
  scale.onchange=()=>{lotState.scale=scale.value;renderLotResult();};
  scaleLabel.append(scale);
  const units=unitFactors[result.kind];
  if(!units)return [scaleLabel];
  const label=el('label','Unit '),select=el('select');
  select.id='lot-unit';
  lotOptions(select,Object.keys(units).map(u=>[u,u]),result.unit);
  select.onchange=()=>{lotUnits[result.kind]=select.value;renderLotResult();};
  label.append(select);
  return [scaleLabel,label];
}
// Lines at chosen readings, such as the limit between C1 and C2. They belong to the item, are kept in the unit
// of the database like the Max value, and split the chips into those above and those at or below.
const lotMarks=(()=>{try{return JSON.parse(pageStore.get('studio.lotMarks'))??{};}catch{return {};}})();
const markColors=['#b0207a','#6a45c9','#9a5b00','#00737d'],mostMarks=markColors.length;
const marksOf=()=>lotMarks[lotItem()]??[];
const markedCounts=new Map();
function saveMarks(marks){
  if(marks.length)lotMarks[lotItem()]=marks;
  else delete lotMarks[lotItem()];
  pageStore.set('studio.lotMarks',JSON.stringify(lotMarks));
}
const markValue=(mark,result)=>Number((mark.v*unitFactor(result)).toPrecision(12));
const readingWord=(result,count)=>(result.trend?'reading':result.kind==='FBC by BLK'?'BLK':'chip')+(count===1?'':'s');
// Readings on one side of a line. A sweep asks for each of its tests: parts holds them apart, and its places end with the test.
async function markQuery(mark,side,limit){
  const {tnos,...query}=lotState.query,sources=lotState.sources.map(source=>source.id),ask=tno=>api('lot-readings',{...query,...(tno==null?{}:{tno}),value:mark.v,side,limit,sources});
  if(!tnos){const found=await ask();return {...found,parts:[found]};}
  const parts=await Promise.all(tnos.map(ask)),wafers={};
  for(const part of parts)for(const [id,count] of Object.entries(part.wafers))wafers[id]=(wafers[id]??0)+count;
  return {total:parts.reduce((sum,part)=>sum+part.total,0),wafers,parts,places:parts.flatMap(({places},i)=>places.map(place=>[...place,i])).slice(0,limit)};
}
// The columns that name a test in the lists of a sweep.
const sweepStepName=step=>step.name+(lotState.sweep.axis==='Pattern'?'':' V');
const markTests=()=>lotState.sweep?{heads:['TNO',lotState.sweep.axis],cells:at=>{const step=lotState.sweep.steps[at];return [step.tno,step.name];}}:{heads:[],cells:()=>[]};
// [above, at or below]. Wafers with many readings are counted by the database, and null means not yet.
function markSplit(mark,result){
  if(result.groups.every(group=>group.points)){
    let above=0;
    for(const group of result.groups)for(const pair of group.points)if((pair.stored??pair[0])>mark.v)above+=pair[1];
    return [above,result.stats.n-above];
  }
  const key=JSON.stringify([lotState.query,lotState.sources.map(source=>source.id),mark.v]);
  if(!markedCounts.has(key)&&!lotState.dragging){
    markedCounts.set(key,null);
    markQuery(mark,'above',1).then(({total})=>{markedCounts.set(key,total);showMarks();},()=>markedCounts.delete(key));
  }
  const above=markedCounts.get(key);
  return above==null?null:[above,result.stats.n-above];
}
const markedResult=()=>lotState.sweep?lotState.sweep.view:displayDistribution(lotState.result);
const showMarks=()=>{for(const show of lotState.markViews??[])show();};
function setMark(at,change,save=true){
  const marks=marksOf().map((mark,i)=>i===at?{...mark,...change}:mark);
  lotMarks[lotItem()]=marks;
  if(save)saveMarks(marks);
  showMarks();
}
// What a note should not cover: boxes, dots, labels and points along the curves, in the units of the chart.
function markObstacles(svg){
  if(!svg.isConnected)return [];
  if(svg.markObstacles)return svg.markObstacles;
  const back=svg.getScreenCTM().inverse(),found=[];
  for(const node of svg.querySelectorAll('rect:not(.lot-hit),circle,text,path,polyline')){
    if(node.closest('[data-value-axis],.lot-marks,[visibility=hidden]'))continue;
    if(node.matches('path,polyline')){
      const long=node.getTotalLength(),matrix=back.multiply(node.getScreenCTM());
      for(let i=0;i<=60;i++){const {x,y}=node.getPointAtLength(long*i/60).matrixTransform(matrix);found.push([x,y,x,y]);}
      continue;
    }
    const box=node.getBoundingClientRect(),from=new DOMPoint(box.left,box.top).matrixTransform(back),to=new DOMPoint(box.right,box.bottom).matrixTransform(back);
    found.push([from.x,from.y,to.x,to.y]);
  }
  return svg.markObstacles=found;
}
const markPen=document.createElement('canvas').getContext('2d');
markPen.font='600 12px sans-serif';
// The lines of a chart. A note stands beside its line, inside the plot, where it covers the least data and no other note.
function paintMarks(svg,result){
  svg.querySelector('.lot-marks')?.remove();
  const axis=svg.markAxis,marks=marksOf();
  if(!axis||!marks.length)return;
  const layer=exportSvgNode('g',{class:'lot-marks'}),notes=exportSvgNode('g',{class:'lot-mark-notes'}),taken=[],number=numberFor(result.unit),obstacles=markObstacles(svg);
  svg.insertBefore(layer,svg.querySelector('[data-value-axis]'));
  marks.forEach((mark,i)=>{
    const value=markValue(mark,result),at=axis.at(value);
    if(!(at>=axis.low-.5&&at<=axis.high+.5))return;
    const ends=axis.across?{x1:axis.from,x2:axis.to,y1:at,y2:at}:{x1:at,x2:at,y1:axis.from,y2:axis.to};
    layer.append(exportSvgNode('line',{...ends,stroke:markColors[i],'stroke-width':2}),
      exportSvgNode('line',{...ends,stroke:'transparent','stroke-width':10,'data-mark':i,style:'cursor:'+(axis.across?'ns-resize':'ew-resize')}));
    const split=markSplit(mark,result),text=[mark.t,number(value)+' '+result.unit,split&&'▲ '+nfmt.format(split[0])+'  ▼ '+nfmt.format(split[1])].filter(Boolean).join(' · ');
    // Before the chart is on the page its text has no length yet. It is painted again once it is.
    const probe=exportSvgNode('text',{class:'chart-label'},text);
    layer.append(probe);
    const wide=Math.ceil(svg.isConnected&&probe.getComputedTextLength()||markPen.measureText(text).width)+16,tall=20;
    probe.remove();
    // Notes stay in view while a wide chart scrolls sideways, so they are placed in the visible part.
    const room=Math.min(svg.viewBox.baseVal.width,axis.across&&svg.parentElement?.clientWidth||Infinity)-4;
    const free=box=>box.x>=(axis.across?axis.from:50)&&box.x+wide<=room&&!taken.some(other=>box.x<other.x+other.wide+4&&other.x<box.x+wide+4&&box.y<other.y+tall+2&&other.y<box.y+tall+2);
    const spots=[];
    if(axis.across)for(let x=axis.from+6;x+wide<=room;x+=20)for(const y of [at-tall-4,at+4])if(y>=axis.low-tall&&y+tall<=axis.high+4)spots.push({x,y});
    if(!axis.across)for(let y=axis.from+4;y+tall<axis.to;y+=tall+4)for(const x of [at+7,at-7-wide])spots.push({x,y});
    const covered=spot=>obstacles.reduce((sum,[x1,y1,x2,y2])=>sum+(x1<spot.x+wide+2&&x2>spot.x-2&&y1<spot.y+tall&&y2>spot.y),0);
    const open=spots.filter(free).map(spot=>({spot,cost:covered(spot)})),best=open.reduce((a,b)=>b.cost<a.cost?b:a,open[0])?.spot;
    const box={...(best??spots[0]??{x:axis.from+6,y:axis.low}),wide},note=exportSvgNode('g',{'data-mark-note':i,style:'cursor:text'});
    taken.push(box);
    note.append(exportSvgNode('rect',{x:box.x,y:box.y,width:wide,height:tall,rx:6,fill:markColors[i]}),
      exportSvgNode('text',{x:box.x+7,y:box.y+14.5,class:'chart-label',style:'fill:#fff'},text));
    notes.append(note);
  });
  layer.append(notes);
}
// Dragging moves a line, and a click on its note opens the note for typing.
function bindMarks(chart,result){
  let moved=false;
  chart.addEventListener('pointerdown',event=>{
    const line=event.target.closest('[data-mark]');
    moved=false;
    if(!line||event.button)return;
    event.preventDefault();
    const at=Number(line.dataset.mark);
    chart.setPointerCapture(event.pointerId);
    let frame=0;
    const move=next=>{
      moved=true;
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        const axis=chart.markAxis,point=new DOMPoint(next.clientX,next.clientY).matrixTransform(chart.getScreenCTM().inverse());
        const place=Math.min(axis.high,Math.max(axis.low,axis.across?point.y:point.x)),near=axis.value(place);
        // As fine as one pixel, so the number stays short.
        const step=10**Math.floor(Math.log10(Math.abs(axis.value(place+1)-near)||1));
        setMark(at,{v:Number((Math.round(near/step)*step/unitFactor(result)).toPrecision(12))},false);
      });
    };
    const done=()=>{
      chart.removeEventListener('pointermove',move);
      for(const name of ['pointerup','pointercancel'])chart.removeEventListener(name,done);
      requestAnimationFrame(()=>{lotState.dragging=false;setMark(at,{});openMarkList();});
    };
    lotState.dragging=true;
    chart.addEventListener('pointermove',move);
    for(const name of ['pointerup','pointercancel'])chart.addEventListener(name,done);
  });
  // The dots and the reader of the chart do not answer a click that belongs to a line.
  chart.addEventListener('click',event=>{
    const note=event.target.closest('[data-mark-note]');
    if(!moved&&!note&&!event.target.closest('[data-mark]'))return;
    moved=false;
    event.stopImmediatePropagation();
    event.stopPropagation();
    if(note)document.querySelector('.lot-mark-row[data-at="'+note.dataset.markNote+'"] .lot-mark-text')?.focus();
  },true);
}
function markButton(result){
  const add=el('button','+ Mark line','quiet');
  add.type='button';
  add.title='Draw a line at a reading and count the chips on both sides';
  add.disabled=marksOf().length>=mostMarks;
  add.onclick=()=>{
    const limit=lotLimit(result),middle=Math.min(result.stats.median,limit)/unitFactor(result);
    saveMarks([...marksOf(),{v:Number(middle.toPrecision(3)),t:''}]);
    renderLotResult();
    document.querySelector('.lot-mark-row:last-child .lot-mark-value')?.select();
  };
  return add;
}
// One row per line above the chart: its value, its note and the chips on both sides.
function markRows(result){
  const box=el('div',null,'lot-mark-rows'),number=numberFor(result.unit);
  box.hidden=!marksOf().length;
  marksOf().forEach((first,at)=>{
    const row=el('div',null,'lot-mark-row'),color=el('i'),value=el('input'),note=el('input'),count=el('span',null,'lot-mark-count'),list=el('button','List chips','quiet'),remove=el('button','✕','quiet');
    row.dataset.at=at;
    color.style.backgroundColor=markColors[at];
    Object.assign(value,{type:'number',step:'any',className:'lot-mark-value',title:'Reading of the line, in '+result.unit+'. The line can also be dragged.'});
    Object.assign(note,{type:'text',maxLength:60,placeholder:'Note',className:'lot-mark-text',value:first.t});
    value.setAttribute('aria-label','Reading of line '+(at+1));
    note.setAttribute('aria-label','Note of line '+(at+1));
    value.onchange=()=>{
      if(value.value==='')return show();
      setMark(at,{v:Number((Number(value.value)/unitFactor(result)).toPrecision(12))});
      openMarkList();
    };
    note.oninput=()=>setMark(at,{t:note.value.replace(/\s+/g,' ').trimStart()});
    list.type=remove.type='button';
    list.onclick=()=>{lotState.markList=lotState.markList?.at===at?null:{at,side:'above'};openMarkList();showMarks();};
    remove.title='Remove this line';
    remove.setAttribute('aria-label',remove.title);
    remove.onclick=()=>{
      lotState.markList=null;
      saveMarks(marksOf().filter((_,i)=>i!==at));
      renderLotResult();
    };
    const show=()=>{
      const mark=marksOf()[at];
      if(!mark)return;
      const split=markSplit(mark,result),axis=document.querySelector('.lot-plot-scroll>svg')?.markAxis,place=axis?.at(markValue(mark,result));
      if(document.activeElement!==value||lotState.dragging)value.value=markValue(mark,result);
      count.textContent=(split?'Above '+nfmt.format(split[0])+' · At or below '+nfmt.format(split[1])+' '+readingWord(result,split[1]):'Counting…')+
        (axis&&!(place>=axis.low-.5&&place<=axis.high+.5)?' · Outside the axis':'');
      list.setAttribute('aria-pressed',String(lotState.markList?.at===at));
      list.classList.toggle('active',lotState.markList?.at===at);
    };
    row.append(color,value,el('span',result.unit),note,count,list,remove);
    box.append(row);
    lotState.markViews.push(show);
  });
  return box;
}
// The chips on one side of a line, below the chart.
async function openMarkList(){
  const panel=document.querySelector('.lot-mark-list'),chosen=lotState.markList,mark=chosen&&marksOf()[chosen.at];
  if(!panel)return;
  const token=lotState.markToken=(lotState.markToken??0)+1;
  if(!mark){panel.hidden=true;panel.replaceChildren();return;}
  const result=markedResult(),number=numberFor(result.unit),factor=unitFactor(result),tests=markTests();
  let found;
  try{found=await markQuery(mark,chosen.side,500);}
  catch(error){notice(error.message,'warning');return;}
  if(token!==lotState.markToken||!panel.isConnected)return;
  const {total,places,wafers}=found,byId=new Map(lotState.sources.map(source=>[source.id,source])),blocks=result.kind==='FBC by BLK',split=markSplit(mark,result);
  const bar=el('div',null,'lot-picked-bar'),sides=el('div',null,'chips'),close=el('button','Close','quiet'),on=Object.values(wafers).filter(Boolean).length;
  for(const [side,label,count] of [['above','Above',split?.[0]],['below','At or below',split?.[1]]]){
    const button=el('button',label+(count==null?'':' '+nfmt.format(count)),side===chosen.side?'active':'');
    button.type='button';
    button.setAttribute('aria-pressed',String(side===chosen.side));
    button.onclick=()=>{lotState.markList={...chosen,side};void openMarkList();};
    sides.append(button);
  }
  close.type='button';
  close.onclick=()=>{lotState.markList=null;void openMarkList();showMarks();};
  bar.append(el('strong',(mark.t?mark.t+' · ':'')+number(markValue(mark,result))+' '+result.unit),sides,
    el('span',nfmt.format(total)+' '+readingWord(result,total)+' on '+nfmt.format(on)+(on===1?' wafer':' wafers')+(total>places.length?' · first '+places.length+' listed':'')),close);
  // How many of them each test of a sweep has.
  const shares=lotState.sweep&&el('p',found.parts.map((part,i)=>sweepStepName(lotState.sweep.steps[i])+': '+nfmt.format(part.total)).join(' · '),'lot-chart-note');
  const table=el('table'),head=table.createTHead().insertRow(),body=table.createTBody(),scroll=el('div',null,'table-scroll lot-summary-table');
  for(const name of ['Lot','Wafer','WT',...tests.heads,'X','Y',...(blocks?['BLK']:[]),'Value ('+result.unit+')'])head.append(el('th',name));
  for(const [id,x,y,blk,value,at] of places){
    const source=byId.get(id),line=body.insertRow();
    for(const text of [lotName(source),lotWafer(source.wafer),lotStageLabel(source),...tests.cells(at),x,y,...(blocks?[blk]:[]),number(value*factor)])line.append(el('td',String(text)));
  }
  scroll.append(table);
  panel.replaceChildren(bar,...(shares?[shares]:[]),...(total?[scroll]:[]));
  panel.hidden=false;
}
// Excel: the counts of every wafer, then the chips on both sides of each line.
async function markTables(result){
  const marks=marksOf(),byId=new Map(lotState.sources.map(source=>[source.id,source])),blocks=result.kind==='FBC by BLK',factor=unitFactor(result),most=20000,tests=markTests(),word=blocks?'BLKs':result.trend?'Readings':'Chips';
  if(!marks.length)return [];
  const title=lotHeading(result),name=mark=>(mark.t?mark.t+' · ':'')+numberFor(result.unit)(markValue(mark,result))+' '+result.unit;
  const found=await Promise.all(marks.map(mark=>Promise.all(['above','below'].map(side=>markQuery(mark,side,most)))));
  const who=source=>[lotName(source),lotWafer(source.wafer),lotStageLabel(source)],sources=[...lotState.sources].sort((a,b)=>numericOrder(lotName(a),lotName(b))||waferRunOrder(a,b));
  return [{name:'Mark lines',title:title+' · '+word+' on both sides of each line',decimal:false,heads:1,
    rows:[['Lot','Wafer','WT / Stage',...tests.heads,...marks.flatMap(mark=>['Above '+name(mark),'At or below '+name(mark)])],...sources.flatMap(source=>found[0][0].parts.map((_,at)=>[...who(source),...tests.cells(at),...found.flatMap(sides=>
      sides.map(({parts})=>parts[at].wafers[source.id]??0))]))]},
    ...marks.map((mark,i)=>({name:'Line '+(i+1),title:title+' · '+name(mark),decimal:result.unit!=='V',heads:1,
      note:found[i].some(({total,places})=>total>places.length)?'The first '+nfmt.format(most)+' of each side.':'',
      rows:[['Side','Lot','Wafer','WT / Stage',...tests.heads,'X','Y',...(blocks?['BLK']:[]),'Value ('+result.unit+')'],
        ...found[i].flatMap(({places},side)=>places.map(([id,x,y,blk,value,at])=>[side?'At or below':'Above',...who(byId.get(id)),...tests.cells(at),x,y,...(blocks?[blk]:[]),value*factor]))]}))];
}
function lotBySwitch(){
  const chips=el('div',null,'chips lot-by');
  for(const [by,label] of [['lot','By Lot'],['wafer','By wafer']]){
    const button=el('button',label,by===lotState.by?'active':'');
    button.type='button';
    button.setAttribute('aria-pressed',String(by===lotState.by));
    button.onclick=()=>{
      if(by===lotState.by)return;
      lotState.by=by;
      pageStore.set('studio.lotBy',by);
      renderLotResult();
    };
    chips.append(button);
  }
  return chips;
}
// One word Export stands before SVG, PNG and Excel, so the toolbar fits in one row.
function shortExports(actions){
  for(const button of actions.querySelectorAll('button')){
    const name=button.textContent.match(/^Export (.+)$/)?.[1];
    if(name)button.replaceChildren(el('span','Export ','export-word'),name);
  }
  actions.classList.add('short');
  return actions;
}
// How the chart looks and is saved stands at the right of the toolbar, what it shows at the left.
function chartSide(...parts){
  const side=el('div',null,'chart-side');
  side.append(...parts);
  return side;
}
function legendSwitch(){
  const label=el('label',null,'median-switch'),input=el('input');
  input.type='checkbox';
  input.checked=lotState.legend;
  input.onchange=()=>{
    lotState.legend=input.checked;
    pageStore.set('studio.lotLegend',String(input.checked));
    renderLotResult();
  };
  label.append(input,'Legend');
  return label;
}
function lotChartCard(whole,pane='chart'){
  const mode=lotState[pane],result=shownResult(whole,mode);
  const card=el('section',null,'card lot-plot'+(result.byWafer?' lot-by-wafer':''));
  const header=el('div',null,'toolbar');
  const tabs=el('div',null,'chips');
  for(const [name,label] of lotModes){
    const button=el('button',label,name===mode?'active':'');
    button.type='button';
    button.setAttribute('aria-pressed',String(name===mode));
    button.onclick=()=>showLotMode(pane,name);
    dragLotMode(button,name);
    tabs.append(button);
  }
  header.append(tabs);
  // Two charts share the scale, unit and axis maximum, which then stand above them.
  if(!lotState.side)header.append(...scaleControls(result));
  const grouped=mode==='box';
  // Charts with the Sigma range slider.
  const sigmaChart={
    gauss:{draw:()=>lotHistogram(result,true)},
    sigma:{draw:()=>lotSigma(result),left:()=>sigmaLeftOut(chart,result)}
  }[mode];
  const paint=()=>grouped?lotGroupPlot(result):
    mode==='ecdf'?lotEcdf(result):sigmaChart?sigmaChart.draw():lotHistogram(result);
  const draw=()=>{
    lotState.pane=lotPaneShare(pane);
    try{
      const drawn=paint();
      paintMarks(drawn,result);
      return drawn;
    }finally{lotState.pane=1;}
  };
  const chart=draw();
  lotState.drawnTall=lotTall();
  const scaleName=measurementScale(result.stats.min,result.stats.max,lotState.scale).name;
  const title=chart.getAttribute('aria-label')+' · '+scaleName;
  const heading=lotHeading(result);
  // A linear axis is the usual one, so only another scale is named.
  const reportLines=()=>[[lotState.reportLines[0],scaleName==='Linear'?'':scaleName,sigmaChart?'±'+lotState.sigma+'σ':''].filter(Boolean).join(' · '),...lotState.reportLines.slice(1)];
  const setContext=()=>{chart.dataset.lotContext=reportLines().join('\n');};
  setContext();
  chart.dataset.lotExport=JSON.stringify({...lotState.chartScope,filename:lotState.filename+' '+title});
  // The box plot names the Lots in its own bars, so its legend holds the marked medians.
  const gaussian=mode==='gauss';
  const makeLegend=()=>{
    if(grouped){
      const groups=result.groups,lots=new Set(groups.map(g=>g.lot)).size>1,runs=new Set(groups.map(g=>g.run.split(' · ').slice(1).join(' · '))).size>1;
      const names=groups.map(g=>(runs?chartLotText(g.run,g.lot):(lots?chartLot(g.lot)+' ':'')+lotWafer(g.wafer)));
      return markLegend(medianMarks(groups,lotItem()),names,groups,value=>numberFor(result.unit)(value)+' '+result.unit,lotItem());
    }
    const sets=reachSets(result);
    // One Lot alone has no batch of its own.
    const only=new Set(result.groups.map(group=>group.lot)),lotOf=set=>set.group?.lot??set.lot??(only.size===1?[...only][0]:'');
    const editable=drawn=>{
      [...drawn.children].forEach((item,i)=>{const lot=lotOf(sets[i]);if(!lot)return;const {section,usual}=sets[i];item.dataset.lotLabel=lot;if(section)Object.assign(item.dataset,{lotSection:section,usual});item.title=(section?sectionName(section):lot)+' · Click to change '+(section?'only this label':'the label of this Lot')+keyNames(' · Ctrl + Z takes it back');});
      return drawn;
    };
    if(result.byWafer)return editable(chartLegend(sets.map(set=>set.short),sets.map(set=>set.color)));
    return editable(chartLegend(sets.map(set=>chartLotText(set.name,lotOf(set))+' · n='+nfmt.format(set.n)+(mode==='ecdf'?' · '+lotState.reach+'% ≤ '+numberFor(result.unit)(reachedAt(set,lotState.reach)[0])+' '+result.unit:'')+(gaussian?' · inside ±'+lotState.sigma+'σ '+sharePercent(insideSigma(set).share):'')),sets.map(set=>set.color)));
  };
  const legend=makeLegend();
  const actions=chartExportActions(chart,heading,()=>legend.hidden?null:legend);
  actions.append(exportButton('Export Excel','Save the data of this chart as Excel tables',
    async()=>saveTables([...lotTables(whole,result),...await markTables(whole)],{...lotState.chartScope,filename:lotState.filename+' '+lotMetric[result.kind]+' tables'})));
  if(lotState.side){
    const close=el('button','✕','quiet');
    close.type='button';
    close.title='Close this chart';
    close.setAttribute('aria-label','Close '+lotModes.find(([name])=>name===mode)[1]);
    close.onclick=()=>closeLotPane(pane);
    actions.append(close);
  }
  const side=chartSide(shortExports(actions));
  header.append(side);
  const scroll=el('div',null,'lot-plot-scroll');
  scroll.append(chart);
  const picker=chipPicker(chart,result);
  card.openReading=chip=>{
    const dot=chart.dotOf?.(chip);
    if(!dot)return;
    dot.scrollIntoView({block:'nearest',inline:'center'});
    return picker.open(dot,chip);
  };
  card.append(header);
  {
    const row=el('div',null,'lot-chart-heading'),waferTotal=new Set(result.groups.map(group=>group.run)).size;
    const text=el('div');
    text.append(titleEditor(lotTitleKey(result),lotState.reportTitle+' ('+result.unit+')',renderLotResult),...lotState.reportLines.map(line=>el('p',line,'lot-chart-subtitle')));
    row.append(text,el('span',waferTotal+(waferTotal===1?' wafer':' wafers'),'lot-count'));
    chart.setAttribute('aria-description',lotState.reportLines.join(' · '));
    card.append(row);
  }
  card.append(legend);
  if(!lotState.side)card.append(markRows(whole));
  // The chart gets the room. How to read it stands behind the i, and only readings left out are named below it.
  const footnote=el('p',null,'lot-chart-note');
  const writeNotes=()=>{
    footnote.textContent=((sigmaChart?.left?.()??'')+(mode==='ecdf'&&reachSets(result).some(set=>set.ecdf_reduced)?' Close points are thinned, so a value can be slightly high.':'')+lotLimitNote(result)).trim();
    footnote.hidden=!footnote.textContent;
  };
  writeNotes();
  const table=gaussian?el('details',null,'table-scroll lot-summary-table'):null;
  if(table){
    table.open=lotState.gaussianOpen??false;
    table.ontoggle=()=>{lotState.gaussianOpen=table.open;};
    table.append(el('summary','Values'));
  }
  table?.append(gaussianTable(result));
  if(sigmaChart)header.insertBefore(sigmaSlider(()=>{
    swapChart(chart,draw());
    picker.clear();
    setContext();
    writeNotes();
    table?.replaceChildren(table.firstChild,gaussianTable(result));
    if(gaussian)legend.replaceChildren(...makeLegend().childNodes);
  }),side);
  const frame=el('div',null,'lot-plot-wide');
  frame.append(scroll);
  // Keep the value axis in view while many wafers scroll sideways.
  const pinAxis=()=>{for(const part of chart.markAxis?.across?chart.querySelectorAll('[data-value-axis],.lot-mark-notes'):[])part.style.transform='translateX('+scroll.scrollLeft+'px)';};
  bindMarks(chart,result);
  lotState.markViews.push(()=>{paintMarks(chart,result);pinAxis();});
  scroll.onscroll=pinAxis;
  if(grouped){
    const redraw=()=>{swapChart(chart,draw());picker.clear();pinAxis();legend.replaceChildren(...makeLegend().childNodes);};
    header.insertBefore(betterSwitch(lotItem(),redraw),side);
    side.insertBefore(medianSwitch(redraw),actions);
  }
  // Both charts use the same Sigma range.
  if(lotState.side&&sigmaChart)header.addEventListener('change',event=>{
    if(event.target.type==='range'&&['gauss','sigma'].includes(lotState[pane==='side'?'chart':'side']))renderLotResult();
  });
  if(!lotState.side)header.insertBefore(limitControl(result),side);
  if(!lotState.side)side.insertBefore(chartWidthControl(frame,()=>{swapChart(chart,draw());picker.clear();pinAxis();}),actions);
  if(mode==='ecdf')header.insertBefore(lotReachControl(),side);
  if(!grouped){
    legend.hidden=!lotState.legend;
    if(waferModes.includes(mode))header.insertBefore(lotBySwitch(),side);
    if(result.byWafer)header.insertBefore(betterSwitch(lotItem(),renderLotResult),side);
    side.prepend(legendSwitch());
  }
  if(result.byWafer){
    // The curve under the pointer, or of the pointed name, stands out.
    if(mode!=='ecdf')chart.addEventListener('pointermove',event=>focusSeries(chart,event.target.closest('[data-series]')?.dataset.series));
    chart.addEventListener('pointerleave',()=>focusSeries(chart,null));
    legend.addEventListener('pointerover',event=>{const at=[...legend.children].indexOf(event.target.closest('.chart-legend>span'));focusSeries(chart,at<0?null:at);});
    legend.addEventListener('pointerleave',()=>focusSeries(chart,null));
  }
  lotState.redraws.push(()=>{swapChart(chart,draw());picker.clear();pinAxis();if(mode==='ecdf')legend.replaceChildren(...makeLegend().childNodes);});
  if(!lotState.side)side.insertBefore(lotHeightInput(),actions);
  if(!lotState.side)header.insertBefore(markButton(result),side);
  frame.append(lotHeightGrip());
  const listed=el('div',null,'lot-picked lot-mark-list');
  listed.hidden=true;
  card.append(frame,footnote,...(pane==='chart'?[listed]:[]),picker.panel,...(table?[table]:[]));
  return card;
}

const unitFactors={CURRENT:{'µA':1,nA:1000,mA:.001,A:.000001},PIN:{mV:1,V:.001,'µV':1000},VMIN:{V:1,mV:1000,'µV':1000000}};
const lotUnits={};
// The stored value stays with the pair, because chips are looked up by it.
function scalePair(pair,factor){pair.stored=pair[0];pair[0]*=factor;}
const lotReading=(pair,sources,oneWafer=false,query=lotState.query)=>({value:pair.stored??pair[0],shown:pair[0],sources,oneWafer,query});
function displayDistribution(raw){
  const unit=lotUnits[raw.kind]||raw.unit;
  if(unit===raw.unit||!raw.stats)return raw;
  const factor=unitFactors[raw.kind][unit],result=structuredClone(raw);
  result.unit=unit;
  for(const row of [result.stats,...result.groups]){
    for(const key of ['min','max','low','high','mean','sd','median','q1','q3','p95'])row[key]*=factor;
    for(const pair of [...(row.markers||[]),...(row.points||[])])scalePair(pair,factor);
  }
  for(const set of [result,...result.batches,...(result.wafers??[])]){
    for(const bin of set.histogram?.bins??[])for(const k of ['x','left','right'])if(k in bin)bin[k]*=factor;
    for(const key of ['q1','q3','mean','sd','min','max','median'])if(key in set)set[key]*=factor;
    for(const pair of [...set.ecdf,...set.sigma,...(set.histogram?.curve||[])])scalePair(pair,factor);
  }
  return result;
}

function renderLotResult(){
  if(lotState.sweep){renderLotSweep();return;}
  const result=lotState.result&&displayDistribution(lotState.result);
  if(!result)return;
  const excluded=Object.entries(result.excluded).map(([reason,count])=>reason+' '+nfmt.format(count));
  const note=excluded.length?el('p','Excluded codes · '+excluded.join(' · '),'lot-chart-note'):null;
  if(!result.stats){
    put('lot-result',el('p','No numeric observations for this selection.','card empty'),...(note?[note]:[]));
    return;
  }
  let charts;
  lotState.redraws=[];
  lotState.markViews=[];
  if(lotState.side){
    const shared=el('div',null,'card toolbar lot-shared');
    shared.append(el('b','Both charts'),...scaleControls(result),limitControl(result),markButton(result),chartSide(lotHeightInput()));
    charts=[shared,markRows(result),lotSplitView(result)];
  }else charts=[lotChartCard(result)];
  put('lot-result',...charts,...(note?[note]:[]));
  showMarks();
  void openMarkList();
}

lotOptions($('lot-pin'),pinNames.map((name,i)=>[name,(i+1)+' · '+name]),pinNames[0]);
lotOptions($('lot-blk'),[['chip','Whole chip'],['','All blocks'],...Array.from({length:256},(_,b)=>[b,'BLK '+b])],'');
$('lot-all-lots').onclick=safe(async()=>{
  lotState.selected=new Set(lotState.lots.map(card=>lotCardId(card.lot,card.version)));
  await loadLotSelection();
});
$('lot-no-lots').onclick=safe(async()=>{
  lotState.selected=new Set();
  lotState.waferChoices.clear();
  await loadLotSelection();
});
$('lot-step').onchange=safe(updateLotSeries);
$('lot-index').onchange=safe(async()=>{pageStore.set('studio.lotIndex',$('lot-index').value);await updateLotSeries();});
$('db-index').onchange=safe(async()=>{pageStore.set('studio.mapIndex',$('db-index').value);await loadDbMap('index');});
$('lot-series').onchange=$('lot-pin').onchange=$('lot-blk').onchange=safe(loadLotDistribution);
lotState.chartWidth=Math.min(100,Math.max(leastWidth,Number(pageStore.get('studio.lotChartWidth'))||100));
lotState.chartHeight=Math.min(mostHeight,Math.max(0,Number(pageStore.get('studio.lotChartHeight'))||0))||null;
lotState.reach=Math.min(100,Math.max(.1,Number(pageStore.get('studio.lotReach'))||90));
lotState.sigma=Number(pageStore.get('studio.lotSigma'))||3;
lotState.by=pageStore.get('studio.lotBy')==='wafer'?'wafer':'lot';
lotState.legend=pageStore.get('studio.lotLegend')!=='false';
for(const id of ['lot-sources','lot-outputs']){
  const section=$(id).parentElement;
  section.ontoggle=()=>{if(section.open&&lotState.chosen)paintLotFiles(lotState.chosen);};
}
// Use the same raw-value statistics for both display scales.
function measurementScale(min,max,mode){
  if(mode!=='log')return {name:'Linear',forward:v=>v,inverse:v=>v};
  if(min>0)return {name:'Log10',forward:Math.log10,inverse:v=>10**v};
  const k=Math.max(Math.abs(min),Math.abs(max))/1000||1;
  return {name:'SymLog (k='+lotNumber(k)+')',
    forward:v=>Math.sign(v)*Math.log1p(Math.abs(v)/k)/Math.LN10,
    inverse:v=>Math.sign(v)*k*Math.expm1(Math.abs(v)*Math.LN10)};
}

const dbMap={lotKeys:new Set(),lots:[],selected:new Set(),cache:new Map(),details:new Map(),pending:new Map(),revision:0,sources:[],series:[],result:null,order:[],
  // How drawDbMap shows this page. The Analysis page has its own.
  pins:[],page:'maps',resetId:'db-reset-order',unit:()=>$('db-unit').value,host:()=>$('db-view'),put(...nodes){putMaps(...nodes);paintZoneReference('maps');}};
// Kinds listed on this page. FBC is read from FCNTD in the ASC.
const mapKinds={CURRENT:'Current',FBC:'FBC'};
function mapJumpReason(query,sources){
  if(!query||query.tno==null||!mapKinds[query.kind]||!sources?.length)
    return 'Select a single Current or whole-chip Fail Bit Count item';
  if(new Set(sources.map(lotStageLabel)).size>1)return 'Choose one Stage to open Wafer Maps';
  if(new Set(sources.map(source=>source.version)).size>1)return 'Choose one Flow version';
  return '';
}
$('lot-to-maps').onclick=safe(()=>jumpToMaps(lotState.query,lotState.sources));
async function jumpToMaps(query,sources,die){
  const reason=mapJumpReason(query,sources);
  if(reason)return notice(reason,'failure');
  const {kind,tno}=query,version=sources[0].version,stage=lotStageLabel(sources[0]);
  const item=JSON.stringify([tno,kind]),unit=lotUnits[kind];
  // Avoid loading an earlier selection while refreshing the Maps catalog.
  if(s.shown.get('maps')!==s.stamp)dbMap.lotKeys.clear();
  await navigate('maps',{own:true});
  if(s.page!=='maps')return;
  $('db-version').value=JSON.stringify(version);
  if(!$('db-version').value)return notice('This Flow version is no longer available.','failure');
  $('db-index').value=$('lot-index').value;
  dbMap.lotKeys=new Set(sources.map(lotName));
  dbMap.selected=new Set(sources.map(source=>source.id));
  const rev=dbMap.revision+1;
  await loadDbMap('lots',{stage,item,unit});
  if(s.page!=='maps'||rev!==dbMap.revision)return;
  linkedChoice.keep('maps');
  if(!dbMap.result)return;
  if(!die)return window.scrollTo(0,0);
  const tile=$('db-view').querySelector('[data-source="'+sources[0].id+'"]');
  const cell=tile?.querySelector('[data-die="'+die.x+','+die.y+'"]');
  if(!cell)return notice('This die is not available on the selected map.','failure');
  cell.scrollIntoView({block:'center',inline:'nearest'});
  cell.dispatchEvent(new MouseEvent('mouseenter'));
}
const mapVersion=()=>JSON.parse($('db-version').value);
const mapRuns=()=>dbMap.sources.filter(r=>lotStageLabel(r)===$('db-stage').value).sort(waferRunOrder);

// Nothing is selected by default. Lots and wafers are chosen only with their buttons.
async function loadDbMap(level,jump){
  const rev=++dbMap.revision;
  try{
    await refreshMapSelection(level,rev,jump);
  }catch(error){
    if(rev!==dbMap.revision)return;
    putMaps(null,el('p','Could not load measurements. Try selecting the Lot or wafer again.','card empty'));
    throw error;
  }
}
async function refreshMapSelection(level,rev,jump){
  dbMap.result=null;
  if(dbMap.readingLots&&!['catalog','version'].includes(level))level='lots';
  dbMap.readingLots=false;
  const empty=text=>putMaps(null,el('p',text,'card empty'));
  if(level==='catalog'){
    loadingMaps();
    dbMap.cache.clear();
    dbMap.details.clear();
    dbMap.pending.clear();
    const [catalog]=await Promise.all([api('lot-catalog',{}),loadLotSplits()]);
    if(rev!==dbMap.revision)return;
    dbMap.lots=splitLotCards(catalog.lots.filter(c=>c.files));
    dbMap.tones=lotToneMap(dbMap.lots);
    const versions=[...new Set(dbMap.lots.map(c=>c.version))];
    lotOptions($('db-version'),versions.map(v=>[JSON.stringify(v),testVersionLabel(v)]),$('db-version').value);
  }
  if(!dbMap.lots.length){
    paintPicker('maps',[]);
    return empty('Import Raw Data into the Database to view measurements.');
  }
  const version=mapVersion();
  if(['catalog','version','lots'].includes(level)){
    const known=new Set(dbMap.lots.filter(c=>c.version===version).map(c=>c.lot));
    dbMap.lotKeys=new Set([...dbMap.lotKeys].filter(lot=>known.has(lot)));
    dbMap.sources=[];
    dbMap.series=[];
    if(zoneState.on)void refreshZoneWafer();
    if(dbMap.lotKeys.size){
      const keys=new Set(dbMap.lots.filter(c=>c.version===version&&dbMap.lotKeys.has(c.lot)).map(c=>c.realLot));
      const missing=[...keys].filter(key=>!dbMap.details.has(key));
      if(missing.length){
        paintMapPicker();
        loadingMaps();
        dbMap.readingLots=true;
        const detail=await api('lot-catalog',{keys:missing,details_only:true});
        if(rev!==dbMap.revision)return;
        dbMap.readingLots=false;
        cacheLotDetails(missing,detail,dbMap.details);
      }
      // Retain only a few closed Lots in addition to the current selection.
      for(const key of dbMap.details.keys()){
        if(dbMap.details.size<=keys.size+4)break;
        if(!keys.has(key))dbMap.details.delete(key);
      }
      const details=[...keys].map(key=>dbMap.details.get(key));
      dbMap.sources=details.flatMap(d=>d.sources).filter(r=>r.version===version&&dbMap.lotKeys.has(lotName(r)));
      dbMap.series=[].concat(...details.map(d=>d.series));
    }
    const stages=[...new Set(dbMap.sources.map(lotStageLabel))].sort();
    lotOptions($('db-stage'),stages.map(v=>[v,stageMenuText(v)]),jump?.stage??$('db-stage').value);
    $('db-stage').parentElement.hidden=stages.length<2;
  }
  const runs=mapRuns();
  if(level!=='item'&&level!=='index')paintMapPicker(runs);
  const missing=new Set();
  if(level!=='item'&&level!=='wafers'){
    const flow=s.generalSaved?.[testVersionLabel(version)];
    const items=new Map((flow?.rows||[]).map((r,index)=>[Number(r.tno),{...r,index}])),catOf=testCats(flow),afm=afmSections(flow);
    const ids=new Set(runs.map(r=>r.id)),rows=new Map();
    const currents=new Set(dbMap.series.filter(r=>r.kind==='CURRENT').map(r=>r.source+'/'+r.tno));
    dbMap.missingCurrents=[];
    for(const row of dbMap.series){
      if(!ids.has(row.source))continue;
      const entry=items.get(row.tno);
      if(!currents.has(row.source+'/'+row.tno)&&itemInfo(entry).isb)dbMap.missingCurrents.push(row);
      const key=JSON.stringify([row.tno,row.kind]);
      if(mapKinds[row.kind]&&!rows.has(key)&&matchesReading(row.kind,entry))rows.set(key,mapMeasurementLabel(row,entry));
    }
    // Keep the chosen measurement while no Lot is selected.
    if(runs.length)fillItemMenu($('db-item'),groupedItems([...rows].map(([value,label])=>{
      // Titles name the kind only when one TNO has both readings.
      const [tno,kind]=JSON.parse(value),entry=items.get(tno),place=itemMenuRow(tno,entry,kind,afm,!!entry||!items.size),text=place.text;
      const both=Object.keys(mapKinds).every(k=>rows.has(JSON.stringify([tno,k])));
      return {...place,value,tno,kind,at:entry?.index??1e6,name:both?label+'  '+mapKinds[kind]:label,
        title:[text,supplyText(entry)].filter(Boolean).join('\n')};
    }).filter(row=>inItemIndex($('db-index').value,row.kind,catOf(row.tno,row.kind))).sort(itemMenuOrder)),jump?.item??$('db-item').value);
    $('db-item').disabled=!runs.length;
  }
  if(level!=='item'){
    for(const row of dbMap.missingCurrents??[])if(dbMap.selected.has(row.source))missing.add(row.tno);
    $('db-warning').hidden=!missing.size;
    $('db-warning').textContent='No CURRENT reading indexed for ISB TNO '+[...missing].sort((a,b)=>a-b).join(', ')+'. Check the raw measurement units. Pin voltages are excluded.';
  }
  if(jump&&($('db-stage').value!==jump.stage||$('db-item').value!==jump.item)){
    $('db-item').selectedIndex=-1;
    return empty('The selected Stage or Item is not available in Maps.');
  }
  $('db-item').title=$('db-item').selectedOptions[0]?.title||'';
  const [tno,kind]=JSON.parse($('db-item').value||'[]');
  $('db-unit').parentElement.hidden=!unitFactors[kind];
  if(!dbMap.lotKeys.size)return empty(pickHint);
  if(!kind)return empty($('db-index').value==='all'?'No indexed measurements for the selected Lots.':'No '+itemIndexes[$('db-index').value]+' for the selected Lots. Choose another Index.');
  if(!runs.some(run=>dbMap.selected.has(run.id)))return empty(pickHint);
  const units=unitFactors[kind]||{};
  lotOptions($('db-unit'),Object.keys(units).map(u=>[u,u]),jump?jump.unit:$('db-unit').dataset.kind===kind?$('db-unit').value:null);
  $('db-unit').dataset.kind=kind;
  await compareMaps(version,tno,kind,rev);
}

function paintMapPicker(runs){
  const version=mapVersion(),byLot=runs&&Map.groupBy(runs,lotName);
  const cards=dbMap.lots.filter(c=>c.version===version).map(card=>({...card,tone:dbMap.tones.get(card.lot)}));
  paintRunPicker('maps',cards,lot=>byLot?(byLot.get(lot)??[]):undefined,{lots:dbMap.lotKeys,wafers:dbMap.selected},loadDbMap);
}

// Edges between dies of different zones and around the wafer as [x1,y1,x2,y2]. Die X, Y covers X to X+1 and Y to Y+1.
function zoneBorders(dies,zoneOf){
  const borders=[],zoneAt=(x,y)=>zoneOf.get(x+','+y);
  for(const [x,y] of dies){
    const zone=zoneAt(x,y);
    if(zoneAt(x+1,y)!==zone)borders.push([x+1,y,x+1,y+1]);
    if(zoneAt(x,y+1)!==zone)borders.push([x,y+1,x+1,y+1]);
    if(zoneAt(x-1,y)==null)borders.push([x,y,x,y+1]);
    if(zoneAt(x,y-1)==null)borders.push([x,y,x+1,y]);
  }
  return borders;
}
async function mapZones(results){
  const zones=zoneQuery();
  if(!zones)return null;
  const found=await api('wafer-zones',{lots:[...new Set(results.map(r=>lotPrefix(r.source.lot)))],zones});
  for(const lot of Object.keys(found.lots))found.lots[lot]=new Map(found.lots[lot].map(([x,y,zone])=>[x+','+y,zone]));
  return found;
}
let zoneRequest=0;
// The scale stays above the zone controls, so the simulated wafer is next to the maps.
function loadingMaps(){
  const host=$('db-view');
  if(host.hasAttribute('aria-busy'))return;
  const height=host.offsetHeight+$('db-key').offsetHeight;
  putMaps(null,el('p','Loading measurements…'));
  host.setAttribute('aria-busy','true');
  host.style.minHeight=height+'px';
}
function putMaps(key,...nodes){
  const host=$('db-view');
  host.removeAttribute('aria-busy');
  host.style.minHeight='';
  put('db-key',...(key?[key]:[]));
  put('db-view',...nodes);
  if(!key)paintZoneReference('maps');
}
async function refreshMapZones(){
  const result=dbMap.result,request=++zoneRequest;
  if(!result)return;
  const zones=await mapZones(result.results);
  if(request!==zoneRequest||result!==dbMap.result)return;
  result.zones=zones;
  paintMapZones();
}
function paintMapZones(){
  const grid=$('db-view').querySelector('.wm-grid');
  if(!grid?.paintZones)return drawDbMap();
  grid.paintZones();
  paintZoneReference('maps');
}
// Reuse outstanding requests across rapid changes. A catalog reload detaches old requests.
async function readSelectedMaps(selected,tno,kind,rev){
  const {pending,cache}=dbMap,results=new Array(selected.length);
  let cursor=0,available,failed=false;
  async function read(){
    while(!failed&&rev===dbMap.revision&&cursor<selected.length){
      const index=cursor++,source=selected[index],query={source:source.id,tno,kind},key=JSON.stringify(query);
      let data=cache.get(key);
      if(!data){
        available??=new Set(dbMap.series.filter(r=>r.kind===kind&&r.tno===tno).map(r=>r.source));
        if(available.has(source.id)){
          loadingMaps();
          while(!pending.has(key)&&pending.size>=2){
            await Promise.race(pending.values()).catch(()=>{});
            if(failed||rev!==dbMap.revision)return;
          }
          if(!pending.has(key)){
            const request=api('wafer-map',query).finally(()=>{
              if(pending.get(key)===request)pending.delete(key);
            });
            pending.set(key,request);
          }
          try{data=await pending.get(key);}
          catch(error){failed=true;throw error;}
          if(failed||rev!==dbMap.revision)return;
        }
      }
      if(data){
        cache.delete(key);
        cache.set(key,data);
        while(cache.size>Math.max(30,selected.length))cache.delete(cache.keys().next().value);
      }
      results[index]={source,...data};
    }
  }
  await Promise.all([read(),read()]);
  return results;
}
async function compareMaps(version,tno,kind,rev){
  const flow=s.generalSaved?.[testVersionLabel(version)];
  const entry=flow?.rows?.find(row=>Number(row.tno)===tno);
  // The item and its voltage become the title of exports: ISB VDDC 0.9/0.9/0.9 V.
  const item=$('db-item').selectedOptions[0].dataset.name.replace(/\s+/g,' ').trim(),heading=item.replace(/^TNO\d+ /,'');
  const label=[testVersionLabel(version),stageText($('db-stage').value),heading===item?'':'TNO'+tno,mapKinds[kind]].filter(Boolean).join(' · ');
  const selected=mapRuns().filter(r=>dbMap.selected.has(r.id));
  const results=await readSelectedMaps(selected,tno,kind,rev);
  if(rev!==dbMap.revision)return;
  if(zoneQuery())loadingMaps();
  // A switch click during loading has no grid to update yet. Use its latest setting.
  let zones,request;
  do{
    request=zoneRequest;
    zones=await mapZones(results);
    if(rev!==dbMap.revision)return;
  }while(request!==zoneRequest);
  dbMap.result={zones,results:arrangeMaps(results,dbMap),kind,label,heading,version,tno,folders:chartFolders(kind,entry,tno)};
  drawDbMap();
}

const mapPalette=['#183766','#185786','#10759e','#0c939f','#30ad98','#6bc78c','#a1d975','#d3e569','#ffcf48'];
function mapColors(results,factor){
  const stats=results.filter(r=>r.stats).map(r=>r.stats);
  const lo=stats.length?Math.min(...stats.map(s=>s.low))*factor:0;
  const hi=stats.length?Math.max(...stats.map(s=>s.high))*factor:0;
  const scale=measurementScale(lo,hi,$('db-scale').value);
  const a=scale.forward(lo),b=scale.forward(hi);
  const n=a===b?1:Number($('db-colors').value);
  const colors=Array.from({length:n},(_,i)=>mapPalette[n===1?4:Math.round(i*8/(n-1))]);
  const places=mapPlaces(results,factor),values=[lo,hi,...stats.map(s=>s.median*factor)];
  // Medians and scale edges of whole counts can fall between two counts.
  const level=places||(n>1||values.some(value=>!Number.isInteger(value))?1:0);
  const edge=i=>fixedNumber(i===0?lo:i===n?hi:scale.inverse(a+(b-a)*i/n),level);
  const labels=colors.map((_,i)=>n===1?edge(0):'['+edge(i)+', '+edge(i+1)+(i===n-1?']':')'));
  colors.push('#823bc2','#df3452','#cbd5e1');
  labels.push('Low outlier','High outlier','Missing / status');
  function bin(v,s){
    if(v==null||!s)return n+2;
    if(v<s.low)return n;
    if(v>s.high)return n+1;
    return n===1?0:Math.max(0,Math.min(n-1,Math.floor((scale.forward(v*factor)-a)*n/(b-a))));
  }
  return {colors,labels,n,edge,bin,scale,places,level,valid:stats.length>0};
}

function mapKey(key,unit,results){
  const bar=el('div',null,'wm-key card');
  const totals=results.reduce((t,r)=>[t[0]+(r.stats?.n||0),t[1]+(r.stats?.outliers||0)],[0,0]);
  const info=el('div',null,'wm-totals');
  const lotCount=new Set(results.map(r=>lotName(r.source))).size;
  info.append(el('strong',lotCount+(lotCount===1?' lot · ':' lots · ')+results.length+(results.length===1?' wafer':' wafers')),el('span',nfmt.format(totals[1])+' outliers'));
  const ramp=el('div',null,'wm-ramp');
  const ends=el('div');
  ends.append(el('b',key.valid?key.edge(0):'—'),el('span','Shared scale · '+unit+' · '+key.scale.name),el('b',key.valid?key.edge(key.n):'—'));
  const swatches=el('div');
  for(let i=0;i<key.n;i++){
    const swatch=el('i');swatch.style.background=key.valid?key.colors[i]:'#cbd5e1';swatch.title=key.labels[i]+' '+unit;swatches.append(swatch);
  }
  ramp.append(ends,swatches);
  const flags=el('div');
  flags.append(chartLegend(key.labels.slice(-3),key.colors.slice(-3)),el('p','Outliers · 1.5 × IQR per wafer'));
  bar.append(info,ramp,flags);
  return bar;
}

// Labels use the displayed unit, never the transformed color coordinate.
function dieLabel(value,places){
  if(value==null)return '—';
  const compact=fixedNumber(value,places).replaceAll(',','');
  return compact.length<=8?compact:value.toExponential(1).replace('e+','e');
}

// Pinned maps come first, in the order they were pinned. Dragged maps keep their place,
// and newly selected wafers follow in the usual order.
function arrangeMaps(results,{order,pins},idOf=r=>r.source.id){
  const place=new Map(order.map((id,i)=>[id,i]));
  pins.forEach((id,i)=>place.set(id,i-pins.length));
  const rank=r=>place.get(idOf(r))??order.length;
  return results.map((r,i)=>[r,i]).sort((a,b)=>rank(a[0])-rank(b[0])||a[1]-b[1]).map(pair=>pair[0]);
}
// own describes the cards of one page: state holds {order,pins}, keys() lists the usual order
// and changed() runs after a card moved.
const sameKey=key=>key;
const mapsMoved=state=>state.order.length+state.pins.length>0;
function settleMaps(grid,own){
  const tiles=new Map([...grid.children].map(tile=>[tile.mapKey,tile]));
  arrangeMaps(own.keys(),own.state,sameKey).forEach((key,i)=>{
    const tile=tiles.get(key),here=grid.children[i];
    if(tile!==here){
      const pane=tile.querySelector('.wm-pane,.vm-plane-scroll'),at=pane&&[pane.scrollLeft,pane.scrollTop];
      grid.insertBefore(tile,here);
      if(pane)[pane.scrollLeft,pane.scrollTop]=at;
    }
    tile.pinButton.hidden=!own.state.pins.includes(key);
  });
  own.changed();
}
// Saves the order on screen after a drag. A pinned map keeps the place it returns to when unpinned.
function saveMapOrder(grid,own){
  const {state}=own,shown=[...grid.children].map(tile=>tile.mapKey),pinned=key=>state.pins.includes(key);
  const free=shown.filter(key=>!pinned(key)),usual=arrangeMaps(own.keys(),{order:state.order,pins:[]},sameKey);
  if(usual.filter(key=>!pinned(key)).some((key,i)=>key!==free[i]))state.order=usual.map(key=>pinned(key)?key:free.shift());
  state.pins=[...shown.filter(pinned),...state.pins.filter(key=>!shown.includes(key))];
  settleMaps(grid,own);
}
let closeMapMenu=()=>{};
// Each choice is [text, action].
function openMapMenu(event,choices){
  event.preventDefault();
  closeMapMenu();
  const menu=el('div',null,'map-menu');
  menu.setAttribute('role','menu');
  for(const [text,run] of choices){
    const item=el('button',text);
    item.type='button';
    item.setAttribute('role','menuitem');
    item.onclick=()=>{closeMapMenu();run();};
    menu.append(item);
  }
  menu.onkeydown=press=>{
    if(!['ArrowUp','ArrowDown'].includes(press.key))return;
    press.preventDefault();
    const items=[...menu.children],step=press.key==='ArrowDown'?1:-1;
    items[(items.indexOf(document.activeElement)+step+items.length)%items.length].focus();
  };
  document.body.append(menu);
  menu.style.left=Math.min(event.clientX,innerWidth-menu.offsetWidth-8)+'px';
  menu.style.top=Math.min(event.clientY,innerHeight-menu.offsetHeight-8)+'px';
  menu.firstChild.focus({preventScroll:true});
  const outside=press=>{if(!menu.contains(press.target))closeMapMenu();};
  const escape=press=>{if(['Escape','Tab'].includes(press.key))closeMapMenu();};
  addEventListener('pointerdown',outside,true);
  addEventListener('keydown',escape,true);
  closeMapMenu=()=>{
    menu.remove();
    removeEventListener('pointerdown',outside,true);
    removeEventListener('keydown',escape,true);
    for(const name of ['scroll','blur','resize'])removeEventListener(name,closeMapMenu);
    closeMapMenu=()=>{};
  };
  for(const name of ['scroll','blur','resize'])addEventListener(name,closeMapMenu);
}
function makePinnable(grid,tile,grip,own,key,dock){
  const pin=el('button','📌','wm-pin'),{state}=own;
  const toggle=()=>{
    state.pins=state.pins.includes(key)?state.pins.filter(id=>id!==key):[...state.pins,key];
    settleMaps(grid,own);
  };
  tile.mapKey=key;
  tile.pinButton=pin;
  pin.type='button';
  pin.title='Unpin this map';
  pin.setAttribute('aria-label',pin.title);
  pin.hidden=!state.pins.includes(key);
  pin.onclick=toggle;
  grip.before(pin);
  tile.oncontextmenu=event=>openMapMenu(event,[[state.pins.includes(key)?'Unpin':'Pin to top',toggle],...dock?.menu()??[]]);
}

function mapGrip(name,count){
  const grip=el('button','⠿','wm-grip');
  grip.title='Drag the heading to move this map, or use the Left and Right arrow keys. Right-click the map to pin it to the top.';
  grip.setAttribute('aria-label','Move '+name);
  grip.hidden=count<2;
  return grip;
}

// Tiles move by their heading. Window listeners survive the tile changing its place.
// A dock is another place to drop a tile. The grid then keeps its order.
function makeDraggable(grid,tile,head,grip,moved,dock){
  const step=(from,to)=>from.compareDocumentPosition(to)&Node.DOCUMENT_POSITION_FOLLOWING?to.after(from):to.before(from);
  grip.onkeydown=event=>{
    const next={ArrowLeft:tile.previousElementSibling,ArrowRight:tile.nextElementSibling}[event.key];
    if(!next)return;
    event.preventDefault();
    step(tile,next);
    moved(grid);
    grip.focus();
  };
  head.onpointerdown=down=>{
    if(down.button||grid.children.length<2&&!dock?.ready())return;
    const start=tile.getBoundingClientRect(),dx=down.clientX-start.left,dy=down.clientY-start.top;
    const before=[...grid.children];
    const pane=tile.querySelector('.wm-pane'),scroll=pane&&[pane.scrollLeft,pane.scrollTop];
    let x=down.clientX,y=down.clientY,active=false,frame=0;
    const place=()=>{
      const box=grid.getBoundingClientRect(),px=x-box.left,py=y-box.top;
      const over=[...grid.children].find(t=>t!==tile&&px>=t.offsetLeft&&px<t.offsetLeft+t.offsetWidth&&py>=t.offsetTop&&py<t.offsetTop+t.offsetHeight);
      const docking=!!dock?.over(x,y);
      dock?.mark(docking);
      if(over&&!docking)step(tile,over);
      tile.style.transform='translate('+(px-dx-tile.offsetLeft)+'px,'+(py-dy-tile.offsetTop)+'px)';
    };
    // Scroll the page while the pointer rests near its top or bottom edge.
    const edge=()=>{
      const speed=y<70?-14:y>innerHeight-70?14:0;
      if(speed){scrollBy(0,speed);place();}
      frame=requestAnimationFrame(edge);
    };
    const move=event=>{
      x=event.clientX;y=event.clientY;
      if(!active){
        if(Math.hypot(x-down.clientX,y-down.clientY)<6)return;
        active=true;
        dock?.show(true);
        grid.classList.add('wm-moving');tile.classList.add('wm-held');
        frame=requestAnimationFrame(edge);
      }
      place();
    };
    const finish=event=>{
      removeEventListener('pointermove',move);
      for(const name of ['pointerup','pointercancel','blur'])removeEventListener(name,finish);
      removeEventListener('keydown',escape,true);
      if(!active)return;
      cancelAnimationFrame(frame);
      tile.style.transform='';
      grid.classList.remove('wm-moving');tile.classList.remove('wm-held');
      const docked=event.type==='pointerup'&&dock?.over(x,y);
      dock?.show(false);
      if(event.type!=='pointerup'||docked)grid.append(...before);
      if(docked)dock.drop();
      if(pane)[pane.scrollLeft,pane.scrollTop]=scroll;
      if([...grid.children].some((t,i)=>t!==before[i]))moved(grid);
    };
    const escape=event=>{if(event.key==='Escape'){event.preventDefault();finish(event);}};
    down.preventDefault();
    addEventListener('pointermove',move);
    for(const name of ['pointerup','pointercancel','blur'])addEventListener(name,finish);
    addEventListener('keydown',escape,true);
  };
}

// The maps on screen as colored cells, with a summary and one row per die.
function mapTables({grid,columns,unit,factor,heading,context,key}){
  const tiles=[...grid.children].filter(tile=>tile.mapInfo.chips);
  if(!tiles.length)throw new Error('There are no maps to export.');
  const summary=[['Lot','Wafer','WT / Stage','Valid dies','Median','Low outliers','High outliers']];
  const data=[['Lot','Wafer','WT / Stage','X','Y','Value ('+unit+')','Status',...(tiles[0].mapInfo.zoneOf?['Zone']:[])]];
  const maps=tiles.map(({mapInfo:{lot,wafer,stage,name,chips,stats,ink,zoneOf}})=>{
    const bins=chips.map(chip=>key.bin(chip[2],stats)),count=n=>bins.filter(bin=>bin===n).length;
    const about=[lot,lotWafer(wafer),stage];
    summary.push([...about,stats?.n||0,stats?{v:stats.median*factor,places:key.level}:null,count(key.n),count(key.n+1)]);
    return {name,rows:sheetMap(chips.map(([x,y,v,status],i)=>{
      const value=v==null?null:v*factor;
      data.push([...about,x,y,{v:value,places:key.places},status||(bins[i]===key.n?'Low outlier':bins[i]===key.n+1?'High outlier':''),...(zoneOf?[zoneOf([x,y])]:[])]);
      return [x,y,{v:value??'—',places:key.places,fill:key.colors[bins[i]],ink:ink[bins[i]]==='#000'?'#000000':'#ffffff'}];
    }))};
  });
  const decimal=unit!=='V';
  return [{name:'Wafer Maps',title:heading,note:context,decimal,map:true,rows:sheetMosaic(maps,columns)},
    {name:'Summary',title:heading+' · Summary ('+unit+')',note:context,decimal,heads:1,rows:summary},
    {name:'Data',title:heading+' · Data by die',note:context,decimal,heads:1,rows:data}];
}

// Color scale for exported images: each value sits on the edge between two colors.
function mapScalePanel(key,unit){
  return room=>{
    const node=exportSvgNode('g',{'font-family':'Segoe UI, Arial, sans-serif','font-size':13,'font-weight':700});
    const text=(x,y,value,anchor='start',fill='#17324d')=>node.append(exportSvgNode('text',{x,y,fill,'text-anchor':anchor},value));
    const edges=key.valid?key.n===1?[key.edge(0)]:Array.from({length:key.n+1},(_,i)=>key.edge(i)):[];
    // The end values sit inside the bar, so their neighbors need half a value more room.
    const label=Math.max(0,...edges.map(value=>value.length))*7.6*1.5+8;
    const width=Math.min(room,Math.max(500,key.n*Math.max(60,label))),cell=width/key.n;
    text(0,12,'Color scale · '+unit);
    let x=width;
    for(const i of [2,1,0]){
      const name=['Low outlier','High outlier','No data'][i];
      x-=name.length*7.2;text(x,12,name,'start','#304b62');
      x-=19;node.append(exportSvgNode('rect',{x,y:1,width:13,height:13,rx:3,fill:key.colors[key.n+i]}));
      x-=16;
    }
    for(let i=0;i<key.n;i++)node.append(exportSvgNode('rect',{x:i*cell,y:22,width:cell,height:18,fill:key.valid?key.colors[i]:'#cbd5e1',stroke:'#ffffff','stroke-width':1}));
    if(edges.length===1)text(width/2,56,edges[0],'middle');
    else{
      // Long values skip edges; both ends always stay.
      const step=Math.ceil(label/cell),last=edges.length-1;
      edges.forEach((value,i)=>{
        if(i!==last&&(i%step||last-i<step))return;
        text(i*cell,56,value,i===0?'start':i===last?'end':'middle');
      });
    }
    if(!edges.length)text(width/2,56,'No values','middle');
    return {node,width,height:60};
  };
}

// One image holds every map on screen, in the same order and number of columns.
async function exportMapSheet(format,sheet){
  const {grid,columns,width,height,context,scope}=sheet;
  const tiles=[...grid.children],across=Math.min(columns,tiles.length);
  const gap=16,top=62,cellWidth=width+20,cellHeight=height+top+8;
  const total=[across*(cellWidth+gap)-gap,Math.ceil(tiles.length/across)*(cellHeight+gap)-gap];
  const {svg,add}=lotSvg('Wafer Maps',total[0],total[1]);
  tiles.forEach((tile,i)=>{
    const {name,summary}=tile.mapInfo;
    const x=i%across*(cellWidth+gap),y=Math.floor(i/across)*(cellHeight+gap);
    add('rect',{x:x+.5,y:y+.5,width:cellWidth-1,height:cellHeight-1,rx:8,fill:'#ffffff',stroke:'#90a7bb','stroke-width':1.3});
    add('text',{x:x+12,y:y+25,fill:'#143550','font-size':18,'font-weight':700},name);
    add('text',{x:x+12,y:y+45,fill:'#405f78','font-size':12,'font-weight':600},summary);
    const source=tile.querySelector('.wm-pane svg,.yt-map');
    if(!source)return;
    const map=source.cloneNode(true);
    map.removeAttribute('style');
    map.setAttribute('font-weight',700);
    for(const cell of map.querySelectorAll('[data-bin]'))cell.removeAttribute('stroke');
    for(const [key,value] of Object.entries({x:x+10,y:y+top,width,height}))map.setAttribute(key,value);
    svg.append(map);
  });
  svg.dataset.lotContext=context;
  svg.dataset.lotExport=JSON.stringify(scope);
  // Computed styles exist only while the drawing is in the page.
  const host=el('div',null,'wm-export-host');
  host.append(svg);
  document.body.append(host);
  try{await exportChartImage(svg,sheet.heading,null,format,sheet.panel);}
  finally{host.remove();}
}

// Screen zoom is independent of the dimensions used for images and spreadsheets.
const mapColumnsByView=new Map();
function mapZoom(grid,key=grid.id){
  if(grid.zoomControl)return grid.zoomControl;
  const label=el('label','Zoom','map-zoom'),slider=el('input'),value=el('span');
  slider.type='range';
  slider.min='0';
  slider.step='1';
  slider.setAttribute('aria-label','Wafer map zoom');
  slider.title='Move right for larger maps and fewer maps per row';
  let capacity=5;
  const show=()=>{
    const columns=Math.min(capacity,mapColumnsByView.get(key)??5);
    slider.max=String(capacity-1);
    slider.value=String(capacity-columns);
    slider.disabled=capacity===1;
    const text=columns+' per row';
    slider.setAttribute('aria-valuetext',text);
    if(value.textContent!==text)value.textContent=text;
    grid.dataset.mapColumns=String(columns);
  };
  slider.oninput=()=>{
    const columns=capacity-Number(slider.value);
    if(columns===capacity)mapColumnsByView.delete(key);
    else mapColumnsByView.set(key,columns);
    show();
  };
  label.append(slider,value);
  grid.zoomControl=label;
  show();
  new ResizeObserver(([entry])=>{
    const width=entry.contentRect.width;
    if(!width)return;
    const next=Math.max(1,Math.min(5,Math.floor((width+14)/220)));
    // In the next frame: other columns change the height of the grid that is being measured.
    if(next!==capacity){capacity=next;requestAnimationFrame(show);}
  }).observe(grid);
  return label;
}
for(const prefix of ['vm','fbm','cor','mar']){
  $(prefix+'-map-tools').append(mapZoom($(prefix+'-maps')));
}
// The original grid rules apply only for the synchronous measurement, before the next paint.
function withMapExportLayout(grid,read){
  const columns=grid.dataset.mapColumns;
  if(!columns)return read();
  delete grid.dataset.mapColumns;
  try{return read();}
  finally{grid.dataset.mapColumns=columns;}
}
function mapSheetActions(sheet){
  const bar=el('div',null,'wm-sheet-actions');
  const reset=el('button','Reset order','quiet');
  reset.id=sheet.resetId;
  reset.hidden=!sheet.moved;
  reset.onclick=sheet.reset;
  bar.append(mapZoom(sheet.grid,sheet.resetId),reset);
  for(const format of ['svg','png']){
    bar.append(exportButton('Export all '+format.toUpperCase(),'Save every map on screen as one '+format.toUpperCase()+' image',
      ()=>exportMapSheet(format,sheet)));
  }
  bar.append(exportButton('Export all Excel','Save every map on screen as Excel tables',()=>saveTables(sheet.tables(),sheet.scope)));
  return bar;
}

// Preserve the original image layout and die geometry regardless of the screen zoom.
function mapFit(wafers){
  let dies=1,x0=Infinity,x1=-Infinity;
  for(const wafer of wafers){
    dies=Math.max(dies,wafer.length);
    for(const [x] of wafer){x0=Math.min(x0,x);x1=Math.max(x1,x);}
  }
  const growth=Math.max(1,Math.sqrt(dies/64));
  return {growth,across:Math.max(1,Math.min(4,Math.round(4/growth))),least:Math.max(320,x1<x0?0:(x1-x0+1)*27+46)};
}
function fitMaps(grid,wafers){
  const {across,least}=mapFit(wafers);
  grid.style.setProperty('--map-across',across);
  grid.style.setProperty('--map-least',least+'px');
}
// Zone shapes stay direct children of the SVG, just as in the exported image.
function mapZoneOverlay(card,pane,svg,{step,left,x0,y0,factor,level}){
  const {chips,lot}=card.mapInfo;
  let shapes=[],summary;
  return (zones,lineLooks)=>{
    for(const shape of shapes)shape.remove();
    shapes=[];
    summary?.remove();
    summary=null;
    delete card.mapInfo.zoneOf;
    const zoneOf=zones?.lots[lot];
    if(!zoneOf)return;
    const layer=document.createDocumentFragment();
    const add=(tag,attrs)=>{
      const shape=exportSvgNode(tag,attrs);
      shapes.push(shape);
      layer.append(shape);
    };
    // A strip in the zone color along the bottom of each die.
    const strip=Math.max(2,step*.1);
    for(const [x,y] of chips)add('rect',{x:left+(x-x0)*step,y:32+(y-y0+1)*step-1-strip,width:step-1,height:strip,fill:zoneColors[zoneOf.get(x+','+y)],'pointer-events':'none'});
    // Lines between dies of different zones and around the wafer.
    const px=x=>left+(x-x0)*step-.5,py=y=>32+(y-y0)*step-.5;
    const borders=zoneBorders(chips,zoneOf).map(([x1,y1,x2,y2])=>({x1:px(x1),y1:py(y1),x2:px(x2),y2:py(y2)}));
    for(const [stroke,size] of lineLooks)
      for(const border of borders)add('line',{...border,stroke,'stroke-width':size,'data-zone-line':'','stroke-linecap':'round','pointer-events':'none'});
    svg.append(layer);
    const row=el('div',null,'wm-zones');
    zones.names.forEach((name,zone)=>{
      const values=chips.filter(chip=>chip[2]!=null&&zoneOf.get(chip[0]+','+chip[1])===zone).map(chip=>chip[2]).sort((a,b)=>a-b);
      const middle=values.length/2,item=el('span'),mark=el('i');
      mark.style.background=zoneColors[zone];
      item.title=values.length+' valid dies';
      item.append(mark,name,el('b',values.length?fixedNumber((values[Math.floor(middle-.5)]+values[Math.floor(middle)])/2*factor,level):'—'));
      row.append(item);
    });
    row.prepend('Median');
    summary=row;
    pane.after(row);
    card.mapInfo.zoneOf=chip=>zones.names[zoneOf.get(chip[0]+','+chip[1])];
  };
}
function drawDbMap(view=dbMap){
  if(!view.result)return;
  const result=view.result;
  const {results,kind,label,heading,tno,folders,filename='TNO'+tno+' Wafer Maps',scopeSources}=view.result;
  const unit=view.unit()||results.find(r=>r.unit)?.unit||'';
  const factor=unitFactors[kind]?.[unit]||1;
  const key=mapColors(results,factor);
  const {colors,labels,n,bin,scale,places,level}=key;
  const showValues=$('db-values').checked;
  const grid=el('div',null,'wm-grid'+(results.length===1&&(view!==dbMap||!zoneState.on)?' wm-solo':'')+(showValues?' wm-values':''));
  // Choose ink from the actual fill, including outlier and missing colors.
  const inks=colors.map(hex=>{
    const rgb=hex.slice(1).match(/../g).map(pair=>parseInt(pair,16)/255)
      .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]>.179?'#000':'#fff';
  });
  const bounds={x0:Infinity,y0:Infinity,x1:-Infinity,y1:-Infinity};
  for(const r of results)for(const [x,y] of r.chips||[]){
    bounds.x0=Math.min(bounds.x0,x);bounds.y0=Math.min(bounds.y0,y);
    bounds.x1=Math.max(bounds.x1,x);bounds.y1=Math.max(bounds.y1,y);
  }
  const {x0,y0,x1,y1}=bounds,nx=x1-x0+1,ny=y1-y0+1;
  if(nx>100||ny>100)return view.put(null,el('p','Wafer Map coordinate range exceeds 100.','card empty'));
  // Use one cell size for all wafers so that aligned dies stay aligned.
  let minimum=8;
  const ctx=document.createElement('canvas').getContext('2d');
  ctx.font='700 16px Arial';
  const sizes=new Map();
  function textWidth(value){
    if(!sizes.has(value))sizes.set(value,ctx.measureText(value).width);
    return sizes.get(value);
  }
  if(showValues){
    minimum=26;
    for(const r of results)for(const [,,v] of r.chips||[]){
      if(v!=null)minimum=Math.max(minimum,Math.ceil(textWidth(dieLabel(v*factor,places))*.55)+4);
    }
  }
  const availableWidth=view.host().clientWidth||pageWidth();
  view.drawnWidth=availableWidth;
  // A single wafer keeps the same size.
  const fit=mapFit(results.map(r=>r.chips||[]));
  const columns=Math.max(1,Math.min(fit.across,Math.floor((availableWidth+14)/(fit.least+14))));
  grid.style.gridTemplateColumns='repeat('+columns+',minmax(0,1fr))';
  const paneWidth=Math.floor((availableWidth+14)/columns)-22;
  // The default size shows a whole small wafer below the page controls without scrolling.
  const step=showValues?Math.max(minimum,Math.min(56,Math.floor((paneWidth-58)/nx),Math.floor((innerHeight*.42*fit.growth-46)/ny))):
    Math.min(76,Math.max(8,Math.floor(670/Math.max(nx,ny))));
  const width=Math.max(300,step*nx+58),height=step*ny+46,left=(width-step*nx)/2+17;
  // Only the map under the pointer shows the die.
  const dieHint='';
  let inspected=null;
  function inspect(readout,cell,text){
    if(inspected){
      inspected.cell.removeAttribute('stroke');
      inspected.readout.textContent=dieHint;
    }
    inspected={readout,cell};
    cell.setAttribute('stroke','#08182d');
    readout.textContent=text;
  }
  // Keep the base SVG, event handlers, order and scroll positions when only zones change.
  const overlays=[];
  grid.paintZones=()=>{
    const {zones}=result;
    // Expanding the panel can move a different die under the pointer.
    if(inspected){
      inspected.cell.removeAttribute('stroke');
      inspected.readout.textContent=dieHint;
      inspected=null;
    }
    grid.classList.toggle('wm-solo',results.length===1&&(view!==dbMap||!zoneState.on));
    const looks=zones&&zoneLineLooks(results.flatMap(r=>(r.chips||[]).map(chip=>colors[bin(chip[2],r.stats)])));
    if(looks)zoneLineOf(looks);
    for(const paint of overlays)paint(zones,looks);
  };
  const usual=()=>{
    const place=view.rows?.().map(row=>row.id);
    return [...view.result.results].sort((a,b)=>place?place.indexOf(a.source.id)-place.indexOf(b.source.id):waferRunOrder(a.source,b.source));
  };
  const own={state:view,keys:()=>usual().map(r=>r.source.id),changed(){
    view.result.results=arrangeMaps(usual(),view);
    $(view.resetId).hidden=!mapsMoved(view);
  }};
  for(const {source,chips,stats} of results){
    // Name the run only when the same wafer is shown more than once.
    const repeated=results.some(r=>r.source!==source&&r.source.wafer===source.wafer&&lotPrefix(r.source.lot)===lotPrefix(source.lot));
    const run=repeated?' · Run '+source.id:'',wafer=lotWafer(source.wafer),lot=lotName(source);
    const card=el('article',null,'card wm-tile'),head=el('div',null,'wm-tile-head');
    const title=el('div');
    title.append(el('strong',lot+' '+wafer),el('span',stageText(lotStageLabel(source))+run));
    const grip=mapGrip(lot+' '+wafer,results.length);
    head.append(title,grip);card.append(head);grid.append(card);
    const dock=view===dbMap?zoneDock('maps',String(source.id)):undefined;
    makePinnable(grid,card,grip,own,source.id,dock);
    card.dataset.source=source.id;
    card.mapInfo={lot,wafer:source.wafer,name:lot+' '+wafer+'  '+lotStageLabel(source)+run,summary:'No matching measurement',stage:lotStageLabel(source),chips,stats,ink:inks};
    const about=view.about?.(source);
    if(about?.badge)title.append(el('span',about.badge,'an-badge'));
    makeDraggable(grid,card,head,grip,()=>saveMapOrder(grid,own),dock);
    if(!chips?.length){card.append(el('p','No matching measurement for this run.','wm-readout'));continue;}
    const counts=colors.map(()=>0);
    const {svg,add}=lotSvg('Wafer map '+wafer,width,height);
    // A map wider than its card shrinks to fit, so it never needs scroll bars.
    if(showValues)svg.style.maxWidth=width+'px';
    const axisSize=showValues?Math.min(16,Math.round(step*.42)):results.length>1?Math.max(14,Math.round(width/36)):Math.max(12,Math.round(width/55));
    const text=(x,y,t,size=axisSize,fill='#405f78')=>add('text',{x,y,'text-anchor':'middle','font-size':size,fill,'pointer-events':'none'},t);
    add('rect',{x:left-2,y:30,width:nx*step+3,height:ny*step+3,fill:'none',stroke:'#8ca1b4','stroke-width':1.3});
    const stride=Math.ceil(axisSize*2/step);
    for(let i=0;i<nx;i+=stride)text(left+(i+.5)*step,22,x0+i);
    for(let j=0;j<ny;j+=stride)text(left-23,36+(j+.5)*step,y0+j);
    text(left-23,22,'Y/X',Math.min(axisSize,16));
    const readout=el('div',dieHint,'wm-readout');
    for(const [x,y,v,status] of chips){
      const i=bin(v,stats),px=left+(x-x0)*step,py=32+(y-y0)*step;
      counts[i]++;
      const rounded=status?'':fixedNumber(v*factor,places);
      // A value that rounds to zero is written out here.
      const detail=status||(v&&!/[1-9]/.test(rounded)?oneDecimal(v*factor):rounded)+' '+unit+(i>=n?' · '+labels[i]:'');
      const cell=add('rect',{x:px,y:py,width:step-1,height:step-1,rx:Math.min(3,step/8),fill:colors[i],'data-bin':i,'data-die':x+','+y,'stroke-width':2});
      add('title',{},'X '+x+' · Y '+y+' · '+detail,cell);
      const show=()=>inspect(readout,cell,'X '+x+'   Y '+y+'   ·   '+detail);
      cell.onmouseenter=show;
      if(v!=null){
        cell.setAttribute('data-open','');
        cell.onclick=safe(()=>openInLotDatabase({source:source.id,x,y,value:v,zone:result.zones?.lots[lot]?.get(x+','+y)},view));
      }else cell.onclick=show;
      if(showValues){
        const value=dieLabel(v==null?null:v*factor,places);
        const size=Math.min(25,Math.floor(step*.48),Math.max(12,Math.floor(16*(step-5)/textWidth(value))));
        const mark=text(px+(step-1)/2,py+(step-1)/2+size*.345,value,size,inks[i]);
        if(textWidth(value)*size/16>step-4){
          mark.setAttribute('textLength',step-4);
          mark.setAttribute('lengthAdjust','spacingAndGlyphs');
        }
        mark.setAttribute('font-family','Arial, sans-serif');
        mark.setAttribute('font-weight','700');
        mark.setAttribute('data-die-value','');
      }
    }
    const median=stats?fixedNumber(stats.median*factor,level):'—';
    card.mapInfo.summary=(about?about.text+'  ':'')+'Median '+median+'  Low '+counts[n]+'  High '+counts[n+1];
    const metrics=el('div',null,'wm-stats');
    for(const [name,val] of [['Median · '+unit,median],['Low',counts[n]],['High',counts[n+1]]]){
      const item=el('div');item.append(el('span',name),el('b',val));metrics.append(item);
    }
    const pane=el('div',null,'wm-pane');
    pane.append(svg);
    card.append(metrics,pane);
    overlays.push(mapZoneOverlay(card,pane,svg,{step,left,x0,y0,factor,level}));
    if(about)card.append(el('div',about.text,'an-about'));
    card.append(readout);
  }
  grid.paintZones();
  const bar=mapKey(key,unit,results);
  const count=results.length+(results.length===1?' wafer':' wafers');
  const context=label+' · '+count+' · '+unit+' · '+scale.name+' · Outliers 1.5 × IQR per wafer';
  bar.append(mapSheetActions({grid,columns,width,height,heading,context,panel:mapScalePanel(key,unit),
    tables:()=>[...mapTables({grid,columns,unit,factor,heading,context,key}),...view.sheets?.()??[]],
    resetId:view.resetId,moved:mapsMoved(view),reset(){
      view.order=[];view.pins=[];
      view.result.results=usual();
      drawDbMap(view);
    },
    scope:{lot_scopes:lotScopes(scopeSources??results.map(r=>r.source)),...folders,filename:filename+' '+count}}));
  view.put(bar,grid);
}

keepLegendsAligned($('lot-result'),false);
// Two charts are drawn for their widths, so they follow the window.
let splitWidth=0,splitTimer;
new ResizeObserver(([entry])=>{
  const width=Math.round(entry.contentRect.width);
  if(!width||width===splitWidth)return;
  const first=!splitWidth;
  splitWidth=width;
  clearTimeout(splitTimer);
  if(lotState.side&&!first)splitTimer=setTimeout(()=>{if(s.page==='lot'&&lotState.side)renderLotResult();},150);
}).observe($('lot-result'));

// Refit labels after resizing the window or collapsing the navigation rail.
let mapWidth=0,mapResizeTimer;
const mapResize=new ResizeObserver(([entry])=>{
  const width=Math.round(entry.contentRect.width);
  if(!width||width===mapWidth)return;
  mapWidth=width;
  clearTimeout(mapResizeTimer);
  mapResizeTimer=setTimeout(()=>{
    const view=s.page==='maps'?dbMap:s.page==='analysis'?analysisState:null;
    if(view?.result&&view.host().clientWidth!==view.drawnWidth&&$('db-values').checked&&(view===dbMap||view.query.page==='maps'))drawDbMap(view);
  },120);
});
for(const id of ['db-view','an-view'])mapResize.observe($(id));

// Analysis uses the scale, color and value settings of Maps, with the unit it was started with.
function drawMapPages(){
  drawDbMap();
  if(analysisState.result&&analysisState.query.page==='maps')drawDbMap(analysisState);
}
for(const key of ['version','stage','item'])$('db-'+key).onchange=safe(()=>loadDbMap(key));
$('db-scale').onchange=$('db-colors').onchange=$('db-unit').onchange=()=>drawMapPages();
$('db-values').checked=pageStore.get('studio.mapValues')!=='off';
$('db-values').onchange=()=>{
  pageStore.set('studio.mapValues',$('db-values').checked?'on':'off');
  drawMapPages();
};
