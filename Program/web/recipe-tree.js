// Recipe Tree of Split Analysis: from a recipe over the readings it makes worse to the fail Cats, failure types and suspected causes.
// env holds what Split Analysis already has: its wafers, readings, effects, recipes and wording.
const recipeTree=env=>{
'use strict';
const part=id=>document.getElementById('recipe-tree-'+id);
const {all,button,signedBy}=env,most=5,firstRows=50;
const state={catalog:null,known:new Map(),key:'',branches:new Map(),tree:null,open:new Set(),picked:null,drawn:new Set(),touched:false,rows:firstRows,runs:[],chips:[]};
const heads=['Key layer','Recipe','Reading','Fail Cat','Failure type','Suspected cause'],columns=[118,160,196,118,156,294];
const tones={worse:'#cf3b50',better:'#2f6fe0',mixed:'#d98a00',open:'#8795a6'};
const toneOf=result=>result==='higher'?tones.worse:result==='lower'?tones.better:tones.open;
const words={higher:'More fails',lower:'Fewer fails',unclear:'No clear impact','few-wafers':'Too few wafers','not-separable':'Cannot be separated','no-data':'No data'};
const plural=(count,word)=>nfmt.format(count)+' '+word+(count===1?'':'s');
const base=()=>state.catalog.branches[state.runs[0]?.row.version]??{cats:[],items:{}};
const ruleOf=id=>state.catalog.logic.rules.find(rule=>rule.id===id);
const catName=cat=>(state.catalog.names[state.runs[0]?.row.version]?.[cat]??refreshYield.standardName(cat)).replaceAll('\n',' ');
const typeName=kind=>kind==null?null:state.catalog.types[kind];
const onlyWorse=()=>part('worse').checked;
const other='other';  // Chips that fail in none of the readings.
function status(text,error=false){
  part('status').textContent=text;
  part('status').classList.toggle('vm-error',error);
}
// The readings a chip fails in. A Monitor counts when it repeats the fail at the voltage that judged the chip, an ISB test when it belongs to the Cat.
function readingsOf(chip){
  const {items,cats}=base(),found=[];
  all.readings.forEach(({measure,item,bits},at)=>{
    const own=measure==='vmin'?chip.monitors.some(([tno,count,shared])=>items[tno]?.type===item&&count>0&&(!chip.listed||2*shared>=chip.listed)):
      measure==='isb'?cats.find(({cat})=>cat===chip.cat)?.tests.some(test=>test.tno===Number(item)||test.monitors.includes(Number(item))):(chip.asked[item]??0)>bits;
    if(own)found.push(at);
  });
  return found.length?found:[other];
}
const levelName=(chip,level)=>level===3?chip.cat:level===4?chip.main??'-':chip.rule??'-';
// The branches below the readings are the same for every recipe. Only their effects differ.
function grow(){
  const branches=new Map(),add=(id,level,reading,chip,run)=>{
    let own=branches.get(id);
    if(!own)branches.set(id,own={id,level,reading,chip,chips:[],count:new Map()});
    own.chips.push(chip);
    own.count.set(run,(own.count.get(run)??0)+1);
    return id;
  };
  for(const chip of state.chips)for(const reading of readingsOf(chip)){
    let id=add('/2:'+reading,2,reading,chip,chip.run);
    for(const level of [3,4,5])if(level!==4||chip.state==='judged'||chip.state==='monitor')id=add(id+'/'+level+':'+levelName(chip,level),level,reading,chip,chip.run);
  }
  state.branches=branches;
}
// A wafer without the reading, or without a Cat, tells nothing about the branch.
function shareOf(branch,run){
  const map=state.known.get(run.row.id),blind=branch.reading===other?run.levels.some(level=>level===null):run.levels[branch.reading]===null;
  return !map.classified||blind?null:100*(branch.count.get(run)??0)/map.points.length;
}
const place=entry=>[entry.layer,entry.recipe,entry.reference].join('\n').toLowerCase();
async function measure(){
  const families=[2,3,4,5].map(level=>[...state.branches.values()].filter(own=>own.level===level&&(level>2||own.reading===other)));
  const {levels}=await api('split-branches',{wafers:state.runs.map(({lot,wafer})=>({lot,wafer})),references:env.references(),
    levels:families.map(family=>family.map(own=>state.runs.map(run=>shareOf(own,run))))});
  families.forEach((family,level)=>family.forEach((own,at)=>{own.effects=new Map(levels[level][at].map(entry=>[place(entry),entry]));}));
}
const effectOf=(branch,row)=>branch.effects.get(place(row))??{result:'no-data'};
const names=(rule,layer)=>(rule?.process??'').toLowerCase().split(/[,/;]/).map(word=>word.trim()).some(word=>word&&(layer.toLowerCase().includes(word)||word.includes(layer.toLowerCase())));
// The kind of a reading stands below its name, so that the name fits on the card.
const cardName=({measure,text})=>measure==='vmin'?env.shortName(text):text.replace(/^TNO\s*\d+\s*/,'');
const cardUnit=reading=>({vmin:'Vmin, '+env.readingRule(reading)+', steps',isb:'Median, µA'})[reading.measure]??'% of chips '+env.readingRule(reading);
function build(){
  const top={id:'',level:-1,children:[]},nodes=new Map([['',top]]),worse=onlyWorse();
  const put=(parent,values)=>{const node={...values,parent,children:[]};nodes.set(node.id,node);parent.children.push(node);return node;};
  const shown=cell=>!worse||cell.effect>0,order=(a,b)=>(b.cell.result==='higher')-(a.cell.result==='higher')||(b.cell.effect??-Infinity)-(a.cell.effect??-Infinity);
  const under=(node,own)=>{
    const from=own.id+'/',children=[...state.branches.values()].filter(next=>next.id.startsWith(from)&&!next.id.slice(from.length).includes('/')).map(next=>({next,cell:effectOf(next,node.row)}))
      .filter(({cell})=>shown(cell)).sort(order);
    for(const {next,cell} of children){
      const {chip,level}=next,rule=level===5?ruleOf(chip.rule):null;
      under(put(node,{id:node.top+next.id,top:node.top,level,row:node.row,cell,branch:next,tone:toneOf(cell.result),
        label:level===3?'C'+chip.cat:level===4?typeName(chip.main)??'No address':rule?.cause??'No rule fits',
        sub:level===3?catName(chip.cat):level===5&&rule?(names(rule,node.row.layer)?'Names this layer · ':'')+rule.nature+' · '+rule.status:''}),next);
    }
  };
  for(const row of all.result.rows){
    const at='/0:'+row.layer.toLowerCase(),layer=nodes.get(at)??put(top,{id:at,level:0,label:row.layer,sub:'',tone:tones.open,row});
    const recipe=put(layer,{id:at+'/1:'+row.recipe.toLowerCase(),level:1,row,label:row.recipe,sub:'vs '+row.reference+' · '+plural(row.wafers,'wafer'),
      tone:{worse:tones.worse,better:tones.better,'trade-off':tones.mixed}[row.verdict]??tones.open});
    const rest=state.branches.get('/2:'+other),readings=row.cells.map((cell,number)=>({cell,number,branch:state.branches.get('/2:'+number)}));
    // A chance compares readings of different units.
    readings.sort((a,b)=>(b.cell.result==='higher')-(a.cell.result==='higher')||((b.cell.effect??0)>0)-((a.cell.effect??0)>0)||(a.cell.chance??2)-(b.cell.chance??2));
    if(rest)readings.push({cell:effectOf(rest,row),number:other,branch:rest});
    for(const {cell,number,branch} of readings)if(shown(cell)){
      const reading=all.readings[number],node=put(recipe,{id:recipe.id+'/2:'+number,top:recipe.id,level:2,row,cell,branch,reading,tone:toneOf(cell.result),
        label:reading?cardName(reading):'Other fails',sub:reading?cardUnit(reading):'In none of the readings'});
      if(branch)under(node,branch);
    }
  }
  for(const layer of top.children){
    layer.sub=plural(layer.children.length,'recipe');
    const found=layer.children.map(node=>node.tone);
    layer.tone=[tones.worse,tones.mixed,tones.better].find(tone=>found.includes(tone))??tones.open;
  }
  state.tree={top,all:nodes};
}
const amount=node=>node.cell?.effect===undefined?'—':node.reading?env.effectIn(node.reading,node.cell.effect):signedBy(node.cell.effect,Math.abs(node.cell.effect)<.95?2:1);
const outcome=node=>node.reading?env.cellResults(node.reading)[node.cell.result]:words[node.cell.result];
function rangeText({cell,reading}){
  if(cell.effect===undefined)return cell.with?.length?'Always changes together with '+cell.with.join(', '):'';
  const show=value=>reading?env.effectIn(reading,value):signedBy(value,2);
  return '95% range '+show(cell.low)+' to '+show(cell.high)+(cell.chance===undefined?'':' · chance '+env.chanceText(cell.chance));
}
// The recipe that most clearly makes a reading worse is open at the start.
function firstOpen(){
  const readings=[...state.tree.all.values()].filter(node=>node.level===2);
  let at=readings.sort((a,b)=>(b.cell.result==='higher')-(a.cell.result==='higher')||(b.children.length>0)-(a.children.length>0)||(a.cell.chance??2)-(b.cell.chance??2))[0]??state.tree.top.children[0];
  state.open=new Set(state.tree.top.children.map(node=>node.id));
  state.picked=at?.id;
  for(let up=at;up?.id;up=up.parent)state.open.add(up.id);
  while(at){state.open.add(at.id);at=at.children[0];}
}
function pick(node){
  state.touched=true;
  state.picked=node.id;
  state.rows=firstRows;
  if(node.children.length)state.open.add(node.id);
  paintTree();
  paintDetail();
}
function paintTree(){
  const largest=Math.max(.1,...[...state.tree.all.values()].map(node=>node.level>2?Math.abs(node.cell.effect??0):0));
  drawTree({box:part('canvas'),tree:state.tree,open:state.open,picked:state.picked,columns,heads,drawn:state.drawn,pick,touched:()=>{state.touched=true;},redraw:paintTree,
    number:node=>node.cell?amount(node):'',thick:node=>node.level>2?1.5+9*Math.abs(node.cell.effect??0)/largest:node.tone===tones.open?2:4.5,
    title:node=>node.cell?[outcome(node),rangeText(node)]:[]});
}
function show(){
  build();
  const first=!state.touched||!state.tree.all.has(state.picked);
  if(first)firstOpen();
  paintTree();
  const view=part('view'),card=view.querySelector('[aria-pressed=true]');
  if(first&&card)view.scrollTop=card.offsetTop-(view.clientHeight-card.offsetHeight)/2;
  paintDetail();
}

// Everything about the chosen branch.
const pathText=node=>{const found=[];for(let at=node;at?.id;at=at.parent)found.unshift(at.level===5?'Cause':at.label);return found.join(' → ');};
const recipeOf=(run,layer)=>env.recipe(run.lot,run.wafer,layer);
const sameText=(a,b)=>a.toLowerCase()===b.toLowerCase();
const onRecipe=(node,recipe=node.row.recipe)=>state.runs.filter(run=>sameText(recipeOf(run,node.row.layer),recipe));
const chipsOf=node=>{const runs=new Set(onRecipe(node));return (node.branch?.chips??[]).filter(chip=>runs.has(chip.run));};
function table(titles,rows,className=''){
  const chart=el('table',null,'fbm-table '+className),head=chart.createTHead().insertRow(),body=chart.createTBody(),scroll=el('div',null,'fbm-scroll');
  for(const title of titles)head.append(el('th',title));
  for(const cells of rows){
    const line=body.insertRow();
    for(const value of cells){const cell=line.insertCell();value instanceof Node?cell.append(value):cell.textContent=value??'—';}
  }
  scroll.append(chart);
  return scroll;
}
function block(title,...nodes){
  const node=el('section',null,'tree-block');
  node.append(el('h4',title),...nodes);
  return node;
}
const mean=list=>list.length?list.reduce((a,b)=>a+b,0)/list.length:null;
// The plain averages. The effect above also takes out the Lot and the other layers.
function recipeRows(node){
  const {layer}=node.row,recipes=[...new Map(state.runs.map(run=>recipeOf(run,layer)).filter(Boolean).map(name=>[name.toLowerCase(),name])).values()].sort(numericOrder);
  return recipes.map(name=>{
    const runs=onRecipe(node,name),levels=runs.map(run=>node.reading?run.levels[all.readings.indexOf(node.reading)]:shareOf(node.branch,run)).filter(level=>level!==null),average=mean(levels);
    return [name+(sameText(name,node.row.reference)?' (reference)':''),levels.length,average===null?'—':nfmt.format(Number(average.toFixed(2))),
      node.branch?nfmt.format(runs.reduce((sum,run)=>sum+(node.branch.count.get(run)??0),0)):'—'];
  });
}
const unitText=node=>node.reading?{vmin:'Mean step',isb:'Median µA'}[node.reading.measure]??'% of chips':'% of chips';
function causeBlock(node,chips){
  const count=new Map();
  for(const chip of chips)count.set(chip.rule,(count.get(chip.rule)??0)+1);
  const list=el('ol',null,'tree-causes');
  for(const [id,own] of [...count].sort((a,b)=>b[1]-a[1]).slice(0,most)){
    const rule=ruleOf(id),item=el('li'),head=el('div'),marks=el('div',null,'tree-tags');
    head.append(el('b',rule?.cause??'No rule fits'),el('span',plural(own,'chip')+' · '+(100*own/chips.length).toFixed(1)+'%','tree-share'));
    item.append(head);
    if(rule){
      marks.append(el('span',rule.nature,'tree-tag'),el('span',rule.status,'tree-tag tree-'+rule.status.toLowerCase().replace(' ','-')));
      if(names(rule,node.row.layer))marks.append(el('span','Names this layer','tree-tag tree-match'));
      if(rule.process)marks.append(el('span','Process: '+rule.process));
      item.append(marks);
      if(rule.check)item.append(el('p','Next: '+rule.check));
      if(rule.note)item.append(el('p','Note: '+rule.note));
    }
    list.append(item);
  }
  return block('Suspected causes on wafers with '+node.row.recipe,count.size?list:el('p','No failing chip on this branch.','hint'));
}
const chipHeads=['Lot','Wafer','Recipe','X','Y','Cat','VDDC','Failure type','Suspected cause'];
const voltage=chip=>chip.voltage==null?'—':Number(chip.voltage.toFixed(3))+' V';
const chipCells=(chip,layer)=>[env.titleOf(chip.run.lot),lotWafer(chip.run.wafer),recipeOf(chip.run,layer)||'—',chip.x,chip.y,'C'+chip.cat,voltage(chip),typeName(chip.main)??'—',ruleOf(chip.rule)?.cause??'No rule fits'];
function chipLinks(chip){
  const open=el('span',null,'tree-open'),{version}=chip.run.row,row={...chip.run.row,lot:lotName(chip.run.row)};
  if(chip.state!=='judged'&&chip.state!=='monitor')return open;
  const sweep=[...chip.monitors].sort((a,b)=>b[2]-a[2]).map(([tno])=>base().items[tno]?.type).find(name=>state.catalog.monitors[version]?.includes(name)),item=chip.state==='judged'?'TNO '+chip.tno:sweep;
  if(sweep)open.append(button('Vmin','Open Chip Vmin Check of '+sweep,safe(()=>refreshVmin.openFail({row,monitor:sweep,x:chip.x,y:chip.y}))));
  if(item)open.append(button('FBM','Open the failures of '+item,safe(()=>refreshFbm.openFail({row,item,voltage:chip.voltage,x:chip.x,y:chip.y}))));
  return open;
}
function paintDetail(){
  const node=state.tree.all.get(state.picked),box=part('detail');
  box.hidden=!node?.id;
  if(box.hidden)return;
  part('path').textContent=pathText(node);
  const body=part('body');
  if(node.level<2){
    const rows=node.level?[node.row]:node.children.map(child=>child.row);
    part('about').textContent=node.level?node.sub:plural(rows.length,'recipe')+' compared with '+node.row.reference;
    return body.replaceChildren(block('Readings',table(['Recipe','Reading','Effect','Result','Range'],rows.flatMap(row=>row.cells.map((cell,at)=>{
      const own={cell,reading:all.readings[at]};
      return [row.recipe,env.readingTitle(own.reading)+' · '+env.readingRule(own.reading),amount(own),outcome(own),rangeText(own)];
    })))));
  }
  const chips=chipsOf(node);
  part('about').textContent=[node.row.recipe+' against '+node.row.reference+': '+amount(node)+' '+(node.reading?env.readingUnit(node.reading):'points'),outcome(node),rangeText(node)].filter(Boolean).join(' · ');
  const averages=block('Recipes of '+node.row.layer,table(['Recipe','Wafers',unitText(node),'Failing chips'],recipeRows(node)),el('p','Plain averages. The effect also takes out the Lot and the other key layers.'));
  if(node.reading)averages.append(button('Open this reading','Show the ranking and the layers of this reading',()=>env.openReading(node.reading),'secondary'));
  const side=el('div',null,'tree-side');
  side.append(averages,causeBlock(node,chips));
  const nodes=[side];
  if(chips.length){
    const scroll=table([...chipHeads,''],chips.slice(0,state.rows).map(chip=>[...chipCells(chip,node.row.layer),chipLinks(chip)]),'recipe-chips');
    scroll.classList.add('fbm-list','tree-scroll');
    const list=block('Failing chips on wafers with '+node.row.recipe,scroll);
    if(chips.length>state.rows)list.append(button('Show all '+nfmt.format(chips.length),'Show every chip',()=>{state.rows=Infinity;paintDetail();},'secondary'));
    nodes.push(list);
  }
  body.replaceChildren(...nodes);
}

part('worse').onchange=()=>{state.touched=false;show();};
part('open-all').onclick=()=>{state.touched=true;for(const node of state.tree.all.values())if(node.children.length)state.open.add(node.id);paintTree();};
part('close-all').onclick=()=>{state.touched=true;state.open=new Set(state.tree.top.children.map(node=>node.id));paintTree();};
const note=()=>env.note()+' · Change in % points of the chips per wafer, with the Lot and all other key layers held constant';
part('tools').append(...['svg','png'].map(format=>exportButton('Export '+format.toUpperCase(),'Save the tree as '+format.toUpperCase(),()=>exportTree(part('canvas'),'Recipe Tree',env.note(),env.scope('Recipe Tree'),format))),
exportButton('Export Excel','Save every branch, its effect and the chips',()=>{
  const number=value=>value===undefined?'':{v:value,places:2},{layer}=state.tree.all.get(state.picked)?.row??all.result.rows[0];
  const branches=[...state.tree.all.values()].filter(node=>node.level>1).map(node=>{
    const at=[];for(let own=node;own.id;own=own.parent)at[own.level]=own.label;
    at[2]=node.level===2&&node.reading?env.readingTitle(node.reading):at[2];
    return [...heads.map((_,level)=>at[level]??''),node.row.reference,node.reading?env.readingUnit(node.reading):'points',...['effect','low','high'].map(key=>number(node.cell[key])),
      node.cell.chance===undefined?'':env.chanceText(node.cell.chance),outcome(node),chipsOf(node).length];
  });
  return saveTables([{name:'Recipe Tree',title:'From the recipe to the cause',note:note()+(onlyWorse()?' · Only what gets worse':''),heads:1,rows:[[...heads,'Compared with','Unit','Effect','95% from','95% to','Chance','Result','Failing chips'],...branches]},
    {name:'Chips',title:'Failing chips',note:env.note()+' · Recipe of '+layer,heads:1,rows:[[...chipHeads,'Readings it fails in'],...state.chips.map(chip=>[...chipCells(chip,layer),readingsOf(chip).map(at=>at===other?'None':env.readingTitle(all.readings[at])).join(', ')])]}],env.scope('Recipe Tree'));
}));
// Called with the effects of All Readings. old() tells that something newer has started.
async function update(old){
  part('view').hidden=part('detail').hidden=true;
  const parts=part('parts');
  parts.hidden=true;
  if(!all.result.rows.length)return status('A comparison needs a key layer with two recipes in the same Lot.');
  const [catalog]=await Promise.all([api('fail-catalog'),loadLotSplits()]);
  if(old())return;
  state.catalog=catalog;
  state.runs=all.wafers;
  const limits=failureRules(),tests=all.readings.filter(({measure})=>measure==='monitor'||measure==='function').map(({item})=>Number(item)),key=JSON.stringify([limits,tests]);
  if(state.key!==key){state.key=key;state.known.clear();}
  const ids=state.runs.map(({row})=>row.id).filter(id=>!state.known.has(id));
  for(let i=0;i<ids.length;i+=5){
    status('');progress('Following the fails',i,ids.length);
    const {wafers}=await api('fail-report',{ids:ids.slice(i,i+5),limits,tests});
    if(old())return;
    for(const map of wafers)state.known.set(map.source,map);
  }
  state.chips=state.runs.flatMap(run=>state.known.get(run.row.id).chips.map(chip=>({...chip,run})));
  const kindOf=chip=>JSON.stringify([chip.cat,chip.onset,chip.match,typeName(chip.main)]),kinds=[...new Set(state.chips.map(kindOf))];
  const {rules}=kinds.length?await api('fail-causes',{fails:kinds.map(text=>JSON.parse(text))}):{rules:[]},found=new Map(kinds.map((text,at)=>[text,rules[at]]));
  for(const chip of state.chips)chip.rule=found.get(kindOf(chip));
  grow();
  progress('Comparing the branches');
  await measure();
  if(old())return;
  const without=state.runs.filter(({row,levels})=>levels.some(level=>level===null)||!state.known.get(row.id).classified).length;
  status(without?plural(without,'wafer')+' without some of the readings. They do not count on the branches of these readings.':'');
  parts.hidden=part('view').hidden=false;
  show();
}
return {update,clear(){state.known.clear();}};
};
