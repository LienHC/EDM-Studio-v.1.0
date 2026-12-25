// Split Analysis: the recipe of every wafer at each key layer. Lots side by side, one row per layer, built by dragging parts.
const refreshSplit=(()=>{
'use strict';
const part=id=>document.getElementById('split-'+id);
const wafers=25,layerLimit=60,textLimit=40,undoLimit=200,lotNameLimit=24;
// Fill and border of the recipes. Light, so that every name stays readable in dark text.
const tones=[['#cfe3fb','#2f6fc0'],['#ffdcae','#c26a0a'],['#c9ecd2','#2c8a4b'],['#e0d3f7','#7650b8'],['#f7cddd','#b8437a'],
  ['#fbf0a3','#9a7d00'],['#bfeae8','#1b807c'],['#e6d5c3','#8a5a2b'],['#dbe9a5','#6b8216'],['#d3dae2','#5a6b7b']];
// recipes and layers list every name ever used here, in the order of first use, so a recipe keeps its color.
// branches holds the recipes of every layer, also those no wafer uses yet.
const state={tables:new Map(),archive:{},open:[],recipes:[],layers:[],labels:{},orders:{},branches:{},removed:{},masked:{},folded:new Set(),compact:false,clip:null,area:null,edit:null,done:[],undone:[],reads:0,saving:Promise.resolve(),revision:0};
const clean=text=>String(text??'').replace(/\s+/g,' ').trim();
const same=(a,b)=>a.toLowerCase()===b.toLowerCase();
const has=(list,name)=>list.some(other=>same(other,name));
const layersOf=lot=>state.tables.get(lot)??[];
const copyOf=layers=>layers.map(row=>({name:row.name,values:[...row.values]}));
const lots=()=>[...new Set([...Object.keys(state.archive),...state.tables.keys(),...state.open])].sort(numericOrder);
const shownLots=()=>state.open;
// A Lot can be shown under another name here. Its Lot ID in the archive stays as it is.
const titleOf=lot=>state.labels[lot]??lot;
const lotColor=lot=>lotTone(lots().indexOf(lot));
const filled=lot=>layersOf(lot).filter(row=>row.values.some(Boolean)).length;
const columns=()=>startOf(state.open.length);
const blank=()=>Array(columns()).fill('');
const toneOf=name=>tones[Math.max(0,state.recipes.findIndex(other=>same(other,name)))%tones.length];
// Tables hold the recipes by wafer number. The columns of a Lot can stand in another order.
const byNumber=Array.from({length:wafers},(_,number)=>number+1);
// Not every Lot has 25 wafers. Removed wafers have no column, masked ones stay in the table. Neither is compared.
// Both keep their recipes, so nothing is lost when they come back.
const isRemoved=(lot,wafer)=>!!state.removed[lot]?.includes(wafer),isMasked=(lot,wafer)=>!!state.masked[lot]?.includes(wafer);
const isCompared=(lot,wafer)=>!isRemoved(lot,wafer)&&!isMasked(lot,wafer);
const fullOrder=lot=>state.orders[lot]??byNumber;
const orderOf=lot=>fullOrder(lot).filter(wafer=>!isRemoved(lot,wafer));
// Lots differ in width: the first column of a Lot, the Lot of a column, and its first and last column.
const startOf=block=>state.open.slice(0,block).reduce((sum,lot)=>sum+orderOf(lot).length,0);
function blockOf(c){
  let block=0,left=c;
  while(block<state.open.length-1&&left>=orderOf(state.open[block]).length)left-=orderOf(state.open[block++]).length;
  return block;
}
const spanOf=block=>[startOf(block),startOf(block+1)-1];
const inOrder=(lot,values)=>orderOf(lot).map(wafer=>values[wafer-1]);
// before: the recipes until now, which removed wafers keep.
function numbered(lot,values,before){
  const own=Array.from({length:wafers},(_,at)=>before?.[at]??'');
  orderOf(lot).forEach((wafer,place)=>{own[wafer-1]=values[place];});
  return own;
}
function setOrder(lot,shown){
  // Removed wafers wait in front of the next higher number.
  const order=[...shown];
  for(const wafer of byNumber)if(!order.includes(wafer)){
    const at=order.findIndex(other=>other>wafer);
    order.splice(at<0?order.length:at,0,wafer);
  }
  const {[lot]:_,...others}=state.orders;
  state.orders=order.every((wafer,place)=>wafer===place+1)?others:{...others,[lot]:order};
}
const waferAt=c=>{const block=blockOf(c),lot=state.open[block];return {lot,wafer:orderOf(lot)[c-startOf(block)]};};
const testedIn=lot=>new Set(Object.values(state.archive[lot]??{}).flat());
// Takes wafers out of a list of every Lot, or puts them in. picked: [{lot,wafer}].
function listWafers(kind,picked,on){
  const next={...state[kind]};
  for(const {lot,wafer} of picked){
    const own=(next[lot]??[]).filter(other=>other!==wafer);
    if(on)own.push(wafer);
    if(own.length)next[lot]=own.sort((a,b)=>a-b);
    else delete next[lot];
  }
  state[kind]=next;
}
const wafersIn=(first,last)=>Array.from({length:last-first+1},(_,n)=>waferAt(first+n));
const pickedText=picked=>[...new Set(picked.map(item=>item.lot))].map(lot=>titleOf(lot)+' '+numbersText(picked.filter(item=>item.lot===lot).map(item=>item.wafer))).join(', ');
function maskWafers(picked,on){
  record(()=>listWafers('masked',picked,on));
  part('copied').textContent=pickedText(picked)+(on?' excluded from the comparison.':' compared again.')+' Undo reverts it.';
}
function removeWafers(picked){
  const whole=[...new Set(picked.map(item=>item.lot))].filter(lot=>orderOf(lot).every(wafer=>picked.some(item=>item.lot===lot&&item.wafer===wafer)));
  if(whole.length)return status('A Lot keeps at least one wafer. To take out '+whole.map(titleOf).join(', ')+', right-click its name.',true);
  record(()=>listWafers('removed',picked,true));
  part('copied').textContent=pickedText(picked)+' removed. Bring it back with the number beside the Lot name, or with Undo.';
}
function restoreWafers(lot,list){
  record(()=>listWafers('removed',list.map(wafer=>({lot,wafer})),false));
  part('copied').textContent=titleOf(lot)+' '+numbersText(list)+' brought back.';
}
const untested=lot=>{const have=testedIn(lot);return have.size?orderOf(lot).filter(wafer=>!have.has(wafer)):[];};
function removedMenu(event,lot){
  const list=state.removed[lot]??[],have=testedIn(lot);
  openMenu(event,'Removed from '+titleOf(lot),[list.length>1?['Bring back all '+list.length,()=>restoreWafers(lot,list)]:null,
    ...list.map(wafer=>['Bring back '+lotWafer(wafer)+(have.has(wafer)?' · has test data':''),()=>restoreWafers(lot,[wafer])])]);
}
// Wafers with test data that the comparison leaves out, named on the page and in every export.
function leftOutText(){
  const rows=openLots().flatMap(lot=>byNumber.filter(wafer=>!isCompared(lot,wafer)&&testedIn(lot).has(wafer)).map(wafer=>({lot,wafer})));
  return rows.length?'Excluded: '+pickedText(rows):'';
}
const withLeftOut=text=>[text,leftOutText()].filter(Boolean).join(' · ');
// Wafers of columns inside one Lot, as #01 – #03, #07.
const waferText=(first,last)=>numbersText(wafersIn(first,last).map(item=>item.wafer));
function numbersText(list){
  const runs=[];
  for(const wafer of [...list].sort((a,b)=>a-b)){
    if(runs.at(-1)?.[1]===wafer-1)runs.at(-1)[1]=wafer;
    else runs.push([wafer,wafer]);
  }
  return runs.map(([from,to])=>lotWafer(from)+(to>from?' – '+lotWafer(to):'')).join(', ');
}
// The sheet on screen: one row per layer name with the wafers of every shown Lot in turn.
function grid(){
  const rows=[];
  state.open.forEach((lot,block)=>{
    for(const own of layersOf(lot)){
      let row=rows.find(other=>same(other.name,own.name));
      if(!row)rows.push(row={name:own.name,values:blank()});
      row.values.splice(startOf(block),orderOf(lot).length,...inOrder(lot,own.values));
    }
  });
  return rows;
}
function status(text,error=false){
  part('status').textContent=text;
  part('status').classList.toggle('vm-error',error);
}
function button(text,title,run,look='quiet'){
  const node=el('button',text,look);
  node.type='button';
  node.title=title;
  node.onclick=run;
  return node;
}
function freeName(layers,base='Layer'){
  for(let number=layers.length+1;;number++){
    const name=base+' '+number;
    if(!layers.some(row=>same(row.name,name))&&!has(state.layers,name))return name;
  }
}

// Changes are saved at once, one after the other.
function send(action,data){
  status('Saving…');
  const reads=state.reads,turn=state.saving=state.saving.then(()=>{
    // Changes made on tables that are no longer the saved ones are dropped.
    if(reads!==state.reads)return;
    return api(action,{...data,seen:state.mark});
  }).then(result=>{
    if(result?.changed){
      state.reads++;
      Object.assign(state,{done:[],undone:[]});
      void refresh().then(()=>status(result.changed,true));
      return;
    }
    if(result)state.mark=result.mark;
    if(turn===state.saving&&reads===state.reads)status('All changes saved.');
  },error=>status('Not saved: '+error.message,true));
}
const storeParts=()=>send('split-parts-save',{recipes:[...state.recipes],layers:[...state.layers],labels:{...state.labels},orders:{...state.orders},branches:{...state.branches},removed:{...state.removed},masked:{...state.masked}});
const keepOpen=()=>pageStore.set('studio.splitLots',JSON.stringify(state.open));
const layerPart=name=>state.layers.find(other=>same(other,name))??name;
const branchOf=layer=>state.branches[layerPart(layer)]??[];
const setBranch=(layer,names)=>{state.branches={...state.branches,[layerPart(layer)]:names};};
const addToBranch=(layer,name)=>setBranch(layer,[...branchOf(layer),name]);
const inBranch=name=>Object.values(state.branches).some(names=>has(names,name));
// Forgets recipes that belonged to a removed branch only.
const dropLoose=names=>{state.recipes=state.recipes.filter(name=>!has(names,name)||inBranch(name));};
function register(){
  for(const layers of state.tables.values())for(const row of layers){
    if(!has(state.layers,row.name))state.layers.push(row.name);
    for(const value of row.values)if(value){
      if(!has(state.recipes,value))state.recipes.push(value);
      if(!has(branchOf(row.name),value))addToBranch(row.name,value);
    }
  }
}
const snapshot=()=>({tables:new Map([...state.tables].map(([lot,layers])=>[lot,JSON.stringify(layers)])),parts:JSON.stringify([state.recipes,state.layers,state.labels,state.orders,state.branches,state.removed,state.masked]),open:JSON.stringify(state.open)});
// Runs one change of tables, parts or shown Lots, saves what differs and remembers it for Undo.
function record(run){
  const old=snapshot(),wide=columns();
  run();
  register();
  const now=snapshot(),before={tables:{}},after={tables:{}};
  for(const lot of new Set([...old.tables.keys(),...now.tables.keys()]))if(old.tables.get(lot)!==now.tables.get(lot)){
    before.tables[lot]=old.tables.get(lot)??'[]';
    after.tables[lot]=now.tables.get(lot)??'[]';
  }
  for(const key of ['parts','open'])if(old[key]!==now[key]){before[key]=old[key];after[key]=now[key];}
  if(!Object.keys(after.tables).length&&!after.parts&&!after.open)return false;
  state.done.push({before,after});
  if(state.done.length>undoLimit)state.done.shift();
  state.undone=[];
  persist(after);
  if(after.open||columns()!==wide)state.area=null;
  paint();
  return true;
}
function persist(entry){
  for(const [lot,layers] of Object.entries(entry.tables))send('split-table-save',{lot,layers:JSON.parse(layers)});
  if(entry.parts)storeParts();
  if(entry.open)keepOpen();
}
function step(from,to,side){
  const entry=from.pop();
  if(!entry)return;
  to.push(entry);
  const target=entry[side],wide=columns();
  for(const [lot,layers] of Object.entries(target.tables)){
    const rows=JSON.parse(layers);
    if(rows.length)state.tables.set(lot,rows);
    else state.tables.delete(lot);
  }
  if(target.parts)[state.recipes,state.layers,state.labels,state.orders,state.branches,state.removed,state.masked]=JSON.parse(target.parts);
  if(target.open){state.open=JSON.parse(target.open);state.area=null;}
  if(columns()!==wide)state.area=null;
  state.edit=null;
  persist(target);
  paint();
}
const undo=()=>step(state.done,state.undone,'before'),redo=()=>step(state.undone,state.done,'after');
// Edits the sheet on screen and puts it back into the tables of its Lots.
function change(edit){
  return record(()=>{
    const rows=grid(),old=JSON.stringify(rows);
    if(edit(rows)===false||JSON.stringify(rows)===old)return;
    state.open.forEach((lot,block)=>{
      const layers=rows.map(row=>({name:row.name,values:numbered(lot,row.values.slice(startOf(block),startOf(block+1)),layersOf(lot).find(own=>same(own.name,row.name))?.values)}));
      if(layers.length)state.tables.set(lot,layers);
      else state.tables.delete(lot);
    });
  });
}

// The selected cells as [first row, first column, last row, last column].
function box(area=state.area){
  return area&&[Math.min(area.r0,area.r1),Math.min(area.c0,area.c1),Math.max(area.r0,area.r1),Math.max(area.c0,area.c1)];
}
const inside=(area,r,c)=>r>=area[0]&&c>=area[1]&&r<=area[2]&&c<=area[3];
function eachCell(area,run){
  for(let r=area[0];r<=area[2];r++)for(let c=area[1];c<=area[3];c++)run(r,c);
}
function select(r0,c0,r1=r0,c1=c0,focus=true){
  const last=grid().length-1,wide=columns();
  if(last<0||!wide)return;
  const row=value=>Math.max(0,Math.min(last,value)),column=value=>Math.max(0,Math.min(wide-1,value));
  state.area={r0:row(r0),c0:column(c0),r1:row(r1),c1:column(c1)};
  paintArea(focus);
}
// Neighbouring wafers of one Lot with the same recipe form one block: [first, last] column.
function blockAt(values,c){
  const [from,end]=spanOf(blockOf(c)),name=values[c];
  let first=c,last=c;
  while(first>from&&values[first-1]===name)first--;
  while(last<end&&values[last+1]===name)last++;
  return [first,last];
}
// Upper and lower case do not make a new recipe.
const spelled=value=>state.recipes.find(other=>same(other,value))??value;
function fillArea(value,area=box()){
  const name=value&&spelled(value);
  change(layers=>eachCell(area,(r,c)=>{layers[r].values[c]=name;}));
}

// One input follows the active cell. It shows itself as soon as something is typed.
const input=el('input');
Object.assign(input,{type:'text',maxLength:textLimit,autocomplete:'off',spellcheck:false,className:'split-input'});
input.setAttribute('aria-label','Recipe');
input.setAttribute('list','split-values');
// everywhere holds the recipe and layer that get the typed name in every Lot.
function startEdit(typed,everywhere=null){
  if(state.edit||!state.area)return;
  const {r0,c0}=state.area;
  if(!typed)input.value=grid()[r0].values[c0];
  state.edit={typed,everywhere};
  input.classList.add('split-editing');
}
function endEdit(keep){
  if(!state.edit)return;
  const {everywhere}=state.edit,value=clean(input.value);
  state.edit=null;
  input.value='';
  input.classList.remove('split-editing');
  if(keep&&everywhere)renameRecipe(everywhere.name,value,everywhere.layer);
  else if(keep)fillArea(value);
}
function move(down,right,extend){
  const {r0,c0,r1,c1}=state.area;
  if(extend)select(r0,c0,r1+down,c1+right);
  else select(r0+down,c0+right);
}
input.oninput=()=>startEdit(true);
input.addEventListener('compositionstart',()=>startEdit(true));
input.onblur=()=>endEdit(true);
input.onkeydown=event=>{
  if(event.isComposing||event.keyCode===229||!state.area)return;
  const editing=state.edit,control=event.ctrlKey||event.metaKey,key=event.key;
  const arrow={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]}[key];
  const several=box()[0]!==box()[2]||box()[1]!==box()[3];
  let run=null;
  if(key==='Enter')run=()=>{if(editing)endEdit(true);if(!editing||!several)move(event.shiftKey?-1:1,0);};
  else if(key==='Tab'){
    const next=state.area.c0+(event.shiftKey?-1:1);
    if(next<0||next>=columns())return;
    run=()=>{endEdit(true);move(0,event.shiftKey?-1:1);};
  }else if(key==='Escape')run=()=>endEdit(false);
  else if(arrow&&(!editing||editing.typed&&!several))run=()=>{endEdit(true);move(...arrow,event.shiftKey&&!editing);};
  else if(editing)return;
  else if(key==='Delete'||key==='Backspace')run=()=>fillArea('');
  else if(key==='F2')run=()=>startEdit(false);
  else if(control&&key.toLowerCase()==='a')run=()=>select(0,0,layerLimit,columns());
  else if(control&&key.toLowerCase()==='z')run=event.shiftKey?redo:undo;
  else if(control&&key.toLowerCase()==='y')run=redo;
  if(run){event.preventDefault();run();}
};
// Tabs and lines, so cells can be exchanged with Excel.
function copiedText(){
  const [r0,c0,r1,c1]=box();
  state.clip=grid().slice(r0,r1+1).map(row=>row.values.slice(c0,c1+1));
  return state.clip.map(values=>values.join('\t')).join('\r\n');
}
function copyCells(event){
  if(state.edit||!state.area)return;
  event.preventDefault();
  event.clipboardData.setData('text/plain',copiedText());
  if(event.type==='cut')fillArea('');
}
input.oncopy=input.oncut=copyCells;
const clipRows=text=>text.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n').map(line=>line.split('\t').map(clean));
function pasteRows(rows){
  const [r0,c0,r1,c1]=box(),high=rows.length,wide=Math.max(...rows.map(row=>row.length));
  if(rows.some(row=>row.some(value=>value.length>textLimit)))return status('A recipe can have up to '+textLimit+' characters. Nothing was pasted.',true);
  // A larger selection is filled with whole copies, as in Excel.
  const fits=(size,own)=>size>own&&size%own===0?size:own,area=[r0,c0,r0+fits(r1-r0+1,high)-1,c0+fits(c1-c0+1,wide)-1];
  if(area[2]>=layerLimit||area[3]>=columns())return status('The copied cells do not fit here. Nothing was pasted.',true);
  change(layers=>{
    while(layers.length<=area[2])layers.push({name:freeName(layers),values:blank()});
    eachCell(area,(r,c)=>{
      const value=rows[(r-r0)%high][(c-c0)%wide]??'';
      layers[r].values[c]=value&&spelled(value);
    });
  });
  select(...area);
}
input.onpaste=event=>{
  if(state.edit||!state.area)return;
  event.preventDefault();
  pasteRows(clipRows(event.clipboardData.getData('text/plain')));
};

// The small square of a mixed selection repeats its pattern: pull outward to copy, back inward to clear.
function stretched(area,r,c){
  const down=r>area[2]?r-area[2]:r<area[0]?r-area[0]:0,right=c>area[3]?c-area[3]:c<area[1]?c-area[1]:0;
  if(!down&&!right){
    // Inside the selection, the side with the larger step decides.
    return area[3]-c>=area[2]-r?[area[0],area[1],area[2],c]:[area[0],area[1],r,area[3]];
  }
  if(Math.abs(right)>=Math.abs(down))return right>0?[area[0],area[1],area[2],c]:[area[0],c,area[2],area[3]];
  return down>0?[area[0],area[1],r,area[3]]:[r,area[1],area[2],area[3]];
}
function repeat(from,to){
  const wrap=(value,first,last)=>first+((value-first)%(last-first+1)+last-first+1)%(last-first+1);
  change(layers=>{
    const old=copyOf(layers);
    eachCell(to,(r,c)=>{if(!inside(from,r,c))layers[r].values[c]=old[wrap(r,from[0],from[2])].values[wrap(c,from[1],from[3])];});
    eachCell(from,(r,c)=>{if(!inside(to,r,c))layers[r].values[c]='';});
  });
  select(...to);
}

// Every part is dragged with the same few steps: press, move with a label at the pointer, drop.
const float=el('div',null,'split-float'),mark=el('div',null,'split-mark'),range=el('div',null,'split-range'),handle=el('i',null,'split-handle');
float.hidden=mark.hidden=range.hidden=true;
handle.title='Drag to repeat the selected cells. Double-click fills up to the last wafer of the Lot.';
document.getElementById('page-split').append(float);
const sheet=()=>part('modules').querySelector('.split-sheet');
const cellAt=(r,c)=>sheet().querySelector('td[data-row="'+r+'"][data-column="'+c+'"]');
let drag=null;
// Puts a frame over cells. The frames lie in the sheet and scroll along.
function frame(node,[r0,c0,r1,c1],text='',tone=null){
  const base=sheet().getBoundingClientRect(),from=cellAt(r0,c0).getBoundingClientRect(),to=cellAt(r1,c1).getBoundingClientRect();
  Object.assign(node.style,{left:from.left-base.left+'px',top:from.top-base.top+'px',width:to.right-from.left+'px',height:to.bottom-from.top+'px',background:tone?.[0]??'',borderColor:tone?.[1]??''});
  if(node===mark){node.textContent=text;node.className='split-mark';}
  node.hidden=false;
  sheet().append(node);
}
// A line between two layers, two Lots or two wafers.
function line(down,at,between='.split-lot'){
  if(!sheet())return;
  const base=sheet().getBoundingClientRect(),table=sheet().querySelector('table').getBoundingClientRect(),style=mark.style;
  Object.assign(style,{background:'',borderColor:''});
  if(down){
    const rows=[...sheet().querySelectorAll('tbody tr')],y=at<rows.length?rows[at].getBoundingClientRect().top:rows.at(-1)?.getBoundingClientRect().bottom??table.bottom;
    Object.assign(style,{left:'0',top:y-base.top-2+'px',width:table.width+'px',height:'4px'});
  }else{
    const heads=[...sheet().querySelectorAll(between)],x=at<heads.length?heads[at].getBoundingClientRect().left:heads.at(-1)?.getBoundingClientRect().right??table.right;
    Object.assign(style,{left:x-base.left-2+'px',top:'0',width:'4px',height:table.height+'px'});
  }
  mark.textContent='';
  mark.className='split-mark split-line';
  mark.hidden=false;
  sheet().append(mark);
}
function target(event){
  const under=document.elementFromPoint(event.clientX,event.clientY);
  if(under?.closest('#split-trash'))return {trash:true};
  const found=sheet();
  if(!under?.closest('#split-card'))return {};
  if(!found)return {over:true,row:null,column:null,before:0,beforeLot:0};
  const heads=[...found.querySelectorAll('th[data-wafer]')],row=under.closest('tbody tr'),fixed=found.querySelector('.split-corner').getBoundingClientRect().right;
  const column=event.clientX<fixed?-1:heads.findIndex(head=>{const own=head.getBoundingClientRect();return event.clientX>=own.left&&event.clientX<own.right;});
  const result={over:true,row:row?Number(row.dataset.row):null,column:column<0?null:column,head:!!under.closest('thead')};
  if(row){const own=row.getBoundingClientRect();result.before=result.row+(event.clientY>own.top+own.height/2?1:0);}
  else result.before=event.clientY<(found.querySelector('tbody tr')??found).getBoundingClientRect().top?0:grid().length;
  if(result.column!==null){
    result.block=blockOf(result.column);
    const head=heads[result.column].getBoundingClientRect();
    result.beforeWafer=result.column+(event.clientX>head.left+head.width/2?1:0);
    const own=found.querySelectorAll('.split-lot')[result.block].getBoundingClientRect();
    result.beforeLot=result.block+(event.clientX>own.left+own.width/2?1:0);
  }else result.beforeLot=event.clientX<fixed?0:state.open.length;
  return result;
}
// Where a block of n wafers lands when it is held at its own cell number grab.
function landing(at,size,grab=0){
  if(at.row==null||at.column==null)return null;
  const first=Math.max(0,Math.min(columns()-size,at.column-grab));
  return [at.row,first,at.row,first+size-1];
}
const kinds={
  // From the parts. Dropped on a selection, a recipe or layer fills all of it.
  recipe:{
    over(at){
      const chosen=box(),one=landing(at,1);
      drag.to=one&&chosen&&inside(chosen,one[0],one[1])?chosen:one;
      if(drag.to)frame(mark,drag.to,drag.name,toneOf(drag.name));
    },
    drop(at){
      if(at.trash)return removeRecipe(drag.name,drag.layer);
      if(!drag.to)return;
      fillArea(drag.name,drag.to);
      select(...drag.to);
    },
    click(){
      if(!state.area)return status('Select wafers first, or drag '+drag.name+' into the table.',true);
      const area=box();
      fillArea(drag.name);
      select(...area);
    },
  },
  layer:{
    over(at){if(at.over)line(true,drag.to=at.before);else drag.to=null;},
    drop(at){
      if(at.trash)return removeLayerName(drag.name);
      if(drag.to!=null)placeLayer(drag.name,drag.to);
    },
    click(){
      const row=grid().findIndex(other=>same(other.name,drag.name));
      if(row<0)placeLayer(drag.name,grid().length);
      else select(row,0,row,columns());
    },
  },
  lot:{
    over(at){if(at.over)line(false,drag.to=at.beforeLot);else drag.to=null;},
    drop(){if(drag.to!=null)showLot(drag.name,drag.to);},
    click(){showLot(drag.name,state.open.length);},
  },
  // In the table.
  block:{
    over(at,copy){
      drag.to=landing(at,drag.area[3]-drag.area[1]+1,drag.grab);
      if(drag.to)frame(mark,drag.to,(copy?'+ ':'')+drag.name,toneOf(drag.name));
    },
    drop(at,copy){
      const from=drag.area,to=drag.to,{name}=drag;
      if(at.trash)return fillArea('',from);
      if(!to||String(from)===String(to))return;
      change(layers=>{
        if(!copy)eachCell(from,(r,c)=>{layers[r].values[c]='';});
        eachCell(to,(r,c)=>{layers[r].values[c]=name;});
      });
      select(...to);
    },
    // The first click takes the whole block, a second one the single wafer, a third one the block again.
    click(){
      const chosen=box();
      if(chosen&&String(chosen)===String(drag.area)&&drag.area[1]!==drag.area[3])select(drag.area[0],drag.area[1]+drag.grab);
      else select(...drag.whole);
    },
  },
  edge:{
    over(at){
      if(at.column==null)return;
      const [r,first,,last]=drag.area;
      drag.to=drag.side==='left'?[r,Math.min(at.column,last),r,last]:[r,first,r,Math.max(at.column,first)];
      frame(mark,drag.to,drag.name,toneOf(drag.name));
    },
    drop(){
      const {area,to,name}=drag;
      if(!to)return;
      change(layers=>{
        eachCell(area,(r,c)=>{layers[r].values[c]='';});
        eachCell(to,(r,c)=>{layers[r].values[c]=name;});
      });
      select(...to);
    },
    click(){select(...drag.area);},
  },
  cells:{
    over(at){if(at.row!=null&&at.column!=null)select(drag.row,drag.column,at.row,at.column);},
    drop(){},
    click(){select(drag.row,drag.column);},
  },
  repeat:{
    over(at){
      if(at.row==null||at.column==null)return;
      drag.to=stretched(drag.area,at.row,at.column);
      frame(mark,drag.to);
    },
    drop(){if(drag.to&&String(drag.to)!==String(drag.area))repeat(drag.area,drag.to);},
    click(){},
  },
  row:{
    over(at){if(at.over)line(true,drag.to=at.before);else drag.to=null;},
    drop(at,copy){
      const {row,to}=drag;
      if(at.trash)return change(layers=>{layers.splice(row,1);});
      if(to==null)return;
      if(copy)return duplicateLayer(row,to);
      change(layers=>{const [own]=layers.splice(row,1);layers.splice(to>row?to-1:to,0,own);});
    },
    click(){select(drag.row,0,drag.row,columns());},
  },
  head:{
    over(at,copy){
      drag.to=null;
      if(!at.over)return;
      if(copy&&at.block!=null){drag.to=at.block;if(grid().length)frame(mark,[0,spanOf(at.block)[0],grid().length-1,spanOf(at.block)[1]],'Copy '+drag.label+' to '+titleOf(state.open[at.block]));}
      else if(!copy)line(false,drag.to=at.beforeLot);
    },
    drop(at,copy){
      const {name,to}=drag;
      if(at.trash)return hideLot(name);
      if(to==null)return;
      if(copy)return copyLot(name,state.open[to]);
      record(()=>{
        const from=state.open.indexOf(name),list=[...state.open];
        list.splice(from,1);
        list.splice(to>from?to-1:to,0,name);
        state.open=list;
      });
    },
    click(){const [first,last]=spanOf(state.open.indexOf(drag.name));select(0,first,layerLimit,last);},
  },
  // A wafer moves inside its Lot and takes its recipes along. With Ctrl its recipes are copied to another wafer.
  wafer:{
    over(at,copy){
      drag.to=null;
      if(at.column==null)return;
      if(!copy){
        if(at.block===blockOf(drag.first))line(false,drag.to=at.beforeWafer,'th[data-wafer]');
        return;
      }
      if(!grid().length)return;
      const size=drag.last-drag.first+1,first=Math.max(0,Math.min(columns()-size,at.column-drag.grab));
      drag.to=first;
      frame(mark,[0,first,grid().length-1,first+size-1],'');
    },
    drop(at,copy){
      const {first,last,to}=drag,size=last-first+1;
      if(at.trash)return removeWafers(wafersIn(first,last));
      if(to==null){
        if(at.column!=null)status(keyNames('A wafer stays in its Lot. Hold Ctrl to copy its recipes to another Lot.'),true);
        return;
      }
      if(copy){
        if(to===first)return;
        change(layers=>{for(const row of layers)row.values.splice(to,size,...row.values.slice(first,last+1));});
        return select(0,to,layerLimit,to+size-1);
      }
      if(to>=first&&to<=last+1)return;
      const place=to>last?to-size:to,base=startOf(blockOf(first)),lot=state.open[blockOf(first)];
      record(()=>{
        const order=[...orderOf(lot)],moved=order.splice(first-base,size);
        order.splice(place-base,0,...moved);
        setOrder(lot,order);
      });
      select(0,place,layerLimit,place+size-1);
    },
    click(event){
      const at=drag.first+drag.grab;
      if(event.shiftKey&&state.area)select(0,state.area.c0,layerLimit,at);
      else select(0,at,layerLimit,at);
    },
  },
};
function press(event,kind,data){
  event.preventDefault();
  endEdit(true);
  drag={kind,x:event.clientX,y:event.clientY,moved:false,to:null,...data};
}
function pressTable(event){
  if(event.button||event.target===input&&state.edit||event.target.closest('button,select,.split-name,.split-ask'))return;
  const rows=grid(),cell=event.target.closest('td[data-column]'),grip=event.target.closest('.split-layer'),head=event.target.closest('th[data-wafer]'),lot=event.target.closest('.split-lot');
  if(event.target===handle)return press(event,'repeat',{area:box()});
  if(grip)return press(event,'row',{row:Number(grip.closest('tr').dataset.row),name:rows[Number(grip.closest('tr').dataset.row)].name});
  if(head){
    const at=Number(head.dataset.wafer),chosen=box(),whole=chosen&&chosen[0]===0&&chosen[2]===rows.length-1&&inside(chosen,0,at);
    const [from,end]=spanOf(blockOf(at));
    const [first,last]=whole&&!event.shiftKey?[Math.max(from,chosen[1]),Math.min(end,chosen[3])]:[at,at];
    return press(event,'wafer',{first,last,grab:at-first,name:titleOf(waferAt(first).lot)+' '+lotWafer(waferAt(first).wafer)+(last>first?' + '+(last-first):'')});
  }
  if(lot)return press(event,'head',{name:lot.dataset.lot,label:titleOf(lot.dataset.lot)});
  if(!cell)return;
  // The column comes from the pointer, because a block reaches over several cells.
  const row=Number(cell.dataset.row),column=target(event).column??Number(cell.dataset.column),name=rows[row].values[column];
  if(event.shiftKey&&state.area&&!name)return press(event,'cells',{row:state.area.r0,column:state.area.c0}),select(state.area.r0,state.area.c0,row,column);
  if(!name||event.shiftKey||event.altKey)return press(event,'cells',{row,column}),select(row,column);
  const [first,last]=blockAt(rows[row].values,column),area=[row,first,row,last],edge=event.target.closest('.split-edge');
  if(edge)return press(event,'edge',{area,name,side:edge.dataset.side});
  // Wafers selected inside the block are dragged without the rest of it.
  const chosen=box(),own=chosen&&chosen[0]===row&&chosen[2]===row&&chosen[1]>=first&&chosen[3]<=last&&inside(chosen,row,column)?chosen:area;
  press(event,'block',{area:own,whole:area,name,grab:column-own[1]});
}
part('modules').onpointerdown=pressTable;
part('parts').addEventListener('pointerdown',event=>{
  const chip=event.target.closest('[data-kind]');
  if(!event.button&&chip)press(event,chip.dataset.kind,{name:chip.dataset.name,layer:chip.dataset.layer,label:chip.textContent.slice(1)});
});
const labelled=new Set(['recipe','layer','lot','block','row','head','wafer']);
const copies=event=>event.ctrlKey||event.metaKey;
function follow(event){
  if(!drag.moved){
    if(Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<5)return;
    drag.moved=true;
    document.body.classList.add('split-dragging');
  }
  const kind=kinds[drag.kind];
  const at=target(event);
  mark.hidden=true;
  drag.to=null;
  if(!at.trash)kind.over(at,copies(event));
  part('trash').classList.toggle('split-hot',!!at.trash&&labelled.has(drag.kind));
  if(labelled.has(drag.kind)){
    const tone=drag.kind==='recipe'||drag.kind==='block'?toneOf(drag.name):null;
    float.textContent=(copies(event)&&['block','row','head','wafer'].includes(drag.kind)?'Copy ':'')+(drag.label??drag.name);
    Object.assign(float.style,{left:event.clientX+14+'px',top:event.clientY+12+'px',background:tone?.[0]??'#fff',borderColor:tone?.[1]??'#5d7487'});
    float.hidden=false;
  }
}
// While the pointer rests near the border, the sheet or the page moves along.
function creep(){
  if(!drag?.moved||!drag.last_)return;
  const event=drag.last_,{clientX:x,clientY:y}=event,scroll=part('modules').querySelector('.split-scroll'),view=scroll.getBoundingClientRect(),corner=sheet()?.querySelector('.split-corner').getBoundingClientRect().right??0;
  const old=[scroll.scrollLeft,scrollY];
  if(y>view.top&&y<view.bottom&&drag.kind!=='row'&&drag.kind!=='layer')scroll.scrollLeft+=x>view.right-34&&x<view.right+30?18:x>corner-20&&x<corner+22?-18:0;
  if(y>innerHeight-24)scrollBy(0,14);
  else if(y<70)scrollBy(0,-14);
  if(old[0]!==scroll.scrollLeft||old[1]!==scrollY)follow(event);
}
setInterval(creep,40);
function release(){
  document.body.classList.remove('split-dragging');
  part('trash').classList.remove('split-hot');
  float.hidden=mark.hidden=true;
}
addEventListener('pointermove',event=>{
  if(!drag)return;
  if(!event.buttons){drag=null;release();return;}
  drag.last_=event;
  follow(event);
});
addEventListener('pointerup',event=>{
  if(!drag)return;
  const at=target(event),{moved,kind}=drag;
  release();
  try{
    if(moved)kinds[kind].drop(at,copies(event));
    else kinds[kind].click(event);
  }finally{drag=null;}
});
addEventListener('pointercancel',()=>{if(drag){drag=null;release();}});
// Ctrl turns a move into a copy also while the pointer rests, Escape cancels.
for(const type of ['keydown','keyup'])addEventListener(type,event=>{
  if(!drag?.moved)return;
  if(event.key==='Escape'){drag=null;release();event.stopPropagation();event.preventDefault();}
  else if(['Control','Meta'].includes(event.key)&&drag.last_){
    const {clientX,clientY}=drag.last_;
    follow({clientX,clientY,ctrlKey:type==='keydown',metaKey:false});
  }
},true);
part('modules').ondblclick=event=>{
  if(event.target===handle){
    const area=box();
    repeat(area,[area[0],area[1],area[2],spanOf(blockOf(area[3]))[1]]);
  }else if(event.target.closest('td[data-column]')&&!state.edit&&state.area){
    const {r0}=state.area,values=grid()[r0].values,column=target(event).column;
    if(column!=null&&values[column]){const [first,last]=blockAt(values,column);select(r0,first,r0,last);};
    startEdit(false);
    input.focus();
    input.select();
  }
};

// Right mouse button: rename, copy and the other steps of the part under the pointer.
let closeMenu=()=>{};
function openMenu(event,title,items){
  event.preventDefault();
  closeMenu();
  const menu=el('div',null,'map-menu split-menu'),x=event.clientX,y=event.clientY;
  menu.setAttribute('role','menu');
  menu.append(el('b',title));
  for(const [text,run,off] of items.filter(Boolean)){
    const item=button(text,'',()=>{closeMenu();run({clientX:x,clientY:y,preventDefault(){}});},'');
    item.disabled=!!off;
    item.setAttribute('role','menuitem');
    menu.append(item);
  }
  document.body.append(menu);
  menu.style.left=Math.max(8,Math.min(x,innerWidth-menu.offsetWidth-8))+'px';
  menu.style.top=Math.max(8,Math.min(y,innerHeight-menu.offsetHeight-8))+'px';
  const outside=press=>{if(!menu.contains(press.target))closeMenu();},keys=press=>{
    const all=[...menu.querySelectorAll('button:enabled')],move={ArrowDown:1,ArrowUp:-1}[press.key];
    if(move){press.preventDefault();all[(all.indexOf(document.activeElement)+move+all.length)%all.length].focus();}
    else if(['Escape','Tab'].includes(press.key)){press.preventDefault();closeMenu();}
  };
  addEventListener('pointerdown',outside,true);
  menu.addEventListener('keydown',keys);
  closeMenu=()=>{
    menu.remove();
    removeEventListener('pointerdown',outside,true);
    for(const name of ['blur','resize'])removeEventListener(name,closeMenu);
    closeMenu=()=>{};
  };
  for(const name of ['blur','resize'])addEventListener(name,closeMenu);
  menu.querySelector('button:enabled')?.focus({preventScroll:true});
}
function menuCopy(){
  const text=copiedText();
  navigator.clipboard?.writeText(text).catch(()=>{});
  input.focus({preventScroll:true});
  status('Copied. Right-click a wafer and choose Paste.');
}
const menuPaste=()=>['Paste',()=>pasteRows(state.clip),!state.clip];
function typeName(everywhere){
  input.focus({preventScroll:true});
  startEdit(false,everywhere);
  input.select();
}
function lotMenu(event,lot,node){
  const inTable=state.open.includes(lot);
  openMenu(event,titled(lot),[
    ['Rename',()=>askLot(lot,node())],
    ['Copy to Lot…',again=>openMenu(again,'Copy '+titleOf(lot)+' to',lots().filter(other=>other!==lot).map(other=>[titleOf(other),()=>copyLot(lot,other)])),!inTable||!filled(lot)||lots().length<2],
    inTable?['Order wafers by number',()=>resetOrder([lot]),!state.orders[lot]]:null,
    inTable?['Clear recipes',()=>{const [first,last]=spanOf(state.open.indexOf(lot));change(layers=>{for(const row of layers)row.values.fill('',first,last+1);});},!filled(lot)]:null,
    inTable?['Remove wafers without test data'+(untested(lot).length?' ('+untested(lot).length+')':''),()=>removeWafers(untested(lot).map(wafer=>({lot,wafer}))),!untested(lot).length]:null,
    inTable&&state.removed[lot]?['Bring back removed wafers…',again=>removedMenu(again,lot)]:null,
    inTable?['Take out of the table',()=>hideLot(lot)]:['Add to the table',()=>showLot(lot,state.open.length)],
  ]);
}
// The steps that leave wafers out, in the menu and in the bar above the table.
function waferSteps(picked){
  const masked=picked.every(({lot,wafer})=>isMasked(lot,wafer));
  return [[masked?'Compare again':'Exclude from comparison',()=>maskWafers(picked,!masked)],[picked.length>1?'Remove wafers':'Remove wafer',()=>removeWafers(picked)]];
}
part('modules').oncontextmenu=event=>{
  if(event.target===input&&state.edit||event.target.closest('.split-ask')||!sheet())return;
  endEdit(true);
  const rows=grid(),grip=event.target.closest('.split-layer'),head=event.target.closest('th[data-wafer]'),lot=event.target.closest('.split-lot'),cell=event.target.closest('td[data-column]');
  if(grip){
    const r=Number(grip.closest('tr').dataset.row);
    return openMenu(event,rows[r].name,[
      ['Rename',()=>{const field=sheet().querySelector('tr[data-row="'+r+'"] .split-name');field.focus();field.select();}],
      ['Group wafers by recipe',()=>groupWafers(r),!rows[r].values.some(Boolean)],
      ['Order wafers by number',()=>resetOrder(state.open),!reordered().length],
      ['Copy as new layer',()=>duplicateLayer(r,r+1)],
      ['Remove',()=>change(layers=>{layers.splice(r,1);})],
    ]);
  }
  if(lot)return lotMenu(event,lot.dataset.lot,()=>sheet().querySelector('.split-lot[data-lot="'+CSS.escape(lot.dataset.lot)+'"] b'));
  if(head&&!rows.length){
    const own=[waferAt(Number(head.dataset.wafer))];
    return openMenu(event,pickedText(own),waferSteps(own));
  }
  if(head){
    const at=Number(head.dataset.wafer),chosen=box();
    if(!chosen||chosen[0]!==0||chosen[2]!==rows.length-1||!inside(chosen,0,at))select(0,at,layerLimit,at);
    const [,first,,last]=box();
    return openMenu(event,titleOf(waferAt(first).lot)+' '+lotWafer(waferAt(first).wafer)+(last>first?' + '+(last-first):''),[
      ['Copy recipes of all layers',menuCopy],menuPaste(),['Clear recipes',()=>fillArea('')],...waferSteps(wafersIn(first,last))]);
  }
  if(!cell)return;
  const r=Number(cell.dataset.row),c=target(event).column??Number(cell.dataset.column),name=rows[r].values[c],chosen=box();
  if(!chosen||!inside(chosen,r,c)||chosen[0]===chosen[2]&&chosen[1]===chosen[3]){
    if(name){const [first,last]=blockAt(rows[r].values,c);select(r,first,r,last);}
    else select(r,c);
  }
  const area=box(),used=new Set();
  eachCell(area,(row,column)=>{if(rows[row].values[column])used.add(rows[row].values[column]);});
  const one=used.size===1?[...used][0]:null;
  openMenu(event,one??(used.size?used.size+' recipes':'Empty'),[
    [used.size?'Rename here':'Type recipe',()=>typeName(null)],
    one&&area[0]===area[2]?['Rename in this layer, all Lots',()=>typeName({name:one,layer:rows[r].name})]:null,
    used.size?['Copy',menuCopy]:null,
    // On a block, the copy starts at the wafer under the pointer.
    ['Paste',()=>{if(name&&String(area)===String([r,blockAt(rows[r].values,c)[0],r,blockAt(rows[r].values,c)[1]]))select(r,c);pasteRows(state.clip);},!state.clip],
    one?['Fill Lot',()=>{
      const [first]=spanOf(blockOf(area[1])),[,last]=spanOf(blockOf(area[3]));
      fillArea(one,[area[0],first,area[2],last]);
      select(area[0],first,area[2],last);
    }]:null,
    used.size?['Delete',()=>fillArea('')]:null,
  ]);
};
part('parts').oncontextmenu=event=>{
  const node=event.target.closest('[data-kind]');
  if(!node)return;
  const {kind,name,layer}=node.dataset;
  if(kind==='lot')lotMenu(event,name,()=>node);
  else if(kind==='recipe')openMenu(event,name,[
    [layer?'Rename in this layer, all Lots':'Rename',()=>askName(node,name,'Recipe name',next=>renameRecipe(name,next,layer))],
    ['Copy as new recipe',()=>record(()=>{
      let number=2;
      const own=()=>name.slice(0,textLimit-4)+' '+number;
      while(has(state.recipes,own()))number++;
      const next=own();
      state.recipes=[...state.recipes,next];
      if(layer)setBranch(layer,branchOf(layer).toSpliced(branchOf(layer).indexOf(name)+1,0,next));
    })],
    ['Remove',()=>removeRecipe(name,layer)],
  ]);
  else openMenu(event,name,[
    ['Rename',()=>askName(node,name,'Layer name',next=>renameLayerName(name,next))],
    ['New recipe',()=>{state.folded.delete(name);paintParts();part('tree').querySelector('.split-branch[data-name="'+CSS.escape(name)+'"] .split-new').click();}],
    ['Add to the table',()=>placeLayer(name,grid().length),grid().some(row=>same(row.name,name))],
    ['Remove',()=>removeLayerName(name)],
  ]);
};

function paintArea(focus){
  for(const block of part('modules').querySelectorAll('.split-chosen'))block.classList.remove('split-chosen');
  const area=box(),rows=grid(),bar=part('bar');
  if(!area||!sheet()||area[2]>=rows.length||area[3]>=columns()){
    state.area=null;
    input.remove();
    range.hidden=true;
    range.remove();
    handle.remove();
    bar.replaceChildren();
    return;
  }
  const {r0,c0}=state.area,active=cellAt(r0,c0),name=rows[area[0]].values[area[1]],block=name?blockAt(rows[area[0]].values,area[1]):null;
  const exact=block&&area[0]===area[2]&&block[0]===area[1]&&block[1]===area[3];
  if(input.parentNode!==active)active.append(input);
  frame(range,area);
  range.classList.toggle('split-exact',!!exact);
  if(exact){cellAt(area[0],area[1]).querySelector('.split-block').classList.add('split-chosen');handle.remove();}
  else range.append(handle);
  const from=waferAt(area[1]),to=waferAt(area[3]),used=new Set();
  eachCell(area,(r,c)=>{if(rows[r].values[c])used.add(rows[r].values[c]);});
  const text=waferText(area[1],to.lot===from.lot?area[3]:area[1]),short=text.split(',').length>4?(area[3]-area[1]+1)+' wafers':text;
  const place=(area[0]===area[2]?rows[area[0]].name:(area[2]-area[0]+1)+' layers')+' · '+titleOf(from.lot)+' '+(to.lot!==from.lot?lotWafer(from.wafer)+' – '+titleOf(to.lot)+' '+lotWafer(to.wafer):short);
  const keep=run=>()=>{run();input.focus({preventScroll:true});};
  bar.replaceChildren(el('b',place),el('span',used.size===1?[...used][0]:used.size?used.size+' recipes':'Empty'),
    button(used.size?'Rename':'Type recipe','Type another recipe for these wafers',()=>{input.focus({preventScroll:true});startEdit(false);input.select();},'secondary'));
  if(used.size===1)bar.append(button('Fill Lot','Use this recipe on all wafers of the Lot',keep(()=>{
    const [first]=spanOf(blockOf(area[1])),[,end]=spanOf(blockOf(area[3]));
    fillArea([...used][0],[area[0],first,area[2],end]);
    select(area[0],first,area[2],end);
  }),'secondary'));
  if(area[0]===area[2]&&rows[area[0]].values.some(Boolean))bar.append(button('Group wafers','Bring the wafers with the same recipe in '+rows[area[0]].name+' together',()=>groupWafers(area[0]),'secondary'));
  if(used.size)bar.append(button('Delete','Empty these cells',keep(()=>fillArea('')),'secondary'));
  // Whole columns are wafers.
  if(area[0]===0&&area[2]===rows.length-1)for(const [text,run] of waferSteps(wafersIn(area[1],area[3])))
    bar.append(button(text,text.startsWith('Remove')?'Take these wafers out of the table. Their recipes come back with them.':text==='Compare again'?'Use these wafers in the comparison again':'Keep these wafers in the table, but leave them out of every comparison, such as wafers with trouble in the line',run,'secondary'));
  if(!focus)return;
  input.focus({preventScroll:true});
  if(drag)return;
  // Keep the active cell clear of the fixed layer column.
  const scroll=sheet().parentNode,view=scroll.getBoundingClientRect(),own=active.getBoundingClientRect(),fixed=sheet().querySelector('.split-corner').offsetWidth;
  if(own.left<view.left+fixed)scroll.scrollLeft-=view.left+fixed-own.left+4;
  else if(own.right>view.right)scroll.scrollLeft+=own.right-view.right+4;
}

// Brings the wafers with the same recipe in this layer together, in every Lot shown. Wafers without one go last.
function groupWafers(row){
  const {values}=grid()[row];
  if(!record(()=>state.open.forEach((lot,block)=>{
    const own=values.slice(startOf(block),startOf(block+1)),rank=value=>value?own.indexOf(value):wafers;
    setOrder(lot,orderOf(lot).map((wafer,place)=>[wafer,rank(own[place])]).sort((a,b)=>a[1]-b[1]).map(([wafer])=>wafer));
  })))status('The wafers are already grouped by '+grid()[row].name+'.');
  select(row,0,row,columns());
}
const resetOrder=list=>record(()=>{for(const lot of list)setOrder(lot,byNumber);});
const reordered=()=>state.open.filter(lot=>state.orders[lot]);

function renameLayer(row,field){
  const rows=grid(),old=rows[row].name,name=clean(field.value);
  if(!name||rows.some((other,number)=>number!==row&&same(other.name,name))){
    field.value=old;
    status(name?'Key layer '+name+' is already in this table.':'A key layer needs a name.',true);
    return;
  }
  field.value=name;
  record(()=>{
    for(const lot of state.open)state.tables.set(lot,layersOf(lot).map(own=>same(own.name,old)?{...own,name}:own));
    if(!usedIn(own=>same(own.name,old)).length)renamePart(old,name);
  });
}
function renamePart(old,name){
  const own=branchOf(old),other=same(old,name)?[]:branchOf(name),rest=Object.entries(state.branches).filter(([layer])=>!same(layer,old)&&!same(layer,name));
  state.layers=state.layers.filter(entry=>same(entry,old)||!same(entry,name)).map(entry=>same(entry,old)?name:entry);
  state.branches={...Object.fromEntries(rest),[name]:[...own,...other.filter(recipe=>!has(own,recipe))]};
}
// A layer that is not in the table is renamed in every Lot that has it.
function renameLayerName(old,name){
  if(!name||name===old)return paintParts();
  if(!same(old,name)&&has(state.layers,name)){paintParts();return status('Key layer '+name+' already exists.',true);}
  record(()=>{
    renamePart(old,name);
    for(const [lot,layers] of state.tables)state.tables.set(lot,layers.map(row=>same(row.name,old)?{...row,name}:row));
  });
}
function renameLot(lot,name){
  if(name===null||name===titleOf(lot))return paint();
  if(name&&lots().some(other=>other!==lot&&(same(titleOf(other),name)||same(other,name)))){paint();return status('Lot name '+name+' is already in use.',true);}
  if(!record(()=>{
    state.labels={...state.labels};
    if(name&&name!==lot)state.labels[lot]=name;
    else delete state.labels[lot];
  }))paint();
}
function askLot(lot,node){
  askName(node,titleOf(lot),'Lot name',name=>renameLot(lot,name),lotNameLimit);
}
function roomForLayer(){
  if(!state.open.length)status('Drag a Lot into the table first.',true);
  else if(grid().length>=layerLimit)status('A split table can have up to '+layerLimit+' key layers.',true);
  else return true;
  return false;
}
function placeLayer(name,at){
  const row=grid().findIndex(other=>same(other.name,name));
  if(row>=0)change(layers=>{const [own]=layers.splice(row,1);layers.splice(at>row?at-1:at,0,own);});
  else if(roomForLayer())change(layers=>{layers.splice(at,0,{name,values:blank()});});
}
// Named in the parts. Without a Lot in the table it waits there.
function newLayer(name){
  if(!name)return paintParts();
  if(has(state.layers,name)){paintParts();return status('Key layer '+name+' already exists.',true);}
  if(state.open.length&&grid().length<layerLimit)placeLayer(name,grid().length);
  else record(()=>{state.layers=[...state.layers,name];});
}
function addLayer(){
  if(!roomForLayer())return;
  change(layers=>{layers.push({name:freeName(layers),values:blank()});});
  const field=part('modules').querySelector('tbody tr:last-child .split-name');
  field.focus();
  field.select();
}
function duplicateLayer(row,at){
  if(roomForLayer())change(rows=>{rows.splice(at,0,{name:freeName(rows,rows[row].name.slice(0,textLimit-4)),values:[...rows[row].values]});});
}
const showLot=(lot,at)=>record(()=>{state.open=state.open.filter(other=>other!==lot).toSpliced(at,0,lot);});
const hideLot=lot=>record(()=>{state.open=state.open.filter(other=>other!==lot);});
// Empty layers of the copied Lot leave the other Lot as it is.
function copyLot(from,to){
  if(from===to)return;
  let replaced=0,copied=0;
  record(()=>{
    if(!state.open.includes(to))state.open=[...state.open,to];
    if(filled(from))setOrder(to,fullOrder(from));
    // By wafer number, because the Lots can have different wafers.
    const both=byNumber.filter(wafer=>!isRemoved(from,wafer)&&!isRemoved(to,wafer));
    const next=grid().map(({name})=>{
      const [own,old]=[from,to].map(lot=>layersOf(lot).find(row=>same(row.name,name))?.values??Array(wafers).fill(''));
      if(!both.some(wafer=>own[wafer-1]))return {name,values:[...old]};
      copied++;
      if(both.some(wafer=>old[wafer-1]))replaced++;
      return {name,values:old.map((value,at)=>both.includes(at+1)?own[at]:value)};
    });
    if(copied)state.tables.set(to,next);
  });
  part('copied').textContent=copied?titleOf(from)+' copied to '+titleOf(to)+(replaced?' · '+replaced+' key layer'+(replaced===1?'':'s')+' replaced':'')+'. Undo reverts it.':titleOf(from)+' has no recipes to copy.';
}
const usedIn=test=>lots().filter(lot=>layersOf(lot).some(test));
// A Lot may use the part without being shown in the table, so removing it there takes a second click.
function askEverywhere(text,used,name,run){
  status(text+' in '+used.map(titleOf).join(', ')+'. ',true);
  part('status').append(button('Remove everywhere','Also remove '+name+' from the split table of '+used.map(titleOf).join(', '),()=>{
    run();
    part('copied').textContent=name+' removed, also from '+used.map(titleOf).join(', ')+'. Undo reverts it.';
  },'secondary'));
}
function removeRecipe(name,layer,everywhere=false){
  const used=usedIn(row=>same(row.name,layer??'')&&has(row.values,name));
  if(used.length&&!everywhere)return askEverywhere(name+' is still used at '+layer,used,name,()=>removeRecipe(name,layer,true));
  record(()=>{
    for(const lot of used)state.tables.set(lot,layersOf(lot).map(row=>same(row.name,layer??'')?{...row,values:row.values.map(value=>same(value,name)?'':value)}:row));
    if(layer)setBranch(layer,branchOf(layer).filter(other=>!same(other,name)));
    dropLoose([name]);
  });
}
function removeLayerName(name,everywhere=false){
  const used=usedIn(row=>same(row.name,name)&&row.values.some(Boolean));
  if(used.length&&!everywhere)return askEverywhere(name+' still has recipes',used,name,()=>removeLayerName(name,true));
  record(()=>{
    const own=branchOf(name);
    state.layers=state.layers.filter(other=>!same(other,name));
    state.branches=Object.fromEntries(Object.entries(state.branches).filter(([layer])=>!same(layer,name)));
    dropLoose(own);
    for(const [lot,layers] of [...state.tables]){
      const left=layers.filter(row=>!same(row.name,name));
      if(left.length===layers.length)continue;
      if(left.length)state.tables.set(lot,left);
      else state.tables.delete(lot);
    }
  });
}
// Renames a recipe of one layer in every Lot, also in those that are not shown. Another layer keeps its own recipe of that name.
function renameRecipe(old,typed,layer){
  if(!typed||typed===old)return paintParts();
  const spelling=same(old,typed),name=spelling?typed:spelled(typed);
  if(!spelling&&has(layer?branchOf(layer):state.recipes,name)){paintParts();return status('Recipe '+name+' already exists'+(layer?' at '+layer:'')+'.',true);}
  const swap=other=>same(other,old)?name:other;
  record(()=>{
    for(const [lot,layers] of state.tables)state.tables.set(lot,layers.map(row=>spelling||same(row.name,layer??'')?{name:row.name,values:row.values.map(swap)}:row));
    for(const own of Object.keys(state.branches))if(spelling||same(own,layer??''))setBranch(own,branchOf(own).map(swap));
    // The new name takes over the place, and so the color, unless the old one is still used elsewhere.
    if(!inBranch(old)||spelling)state.recipes=has(state.recipes,name)&&!spelling?state.recipes.filter(other=>!same(other,old)):state.recipes.map(swap);
    else if(!has(state.recipes,name))state.recipes=[...state.recipes,name];
  });
}
function askName(place,value,label,done,most=textLimit){
  const field=el('input',null,'split-ask');
  let open=true;
  Object.assign(field,{type:'text',value,maxLength:most,spellcheck:false,placeholder:label});
  field.setAttribute('aria-label',label);
  const finish=keep=>{if(!open)return;open=false;done(keep?clean(field.value):null);};
  field.onblur=()=>finish(true);
  field.onkeydown=event=>{
    if(event.isComposing)return;
    if(event.key==='Enter')finish(true);
    else if(event.key==='Escape')finish(false);
  };
  place.replaceWith(field);
  field.focus();
  field.select();
}
function chip(kind,name,title,fill,border){
  const node=el('div',null,'split-chip split-'+kind);
  Object.assign(node.dataset,{kind,name});
  node.title=title;
  Object.assign(node.style,{background:fill,borderColor:border});
  node.append(el('i','⠿'),el('span',kind==='lot'?titleOf(name):name));
  return node;
}
const recipeChip=(name,layer)=>{
  const node=chip('recipe',name,name+'\nDrag it onto a wafer, or select wafers and click it. Right-click to rename or copy it.',...toneOf(name));
  if(layer)node.dataset.layer=layer;
  return node;
};
function newRecipe(layer,name){
  if(!name)return paintParts();
  if(has(branchOf(layer),name)){paintParts();return status('Recipe '+name+' already exists at '+layer+'.',true);}
  record(()=>{
    const own=spelled(name);
    if(!has(state.recipes,own))state.recipes=[...state.recipes,own];
    addToBranch(layer,own);
  });
}
const keepFolded=()=>pageStore.set('studio.splitFolded',JSON.stringify([...state.folded]));
function fold(names,shut){
  for(const name of names)state.folded[shut?'add':'delete'](name);
  keepFolded();
  paintParts();
}
const lotsFolded='*lots';
// One layer with its recipes below. Folded, only the layer and the number of recipes stay.
function branch(name,head,recipes,layer){
  const node=el('section',null,'split-branch'),top=el('div'),shut=state.folded.has(name),toggle=button(shut?'▸':'▾',shut?'Show the recipes':'Hide the recipes',()=>fold([name],!shut),'split-fold');
  node.dataset.name=name;
  toggle.setAttribute('aria-expanded',String(!shut));
  toggle.setAttribute('aria-label','Recipes of '+(layer??'no layer'));
  const count=el('small',String(recipes.length));
  count.title=recipes.join(', ')||'No recipes yet';
  top.append(toggle,head,count);
  node.append(top);
  if(!shut){
    const list=el('div',null,'split-chips');
    list.append(...recipes.map(recipe=>recipeChip(recipe,layer)));
    if(layer)list.append(button('+ New','Add a recipe to '+layer,event=>askName(event.currentTarget,'','Recipe name',recipe=>newRecipe(layer,recipe)),'split-new'));
    node.append(list);
  }
  return node;
}
function paintParts(){
  const shown=grid(),all=lots(),loose=state.recipes.filter(name=>!inBranch(name)),noLayer='*none';
  const order=[...shown.map(row=>layerPart(row.name)),...state.layers.filter(name=>!shown.some(row=>same(row.name,name)))];
  const nodes=order.map(name=>{
    const placed=shown.some(row=>same(row.name,name)),head=chip('layer',name,name+(placed?'\nDrag it to another place in the table. Click selects its row.':'\nNot in the table. Drag it between the layers, or click to add it at the end.'),'#f3f7fa','#8aa0b2');
    head.classList.toggle('split-unused',!placed);
    return branch(name,head,branchOf(name),name);
  });
  if(loose.length)nodes.push(branch(noLayer,el('b','No layer yet'),loose));
  const names=[...order,...(loose.length?[noLayer]:[])],open=names.some(name=>!state.folded.has(name)),lotsShut=state.folded.has(lotsFolded);
  part('tree').replaceChildren(...nodes,button('+ New layer','Add a layer',event=>askName(event.currentTarget,'','Layer name',newLayer),'split-new'));
  part('fold-all').hidden=names.length<2;
  part('fold-all').textContent=open?'Collapse all':'Expand all';
  part('fold-all').onclick=()=>fold(names,open);
  part('fold-lots').textContent=lotsShut?'Show':'Hide';
  part('fold-lots').onclick=()=>fold([lotsFolded],!lotsShut);
  part('lots').hidden=part('new').hidden=lotsShut;
  part('lots').replaceChildren(...all.filter(lot=>!state.open.includes(lot)).map(lot=>
    chip('lot',lot,titled(lot)+(filled(lot)?' · '+filled(lot)+' key layers with recipes':'')+'\nDrag it into the table, or click to add it on the right.',lotColor(lot),lotColor(lot))));
}
const titled=lot=>titleOf(lot)+(titleOf(lot)===lot?'':' (Lot ID '+lot+')');
function lotHead(lot){
  const cell=el('th',null,'split-lot'),line=el('div'),name=el('b',titleOf(lot));
  cell.colSpan=orderOf(lot).length;
  cell.dataset.lot=lot;
  cell.style.setProperty('--accent',lotColor(lot));
  cell.title=titled(lot)+keyNames('\nDrag to another place. With Ctrl, drag onto another Lot to copy all recipes. Click selects the Lot, right-click opens its menu.');
  line.append(el('i','⠿'),name);
  if(state.removed[lot]){
    const back=button('−'+state.removed[lot].length,'Removed: '+numbersText(state.removed[lot])+'\nClick to bring wafers back.',event=>removedMenu(event,lot),'split-back');
    back.setAttribute('aria-label',state.removed[lot].length+' wafers removed from '+titleOf(lot)+'. Bring wafers back');
    line.append(back);
  }
  cell.append(line);
  return cell;
}
function paintCompact(){
  part('modules').classList.toggle('split-compact',state.compact);
  part('compact').textContent=state.compact?'Expand':'Collapse';
  part('compact').title=state.compact?'Show the rows in full height':'Make the rows thin. Every layer and block stays in view.';
}
part('compact').onclick=()=>{
  state.compact=!state.compact;
  pageStore.set('studio.splitCompact',state.compact?'1':'');
  paintCompact();
  if(state.area&&sheet())paintArea(false);
};
function drawTable(){
  const layers=grid(),table=el('table',null,'split-table'),top=table.createTHead().insertRow(),head=table.tHead.insertRow(),body=table.createTBody();
  const corner=el('th',null,'split-corner');
  corner.rowSpan=2;
  corner.append(el('div','Key layer'));
  top.append(corner,...state.open.map(lotHead));
  table.style.minWidth=184+columns()*41+'px';
  state.open.forEach((lot,block)=>{
    const have=testedIn(lot),start=startOf(block);
    orderOf(lot).forEach((wafer,place)=>{
      const cell=el('th');
      cell.append(el('div',lotWafer(wafer)));
      cell.dataset.wafer=start+place;
      if(isMasked(lot,wafer))cell.classList.add('split-masked');
      if(!have.has(wafer))cell.classList.add('split-nodata');
      if(!place&&block)cell.classList.add('split-first');
      cell.title=titleOf(lot)+' '+lotWafer(wafer)+(have.has(wafer)?'':' · no test data in the Database')+(isMasked(lot,wafer)?' · excluded from the comparison':'')+keyNames('\nRight-click to exclude or remove it. Drag to another place in the Lot, its recipes go along. With Ctrl they are copied to another wafer.');
      head.append(cell);
    });
  });
  const starts=new Set(state.open.map((_,block)=>startOf(block))),shownWafers=columns()?wafersIn(0,columns()-1):[];
  layers.forEach((row,r)=>{
    const line=body.insertRow(),label=el('th'),field=el('input',null,'split-name'),frame=el('div',null,'split-layer');
    line.dataset.row=r;
    Object.assign(field,{type:'text',value:row.name,maxLength:textLimit,spellcheck:false,title:row.name});
    field.setAttribute('aria-label','Key layer '+(r+1));
    field.setAttribute('list','split-layers');
    field.onchange=()=>renameLayer(r,field);
    field.onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();field.blur();select(r,0);}};
    frame.title=keyNames('Drag to another place. With Ctrl it is copied.');
    frame.append(el('i','⠿','split-grip'),field,button('⧉','Duplicate this key layer',()=>duplicateLayer(r,r+1)),
      button('✕','Remove this key layer from all Lots shown here',()=>change(rows=>{rows.splice(r,1);})));
    label.append(frame);
    line.append(label);
    row.values.forEach((value,c)=>{
      const cell=line.insertCell();
      cell.dataset.row=r;
      cell.dataset.column=c;
      if(c&&starts.has(c))cell.classList.add('split-first');
      if(isMasked(shownWafers[c].lot,shownWafers[c].wafer))cell.classList.add('split-masked');
      if(!value||blockAt(row.values,c)[0]!==c)return;
      const last=blockAt(row.values,c)[1],size=last-c+1,block=el('div',null,'split-block'+(size===1?' split-single':'')),{lot}=waferAt(c),[fill,border]=toneOf(value);
      Object.assign(block.style,{width:'calc('+size*100+'% + '+(size-1)+'px - 4px)',background:fill,borderColor:border});
      block.title=row.name+' · '+titleOf(lot)+' '+waferText(c,last)+(size>1?' ('+size+' wafers)':'')+'\n'+value;
      block.append(el('span',value));
      for(const side of ['left','right']){const edge=el('i',null,'split-edge');edge.dataset.side=side;block.append(edge);}
      cell.append(block);
    });
  });
  return table;
}
function counts(row){
  const found=new Map();
  for(const value of row.values)if(value)found.set(value,(found.get(value)??0)+1);
  return found;
}
function paint(){
  const place=part('modules').querySelector('.split-scroll')?.scrollLeft??0,shown=state.open;
  part('undo').disabled=!state.done.length;
  part('redo').disabled=!state.undone.length;
  for(const [id,names] of [['layers',state.layers],['values',state.recipes]])
    part(id).replaceChildren(...names.map(name=>{const item=el('option');item.value=name;return item;}));
  for(const node of [input,range,handle,mark])node.remove();
  paintParts();
  const scroll=el('div',null,'split-scroll');
  if(shown.length){
    const inner=el('div',null,'split-sheet');
    inner.append(drawTable());
    inner.style.minWidth=inner.firstChild.style.minWidth;
    scroll.append(inner);
  }else scroll.append(el('p','Drag a Lot here to start.','split-empty'));
  part('modules').replaceChildren(scroll);
  scroll.scrollLeft=place;
  const ready=shown.some(lot=>Object.values(state.archive[lot]??{}).some(list=>list.length));
  part('export').disabled=!ready||!grid().length;
  part('export').title=ready||!shown.length?'Save this table as Excel':'These Lots have no test data in the Database yet';
  part('copied').textContent='';
  paintArea(document.activeElement===document.body);
  queueCompare();
}
function exportTable(){
  const shown=state.open,ready=shown.filter(lot=>Object.values(state.archive[lot]??{}).some(list=>list.length));
  const rows=[['Lot',...shown.flatMap(lot=>orderOf(lot).map(()=>titleOf(lot))),''],['Key layer',...shown.flatMap(lot=>orderOf(lot).map(wafer=>lotWafer(wafer)+(isMasked(lot,wafer)?' (excluded)':''))),'Recipes'],...grid().map(row=>
    [{v:row.name,bold:true},...row.values.map(value=>value?{v:value,fill:toneOf(value)[0]}:''),[...counts(row)].map(([value,count])=>value+' · '+count).join(', ')])];
  return saveTables([{name:'Split Table',title:'Split Table '+shown.map(titleOf).join(', '),heads:2,fixed:1,rows}],
    {lot_scopes:ready.map(lot=>{const [version,list]=Object.entries(state.archive[lot]).filter(([,own])=>own.length).at(-1);return {lot_key:lot,version:version||null,wafers:list};}),
      category:'Split Analysis',item:'Split Table',filename:'Split Table'});
}
part('undo').onclick=undo;
part('redo').onclick=redo;
for(const name of ['undo','redo'])part(name).title=keyNames(part(name).title);
part('add-layer').onclick=addLayer;
part('export').onclick=safe(async()=>{part('export').disabled=true;try{await exportTable();}finally{part('export').disabled=false;}});
part('new').onsubmit=event=>{
  event.preventDefault();
  const lot=lotPrefix(part('new-lot').value);
  part('new-lot').value='';
  if(lot&&!state.open.includes(lot))showLot(lot,state.open.length);
};
// The frames follow when the window gets wider or narrower.
addEventListener('resize',()=>{if(s.page==='split'&&state.area&&sheet())paintArea(false);});

// Compare Conditions: one reading of the wafers of the opened Lots, by the recipes of their key layers.
// Every reading is better when it is lower.
const measures={
  vmin:{name:'Vmin',lower:'Lower Vmin',higher:'Higher Vmin',none:'No Vmin',item:'Monitor',pick:'Select a Monitor to compare its Vmin.'},
  isb:{name:'ISB',lower:'Lower ISB',higher:'Higher ISB',none:'No reading',item:'ISB test',pick:'Select an ISB test.'},
  monitor:{name:'Monitor fail bits',lower:'Fewer fail chips',higher:'More fail chips',none:'No reading',item:'Monitor test',pick:'Select a Monitor test. Low voltages show the most.'},
  function:{name:'Function fail bits',lower:'Fewer fail chips',higher:'More fail chips',none:'No reading',item:'Function test',pick:'Select a Function test. TNO598 ends Scan, TNO785 ends March.'},
};
// tree: all readings as the Recipe Tree. whole: all readings side by side, otherwise the one chosen in measure.
const compared={whole:true,tree:false,measure:'vmin',names:[],views:new Map(),opened:null,wafers:[],ranked:true,picked:{},items:new Map(),impact:null,catalog:null,cells:new Map(),references:new Map(),layer:null,result:null,groups:[],revision:0,timer:0};
const cmp=id=>document.getElementById('split-cmp-'+id),every=id=>document.getElementById('split-all-'+id);
const shortName=name=>name.replace(/\s+Monitor\s*$/i,'');
const fewText=value=>(value*100).toFixed(value&&value<.1?1:0)+'%';
const measure=()=>measures[compared.measure];
const isVmin=()=>compared.measure==='vmin',isCurrent=()=>compared.measure==='isb';
const chanceText=value=>value<.001?'< 0.1%':(value*100).toFixed(1)+'%';
const signed=value=>(value>0?'+':value<0?'−':'')+Math.abs(value).toFixed(2);
const openLots=()=>state.open.filter(lot=>layersOf(lot).length);
const bitCount=()=>Number(cmp('bits').value);
const openRuns=()=>(compared.catalog?.sources??[]).filter(row=>openLots().includes(lotPrefix(row.lot)));
function compareStatus(text,error=false){
  cmp('status').textContent=text;
  cmp('status').classList.toggle('vm-error',error);
}
const noRuns=()=>openRuns().some(row=>row.scope===cmp('scope').value)?'All wafers with test data are excluded or removed.':'The opened Lots have no test data in the Database yet.';
// The newest run of every wafer in this stage, without the excluded and removed ones.
function comparedRuns(){
  const newest=new Map();
  for(const row of openRuns().filter(row=>row.scope===cmp('scope').value&&isCompared(lotPrefix(row.lot),Number(row.wafer)))){
    const key=lotPrefix(row.lot)+'#'+Number(row.wafer);
    if(!newest.has(key)||newest.get(key).id<row.id)newest.set(key,row);
  }
  return [...newest.values()].sort((a,b)=>numericOrder(lotPrefix(a.lot),lotPrefix(b.lot))||a.wafer-b.wafer);
}
function fillChoices(){
  const names=[];
  for(const lot of openLots())for(const row of layersOf(lot))if(row.values.some((value,at)=>value&&isCompared(lot,at+1))&&!names.some(name=>same(name,row.name)))names.push(row.name);
  compared.names=names;
  cmp('left').textContent=leftOutText();
  cmp('left').hidden=!cmp('left').textContent;
  const scopes=[...new Set(openRuns().map(row=>row.scope))].sort(numericOrder);
  lotOptions(cmp('scope'),scopes.map(name=>[name,stageMenuText(name)]),cmp('scope').value);
}
function showReading(key,item){
  const tree=key==='tree';
  if(tree)key='';
  if(key){
    compared.picked[compared.measure]=cmp('monitor').value;
    compared.measure=key;
    cmp('monitor').value='';
    cmp('matters').value='';
    if(item)compared.picked[key]=item;
  }
  compared.whole=!key;
  compared.tree=tree;
  pageStore.set('studio.splitView',tree?'tree':key?'one':'all');
  // The other view is shorter while it loads. The card keeps its height until then, so the page does not jump.
  const card=cmp('card'),below=card.getBoundingClientRect().top>=62;
  card.style.minHeight=card.offsetHeight+'px';
  paintMeasures();
  if(!below)card.scrollIntoView({block:'start'});
  const held=compared.held={};
  void updateBoth().finally(()=>{if(compared.held===held)card.style.minHeight='';});
}
function paintMeasures(){
  const {whole,tree}=compared;
  cmp('measure').replaceChildren(...[['','All Readings'],['tree','Recipe Tree'],...Object.entries(measures).map(([key,{name}])=>[key,name])].map(([key,name])=>{
    const on=key==='tree'?tree:key?!whole&&key===compared.measure:whole&&!tree,item=button(name,key==='tree'?'From a recipe to the fails and causes it brings':key?'Compare '+name:'Every recipe against several readings at once',()=>showReading(key),on?'active':'');
    item.setAttribute('aria-pressed',String(on));
    return item;
  }));
  every('view').hidden=!whole;
  document.getElementById('recipe-tree').hidden=!tree;
  cmp('monitor').parentElement.hidden=cmp('add').hidden=whole;
  cmp('status').hidden=whole;
  cmp('item-name').textContent=measure().item;
  cmp('bits-name').textContent=isVmin()?'Vmin(FBC1) =':'Fail chip: more than';
  cmp('bits').parentElement.hidden=whole||isCurrent();
}
// The Monitors, or the tests of the measure in the groups of the Flow.
async function fillItems(runs){
  const select=cmp('monitor'),chosen=select.value||compared.picked[compared.measure]||'',first='Select an item';
  if(isVmin())fillItemMenu(select,(compared.catalog.monitors[runs[0].version]??[]).map(name=>({value:name,group:'Monitor sweeps',text:shortName(name)})),chosen,first);
  else{
    const key=runs.map(row=>row.id).join();
    if(!compared.items.has(key))compared.items.set(key,await api('split-items',{ids:runs.map(row=>row.id)}));
    const flow=s.generalSaved?.[testVersionLabel(runs[0].version)],entries=new Map((flow?.rows??[]).map(row=>[Number(row.tno),row])),catOf=testCats(flow),afm=afmSections(flow),kind=isCurrent()?'CURRENT':'FBC';
    fillItemMenu(select,groupedItems(compared.items.get(key)[compared.measure].filter(([,tno])=>inItemIndex(kind,kind,catOf(tno,kind)))
      .map(([group,tno,name])=>({...itemMenuRow(tno,entries.get(tno)??{name},kind,afm),value:tno,name,title:[name,group].filter(Boolean).join('\n')}))),chosen,first);
  }
}
const itemText=()=>isVmin()?shortName(cmp('monitor').value):cmp('monitor').selectedOptions[0]?.dataset.name??'';
// Place of a chip on the voltage ladder: 0 below the lowest step or no fail, 1 the lowest step, one above the highest step when that fails.
function placeOf([,,kind,voltage],voltages){
  if(kind==='vmin')return voltages.indexOf(voltage)+1;
  return {'no-fail':0,below:0,upper:voltages.length+1}[kind]??null;
}
const placeText=(place,voltages)=>place===0?'≤'+voltText(voltages[0]):place>voltages.length?'>'+voltText(voltages.at(-1)):voltText(voltages[place-1]);
const voltText=value=>value.toFixed(2);
const reached=(places,share)=>places.length?places[Math.max(0,Math.ceil(places.length*share-1e-9)-1)]:null;
const average=list=>list.length?list.reduce((a,b)=>a+b,0)/list.length:null;

function queueCompare(){
  clearTimeout(compared.timer);
  compared.timer=setTimeout(updateBoth,250);
}
// The level of a wafer: mean voltage step of its chips, their median ISB, or the percentage of chips with more fail bits than allowed.
const chosenReading=()=>({measure:compared.measure,item:cmp('monitor').value,bits:isCurrent()?0:bitCount()});
const keyOf=(row,{measure,item,bits}=chosenReading())=>[row.id,measure,item,bits].join('|');
async function readWafers(rows,reading=chosenReading()){
  const {measure,item,bits}=reading,ids=rows.map(row=>row.id),byId=new Map(rows.map(row=>[row.id,keyOf(row,reading)])),current=measure==='isb';
  if(measure==='vmin'){
    const {maps}=await api('vmin-report',{ids,monitors:[item],bits});
    return maps.map(map=>{
      const places=map.cells.map(cell=>placeOf(cell,map.voltages)).filter(place=>place!==null).sort((a,b)=>a-b);
      return [byId.get(map.source),{voltages:map.voltages,places,unknown:map.cells.filter(cell=>cell[2]==='uncertain').length,level:average(places)}];
    });
  }
  const {wafers:found}=await api('split-readings',{ids,measure,tno:Number(item)});
  return found.map(({source,values,left})=>[byId.get(source),{places:values,unknown:left,
    level:!values.length?null:current?reached(values,.5):values.filter(value=>value>bits).length/values.length*100}]);
}
async function updateCompare(){
  const token=++compared.revision,old=()=>token!==compared.revision;
  try{
    fillChoices();
    cmp('card').hidden=!compared.names.length;
    cmp('body').hidden=true;
    compared.result=compared.impact=null;
    if(!compared.names.length||!compared.catalog||compared.whole)return;
    const runs=comparedRuns();
    if(!runs.length)return compareStatus(noRuns());
    await fillItems(runs);
    if(old())return;
    if(!cmp('monitor').value)return compareStatus(measure().pick);
    if(!Number.isInteger(bitCount())||bitCount()<0||bitCount()>1000000)return compareStatus('Enter a whole number of bits from 0 to 1,000,000.',true);
    const missing=runs.filter(row=>!compared.cells.has(keyOf(row)));
    for(let i=0;i<missing.length;i+=5){
      compareStatus('Reading '+measure().name+'… '+i+' / '+missing.length+' wafers');
      const found=await readWafers(missing.slice(i,i+5));
      if(old())return;
      for(const [key,cell] of found)compared.cells.set(key,cell);
    }
    await state.saving;
    const wafers=runs.map(row=>({row,lot:lotPrefix(row.lot),wafer:Number(row.wafer),...compared.cells.get(keyOf(row))}));
    const impact=await api('split-impact',{wafers:levelsOf(wafers),references:Object.fromEntries(compared.references)});
    if(old())return;
    Object.assign(compared,{voltages:wafers[0].voltages,impact,runs,wafers});
    compared.views.clear();
    // The first time, the layer with the largest impact is open. After that the choice stays.
    compared.opened??=new Set([(impact.effects.find(entry=>['lower','higher'].includes(entry.result))?.layer??compared.names[0]).toLowerCase()]);
    cmp('body').hidden=false;
    compareStatus('');
    paintImpact();
    paintPanels();
  }catch(error){if(!old())compareStatus(error.message,true);}
}

const levelsOf=wafers=>wafers.map(({lot,wafer,level})=>({lot,wafer,level}));
// One panel per key layer. Closed, it still shows the effect and the result of its recipes. Several can be open.
const isOpen=layer=>compared.opened.has(layer.toLowerCase());
function paintPanels(){
  const {effects,layers}=compared.impact,rank=name=>{const at=layers.findIndex(row=>same(row[0],name));return at<0?layers.length:at;},tones=layerColors();
  const names=[...compared.names].sort((a,b)=>rank(a)-rank(b)||numericOrder(a,b));
  cmp('panels').replaceChildren(...names.map(name=>{
    const panel=el('section',null,'split-panel'),head=el('button',null,'split-panel-head'),body=el('div',null,'split-panel-body'),mark=el('i'),sum=el('span',null,'split-panel-sum'),share=layers.find(row=>same(row[0],name));
    panel.dataset.layer=name;
    head.type='button';
    head.title='Show or hide the comparison of '+name;
    head.onclick=()=>openPanel(name,!isOpen(name));
    mark.style.background=tones.get(share?.[0])??'';
    for(const entry of effects.filter(entry=>same(entry.layer,name))){
      const item=el('span');
      item.dataset.result=entry.result;
      item.title=impactTitle(entry);
      item.append(recipePill(entry.recipe),el('b',entry.effect===undefined?impactResults()[entry.result]:effectText(entry.effect)));
      sum.append(item);
    }
    if(!sum.children.length)sum.append(el('small','Nothing to rank: one recipe per Lot'));
    head.append(el('span','▸','split-panel-arrow'),mark,el('b',name),sum,el('small',share?'explains '+percentText(share[1]):''));
    body.hidden=true;
    panel.append(head,body);
    return panel;
  }));
  for(const name of names)if(isOpen(name))void showPanel(name);
  paintFold();
}
const panelOf=name=>[...cmp('panels').children].find(panel=>same(panel.dataset.layer,name));
function paintFold(){
  const open=compared.names.some(isOpen);
  cmp('fold-all').textContent=open?'Collapse all':'Expand all';
  cmp('fold-all').onclick=()=>{for(const name of compared.names)openPanel(name,!open);};
  for(const panel of cmp('panels').children)panel.firstChild.setAttribute('aria-expanded',String(isOpen(panel.dataset.layer)));
  for(const row of cmp('rank').querySelectorAll('.split-rank-row'))row.setAttribute('aria-pressed',String(isOpen(row.dataset.layer)));
}
function openPanel(name,open){
  compared.opened[open?'add':'delete'](name.toLowerCase());
  paintFold();
  if(open)return showPanel(name);
  panelOf(name).lastChild.hidden=true;
}
async function showPanel(name){
  const token=compared.revision,{wafers}=compared,body=panelOf(name).lastChild,key=name.toLowerCase();
  try{
    if(!compared.views.has(key)){
      const result=await api('split-compare',{layer:name,reference:compared.references.get(key)??null,wafers:levelsOf(wafers)});
      if(token!==compared.revision)return;
      compared.views.set(key,{layer:name,result,groups:result.conditions.map(entry=>{
        const own=entry.wafers.map(([lot,wafer])=>wafers.find(item=>item.lot===lot&&item.wafer===wafer)).filter(item=>item.level!==null||item.unknown),places=own.flatMap(item=>item.places).sort((a,b)=>a-b);
        return {...entry,own,places,unknown:own.reduce((sum,item)=>sum+item.unknown,0)};
      }).filter(entry=>entry.own.length)});
      paintCompare(body,compared.views.get(key));
    }
    body.hidden=!isOpen(name);
  }catch(error){if(token===compared.revision)compareStatus(error.message,true);}
}
// The texts, charts and files below are made for the panel chosen here.
const focusView=({layer,result,groups})=>Object.assign(compared,{layer,result,groups});

// Impact Ranking: the effect of every recipe with the Lots and all other layers held constant.
const layerTones=['#5b8def','#f0a13a','#3fb59b','#c86fc9','#e2697a','#8a7bea','#7fae3e','#4fb3d9'];
const percentText=value=>(value*100).toFixed(value>0&&value<.0995?1:0)+'%';
const relativeText=(value,base)=>base>0&&!isVmin()?signedBy(value/base*100,Math.abs(value/base)<.0995?1:0)+'%':'';
const signedBy=(value,digits)=>(value>0?'+':value<0?'−':'')+nfmt.format(Number(Math.abs(value).toFixed(digits)));
const unit=()=>isVmin()?'steps':isCurrent()?'µA':'points';
const effectText=value=>isVmin()?signed(value):signedBy(value,1);
const impactResults=()=>({lower:measure().lower,higher:measure().higher,unclear:'No clear impact','few-wafers':'Too few wafers','not-separable':'Cannot be separated'});
function impactTitle(entry){
  if(entry.result==='not-separable')return entry.with.length?'Always changes together with '+entry.with.join(', ')+', so its own effect cannot be told.':'Its wafers do not differ inside a Lot, or always change together with other layers.';
  return entry.wafers+' wafers · 95% range '+effectText(entry.low)+' to '+effectText(entry.high)+' '+unit()+(entry.chance===undefined?'. At least 3 wafers are needed.':' · chance '+chanceText(entry.chance)+(entry.reach?'\nA difference of '+effectText(entry.reach).replace(/^\+/,'±')+' '+unit()+' is found in 4 of 5 cases with these wafers.':''));
}
// What an unclear result means for a difference that matters: ruled out, or how many wafers would show it.
const matters=()=>{const value=Number(cmp('matters').value);return value>0?value:null;};
function mattersText({result,low,high,reach,wafers:count}){
  const least=matters();
  if(result!=='unclear'||!least||!reach)return '';
  if(low>-least&&high<least)return '±'+nfmt.format(least)+' ruled out';
  // The range shrinks with the square root of the wafers.
  const need=Math.ceil(count*(reach/least)**2);
  return need<=count?'±'+nfmt.format(least)+' not ruled out':'±'+nfmt.format(least)+' needs about '+nfmt.format(need)+' wafers';
}
// The pairs of recipes that were tested for a joint effect, for the Excel files.
const jointSheet=(note,lists)=>({name:'Act together',title:'Recipes that do more or less together than the sum of their effects',note,heads:1,
  rows:[['Reading','Unit','Recipe','With recipe','First alone','Second alone','Together','Wafers with both','Chance','Result'],
    ...lists.flatMap(([name,unitName,entries])=>(entries??[]).map(({pair,alone,together,wafers,chance,result})=>[name,unitName,...pair.map(own=>own.layer+' '+own.recipe),
      ...[...alone,together].map(value=>({v:value,places:2})),wafers,chanceText(chance),result==='unclear'?'Effects add up':'Act together']))]});
function paintImpact(){
  const {effects,layers,single,used,unknown,base,free}=compared.impact,ready=!!layers.length,best=effects.find(entry=>['lower','higher'].includes(entry.result));
  cmp('impact').hidden=!ready;
  cmp('impact-none').hidden=ready;
  if(!ready){
    cmp('impact-none').textContent=effects.length||free!==undefined?'The impact ranking needs more wafers: '+used+' can be used for '+(new Set(effects.map(entry=>entry.layer)).size||'these')+' layers.':'The impact ranking needs a key layer with two recipes in the same Lot.';
    return;
  }
  const lead=cmp('lead');
  lead.replaceChildren(el('small',best?'Largest impact':'Impact'));
  if(best){
    lead.append(el('b',best.layer),recipePill(best.recipe),el('strong',effectText(best.effect)+' '+unit(),'split-text-'+best.result));
    const relative=relativeText(best.effect,base);
    if(relative)lead.append(el('span',relative));
  }else lead.append(el('b','No recipe with a clear impact'));
  // What the layers explain of the differences between wafers of a Lot.
  const rest=Math.max(0,1-layers.reduce((sum,row)=>sum+row[1],0)),bar=el('div',null,'split-share'),keys=el('div',null,'split-share-keys');
  const tones=layerColors();
  for(const [name,share] of [...layers,['Not explained',rest]]){
    const part=el('i'),key=el('span'),mark=el('i');
    part.style.flexGrow=share;
    part.hidden=share<.001;
    part.style.background=mark.style.background=tones.get(name)??'';
    part.title=name+' · '+percentText(share);
    key.append(mark,name,el('b',percentText(share)));
    bar.append(part);
    keys.append(key);
  }
  cmp('share').replaceChildren(bar,keys);
  const widest=Math.max(...effects.flatMap(entry=>entry.low===undefined?[]:[Math.abs(entry.low),Math.abs(entry.high)]))||1,at=value=>50+Math.max(-1,Math.min(1,value/widest))*48;
  cmp('rank').replaceChildren(el('div',null,'split-rank-head'),...effects.map((entry,number)=>{
    const row=el('button',null,'split-rank-row'),track=el('span',null,'split-track'),name=el('span',null,'split-rank-name'),value=el('span',null,'split-rank-value'),mark=el('i');
    row.type='button';
    row.title=impactTitle(entry)+'\nClick to open '+entry.layer+' below.';
    Object.assign(row.dataset,{result:entry.result,layer:entry.layer});
    row.onclick=safe(async()=>{
      await openPanel(entry.layer,true);
      panelOf(entry.layer).scrollIntoView({block:'nearest'});
    });
    mark.style.background=tones.get(entry.layer);
    name.append(mark,el('b',entry.layer),recipePill(entry.recipe),el('small','vs '+entry.reference));
    if(entry.effect!==undefined){
      const from=at(Math.min(0,entry.effect)),to=at(Math.max(0,entry.effect)),fill=el('i',null,'split-track-fill'),range=el('i',null,'split-track-range');
      Object.assign(fill.style,{left:from+'%',width:Math.max(.4,to-from)+'%'});
      Object.assign(range.style,{left:at(entry.low)+'%',width:at(entry.high)-at(entry.low)+'%'});
      track.append(fill,range);
      value.append(el('b',effectText(entry.effect)),...(relativeText(entry.effect,base)?[el('small',relativeText(entry.effect,base))]:[]));
    }else value.append(el('b','—'));
    const verdict=el('span',null,'split-rank-verdict'),hint=mattersText(entry);
    verdict.append(el('span',impactResults()[entry.result],'split-badge'),...(hint?[el('small',hint)]:[]));
    row.append(el('span',String(number+1),'split-rank-number'),name,track,value,verdict);
    return row;
  }));
  cmp('rank').firstChild.append(...['','Recipe','Better  ·  Worse','Effect ('+unit()+')','Result'].map(text=>el('span',text)));
  const {interactions=[],untested=0}=compared.impact,joint=interactions.filter(entry=>entry.result!=='unclear');
  cmp('joint').replaceChildren(...(joint.length?[el('h5','Recipes that act together'),jointNote(joint,effectText,unit())]:[]));
  cmp('matters-unit').textContent=unit();
  const notes=[used+' wafers compared inside their Lot.'];
  if(untested)notes.push(untested+(untested===1?' pair':' pairs')+' of recipes with too few wafers to see a joint effect.');
  if(unknown)notes.push(unknown+' without a recipe at every layer left out.');
  if(single.length)notes.push('Only one recipe: '+single.join(', ')+'.');
  cmp('impact-note').textContent=notes.join(' ');
}
const layerColors=()=>new Map([...new Set(compared.impact.effects.map(entry=>entry.layer))].sort(numericOrder).map((name,number)=>[name,layerTones[number%layerTones.length]]));
function recipePill(name){
  const pill=el('span',name,'split-pill'),[fill,border]=toneOf(name);
  Object.assign(pill.style,{background:fill,borderColor:border});
  return pill;
}
const outcomeName=result=>({reference:'Reference',lower:measure().lower,higher:measure().higher,unclear:'No clear difference','few-wafers':'Too few wafers','no-shared-lot':'Not in the same Lot','no-data':measure().none})[result];
function outcomeText(entry){
  const {reference}=compared.result;
  switch(entry.result){
    case 'reference':return 'The other conditions are compared with this one.';
    case 'few-wafers':return 'With '+entry.used.join(' and ')+' wafers, no difference can be told from chance. At least 4 wafers on each side are needed.';
    case 'no-shared-lot':return 'No Lot has wafers of both '+entry.name+' and '+reference+', so a difference may come from the Lots.';
    case 'no-data':return 'One of the sides has no chip with a reading.';
    default:return entry.used.join(' and ')+' wafers compared inside '+entry.lots.map(titleOf).join(', ')+'. A difference this large has a chance of '+chanceText(entry.chance).replace('< ','under ')+' without any real difference.';
  }
}
const numberText=value=>nfmt.format(Number(value.toFixed(1)));
function compareRows(){
  const {voltages}=compared,base=average(compared.groups[0].own.map(item=>item.level).filter(level=>level!==null));
  return compared.groups.map(entry=>{
    const {places,unknown,shift}=entry,total=places.length+unknown,over=places.filter(value=>value>bitCount()).length;
    const own=isVmin()?[places.length,unknown?unknown+' ('+fewText(unknown/total)+')':0,...[.5,.9].map(share=>places.length?placeText(reached(places,share),voltages):'—'),shift===undefined?'—':signed(shift)]:
      [places.length,...(isCurrent()?[.5,.9].map(share=>places.length?numberText(reached(places,share)):'—'):[unknown,places.length?over+' ('+percentText(over/places.length)+')':'—',places.length?numberText(average(places)):'—']),
        shift===undefined?'—':signedBy(shift,1)+(relativeText(shift,base)&&isCurrent()?' ('+relativeText(shift,base)+')':'')];
    return {entry,cells:[entry.name,entry.own.length,...own,entry.chance===undefined?'—':chanceText(entry.chance),outcomeName(entry.result),(entry.mixed??[]).join(', ')||'—']};
  });
}
const compareHeads=()=>['Condition','Wafers',...(isVmin()?['Chips judged','Cannot judge','50% of chips (V)','90% of chips (V)','Shift (steps)']:
  isCurrent()?['Chips','50% of chips (µA)','90% of chips (µA)','Shift (µA)']:['Chips','DC fail, left out','Fail chips','Fail bits per chip','Shift (points)']),'Chance','Result','Also changes'];
const ruleText=()=>isVmin()?'Vmin(FBC1) = '+bitCount()+' bit':isCurrent()?'median per wafer':'chips with more than '+bitCount()+' fail bit'+(bitCount()===1?'':'s');
const lotsText=()=>[...new Set(compared.runs.map(row=>titleOf(lotPrefix(row.lot))))].join(', ');
const impactNote=()=>withLeftOut(measure().name+' · '+itemText()+' · '+ruleText()+' · '+cmp('scope').value+' · '+lotsText());
const compareNote=()=>withLeftOut(compared.layer+' · '+itemText()+' · '+ruleText()+' · '+cmp('scope').value+' · '+[...new Set(compared.groups.flatMap(entry=>entry.own.map(item=>titleOf(item.lot))))].join(', '));
const conditionTone=name=>toneOf(name)[0];
function paintCompare(place,view){
  focusView(view);
  const {groups,result,layer}=compared,table=el('table',null,'split-result'),head=table.createTHead().insertRow(),body=table.createTBody();
  if(!groups.length)return place.replaceChildren(el('p','None of the wafers with a recipe of '+layer+' has test data in this stage.','hint'));
  const reference=el('select'),label=el('label','Reference '),tools=el('span',null,'vm-exports'),line=el('div',null,'vm-map-heading'),chart=el('div',null,'split-scroll split-cmp-chart'),notes=el('ul',null,'split-cmp-remarks'),look=el('div',null,'split-cmp-look'),scroll=el('div',null,'split-scroll');
  options(reference,Object.fromEntries(groups.map(entry=>[entry.name,entry.name])),result.reference);
  reference.onchange=()=>{compared.references.set(layer.toLowerCase(),reference.value);updateBoth();};
  label.append(reference);
  tools.append(label,...compareExports(view,chart));
  line.append(el('p',compareNote()),tools);
  const heads=compareHeads();
  for(const text of heads)head.append(el('th',text));
  for(const {entry,cells} of compareRows()){
    const row=body.insertRow();
    cells.forEach((text,number)=>{
      const cell=el(number?'td':'th',number?text:null);
      if(!number){const key=el('span',text);key.style.background=conditionTone(entry.name);cell.append(key);}
      if(number===heads.length-2){cell.className='split-'+entry.result;cell.title=outcomeText(entry);}
      if(number===heads.length-1&&entry.mixed?.length){cell.className='split-mixed';cell.title='These key layers also differ between the compared wafers, so the difference may come from them.';}
      row.append(cell);
    });
  }
  scroll.append(table);
  const remarks=groups.filter(entry=>entry.result!=='reference').map(entry=>entry.name+': '+outcomeName(entry.result)+'. '+outcomeText(entry)+
    (entry.mixed?.length?' '+entry.mixed.join(', ')+' also change'+(entry.mixed.length===1?'s':'')+' between these wafers, so the difference may come from there.':''));
  // Chips without a verdict usually have many fail bits, so leaving them out makes a condition look better.
  if(isVmin())for(const entry of groups){
    const share=entry.unknown/(entry.places.length+entry.unknown||1);
    if(share>.05)remarks.push(entry.name+': '+fewText(share)+' of the chips cannot be judged, because their Fail Address list is incomplete. They usually have many fail bits, so this condition may look better than it is.');
  }
  if(groups.length===1)remarks.push('Only one condition of '+layer+' has test data, so there is nothing to compare.');
  notes.append(...remarks.map(text=>el('li',text)));
  chart.append(isVmin()?compareChart():numberChart());
  look.append(chart,notes);
  place.replaceChildren(line,scroll,look);
}
// Wafers of nearly the same level stand side by side.
function waferDots(add,own,middle,y,about,condition){
  const placed=[],known=lots();
  for(const item of [...own].sort((a,b)=>a.level-b.level)){
    let turn=0;
    const at=()=>middle+(turn%2?1:-1)*Math.ceil(turn/2)*11;
    while(placed.some(other=>Math.hypot(other.x-at(),other.y-y(item.level))<10.5))turn++;
    placed.push({x:at(),y:y(item.level),item});
  }
  for(const {x,y:height,item} of placed)add('circle',{cx:x,cy:height,r:5,fill:lotTone(known.indexOf(item.lot)),stroke:'#fff','stroke-width':1.3}).append(
    exportSvgNode('title',{},titleOf(item.lot)+' '+lotWafer(item.wafer)+' · '+condition+'\n'+about(item)));
}
function conditionFoot(add,entry,middle,across,low){
  const label=entry.name.length>across/8?entry.name.slice(0,Math.floor(across/8)-1)+'…':entry.name;
  add('text',{x:middle,y:low+20,fill:'#17334b','font-size':13,'font-weight':700,'text-anchor':'middle'},label).append(exportSvgNode('title',{},entry.name));
  add('text',{x:middle,y:low+37,fill:'#48657b','text-anchor':'middle'},entry.own.length+(entry.own.length===1?' wafer':' wafers')+' · '+nfmt.format(entry.places.length)+' chips');
  add('text',{x:middle,y:low+54,fill:{lower:'#1257c9',higher:'#c22f28'}[entry.result]??'#48657b','font-weight':700,'text-anchor':'middle'},outcomeName(entry.result));
}
function lotLegend(add,used,left,height){
  const known=lots();
  if(used.length>1){
    let x=left+6;
    for(const lot of used){
      add('circle',{cx:x,cy:height-10,r:5,fill:lotTone(known.indexOf(lot))});
      add('text',{x:x+10,y:height-6,fill:'#27445e'},titleOf(lot));
      x+=36+titleOf(lot).length*8;
    }
  }
}
// Rounded numbers for an axis that covers low to high.
function ticksOf(low,high){
  const raw=(high-low||1)/6,power=10**Math.floor(Math.log10(raw)),step=[1,2,2.5,5,10].find(own=>own*power>=raw-1e-12)*power,first=Math.floor(low/step+1e-9);
  return Array.from({length:Math.max(2,Math.ceil(high/step-1e-9)-first+1)},(_,number)=>Number(((first+number)*step).toPrecision(12)));
}
// ISB: the box holds the middle half of the chips, its line 5% to 95%. Fail bits: the bar is the mean of the wafers. Dots are wafers.
function numberChart(){
  const {groups}=compared,current=isCurrent(),left=78,top=16,high=340;
  const levels=entry=>entry.own.filter(item=>item.level!==null),chips=groups.map(entry=>current&&entry.places.length?[.05,.25,.5,.75,.95].map(share=>reached(entry.places,share)):null);
  const all=[...groups.flatMap(entry=>levels(entry).map(item=>item.level)),...chips.flatMap(own=>own??[])],ticks=ticksOf(current?Math.min(...all):0,Math.max(...all,current?-Infinity:1));
  const across=Math.max(150,Math.min(300,1000/groups.length)),width=left+groups.length*across+10,used=[...new Set(groups.flatMap(entry=>entry.own.map(item=>item.lot)))],height=top+high+(used.length>1?86:62);
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+width+' '+height,width,height,'font-family':'Segoe UI, Microsoft JhengHei, sans-serif','font-size':12});
  const add=(tag,values,text)=>{const node=exportSvgNode(tag,values,text);svg.append(node);return node;};
  const y=value=>top+high-(value-ticks[0])/(ticks.at(-1)-ticks[0])*high,title=current?'ISB (µA)':'Chips with more than '+bitCount()+' fail bits (%)';
  svg.setAttribute('role','img');
  svg.setAttribute('aria-label',measure().name+' of the conditions of '+compared.layer);
  add('rect',{x:0,y:0,width,height,fill:'#fff'});
  for(const tick of ticks){
    add('line',{x1:left,x2:width-10,y1:y(tick),y2:y(tick),stroke:'#e6edf2'});
    add('text',{x:left-8,y:y(tick)+4,fill:'#27445e','font-weight':650,'text-anchor':'end'},nfmt.format(tick));
  }
  add('text',{x:16,y:top+high/2,fill:'#27445e','font-size':13,'font-weight':700,'text-anchor':'middle',transform:'rotate(-90 16 '+(top+high/2)+')'},title);
  add('rect',{x:left,y:top,width:width-left-10,height:high,fill:'none',stroke:'#cbd8e1'});
  const base=average(levels(groups[0]).map(item=>item.level));
  groups.forEach((entry,number)=>{
    const middle=left+(number+.5)*across,half=across*.27,tone=conditionTone(entry.name),own=levels(entry),mean=average(own.map(item=>item.level)),box=chips[number];
    if(number)add('line',{x1:left+number*across,x2:left+number*across,y1:top,y2:top+high,stroke:'#dbe5ec'});
    if(box){
      add('line',{x1:middle,x2:middle,y1:y(box[0]),y2:y(box[4]),stroke:'#8aa0b2','stroke-width':1.4});
      for(const end of [box[0],box[4]])add('line',{x1:middle-half*.3,x2:middle+half*.3,y1:y(end),y2:y(end),stroke:'#8aa0b2','stroke-width':1.4});
      add('rect',{x:middle-half,y:y(box[3]),width:half*2,height:Math.max(1,y(box[1])-y(box[3])),rx:9,fill:tone,stroke:'#8aa0b2','stroke-width':.8}).append(
        exportSvgNode('title',{},entry.name+'\n25% to 75% of chips: '+numberText(box[1])+' to '+numberText(box[3])+' µA\n5% to 95%: '+numberText(box[0])+' to '+numberText(box[4])+' µA'));
    }else if(!current&&mean)add('rect',{x:middle-half,y:y(mean),width:half*2,height:y(0)-y(mean),rx:Math.min(9,(y(0)-y(mean))/2),fill:tone,stroke:'#8aa0b2','stroke-width':.8}).append(exportSvgNode('title',{},entry.name+'\nMean of the wafers: '+numberText(mean)+'%'));
    waferDots(add,own,middle,y,item=>current?'Median '+numberText(item.level)+' µA · '+item.places.length+' chips':numberText(item.level)+'% of '+item.places.length+' chips · '+numberText(average(item.places))+' fail bits per chip',entry.name);
    if(mean!==null)add('line',{x1:middle-half-10,x2:middle+half+10,y1:y(mean),y2:y(mean),stroke:'#08182d','stroke-width':2.2});
    conditionFoot(add,entry,middle,across,top+high);
  });
  if(base!==null)add('line',{x1:left,x2:width-10,y1:y(base),y2:y(base),stroke:'#08182d','stroke-width':1,'stroke-dasharray':'5 4',opacity:.55});
  lotLegend(add,used,left,height);
  return svg;
}
// Bars: share of chips per voltage step. Dots: the mean step of every wafer. Line: mean of the wafers.
function compareChart(){
  const {groups,voltages}=compared,rows=voltages.length+2,step=Math.max(26,Math.min(40,Math.round(330/rows))),left=70,top=16,high=rows*step;
  const across=Math.max(150,Math.min(300,1000/groups.length)),width=left+groups.length*across+10,used=[...new Set(groups.flatMap(entry=>entry.own.map(item=>item.lot)))],height=top+high+(used.length>1?86:62);
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+width+' '+height,width,height,'font-family':'Segoe UI, Microsoft JhengHei, sans-serif','font-size':12});
  const add=(tag,values,text)=>{const node=exportSvgNode(tag,values,text);svg.append(node);return node;};
  const y=place=>top+high-(place+.5)*step;
  svg.setAttribute('role','img');
  svg.setAttribute('aria-label','Vmin of the conditions of '+compared.layer);
  add('rect',{x:0,y:0,width,height,fill:'#fff'});
  for(let place=0;place<rows;place++){
    if(place%2)add('rect',{x:left,y:y(place)-step/2,width:width-left-10,height:step,fill:'#f6f9fb'});
    add('text',{x:left-8,y:y(place)+4,fill:'#27445e','font-weight':650,'text-anchor':'end'},placeText(place,voltages));
  }
  add('text',{x:14,y:top+high/2,fill:'#27445e','font-size':13,'font-weight':700,'text-anchor':'middle',transform:'rotate(-90 14 '+(top+high/2)+')'},'Vmin (V)');
  add('rect',{x:left,y:top,width:width-left-10,height:high,fill:'none',stroke:'#cbd8e1'});
  const most=Math.max(...groups.flatMap(entry=>Array.from({length:rows},(_,place)=>entry.places.filter(own=>own===place).length/(entry.places.length||1))));
  const reference=groups[0],levels=entry=>entry.own.filter(item=>item.level!==null);
  const base=average(levels(reference).map(item=>item.level));
  groups.forEach((entry,number)=>{
    const middle=left+(number+.5)*across,half=across*.36,tone=conditionTone(entry.name);
    if(number)add('line',{x1:left+number*across,x2:left+number*across,y1:top,y2:top+high,stroke:'#dbe5ec'});
    for(let place=0;place<rows;place++){
      const count=entry.places.filter(own=>own===place).length;
      if(!count)continue;
      const wide=Math.max(2,count/entry.places.length/most*half*2);
      add('rect',{x:middle-wide/2,y:y(place)-step*.42,width:wide,height:step*.84,rx:2,fill:tone,stroke:'#8aa0b2','stroke-width':.8}).append(
        exportSvgNode('title',{},entry.name+' · '+placeText(place,voltages)+' V · '+nfmt.format(count)+' of '+nfmt.format(entry.places.length)+' chips ('+fewText(count/entry.places.length)+')'));
    }
    const own=levels(entry),mean=average(own.map(item=>item.level));
    waferDots(add,own,middle,y,item=>'Mean step '+item.level.toFixed(2)+' · 50% of chips '+placeText(reached(item.places,.5),voltages)+' V · '+item.places.length+' chips judged',entry.name);
    if(mean!==null)add('line',{x1:middle-half-6,x2:middle+half+6,y1:y(mean),y2:y(mean),stroke:'#08182d','stroke-width':2.2});
    conditionFoot(add,entry,middle,across,top+high);
  });
  if(base!==null)add('line',{x1:left,x2:width-10,y1:y(base),y2:y(base),stroke:'#08182d','stroke-width':1,'stroke-dasharray':'5 4',opacity:.55});
  lotLegend(add,used,left,height);
  return svg;
}
const compareScope=filename=>({lot_scopes:lotScopes(compared.groups.flatMap(entry=>entry.own.map(item=>item.row))),category:'Split Analysis',item:compared.layer,filename});
const itemFile=()=>(isVmin()?itemText():'TNO'+cmp('monitor').value)+(isCurrent()?'':' '+bitCount()+'bit');
const compareFile=()=>measure().name+' by '+compared.layer+' '+itemFile();
const compareExports=(view,chart)=>[...['svg','png'].map(format=>exportButton('Export '+format.toUpperCase(),'Save the chart as '+format.toUpperCase(),()=>{
  focusView(view);
  return exportPageImage(chart.firstChild,measure().name+' by '+compared.layer,compareNote(),compareScope(compareFile()),format);
})),
exportButton('Export Excel','Save the comparison and the numbers of every wafer',()=>{
  focusView(view);
  const {voltages}=compared,note=compareNote();
  const sheets=[
    {name:'Comparison',title:measure().name+' by '+compared.layer,note,heads:1,rows:[compareHeads(),...compareRows().map(({entry,cells})=>[{v:cells[0],fill:conditionTone(entry.name),bold:true},...cells.slice(1)])]},
    {name:'By wafer',title:measure().name+' by wafer',note:note+(isVmin()?' · Mean step: 0 is below the lowest voltage, 1 the lowest voltage':''),heads:1,
      rows:[['Condition','Lot','Wafer',...(isVmin()?['Chips judged','Cannot judge','50% of chips (V)','90% of chips (V)','Mean step']:isCurrent()?['Chips','Median (µA)','90% of chips (µA)']:['Chips','DC fail, left out','Fail chips (%)','Fail bits per chip'])],
      ...compared.groups.flatMap(entry=>entry.own.map(item=>{
        const {places,unknown,level}=item,number=(value,digits)=>value===null||value===undefined?'':{v:value,places:digits};
        return [{v:entry.name,fill:conditionTone(entry.name)},titleOf(item.lot),lotWafer(item.wafer),places.length,
          ...(isVmin()?[unknown,...[.5,.9].map(share=>places.length?placeText(reached(places,share),voltages):''),number(level,2)]:isCurrent()?[number(level,1),number(reached(places,.9),1)]:[unknown,number(level,1),number(average(places),1)])];
      }))]},
  ];
  if(isVmin())sheets.push({name:'Distribution',title:'Share of chips',note,heads:1,rows:[['Vmin (V)',...compared.groups.map(entry=>entry.name)],
    ...Array.from({length:voltages.length+2},(_,place)=>[placeText(place,voltages),...compared.groups.map(entry=>entry.places.length?{v:entry.places.filter(own=>own===place).length/entry.places.length,percent:true,places:1}:'')])]});
  return saveTables(sheets,compareScope(compareFile()));
})];
const impactScope=()=>({lot_scopes:lotScopes(compared.runs),category:'Split Analysis',item:'Impact Ranking',filename:'Impact on '+measure().name+' '+itemFile()});
cmp('impact-tools').append(...['svg','png'].map(format=>exportButton('Export '+format.toUpperCase(),'Save the ranking as '+format.toUpperCase(),()=>
  {
    // The picture shows the ranking without the frames of the open layers. It is drawn before the call returns.
    for(const row of cmp('rank').querySelectorAll('.split-rank-row'))row.setAttribute('aria-pressed','false');
    const saved=exportPageImage(cmp('impact-view'),'Impact on '+measure().name,impactNote(),impactScope(),format);
    paintFold();
    return saved;
  })),
exportButton('Export Excel','Save the ranking and the share of every layer',()=>{
  const {effects,layers,base}=compared.impact,number=value=>value===undefined?'':{v:value,places:2},results=impactResults(),note=impactNote()+' · '+cmp('impact-note').textContent;
  return saveTables([{name:'Impact Ranking',title:'Impact on '+measure().name,note,heads:1,rows:[['No.','Key layer','Recipe','Compared with','Wafers','Effect ('+unit()+')','Effect (%)','95% from','95% to','Chance','Result','Found in 4 of 5 cases from ('+unit()+')',...(matters()?['Difference that matters: '+nfmt.format(matters())+' '+unit()]:[])],
    ...effects.map((entry,place)=>[place+1,entry.layer,{v:entry.recipe,fill:conditionTone(entry.recipe)},entry.reference,entry.wafers,number(entry.effect),entry.effect===undefined?'':relativeText(entry.effect,base),number(entry.low),number(entry.high),entry.chance===undefined?'':chanceText(entry.chance),results[entry.result],number(entry.reach),...(matters()?[mattersText(entry)||'—']:[])])]},
  jointSheet(note,[[measure().name,unit(),compared.impact.interactions]]),
  {name:'Layers',title:'Share of the differences between wafers',note,heads:1,rows:[['Key layer','Share'],...[...layers,['Not explained',Math.max(0,1-layers.reduce((sum,row)=>sum+row[1],0))]].map(([name,share])=>[name,{v:share,percent:true,places:1}])]}],impactScope());
}));
paintMeasures();
cmp('matters').onchange=()=>{if(compared.impact)paintImpact();};
cmp('monitor').onchange=cmp('bits').onchange=()=>void updateCompare();
cmp('scope').onchange=()=>updateBoth();
// Folded, the line with the largest impact stays.
cmp('rank-fold').onclick=()=>{
  compared.ranked=!compared.ranked;
  cmp('rank-body').hidden=!compared.ranked;
  cmp('rank-fold').setAttribute('aria-expanded',String(compared.ranked));
};

// All Readings: every recipe against several readings at once, and how the readings go together.
const all={readings:null,wafers:[],result:null,pair:null,layer:null,revision:0};
const sameReading=(a,b)=>a.measure===b.measure&&a.item===b.item&&a.bits===b.bits;
const readingTitle=({measure,text})=>measures[measure].name+' · '+shortName(text);
const readingRule=({measure,bits})=>measure==='vmin'?bits+' bit':measure==='isb'?'median':'> '+bits+' bit';
const readingUnit=({measure})=>({vmin:'steps',isb:'µA'})[measure]??'points';
const readingAxis=reading=>readingTitle(reading)+' · '+({vmin:'mean step, '+readingRule(reading),isb:'median, µA'}[reading.measure]??'% of chips '+readingRule(reading));
const effectIn=({measure},value)=>measure==='vmin'?signed(value):signedBy(value,1);
const shareIn=({measure},value,base)=>measure==='isb'&&base>0?signedBy(value/base*100,Math.abs(value/base)<.0995?1:0)+'%':'';
const verdicts={'trade-off':'Trade-off',better:'Better',worse:'Worse',unclear:'No clear impact','not-judged':'Cannot be judged'};
const cellResults=reading=>({lower:measures[reading.measure].lower,higher:measures[reading.measure].higher,unclear:'No clear impact','few-wafers':'Too few wafers','not-separable':'Cannot be separated','no-data':'No reading to compare'});
function updateBoth(){
  return Promise.all([updateCompare(),updateAll()]);
}
function setReadings(readings){
  all.readings=readings;
  all.pair=null;
  pageStore.set('studio.splitReadings',readings?JSON.stringify(readings):'');
  void updateAll();
}
function savedReadings(){
  try{
    const saved=JSON.parse(pageStore.get('studio.splitReadings')||'null');
    return Array.isArray(saved)&&saved.length&&saved.every(row=>measures[row?.measure]&&typeof row.item==='string'&&typeof row.text==='string'&&Number.isInteger(row.bits))?saved:null;
  }catch{return null;}
}
function allStatus(text,error=false){
  every('status').textContent=text;
  every('status').classList.toggle('vm-error',error);
}
async function updateAll(){
  const token=++all.revision,old=()=>token!==all.revision;
  try{
    every('tools').hidden=every('body').hidden=true;
    all.result=null;
    if(!compared.whole||!compared.names.length||!compared.catalog)return;
    const runs=comparedRuns(),ids=runs.map(row=>row.id);
    every('picked').replaceChildren();
    if(!runs.length)return allStatus(noRuns());
    all.readings??=savedReadings()??(await api('split-overview-defaults',{ids})).readings;
    if(old())return;
    const readings=all.readings;
    paintPicked();
    if(!readings.length)return allStatus('Choose one reading above and add it with + All Readings.');
    for(const [number,reading] of readings.entries()){
      const missing=runs.filter(row=>!compared.cells.has(keyOf(row,reading)));
      for(let i=0;i<missing.length;i+=25){
        allStatus('Reading '+readingTitle(reading)+' · '+(number+1)+' of '+readings.length);
        const found=await readWafers(missing.slice(i,i+25),reading);
        if(old())return;
        for(const [key,cell] of found)compared.cells.set(key,cell);
      }
    }
    await state.saving;
    all.wafers=runs.map(row=>({row,lot:lotPrefix(row.lot),wafer:Number(row.wafer),levels:readings.map(reading=>compared.cells.get(keyOf(row,reading)).level)}));
    const result=await api('split-overview',{readings:readings.map((_,number)=>all.wafers.map(({lot,wafer,levels})=>({lot,wafer,level:levels[number]}))),references:Object.fromEntries(compared.references)});
    if(old())return;
    all.result=result;
    all.pair??=usualPair();
    allStatus('');
    if(compared.tree)return await followed.update(old);
    every('tools').hidden=every('body').hidden=false;
    paintAll();
  }catch(error){if(!old())allStatus(error.message,true);}
}
// The Recipe Tree starts from the readings and effects of All Readings.
const followed=recipeTree({all,button,shortName,signedBy,chanceText,readingTitle,readingRule,readingUnit,effectIn,cellResults,openReading,titleOf,
  references:()=>Object.fromEntries(compared.references),recipe:(lot,wafer,layer)=>layersOf(lot).find(row=>same(row.name,layer))?.values[wafer-1]||'',
  note:()=>allNote(),scope:filename=>({...allScope(filename),item:'Recipe Tree'})});
// Vmin against ISB is the usual trade-off.
function usualPair(){
  const at=kind=>all.readings.findIndex(row=>row.measure===kind),x=at('isb'),y=at('vmin');
  return x>=0&&y>=0?[Math.min(x,y),Math.max(x,y)]:all.readings.length>1?[0,1]:null;
}
function paintPicked(){
  every('picked').replaceChildren(...all.readings.map((reading,number)=>{
    const chip=el('span',null,'split-reading');
    chip.append(el('span',readingTitle(reading)+' · '+readingRule(reading)),button('✕','Remove '+readingTitle(reading),()=>setReadings(all.readings.filter((_,own)=>own!==number)),'split-reading-drop'));
    return chip;
  }),button('Default','Two Monitors, ISB VDDC and the last test of Scan and of March',()=>setReadings(null)));
}
// Opens a reading in Compare Conditions.
function openReading({measure:kind,item,bits}){
  if(kind!=='isb')cmp('bits').value=bits;
  showReading(kind,item);
}
function cellTitle(reading,cell){
  const {effect,low,high,chance,wafers:count}=cell,name=cellResults(reading)[cell.result];
  if(effect===undefined)return name+(cell.with?.length?': always changes together with '+cell.with.join(', '):'');
  return name+'\n'+count+' wafers · 95% range '+effectIn(reading,low)+' to '+effectIn(reading,high)+' '+readingUnit(reading)+(chance===undefined?'':' · chance '+chanceText(chance));
}
function paintAll(){
  const {readings}=all,{rows,unknown,single}=all.result,table=el('table',null,'split-result split-all'),head=table.createTHead().insertRow(),body=table.createTBody();
  for(const text of ['Key layer','Recipe'])head.append(el('th',text));
  for(const reading of readings){
    const cell=el('th'),open=button('','Show the ranking and the layers of this reading',()=>openReading(reading),'split-all-open');
    open.append(el('b',measures[reading.measure].name),el('small',shortName(reading.text)),el('small',readingRule(reading)+' · '+readingUnit(reading)));
    cell.append(open);
    head.append(cell);
  }
  head.append(el('th','All together'));
  rows.forEach((row,number)=>{
    const line=body.insertRow();
    if(row.layer!==rows[number-1]?.layer){
      const layer=el('th',row.layer);
      layer.rowSpan=rows.filter(other=>other.layer===row.layer).length;
      line.append(layer);
    }
    const recipe=el('td',null,'split-all-recipe');
    recipe.append(recipePill(row.recipe),el('small','vs '+row.reference));
    line.append(recipe);
    row.cells.forEach((cell,at)=>{
      const place=el('td',null,'split-'+cell.result),reading=readings[at];
      place.title=cellTitle(reading,cell);
      place.append(el('b',cell.effect===undefined?'—':effectIn(reading,cell.effect)));
      const share=cell.effect===undefined?'':shareIn(reading,cell.effect,cell.base);
      if(share)place.append(el('small',share));
      line.append(place);
    });
    const verdict=el('td',null,'split-verdict'),results=row.cells.map(cell=>cell.result);
    verdict.dataset.verdict=row.verdict;
    verdict.append(el('b',verdicts[row.verdict]),...(['better','worse','trade-off'].includes(row.verdict)?
      [el('small',results.filter(own=>own==='lower').length+' better · '+results.filter(own=>own==='higher').length+' worse')]:[]));
    line.append(verdict);
  });
  every('table').replaceChildren(rows.length?table:el('p','A comparison needs a key layer with two recipes in the same Lot.','hint'));
  const notes=['Change against the reference recipe, with the Lot and all other key layers held constant. Lower is better.'];
  if(unknown)notes.push(unknown+' wafers without a recipe at every layer left out.');
  if(single.length)notes.push('Only one recipe: '+single.join(', ')+'.');
  every('note').textContent=notes.join(' ');
  every('joint').replaceChildren(...all.result.interactions.flatMap((entries,at)=>entries.length?[el('h5','Recipes that act together · '+readingTitle(readings[at])),jointNote(entries,value=>effectIn(readings[at],value),readingUnit(readings[at]))]:[]));
  every('relations').hidden=readings.length<2;
  if(readings.length<2)return;
  paintPairs();
  const layers=compared.names;
  if(!layers.some(name=>same(name,all.layer??'')))all.layer=rows[0]?.layer??layers[0];
  options(every('layer'),Object.fromEntries(layers.map(name=>[name,name])),layers.find(name=>same(name,all.layer)));
  paintScatter();
}
const pairOf=(a,b)=>all.result.pairs.find(pair=>pair.x===Math.min(a,b)&&pair.y===Math.max(a,b));
const relationText=({r,related,wafers:count,chance})=>r===null?'Cannot be judged: too few wafers, or all of them are equal in one reading.':
  (related?r>0?'High together':'One is high where the other is low':'No clear relation')+' · r '+signed(r)+' · '+count+' wafers inside their Lot · chance '+chanceText(chance);
function paintPairs(){
  const {readings}=all,table=el('table',null,'split-pairs'),head=table.createTHead().insertRow(),body=table.createTBody();
  table.append(el('caption','Relation of the readings (r)'));
  head.append(el('th'),...readings.slice(0,-1).map((reading,number)=>{const cell=el('th',String(number+1));cell.title=readingTitle(reading);return cell;}));
  readings.slice(1).forEach((reading,above)=>{
    const y=above+1,line=body.insertRow(),name=el('th');
    name.append(el('b',String(y+1)),el('span',readingTitle(reading)));
    line.append(name);
    for(let x=0;x<readings.length-1;x++){
      const cell=line.insertCell();
      if(x>=y)continue;
      const pair=pairOf(x,y),open=button(pair.r===null?'—':signed(pair.r),readingTitle(readings[x])+'\n'+readingTitle(reading)+'\n'+relationText(pair),()=>{all.pair=[x,y];paintPairs();paintScatter();},'split-pair');
      open.dataset.related=pair.related?pair.r>0?'same':'opposite':'none';
      open.setAttribute('aria-pressed',String(all.pair[0]===x&&all.pair[1]===y));
      cell.append(open);
    }
  });
  const first=body.insertRow(0),name=el('th');
  name.append(el('b','1'),el('span',readingTitle(readings[0])));
  first.append(name,...readings.slice(1).map(()=>el('td')));
  every('pairs').replaceChildren(table);
}
// One dot per wafer. Without the Lot differences every Lot is moved to the mean of all wafers, as the relation is seen inside the Lots.
function paintScatter(){
  const [x,y]=all.pair,{readings}=all,layer=every('layer').value,flat=every('level').checked,wide=640,left=74,top=16,plot=360;
  const own=all.wafers.filter(({levels})=>levels[x]!==null&&levels[y]!==null).map(item=>({...item,
    recipe:layersOf(item.lot).find(row=>same(row.name,layer))?.values[item.wafer-1]||'',at:[item.levels[x],item.levels[y]]}));
  const chart=every('chart');
  every('scatter-tools').hidden=!own.length;
  if(!own.length)return chart.replaceChildren(el('p','No wafer has both readings.','hint'));
  if(flat)for(const side of [0,1]){
    const middle=average(own.map(item=>item.at[side])),means=new Map([...new Set(own.map(item=>item.lot))].map(lot=>[lot,average(own.filter(item=>item.lot===lot).map(item=>item.at[side]))]));
    for(const item of own)item.at[side]+=middle-means.get(item.lot);
  }
  const recipes=[...new Set(own.map(item=>item.recipe))].sort(numericOrder),legend=Math.ceil(recipes.length/4),height=top+plot+78+legend*20;
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+wide+' '+height,width:wide,height,'font-family':'Segoe UI, Microsoft JhengHei, sans-serif','font-size':12});
  const add=(tag,values,text)=>{const node=exportSvgNode(tag,values,text);svg.append(node);return node;};
  const [across,up]=[0,1].map(side=>ticksOf(Math.min(...own.map(item=>item.at[side])),Math.max(...own.map(item=>item.at[side]))));
  const px=value=>left+(value-across[0])/(across.at(-1)-across[0])*(wide-left-16),py=value=>top+plot-(value-up[0])/(up.at(-1)-up[0])*plot;
  svg.setAttribute('role','img');
  svg.setAttribute('aria-label',readingTitle(readings[y])+' against '+readingTitle(readings[x]));
  add('rect',{x:0,y:0,width:wide,height,fill:'#fff'});
  for(const tick of up){
    add('line',{x1:left,x2:wide-16,y1:py(tick),y2:py(tick),stroke:'#e6edf2'});
    add('text',{x:left-8,y:py(tick)+4,fill:'#27445e','text-anchor':'end'},nfmt.format(tick));
  }
  for(const tick of across){
    add('line',{x1:px(tick),x2:px(tick),y1:top,y2:top+plot,stroke:'#e6edf2'});
    add('text',{x:px(tick),y:top+plot+17,fill:'#27445e','text-anchor':'middle'},nfmt.format(tick));
  }
  add('rect',{x:left,y:top,width:wide-left-16,height:plot,fill:'none',stroke:'#cbd8e1'});
  add('text',{x:left+(wide-left-16)/2,y:top+plot+38,fill:'#27445e','font-weight':700,'text-anchor':'middle'},readingAxis(readings[x]));
  add('text',{x:16,y:top+plot/2,fill:'#27445e','font-weight':700,'text-anchor':'middle',transform:'rotate(-90 16 '+(top+plot/2)+')'},readingAxis(readings[y]));
  add('text',{x:left,y:top+plot+58,fill:'#48657b'},relationText(pairOf(x,y)));
  const look=recipe=>recipe?{fill:toneOf(recipe)[1],stroke:'#fff'}:{fill:'none',stroke:'#8aa0b2','pointer-events':'all'};
  for(const item of own)add('circle',{cx:px(item.at[0]),cy:py(item.at[1]),r:6,'stroke-width':1.3,...look(item.recipe)}).append(
    exportSvgNode('title',{},titleOf(item.lot)+' '+lotWafer(item.wafer)+' · '+(item.recipe||'No recipe')+[x,y].map(at=>'\n'+readingTitle(readings[at])+': '+nfmt.format(Number(item.levels[at].toFixed(2)))).join('')));
  recipes.forEach((recipe,number)=>{
    const from=left+number%4*140,line=top+plot+80+Math.floor(number/4)*20,name=recipe||'No recipe';
    add('circle',{cx:from+6,cy:line-4,r:5.5,'stroke-width':1.3,...look(recipe)});
    add('text',{x:from+17,y:line,fill:'#27445e'},name.length>17?name.slice(0,16)+'…':name).append(exportSvgNode('title',{},name));
  });
  chart.replaceChildren(svg);
}
const allNote=()=>withLeftOut(cmp('scope').value+' · '+[...new Set(all.wafers.map(item=>titleOf(item.lot)))].join(', '));
const allScope=filename=>({lot_scopes:lotScopes(all.wafers.map(item=>item.row)),category:'Split Analysis',item:'All Readings',filename});
every('tools').append(...['svg','png'].map(format=>exportButton('Export '+format.toUpperCase(),'Save the table as '+format.toUpperCase(),()=>
  exportPageImage(every('table'),'All Readings',allNote(),allScope('All Readings'),format))),
exportButton('Export Excel','Save the table, the relations and the numbers of every wafer',()=>{
  const {readings,result,wafers:own}=all,{rows,pairs}=result,note=allNote(),number=(value,places=2)=>value===undefined||value===null?'':{v:value,places};
  const heads=readings.map(reading=>readingTitle(reading)+' · '+readingRule(reading)),layers=compared.names;
  return saveTables([
    {name:'All Readings',title:'Effect of every recipe',note:note+' · '+every('note').textContent,heads:1,rows:[['Key layer','Recipe','Compared with','Wafers',...heads.flatMap((name,at)=>[name+' ('+readingUnit(readings[at])+')','Result']),'All together'],
      ...rows.map(row=>[{v:row.layer,bold:true},{v:row.recipe,fill:conditionTone(row.recipe)},row.reference,row.wafers,...row.cells.flatMap((cell,at)=>[number(cell.effect),cellResults(readings[at])[cell.result]]),{v:verdicts[row.verdict],bold:true}])]},
    {name:'Details',title:'Range and chance of every effect',note,heads:1,rows:[['Key layer','Recipe','Compared with','Reading','Unit','Effect','95% from','95% to','Chance','Result'],
      ...rows.flatMap(row=>row.cells.map((cell,at)=>[row.layer,row.recipe,row.reference,heads[at],readingUnit(readings[at]),number(cell.effect),number(cell.low),number(cell.high),cell.chance===undefined?'':chanceText(cell.chance),cellResults(readings[at])[cell.result]]))]},
    jointSheet(note,readings.map((reading,at)=>[heads[at],readingUnit(reading),result.interactions[at]])),
    {name:'Relations',title:'Relation of the readings',note:note+' · Rank correlation of the wafers inside their Lot',heads:1,rows:[['Reading','Other reading','Wafers','r','Chance','Result'],
      ...pairs.map(pair=>[heads[pair.x],heads[pair.y],pair.wafers,number(pair.r),pair.r===null?'':chanceText(pair.chance),pair.r===null?'Cannot be judged':pair.related?pair.r>0?'High together':'Opposite':'No clear relation'])]},
    {name:'By wafer',title:'Readings of every wafer',note:note+' · Vmin: mean step, 1 is the lowest voltage',heads:1,rows:[['Lot','Wafer',...layers,...heads.map((name,at)=>name+' ('+({vmin:'step',isb:'µA'}[readings[at].measure]??'%')+')')],
      ...own.map(item=>[titleOf(item.lot),lotWafer(item.wafer),...layers.map(name=>{const recipe=layersOf(item.lot).find(row=>same(row.name,name))?.values[item.wafer-1];return recipe?{v:recipe,fill:conditionTone(recipe)}:'';}),...item.levels.map(level=>number(level))])]},
  ],allScope('All Readings'));
}));
every('scatter-tools').append(...['svg','png'].map(format=>exportButton('Export '+format.toUpperCase(),'Save the chart as '+format.toUpperCase(),()=>
  exportPageImage(every('chart').firstChild,'Relation of two readings',allNote()+' · '+every('layer').value,allScope('Relation '+all.pair.map(at=>shortName(all.readings[at].text).split(' ')[0]).join(' ')),format))));
every('layer').onchange=()=>{all.layer=every('layer').value;paintScatter();};
every('level').onchange=()=>paintScatter();
cmp('add').onclick=safe(async()=>{
  const reading={...chosenReading(),text:itemText()};
  if(!reading.item)throw new Error(measure().pick);
  if(!Number.isInteger(reading.bits)||reading.bits<0)throw new Error('Enter a whole number of bits.');
  if(all.readings?.some(own=>sameReading(own,reading))){showReading('');return notice('This reading is already in All Readings.');}
  if(all.readings?.length>=12)throw new Error('All Readings holds up to 12 readings. Remove one first.');
  // Not loaded yet: the saved ones, or the usual ones.
  all.readings??=savedReadings()??(await api('split-overview-defaults',{ids:comparedRuns().map(row=>row.id)})).readings;
  if(!all.readings.some(own=>sameReading(own,reading)))setReadings([...all.readings,reading]);
  showReading('');
  notice('Added to All Readings: '+readingTitle(reading));
});

async function refresh(){
  const token=++state.revision;
  try{
    await state.saving;
    const [data,catalog]=await Promise.all([api('split-tables',{}),api('vmin-catalog')]);
    if(token!==state.revision)return;
    const first=!state.loaded;
    state.loaded=true;
    compared.catalog=catalog;
    compared.cells.clear();
    followed.clear();
    compared.items.clear();
    state.archive=data.archive;
    state.mark=data.mark;
    state.tables=new Map(Object.entries(data.tables));
    state.recipes=data.recipes;
    state.layers=data.layers;
    state.labels=data.labels;
    state.orders=data.orders;
    state.branches=data.branches;
    state.removed=data.removed;
    state.masked=data.masked;
    register();
    if(first){state.compact=pageStore.get('studio.splitCompact')==='1';paintCompact();}
    if(first&&pageStore.get('studio.splitView')){compared.whole=pageStore.get('studio.splitView')!=='one';compared.tree=pageStore.get('studio.splitView')==='tree';paintMeasures();}
    if(first)try{state.folded=new Set(JSON.parse(pageStore.get('studio.splitFolded')??'[]'));}catch{}
    if(first)try{state.open=[...new Set(JSON.parse(pageStore.get('studio.splitLots')??JSON.stringify([...state.tables.keys()].sort(numericOrder).slice(0,4))))];}catch{state.open=[];}
    paint();
    status('');
  }catch(error){
    s.shown.delete('split');
    if(token===state.revision)status(error.message,true);
  }
}
return refresh;
})();
