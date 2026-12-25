// Draws a branching tree from left to right as cards and curves. Fail Tree and the Recipe Tree of Split Analysis share it.
// A node is {id,level,parent,children,label,sub,tone}, and its id starts with the id of its parent.
const shortText=(text,length)=>text.length>length?text.slice(0,length-1).trimEnd()+'…':text;
// Two recipes that do more or less together than the sum of their effects. show writes a value with its sign.
function jointNote(entries,show,unit){
  const list=el('ul',null,'joint-effects');
  for(const {pair,alone,together,wafers,chance} of entries){
    const item=el('li');
    item.append(el('b',pair.map(own=>own.layer+' '+own.recipe).join(' with ')),' together: '+show(together)+' '+unit+'. Alone: '+alone.map((value,at)=>pair[at].recipe+' '+show(value)).join(', ')+'. Their single effects do not add up, so judge them as a pair.');
    item.title=wafers+' wafers have both recipes · chance '+(chance<.001?'< 0.1%':(100*chance).toFixed(1)+'%');
    list.append(item);
  }
  return list;
}
function drawTree({box,tree:{top,all},open,picked:chosen,columns,heads,drawn,pick,touched,redraw,number,thick,title}){
  const gap=38,tall=54,step=62,head=30,left=level=>columns.slice(0,level).reduce((sum,width)=>sum+width+gap,0),wide=left(columns.length)-gap;
  let rows=0;
  const shown=[],lay=node=>{
    shown.push(node);
    const inside=open.has(node.id)?node.children:[];
    if(!inside.length)node.y=rows++;
    else{inside.forEach(lay);node.y=(inside[0].y+inside.at(-1).y)/2;}
  };
  top.children.forEach(lay);
  const high=head+rows*step-(step-tall),picked=all.get(chosen),line=new Set();
  for(let at=picked;at?.id;at=at.parent)line.add(at.id);
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+wide+' '+high,width:wide,height:high,'aria-hidden':'true'}),names=el('div',null,'tree-heads'),nodes=[names];
  heads.forEach((name,level)=>{
    const node=el('span',name,'tree-level');
    Object.assign(node.style,{left:left(level)+'px',width:columns[level]+'px'});
    names.append(node);
  });
  const middle=node=>head+node.y*step+tall/2;
  for(const node of shown){
    const x=left(node.level),y=head+node.y*step,width=columns[node.level],last=node.level===5;
    if(node.parent.id){
      const from=left(node.parent.level)+columns[node.parent.level],x1=middle(node.parent),x2=middle(node),bend=from+gap/2;
      svg.append(exportSvgNode('path',{d:'M'+from+' '+x1+'C'+bend+' '+x1+' '+bend+' '+x2+' '+(from+gap)+' '+x2+'H'+x,fill:'none',stroke:node.tone,
        'stroke-width':thick(node).toFixed(1),opacity:line.has(node.id)?.95:.38}));
    }
    const card=el('button',null,'tree-node'),text=el('span',null,'tree-text'),size=number(node);
    card.type='button';
    card.onclick=()=>pick(node);
    card.dataset.node=node.id;
    card.style.cssText='left:'+x+'px;top:'+y+'px;width:'+width+'px;height:'+tall+'px';
    card.style.setProperty('--tone',node.tone);
    card.setAttribute('aria-pressed',String(node===picked));
    card.setAttribute('aria-expanded',String(open.has(node.id)));
    card.classList.toggle('tree-line',line.has(node.id));
    card.classList.toggle('tree-new',!drawn.has(node.id));
    card.classList.toggle('tree-cause',last);
    // About 6.3 px for a letter of the name and 5.8 px for one below it. A cause has two lines.
    const room=width-28-(size?size.length*8+2:0);
    text.append(el('b',shortText(node.label,last?2*Math.floor(room/6.8):Math.floor(room/6.3))));
    if(node.sub)text.append(el('small',shortText(node.sub,Math.floor(room/5.8))));
    card.append(text);
    if(size)card.append(el('span',size,'tree-size'));
    card.title=[node.label,node.sub,...title(node)].filter(Boolean).join('\n');
    nodes.push(card);
    if(node.children.length){
      const isOpen=open.has(node.id),fold=el('button',isOpen?'−':'+','quiet tree-fold');
      fold.type='button';
      fold.onclick=()=>{
        touched();
        if(isOpen){for(const id of [...open])if(id===node.id||id.startsWith(node.id+'/'))open.delete(id);}
        else open.add(node.id);
        redraw();
      };
      fold.title=isOpen?'Close this branch':'Open this branch';
      fold.setAttribute('aria-label',fold.title+': '+node.label);
      fold.style.cssText='left:'+(x+width-2)+'px;top:'+(y+tall/2-10)+'px';
      fold.style.setProperty('--tone',node.tone);
      nodes.push(fold);
    }
  }
  const focus=document.activeElement?.dataset?.node;
  Object.assign(box.style,{width:wide+'px',height:high+'px'});
  box.replaceChildren(svg,...nodes);
  if(focus)box.querySelector('[data-node="'+CSS.escape(focus)+'"]')?.focus({preventScroll:true});
  drawn.clear();
  for(const node of shown)drawn.add(node.id);
}

// The headings stay in sight while the tree scrolls, so a picture is taken from its top.
async function exportTree(canvas,...rest){
  const view=canvas.parentElement,at=view.scrollTop;
  view.scrollTop=0;
  try{await exportPageImage(canvas,...rest);}finally{view.scrollTop=at;}
}

// Yield loss by one property of the failing chips. Every chip counts once, so the rows add up to the whole loss.
// saved: {key: percent of these chips that an improvement would recover}.
function lossOf(chips,tested,keyOf,saved=new Map()){
  const found=new Map();
  for(const chip of chips){
    const key=keyOf(chip),own=found.get(key)??{key,chips:[]};
    own.chips.push(chip);
    found.set(key,own);
  }
  let sum=0;
  const points=count=>tested?100*count/tested:0;
  const rows=[...found.values()].sort((a,b)=>b.chips.length-a.chips.length).map(own=>{
    sum+=own.chips.length;
    return {...own,count:own.chips.length,loss:points(own.chips.length),running:sum/chips.length,gain:points(own.chips.length)*(saved.get(own.key)??0)/100};
  });
  const now=points(tested-chips.length);
  return {rows,tested,now,loss:points(chips.length),after:now+rows.reduce((all,row)=>all+row.gain,0)};
}

// Fail Tree: every failing chip goes from its Cat over the judge test, the Monitors and the failure type to a suspected cause.
const refreshTree=(()=>{
'use strict';
const part=id=>document.getElementById('tree-'+id);
const state={catalog:null,lots:new Set(),wafers:new Set(),known:new Map(),wafersShown:[],chips:[],view:pageStore.get('studio.treeView')??'fails',
  open:{fails:null,flow:new Set()},picked:{fails:null,flow:null},lossBy:'cat',saved:new Map(),drawn:new Set(),rows:0,revision:0,process:0};
const firstRows=50,most=7;  // Branches compared beside the chosen one in the process check.
const groups={hard:{name:'Hard Fail',tone:'#cf3b50'},soft:{name:'Soft Fail',tone:'#d98a00'},dc:{name:'DC / Other',tone:'#7a63ad'}};
const matches={write:['Write side','W-Low pBL repeats it, R-Low pBL passes'],read:['Read side','R-Low pBL repeats it, W-Low pBL passes'],both:['Write + Read','Both pBL Monitors repeat it'],
  other:['Other Monitor','Repeated, but not by W-Low or R-Low pBL'],none:['No Monitor','All Monitors pass at this voltage'],nodata:['No Monitor data','No Monitor test at this voltage']};
const onsets={top:'Also fails at the top voltage',below:'Passes at the top voltage'};
const levels={fails:['Fail','Cat','Fail voltage','Monitors at this voltage','Failure type','Suspected cause'],flow:['Fail','Cat','Judge voltage','Monitor at the same voltage','Vmin and failure type']};
const widths={fails:[118,128,164,166,140,330],flow:[104,118,176,262,230]};
const scope=()=>part('scope').value;
const scopedSources=()=>(state.catalog?.sources??[]).filter(row=>row.scope===scope()).sort(waferRunOrder);
const selectedRows=()=>scopedSources().filter(row=>state.lots.has(row.lot)&&state.wafers.has(row.id));
const sourceOf=id=>state.catalog.sources.find(row=>row.id===id);
const waferLabel=row=>row.lot+' '+lotWafer(row.wafer);
const plural=(count,word)=>nfmt.format(count)+' '+word+(count===1?'':'s');
const volts=value=>value==null?'—':value.toFixed(value*100%1>1e-6&&value*100%1<1-1e-6?3:2)+' V';
const share=(count,all)=>all?(100*count/all).toFixed(1)+'%':'—';
const base=()=>state.catalog?.branches[scopedSources()[0]?.version]??{cats:[],items:{}};
const itemOf=tno=>base().items[tno]??{name:'',type:'',voltage:null};
const ruleOf=id=>state.catalog.logic.rules.find(rule=>rule.id===id);
const typeName=kind=>kind==null?null:state.catalog.types[kind];
const catText=cat=>'C'+cat;
const catName=cat=>(state.catalog.names[scopedSources()[0]?.version]?.[cat]??refreshYield.standardName(cat)).replaceAll('\n',' ');
const short=shortText;
function status(text,error=false){
  part('status').textContent=text;
  part('status').classList.toggle('vm-error',error);
}
function button(text,run,className,title){
  const node=el('button',text,className);
  node.type='button';
  if(title)node.title=title;
  node.onclick=run;
  return node;
}
function paintFilters(){
  const rows=scopedSources(),cards=new Map(rows.map(row=>[row.lot,row])),lots=[...cards.keys()].sort(numericOrder);
  paintRunPicker('tree',lots.map((lot,i)=>({...cards.get(lot),tone:lotTone(i)})),lot=>rows.filter(row=>row.lot===lot),state,update);
}

const chain=failChain({state,button:(...given)=>button(...given),table:(...given)=>table(...given),block:(...given)=>block(...given),tally:(...given)=>tally(...given),plural,volts,share,sourceOf,waferLabel,typeName,catText,itemOf,ruleOf,status});
// Sweeps, Vmin and addresses are read only for the views that show them.
const chained=view=>view==='chain'||view==='flow';
const linked=()=>state.chips.length>0&&state.chips.every(chip=>chip.chain);

// The two trees have the same shape: {id,level,label,sub,tone,size,children}. Chips and tests hang on the nodes.
function grow(paths){
  const top={id:'',level:-1,children:[],chips:[]},all=new Map([['',top]]);
  for(const [chip,path] of paths){
    let at=top;
    top.chips.push(chip);
    for(const own of path){
      const id=at.id+'/'+own.level+':'+own.key;
      let next=all.get(id);
      if(!next){
        next={...own,id,parent:at,tone:own.tone??at.tone,children:[],chips:[]};
        all.set(id,next);
        at.children.push(next);
      }
      next.chips.push(chip);
      at=next;
    }
  }
  return {top,all};
}
const states={unrecorded:['No test shows it','No Monitor fails'],passes:['Judge tests pass','Differs from CATLST'],dc:['No fail bits','Judged by a DC reading']};
function pathOf(chip){
  const rule=ruleOf(chip.rule),path=[{level:0,key:chip.group,label:groups[chip.group].name,sub:'',tone:groups[chip.group].tone},
    {level:1,key:chip.cat,label:catText(chip.cat),sub:catName(chip.cat)}];
  const seen=chip.state==='judged'||chip.state==='monitor';
  path.push(seen?{level:2,key:chip.state+chip.voltage,label:volts(chip.voltage),sub:chip.state==='monitor'?'From the Monitors':''}:
    chip.state==='dc'&&chip.tno?{level:2,key:chip.tno,label:'TNO '+chip.tno,sub:itemOf(chip.tno).name}:{level:2,key:chip.state,label:states[chip.state][0],sub:states[chip.state][1]});
  if(seen)path.push({level:3,key:chip.match,label:matches[chip.match][0],sub:''},{level:4,key:chip.main??'-',label:typeName(chip.main)??'No address',sub:chip.first!=null?'Grows at lower voltage':''});
  path.push({level:5,key:chip.rule??'-',label:rule?.cause??'No rule fits',sub:rule?[rule.nature,rule.status].join(' · '):'Add one in Logic',status:rule?.status});
  return path;
}
function flowPaths(){
  const paths=[];
  for(const {cat,group,tests} of base().cats)for(const {tno,monitors} of tests){
    const item=itemOf(tno),head=[{level:0,key:group,label:groups[group].name,sub:'',tone:groups[group].tone},{level:1,key:cat,label:catText(cat),sub:catName(cat)},
      {level:2,key:item.voltage+'|'+item.kind+'|'+[...monitors].sort().join(),label:volts(item.voltage),sub:''}];
    if(!monitors.length)paths.push([{tno},head]);
    for(const own of monitors){
      const {tested,same}=linked()?chain.repeatedBy(tno,own):{tested:0,same:[]},path=[...head,{level:3,key:own,label:itemOf(own).type,sub:'TNO '+own+' · '+itemOf(own).name}];
      paths.push([{tno,monitor:own,tested,same},path]);
      // The chosen wafers add what Vmin info. and FBM info. say about the fails this Monitor repeats.
      for(const kind of new Set(same.map(chip=>chip.main).filter(kind=>kind!=null)))paths.push([{tno,monitor:own,kind},[...path,{level:4,key:kind,label:typeName(kind),sub:''}]]);
    }
  }
  return paths;
}
const testsOf=node=>[...new Set(node.chips.map(chip=>chip.tno).filter(Boolean))];
function tree(){
  if(state.view==='flow'){
    const result=grow(flowPaths());
    for(const node of result.all.values()){
      node.size=node.level===3?1:testsOf(node).length;
      if(node.level>2&&linked()){
        const lines=node.chips.filter(line=>line.same),found=node.level===3?lines:node.parent.chips.filter(line=>line.same);
        const fails=[...new Set(found.flatMap(line=>line.same))].filter(chip=>node.level===3||chip.main===node.key),name=itemOf(node.level===3?node.key:node.parent.key).type;
        node.size=fails.length;
        node.tested=lines.reduce((sum,line)=>sum+line.tested,0);
        if(node.level===4)node.sub=chain.vminOf(fails,name);
      }
      if(node.level===2)node.sub='TNO '+short(testsOf(node).join(', '),32);
    }
    return result;
  }
  const result=grow(state.chips.map(chip=>[chip,chip.path]));
  for(const node of result.all.values()){
    node.size=node.chips.length;
    node.children.sort((a,b)=>a.level===0?0:b.chips.length-a.chips.length);
    if(node.level===2&&!node.sub){const found=testsOf(node);node.sub='TNO '+found[0]+' '+itemOf(found[0]).name+(found.length>1?' +'+(found.length-1):'');}
  }
  result.top.children.sort((a,b)=>Object.keys(groups).indexOf(a.key)-Object.keys(groups).indexOf(b.key));
  return result;
}
// At the start the largest branch is open down to its causes.
function firstOpen(top){
  const open=new Set(top.children.map(node=>node.id));
  let at=top.children.flatMap(node=>node.children).sort((a,b)=>b.size-a.size)[0];
  const start=at;
  while(at){open.add(at.id);at=at.children[0];}
  return {open,start};
}
const openNow=()=>state.open[state.view];
function pick(node){
  state.touched=true;
  state.picked[state.view]=node.id;
  if(node.children.length)openNow().add(node.id);
  state.rows=firstRows;
  paintTree();
  paintDetail();
}
function paintTree(){
  const fails=state.view==='fails';
  drawTree({box:part('canvas'),tree:state.tree,open:openNow(),picked:state.picked[state.view],columns:widths[state.view],heads:levels[state.view],drawn:state.drawn,pick,
    touched:()=>{state.touched=true;},redraw:paintTree,
    number:node=>fails||node.level<3?nfmt.format(node.size):!linked()?'':node.level===4?nfmt.format(node.size):node.tested?nfmt.format(node.size)+'/'+nfmt.format(node.tested):'',
    thick:node=>fails?1.5+12*node.size/state.chips.length:2,
    title:node=>fails?[plural(node.size,'chip')+' · '+share(node.size,node.parent.size??state.chips.length)+' of '+(node.parent.label??'all fails'),node.level===3?matches[node.key][1]:'']:linked()&&node.tested?[nfmt.format(node.size)+' of '+plural(node.tested,'chip')+' judged here fail at the same addresses']:[]});
}
function openAll(on){
  state.touched=true;
  const open=openNow();
  open.clear();
  for(const node of state.tree.all.values())if(node.id&&node.children.length&&(on||node.level===0))open.add(node.id);
  paintTree();
}

// Everything about the chosen branch.
const statusTag=rule=>el('span',rule.status,'tree-tag tree-'+rule.status.toLowerCase().replace(' ','-'));
const pathText=node=>{const names=[];for(let at=node;at?.id;at=at.parent)names.unshift(at.level===5?'Cause':at.label);return names.join(' → ');};
function table(heads,rows,className=''){
  const node=el('table',null,'fbm-table '+className),head=node.createTHead().insertRow(),body=node.createTBody();
  for(const name of heads)head.append(el('th',name));
  for(const cells of rows){
    const line=body.insertRow();
    for(const value of cells){
      const cell=line.insertCell();
      value instanceof Node?cell.append(value):cell.textContent=value??'—';
    }
  }
  return node;
}
function block(title,...nodes){
  const node=el('section',null,'tree-block');
  node.append(el('h4',title),...nodes);
  return node;
}
const tally=(chips,key)=>[...chips.reduce((sum,chip)=>sum.set(key(chip),(sum.get(key(chip))??0)+1),new Map())].sort((a,b)=>b[1]-a[1]);
function causeBlock(node){
  const rows=tally(node.chips,chip=>chip.rule).slice(0,5),list=el('ol',null,'tree-causes');
  for(const [id,count] of rows){
    const rule=ruleOf(id),item=el('li'),head=el('div');
    head.append(el('b',rule?.cause??'No rule fits'),el('span',plural(count,'chip')+' · '+share(count,node.size),'tree-share'));
    item.append(head);
    if(rule){
      const mark=el('div',null,'tree-tags');
      mark.append(el('span',rule.nature,'tree-tag'),statusTag(rule));
      if(rule.process)mark.append(el('span','Process: '+rule.process));
      mark.append(button('Edit rule',()=>editRule(rule),'quiet'));
      item.append(mark);
      if(rule.check)item.append(el('p','Next: '+rule.check));
      if(rule.note)item.append(el('p','Note: '+rule.note));
    }
    list.append(item);
  }
  return block('Suspected cause',list);
}
function monitorRows(chips){
  const found=new Map();
  for(const chip of chips)for(const [tno,count,shared] of chip.monitors){
    const own=found.get(tno)??{tested:0,fails:0,same:0};
    own.tested++;
    own.fails+=count>0;
    own.same+=count>0&&(chip.listed?2*shared>=chip.listed:true);
    found.set(tno,own);
  }
  return [...found].sort(([a,x],[b,y])=>y.same/y.tested-x.same/x.tested||y.fails-x.fails||a-b).map(([tno,{tested,fails,same}])=>{
    const item=itemOf(tno);
    return [item.type,'TNO '+tno,item.name,volts(item.voltage),nfmt.format(tested),nfmt.format(fails),nfmt.format(same),share(same,tested)];
  });
}
const monitorHeads=['Monitor','Test','Pattern','VDDC','Chips','Fail','Same address','% same'];
function typeRows(chips){
  const seen=chips.filter(chip=>chip.main!=null);
  return state.catalog.types.map((name,kind)=>{
    const own=seen.filter(chip=>chip.types[kind]);
    return [name,seen.filter(chip=>chip.main===kind).length,own.length,own.reduce((sum,chip)=>sum+chip.types[kind][1],0),seen.length];
  }).filter(row=>row[1]||row[2]).sort((a,b)=>b[1]-a[1]||b[2]-a[2]).map(([name,main,own,bits,all])=>[name,nfmt.format(main),share(main,all),nfmt.format(own),nfmt.format(bits)]);
}
const typeHeads=['Failure type','Chips','% of chips','Chips with it','Fail bits'];
// How often every place of the wafer is on this branch, over all chosen wafers.
function stackMap(node){
  const points=new Map(),count=new Map();
  for(const map of state.wafersShown)for(const [x,y] of map.points)points.set(x+','+y,(points.get(x+','+y)??0)+1);
  for(const chip of node.chips)count.set(chip.x+','+chip.y,(count.get(chip.x+','+chip.y)??0)+1);
  const all=[...points.keys()].map(key=>key.split(',').map(Number)),xs=all.map(point=>point[0]),ys=all.map(point=>point[1]);
  const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
  if(!all.length||x1-x0>99||y1-y0>99)return el('p','No map to show.','hint');
  const high=Math.max(...count.values()),grid=el('div',null,'tree-map'),tone=[1,3,5].map(at=>parseInt(node.tone.slice(at,at+2),16));
  grid.style.gridTemplateColumns='repeat('+(x1-x0+2)+',minmax(0,1fr))';
  grid.append(el('span','Y/X'));
  for(let x=x0;x<=x1;x++)grid.append(el('span',x));
  for(let y=y0;y<=y1;y++){
    grid.append(el('span',y));
    for(let x=x0;x<=x1;x++){
      const key=x+','+y,own=count.get(key)??0,cell=el('i',points.has(key)&&own?own:'');
      if(points.has(key)){
        cell.className='tree-die';
        cell.title='X '+x+' · Y '+y+'\n'+own+' of '+plural(points.get(key),'wafer');
        if(own){
          cell.style.background='rgb('+tone.map(value=>Math.round(255-(255-value)*(.12+.5*own/high))).join(', ')+')';
          cell.classList.add('tree-hit');
        }
      }
      grid.append(cell);
    }
  }
  return grid;
}
const waferShares=node=>state.wafersShown.filter(map=>map.classified).map(map=>{
  const count=node.chips.filter(chip=>chip.source===map.source).length;
  return {row:sourceOf(map.source),count,share:100*count/map.points.length};
});
function waferTable(node){
  const rows=waferShares(node).sort((a,b)=>b.share-a.share),high=rows[0]?.share||1;
  return table(['Wafer','Chips','% of chips',''],rows.map(({row,count,share:own})=>{
    const bar=el('i',null,'tree-bar');
    bar.style.width=Math.round(100*own/high)+'%';
    bar.style.background=node.tone;
    return [waferLabel(row),count,own.toFixed(1)+'%',bar];
  }),'tree-wafers');
}

// Is it one process step? The share of chips per wafer goes through the model of Split Analysis.
// Two branches at the same voltage differ in where the voltage comes from.
const columnName=node=>short(node.label,34)+(node.level===2&&String(node.key).startsWith('monitor')?' (Monitors)':'');
const results={higher:'More fails',lower:'Fewer fails',unclear:'No clear impact','few-wafers':'Too few wafers','not-separable':'Not separable','no-data':'No data'};
const signed=value=>(value>0?'+':value<0?'−':'')+Math.abs(value).toFixed(1);
const named=(layer,chips)=>[...new Set(chips.map(chip=>chip.rule))].some(id=>(ruleOf(id)?.process??'').toLowerCase().split(/[,/;]/).some(word=>word.trim()&&(layer.toLowerCase().includes(word.trim())||word.trim().includes(layer.toLowerCase()))));
async function paintProcess(node,box){
  const token=++state.process,compared=[node,...[...node.children].sort((a,b)=>b.size-a.size).slice(0,most)];
  const wafers=state.wafersShown.filter(map=>map.classified).map(map=>({map,row:sourceOf(map.source)}));
  box.replaceChildren(el('p','Comparing recipes…','hint'));
  try{
    const result=wafers.length?await api('fail-process',{readings:compared.map(own=>{
      const count=new Map();
      for(const chip of own.chips)count.set(chip.source,(count.get(chip.source)??0)+1);
      return wafers.map(({map,row})=>({lot:row.realLot,wafer:row.wafer,level:100*(count.get(map.source)??0)/map.points.length}));
    })}):{lots:[],left:[],rows:[]};
    if(token!==state.process)return;
    state.processResult={node,compared,result};
    const left=result.left.length?' Left out as in Split Analysis: '+result.left.map(([lot,wafer])=>lot+' '+lotWafer(wafer)).join(', ')+'.':'';
    if(!result.rows.length)return box.replaceChildren(el('p',(result.lots.length?'A comparison needs a key layer with two recipes in the same Lot.':'No split table for the chosen Lots. Enter the recipes in Split Analysis to answer this.')+left,'hint'));
    const clear=result.rows.filter(row=>['higher','lower'].includes(row.cells[0].result)),lead=el('p',null,'tree-lead');
    lead.append(el('b',clear.length?clear.map(row=>row.layer+' '+row.recipe+': '+signed(row.cells[0].effect)+' points against '+row.reference).join(' · '):
      result.rows.every(row=>!['unclear'].includes(row.cells[0].result))?'Cannot be judged with these wafers.':'No key layer clearly explains this branch.'));
    const chart=el('table',null,'split-result split-all'),head=chart.createTHead().insertRow(),body=chart.createTBody();
    for(const text of ['Key layer','Recipe'])head.append(el('th',text));
    compared.forEach((own,at)=>{const cell=el('th'),name=el('div',null,'tree-head');name.append(el('b',at?columnName(own):'This branch'),el('small',plural(own.size,'chip')));cell.append(name);head.append(cell);});
    result.rows.forEach((row,number)=>{
      const line=body.insertRow();
      if(row.layer!==result.rows[number-1]?.layer){
        const cell=el('th',row.layer);
        cell.rowSpan=result.rows.filter(other=>other.layer===row.layer).length;
        if(named(row.layer,node.chips))cell.append(el('small','named in the logic','tree-named'));
        line.append(cell);
      }
      const recipe=el('td',null,'split-all-recipe');
      recipe.append(el('b',row.recipe),el('small','vs '+row.reference+' · '+plural(row.wafers,'wafer')));
      line.append(recipe);
      for(const cell of row.cells){
        const place=el('td',null,'split-'+cell.result);
        place.append(el('b',cell.effect===undefined?'—':signed(cell.effect)),el('small',results[cell.result]));
        place.title=cell.effect===undefined?results[cell.result]:'95% range '+signed(cell.low)+' to '+signed(cell.high)+' points'+(cell.chance===undefined?'':' · chance '+(cell.chance<.001?'< 0.1%':(100*cell.chance).toFixed(1)+'%'));
        line.append(place);
      }
    });
    const scroll=el('div',null,'fbm-scroll');
    scroll.append(chart);
    const joint=result.interactions.flatMap((entries,at)=>entries.length?[el('p',at?short(compared[at].label,60):'This branch','tree-joint'),jointNote(entries,signed,'points')]:[]);
    box.replaceChildren(lead,scroll,...joint,el('p','Change in % points of the chips per wafer, with the Lot and all other key layers held constant. '+plural(result.used[0],'wafer')+' used. All branches here share one correction for chance.'+(result.untested?' '+plural(result.untested,'pair')+' of recipes with too few wafers to see a joint effect.':'')+left,'hint'));
  }catch(error){if(token===state.process)box.replaceChildren(el('p',error.message,'vm-error'));}
}
const chipHeads=['Lot','Wafer','X','Y','Cat','Judge test','VDDC','Fail bits','Top voltage','Monitors','Failure types','Suspected cause'];
const readingText=chip=>chip.state==='monitor'?'Monitors only':chip.tno?'TNO '+chip.tno+' '+itemOf(chip.tno).name:states[chip.state]?.[0];
const typesText=chip=>state.catalog.types.map((name,kind)=>chip.types[kind]?name+' ×'+chip.types[kind][0]:'').filter(Boolean).join(', ')+(chip.first!=null?' → '+typeName(chip.main):'')||'—';
const chipCells=chip=>{
  const row=sourceOf(chip.source);
  return [row.lot,lotWafer(row.wafer),chip.x,chip.y,catText(chip.cat),readingText(chip),volts(chip.voltage),chip.count==null?'—':nfmt.format(chip.count)+(chip.cut?' ＊':''),
    chip.onset?chip.onset==='top'?'Fails':'Passes':'—',chip.state==='judged'||chip.state==='monitor'?matches[chip.match][0]:'—',typesText(chip),ruleOf(chip.rule)?.cause??'No rule fits'];
};
function chipTable(node){
  const lines=node.chips.slice(0,state.rows),chart=table([...chipHeads,''],lines.map(chip=>{
    const open=el('span',null,'tree-open'),row=sourceOf(chip.source);
    if(chip.state==='judged'||chip.state==='monitor'){
      const sweep=[...chip.monitors].sort((a,b)=>b[2]-a[2]).map(([tno])=>itemOf(tno).type).find(name=>state.catalog.monitors[row.version]?.includes(name));
      if(sweep)open.append(button('Vmin',safe(()=>refreshVmin.openFail({row,monitor:sweep,x:chip.x,y:chip.y})),'quiet','Open Chip Vmin Check of '+sweep));
      const item=chip.state==='judged'?'TNO '+chip.tno:sweep;
      if(item)open.append(button('FBM',safe(()=>refreshFbm.openFail({row,item,voltage:chip.voltage,x:chip.x,y:chip.y})),'quiet','Open the failures of '+item));
    }
    return [...chipCells(chip),open];
  }),'tree-chips'),scroll=el('div',null,'fbm-scroll fbm-list tree-scroll');
  scroll.append(chart);
  const nodes=[scroll];
  if(node.chips.length>lines.length)nodes.push(button('Show all '+nfmt.format(node.chips.length),()=>{state.rows=Infinity;paintDetail(false);},'secondary'));
  if(lines.some(chip=>chip.cut))nodes.push(el('p','＊ A test reached its address limit, so some addresses are missing.','hint'));
  return block('Chips',...nodes);
}
function paintDetail(process=true){
  const node=state.tree.all.get(state.picked[state.view]),box=part('detail');
  box.hidden=!node?.id;
  if(box.hidden)return;
  part('path').textContent=pathText(node);
  if(state.view==='flow'){
    const rows=node.chips.filter(line=>line.kind===undefined||node.level===4),cats=new Map(base().cats.flatMap(({cat,tests})=>tests.map(test=>[test.tno,cat])));
    part('about').textContent=plural(testsOf(node).length,'judge test');
    const scroll=el('div',null,'fbm-scroll fbm-list tree-scroll');
    scroll.append(table(flowHeads,rows.map(line=>flowCells(cats.get(line.tno),line))));
    part('body').replaceChildren(scroll);
    return;
  }
  const tested=state.wafersShown.filter(map=>map.classified),dies=tested.reduce((sum,map)=>sum+map.points.length,0);
  part('about').textContent=[plural(node.size,'chip'),share(node.size,state.chips.length)+' of all fails',share(node.size,dies)+' of the tested chips',
    new Set(node.chips.map(chip=>chip.source)).size+' of '+plural(tested.length,'wafer')].join(' · ');
  const keep=!process&&part('body').querySelector('.tree-process');
  const side=el('div',null,'tree-side'),monitors=monitorRows(node.chips),types=typeRows(node.chips),wrap=(heads,rows,none)=>{
    if(!rows.length)return el('p',none,'hint');
    const scroll=el('div',null,'fbm-scroll');
    scroll.append(table(heads,rows));
    return scroll;
  };
  const top=node.chips.filter(chip=>chip.onset),high=top.filter(chip=>chip.onset==='top').length;
  side.append(causeBlock(node),block('Address failure types',wrap(typeHeads,types,'No fail address on this branch.'),
    ...(top.length?[el('p',nfmt.format(high)+' of '+plural(top.length,'chip')+' also fail with the same addresses at the top voltage of the Monitors ('+share(high,top.length)+').','tree-top')]:[])));
  const place=el('div',null,'tree-side'),wafers=el('div',null,'fbm-scroll tree-scroll');
  wafers.append(waferTable(node));
  place.append(block('Position on the wafer',stackMap(node)),block('Share per wafer',wafers));
  const steps=keep||block('Is it one process step?',el('div'));
  steps.classList.add('tree-process');
  part('body').replaceChildren(side,block('Monitor tests at the same voltage',wrap(monitorHeads,monitors,'No Monitor test at the fail voltage of these chips.')),steps,place,chipTable(node));
  if(!keep)void paintProcess(node,steps.lastChild);
}
const flowHeads=['Cat','Judge TNO','Judge test','Flow group','VDDC','Monitor TNO','Monitor test','Monitor','Monitor VDDC','Judged chips','Same address','0 bit Vmin','Failure type'];
const flowCells=(cat,{tno,monitor})=>{
  const item=itemOf(tno),own=monitor?itemOf(monitor):null,{tested,same}=monitor&&linked()?chain.repeatedBy(tno,monitor):{tested:0,same:[]};
  return [catText(cat),tno,item.name,item.type,volts(item.voltage),monitor??'—',own?.name??'—',own?.type??'—',own?volts(own.voltage):'—',tested?nfmt.format(tested):'—',tested?share(same.length,tested):'—',
    same.length?chain.vminOf(same,own.type)||'—':'—',tally(same.filter(chip=>chip.main!=null),chip=>typeName(chip.main)).map(([name,count])=>name+' ×'+count).join(' · ')||'—'];
};

// The logic: which cause follows from what. Own rules come first.
const several=values=>values.length?values.join(', '):'';
const whenText=rule=>[rule.group?groups[rule.group].name:'Any fail',several(rule.cats.map(catText)),onsets[rule.onset]??'',several(rule.matches.map(name=>matches[name][0])),several(rule.types)].filter(Boolean).join(' · ');
const kindText={own:'Own','built-in':'Built-in',changed:'Changed'};
function paintRules(){
  const count=new Map(tally(state.chips,chip=>chip.rule)),rules=state.catalog.logic.rules;
  part('rules').replaceChildren(table(['','When','Suspected cause','Kind','Process','Next step','Status','Note','Chips',''],rules.map((rule,number)=>[number+1,whenText(rule),rule.cause,rule.nature,rule.process||'—',rule.check||'—',
    statusTag(rule),rule.note||'—',state.chips.length?nfmt.format(count.get(rule.id)??0):'—',button('Edit',()=>editRule(rule),'quiet',kindText[rule.kind])]),'tree-rules'));
}
function editRule(rule){
  const dialog=part('rule'),form=part('rule-form'),{natures,statuses}=state.catalog.logic,own=rule??{group:'soft',cats:[],onset:'',matches:[],types:[],nature:natures[0],cause:'',process:'',check:'',status:'Suggested',note:''};
  const choice=(name,rows)=>{const node=el('select');node.name=name;node.append(...rows.map(([value,text])=>new Option(text,value,false,value===own[name])));return node;};
  const text=(name,most)=>Object.assign(el('input'),{name,maxLength:most,value:own[name]});
  const marks=(name,rows)=>{
    const node=el('span',null,'tree-marks');
    node.append(...rows.map(([value,label])=>{
      const mark=button(label,()=>mark.setAttribute('aria-pressed',String(mark.getAttribute('aria-pressed')!=='true')),'pick');
      mark.dataset.mark=name;
      mark.dataset.value=JSON.stringify(value);
      mark.setAttribute('aria-pressed',String(own[name].includes(value)));
      return mark;
    }));
    return node;
  };
  const line=(name,...nodes)=>{const node=el(nodes[0].matches('span')?'div':'label',null,'tree-field');node.append(el('span',name),...nodes);return node;};
  const cats=[...new Set([...base().cats.map(branch=>branch.cat),...own.cats])];
  form.replaceChildren(el('h3',rule?'Edit rule':'New rule'),el('p','A condition without a choice fits everything.','hint'),
    line('Fail',choice('group',[['','Any fail'],...Object.entries(groups).map(([key,{name}])=>[key,name])])),line('Cat',marks('cats',cats.map(cat=>[cat,catText(cat)]))),
    line('Top voltage',choice('onset',[['','Any'],...Object.entries(onsets)])),line('Monitors',marks('matches',Object.entries(matches).map(([key,[name]])=>[key,name]))),
    line('Failure type',marks('types',state.catalog.types.map(name=>[name,name]))),line('Suspected cause',text('cause',160)),line('Kind',choice('nature',natures.map(name=>[name,name]))),
    line('Process',text('process',160)),line('Next step',text('check',300)),line('Status',choice('status',statuses.map(name=>[name,name]))),line('Note',text('note',300)));
  const error=el('p','','vm-error'),row=el('div',null,'tree-actions'),finish=async(action,body)=>{
    try{
      state.catalog.logic=await api(action,body);
      dialog.close();
      await judge();
      show();
    }catch(problem){error.textContent=problem.message;}
  };
  row.append(button('Save',()=>{
    const values=Object.fromEntries(['group','onset','cause','nature','process','check','status','note'].map(name=>[name,form.elements[name].value]));
    for(const name of ['cats','matches','types'])values[name]=[...form.querySelectorAll('[data-mark='+name+'][aria-pressed=true]')].map(node=>JSON.parse(node.dataset.value));
    return finish('fail-rule-save',{rule:{...values,id:rule?.id}});
  },'primary'),button('Cancel',()=>dialog.close(),'secondary'));
  if(rule&&rule.kind!=='built-in')row.append(button(rule.kind==='own'?'Delete rule':'Back to built-in',()=>finish('fail-rule-remove',{id:rule.id}),'quiet'));
  form.append(error,row);
  dialog.showModal();
}
part('rule-form').onsubmit=event=>event.preventDefault();

// Chips keep their path. Only the cause changes with the rules.
async function judge(){
  const key=chip=>JSON.stringify([chip.cat,chip.onset,chip.match,typeName(chip.main)]),kinds=[...new Set(state.chips.map(key))];
  const {rules}=kinds.length?await api('fail-causes',{fails:kinds.map(text=>JSON.parse(text))}):{rules:[]},found=new Map(kinds.map((text,at)=>[text,rules[at]]));
  for(const chip of state.chips){chip.rule=found.get(key(chip));chip.path=pathOf(chip);}
}
function show(){
  const {view}=state,rows=selectedRows(),fails=view==='fails';
  for(const tab of part('view').children)tab.classList.toggle('active',tab.dataset.view===view);
  for(const tab of part('view').children)tab.setAttribute('aria-pressed',String(tab.dataset.view===view));
  part('rules-view').hidden=view!=='logic';
  part('loss-view').hidden=true;
  part('chain-view').hidden=true;
  part('add-rule').hidden=view!=='logic';
  const ready=view==='flow'?base().cats.length>0:fails&&rows.length>0&&state.chips.length>0;
  part('tree-view').hidden=view==='logic'||!ready;
  for(const id of ['open-all','close-all'])part(id).hidden=view==='logic'||!ready;
  for(const node of part('images').children)node.hidden=view==='logic'||!ready;
  if(view==='logic'){part('detail').hidden=true;return paintRules();}
  if(view==='chain'){
    const some=rows.length>0&&linked();
    part('detail').hidden=true;
    part('chain-view').hidden=!some;
    for(const node of part('images').children)node.hidden=!some;
    if(some)chain.paint();
    return;
  }
  if(view==='loss'){
    const some=rows.length>0&&state.chips.length>0;
    part('detail').hidden=true;
    part('loss-view').hidden=!some;
    for(const node of part('images').children)node.hidden=!some;
    if(some)paintLoss();
    return;
  }
  if(!ready){part('detail').hidden=true;return;}
  state.tree=tree();
  // Until something is chosen by hand, the largest branch of the wafers opens.
  if(fails&&(!state.open.fails||!state.touched)){
    const {open,start}=firstOpen(state.tree.top);
    state.open.fails=open;
    state.picked.fails=start?.id;
  }
  if(!fails&&!state.open.flow.size){
    for(const node of state.tree.top.children)state.open.flow.add(node.id);
    // The first Cat shows how a judge test meets its Monitors.
    for(let at=state.tree.top.children[0]?.children[0];at;at=at.children[0])state.open.flow.add(at.id);
  }
  if(!state.tree.all.has(state.picked[view]))state.picked[view]=fails?state.tree.top.children[0].id:null;
  state.rows=firstRows;
  paintTree();
  paintDetail();
}
// Yield Loss: what costs the most, and what the yield could become.
const lossViews={cat:['Fail Cat',chip=>chip.cat,cat=>[catText(cat),catName(cat)]],
  type:['Failure type',chip=>typeName(chip.main)??'',name=>[name||'No fail address','']],
  cause:['Suspected cause',chip=>chip.rule??'',id=>[ruleOf(id)?.cause??'No rule fits',ruleOf(id)?.status??'']],
  lot:['Lot',chip=>sourceOf(chip.source).lot,name=>[name,'']]};
const testedWafers=()=>state.wafersShown.filter(map=>map.classified);
const lossNow=(by=state.lossBy)=>{
  const wafers=testedWafers(),ids=new Set(wafers.map(map=>map.source));
  if(!state.saved.has(by))state.saved.set(by,new Map());
  return lossOf(state.chips.filter(chip=>ids.has(chip.source)),wafers.reduce((sum,map)=>sum+map.points.length,0),lossViews[by][1],state.saved.get(by));
};
const points=value=>value.toFixed(2);
// The Lot in which this row costs the most, in points of the chips of that Lot.
function worstLot(chips){
  const dies=new Map();
  for(const map of testedWafers())dies.set(sourceOf(map.source).lot,(dies.get(sourceOf(map.source).lot)??0)+map.points.length);
  return tally(chips,chip=>sourceOf(chip.source).lot).map(([lot,count])=>[lot,100*count/dies.get(lot)]).sort((a,b)=>b[1]-a[1])[0];
}
const lossHeads=()=>['No.',lossViews[state.lossBy][0],'Chips','Loss (points)','Running total','Wafers','Worst Lot'];
const lossCells=(row,number)=>[number+1,lossViews[state.lossBy][2](row.key).filter(Boolean).join(' · '),nfmt.format(row.count),points(row.loss),share(row.running,1),
  new Set(row.chips.map(chip=>chip.source)).size+' / '+testedWafers().length,worstLot(row.chips).map((value,at)=>at?points(value):value).join(' · ')];
function paintLoss(){
  const box=part('loss-view'),by=state.lossBy,result=lossNow(),high=result.rows[0].loss,sum=el('div',null,'loss-sum'),pickBy=el('span',null,'chips'),saved=state.saved.get(by);
  const figure=(name,value,note)=>{const node=el('div');node.append(el('small',name),el('b',value),el('span',note));sum.append(node);return node;};
  figure('Yield now',result.now.toFixed(2)+'%',plural(result.tested,'chip')+' tested');
  figure('Yield loss',points(result.loss)+' points',plural(result.rows.reduce((all,row)=>all+row.count,0),'failing chip'));
  const after=figure('Yield if recovered','',''),paintAfter=()=>{
    const {after:value,now}=lossNow();
    after.children[1].textContent='≤ '+value.toFixed(2)+'%';
    after.children[2].textContent=value>now?'+'+points(value-now)+' points at most':'Enter a % recovered below';
  };
  pickBy.setAttribute('role','group');
  pickBy.setAttribute('aria-label','Loss by');
  for(const [name,[title]] of Object.entries(lossViews)){
    const tab=button(title,()=>{state.lossBy=name;paintLoss();},name===by?'active':'');
    tab.setAttribute('aria-pressed',String(name===by));
    pickBy.append(tab);
  }
  const lines=result.rows.map((row,number)=>{
    const cells=lossCells(row,number),bar=el('i',null,'tree-bar'),input=Object.assign(el('input'),{type:'number',min:0,max:100,step:5,value:saved.get(row.key)??''}),gain=el('span',row.gain?'+'+points(row.gain):'—');
    bar.style.width=Math.max(1,100*row.loss/high)+'%';
    bar.style.background=by==='cat'?groups[row.chips[0].group].tone:'var(--film)';
    input.setAttribute('aria-label','Percent recovered of '+cells[1]);
    input.oninput=()=>{
      const value=Math.max(0,Math.min(100,Number(input.value)||0));
      value?saved.set(row.key,value):saved.delete(row.key);
      gain.textContent=value?'+'+points(row.loss*value/100):'—';
      paintAfter();
    };
    input.onchange=()=>{input.value=saved.get(row.key)??'';};
    // A Cat opens its branch of the tree.
    if(by==='cat')cells[1]=button(cells[1],()=>openCat(row.key),'quiet','Open this Cat in the Fail Tree');
    return [...cells.slice(0,4),bar,...cells.slice(4),input,gain];
  });
  const heads=lossHeads(),scroll=el('div',null,'fbm-scroll');
  scroll.append(table([...heads.slice(0,4),'',...heads.slice(4),'% recovered','Gain (points)'],lines,'loss-table'));
  const guess=by==='cause'?' Suspected causes are suggestions of Logic until they are confirmed.':'';
  box.replaceChildren(sum,pickBy,scroll,el('p','Each failing chip counts once. A recovered chip may still fail a later test, so the yield is an upper limit.'+guess,'hint'));
  paintAfter();
}
function openCat(cat){
  choose('fails');
  const node=[...state.tree?.all.values()??[]].find(own=>own.level===1&&own.key===cat);
  if(node)openFrom(node);
}
function choose(view){
  state.view=view;
  pageStore.set('studio.treeView',view);
  state.drawn.clear();
  if(chained(view)&&state.chips.length&&!linked())return void update();
  show();
  hint();
}
for(const tab of part('view').children)tab.onclick=()=>choose(tab.dataset.view);
part('open-all').onclick=()=>openAll(true);
part('close-all').onclick=()=>openAll(false);
part('add-rule').onclick=()=>editRule();
// What is missing for the view on screen.
function hint(){
  const rows=selectedRows();
  if(!scopedSources().length)return status('Import Raw Data into the Database first.');
  if(!base().cats.length)return status('This version has no Test Flow with a fail Cat. Put its file into the Flow folder.',true);
  if(state.view==='flow'||state.view==='logic')return status('');
  if(!rows.length)return status(pickHint+(state.view==='fails'?' Test Flow shows the branches without them.':''));
  if(!state.chips.length)return status('No failing chip on the selected wafers.');
  const without=state.wafersShown.filter(map=>map.classified&&!map.function).length;
  status(without?plural(without,'wafer')+' without Function data. Their fails are followed by the Monitors only.':'');
}
async function update(){
  const revision=++state.revision;
  paintFilters();
  const rows=selectedRows(),limits=failureRules(),key=JSON.stringify([scope(),limits]);
  if(!rows.length)state.touched=false;
  if(state.key!==key){state.key=key;state.known.clear();}
  try{
    const ids=rows.map(row=>row.id).filter(id=>!state.known.has(id));
    for(let i=0;i<ids.length;i+=5){
      status('');progress('Following the fails',i,ids.length);
      const found=await api('fail-report',{ids:ids.slice(i,i+5),limits});
      if(revision!==state.revision)return;
      for(const map of found.wafers)state.known.set(map.source,map);
    }
    state.wafersShown=rows.map(row=>state.known.get(row.id));
    state.chips=state.wafersShown.flatMap(map=>map.chips.map(chip=>({...chip,source:map.source})));
    await judge();
    if(revision!==state.revision)return;
    if(chained(state.view)&&state.chips.length&&!await chain.load(rows.map(row=>row.id),limits,key,()=>revision===state.revision))return;
    show();
    hint();
  }catch(error){
    s.shown.delete('tree');
    if(revision===state.revision)status(error.message,true);
  }
}
part('scope').onchange=()=>{state.lots.clear();state.wafers.clear();state.open={fails:null,flow:new Set()};state.touched=false;void update();};

// Exports. The Excel file holds the whole logic: the paths, every chip, the Test Flow branches and the rules.
const fileScope=name=>({lot_scopes:lotScopes(selectedRows().length?selectedRows():scopedSources()),category:'Fail Tree',item:{fails:'Fail tree',chain:'Data chain',loss:'Yield loss',flow:'Test Flow',logic:'Logic'}[state.view],filename:name});
const ruleNote='Same address: at least half of the fail addresses of the judge test · Failure types as in FBM info.';
// Counts and shares on screen are text. In the file they are numbers.
const amount=value=>typeof value!=='string'?value:/^[\d,]+$/.test(value)?Number(value.replaceAll(',','')):/^[\d.]+%$/.test(value)?{v:parseFloat(value)/100,percent:true,places:1}:value;
const amounts=rows=>rows.map(row=>row.map(amount));
function sheets(){
  const result=[],cats=new Map(base().cats.flatMap(({cat,tests})=>tests.map(test=>[test.tno,cat])));
  if(state.chips.length){
    const paths=grow(state.chips.map(chip=>[chip,chip.path])),leaves=[...paths.all.values()].filter(node=>node.id&&!node.children.length).sort((a,b)=>b.chips.length-a.chips.length);
    result.push({name:'Fail Tree',note:ruleNote,heads:1,rows:[[...levels.fails,'Kind','Process','Next step','Status','Chips','% of all fails'],...leaves.map(node=>{
      const at=[];for(let own=node;own.id;own=own.parent)at[own.level]=own.label;
      const rule=ruleOf(node.key);
      return [...levels.fails.map((_,level)=>at[level]??'—'),rule?.nature??'—',rule?.process||'—',rule?.check||'—',rule?.status??'—',node.chips.length,{v:node.chips.length/state.chips.length,percent:true,places:1}];
    })]});
    if(linked())result.push(...chain.sheets());
    const by=state.lossBy;
    for(state.lossBy of Object.keys(lossViews)){
      const loss=lossNow();
      result.push({name:'Loss by '+lossViews[state.lossBy][0],title:'Yield loss by '+lossViews[state.lossBy][0].toLowerCase(),
        note:'Yield now '+loss.now.toFixed(2)+'% · Loss '+points(loss.loss)+' points · Yield if recovered at most '+loss.after.toFixed(2)+'%',heads:1,
        rows:[['No.',lossViews[state.lossBy][0],'Chips','Loss (points)','Running total','Wafers','Worst Lot','% recovered','Gain (points)'],...loss.rows.map((row,number)=>{
          const cells=lossCells(row,number);
          return [number+1,cells[1],row.count,{v:row.loss,places:2},{v:row.running,percent:true,places:1},...cells.slice(5),state.saved.get(state.lossBy).get(row.key)??0,{v:row.gain,places:2}];
        })]});
    }
    state.lossBy=by;
    result.push({name:'Chips',note:ruleNote,heads:1,rows:[chipHeads,...amounts(state.chips.map(chipCells))]});
    const node=state.tree?.all.get(state.picked.fails),compared=state.processResult;
    if(node?.chips?.length&&state.view==='fails'){
      result.push({name:'Monitors',title:'Monitor tests at the same voltage',note:pathText(node),heads:1,rows:[monitorHeads,...amounts(monitorRows(node.chips))]}, {name:'Failure types',title:'Address failure types',note:pathText(node),heads:1,rows:[typeHeads,...amounts(typeRows(node.chips))]});
      if(compared?.node===node&&compared.result.rows.length)result.push({name:'Process',title:'Is it one process step?',note:pathText(node)+' · Change in % points of the chips per wafer',heads:1,
        rows:[['Key layer','Recipe','Reference','Wafers',...compared.compared.flatMap((own,at)=>[at?columnName(own):'This branch','Result'])],
          ...compared.result.rows.map(row=>[row.layer,row.recipe,row.reference,row.wafers,...row.cells.flatMap(cell=>[cell.effect===undefined?'—':{v:cell.effect,places:2},results[cell.result]])])]});
    }
  }
  result.push({name:'Test Flow',note:'Judge tests of every fail Cat and the Monitor tests at the same voltage',heads:1,rows:[flowHeads,...amounts(flowPaths().filter(([line])=>line.kind===undefined).map(([line])=>flowCells(cats.get(line.tno),line)))]},
    {name:'Logic',note:'The first rule that fits applies',heads:1,rows:[['No.','When','Suspected cause','Kind','Process','Next step','Status','Note','Rule'],
      ...state.catalog.logic.rules.map((rule,number)=>[number+1,whenText(rule),rule.cause,rule.nature,rule.process||'—',rule.check||'—',rule.status,rule.note||'—',kindText[rule.kind]])]});
  return result;
}
part('images').append(...['svg','png'].map(format=>exportButton('Export '+format.toUpperCase(),'Save the tree as '+format.toUpperCase(),()=>
  state.view==='chain'?exportPageImage(part('chain-view'),'Data Chain',plural(state.chips.length,'failing chip')+' · '+plural(state.wafersShown.length,'wafer'),fileScope('Data Chain'),format):
  state.view==='loss'?exportPageImage(part('loss-view'),'Yield Loss',plural(state.chips.length,'failing chip')+' · '+plural(state.wafersShown.length,'wafer'),fileScope('Yield Loss by '+lossViews[state.lossBy][0]),format):
  exportTree(part('canvas'),state.view==='flow'?'Test Flow Branches':'Fail Tree',state.view==='flow'?'Judge tests and the Monitor tests at the same voltage':plural(state.chips.length,'failing chip')+' · '+plural(state.wafersShown.length,'wafer'),fileScope(state.view==='flow'?'Test Flow Branches':'Fail Tree'),format))));
part('tools').append(exportButton('Export Excel','Save the paths, chips, Test Flow branches and the logic',()=>{
  if(!scopedSources().length)throw new Error('Import Raw Data into the Database first.');
  return saveTables(sheets(),fileScope('Fail Tree'));
}));

async function refresh(){
  const token=++state.revision;
  try{
    const [catalog]=await Promise.all([api('fail-catalog'),loadLotSplits()]);
    if(token!==state.revision)return;
    for(const row of catalog.sources)Object.assign(row,{realLot:row.lot,lot:lotName(row)});
    const previous=scope();
    state.catalog=catalog;
    state.key=null;
    lotOptions(part('scope'),[...new Set(catalog.sources.map(row=>row.scope))].sort(numericOrder).map(name=>[name,stageMenuText(name)]),previous);
    if(scope()!==previous){state.lots.clear();state.wafers.clear();}
    await update();
  }catch(error){
    s.shown.delete('tree');
    if(token===state.revision)status(error.message,true);
  }
}
function renameLots(before,after){
  if(!before.some(name=>state.lots.has(name)))return;
  for(const name of before)state.lots.delete(name);
  for(const name of after)state.lots.add(name);
}
// The branch of one Cat, for the Yield Table. Its largest path opens.
function follow(source,cat){
  if(state.view!=='fails')choose('fails');
  const node=[...state.tree?.all.values()??[]].find(own=>own.level===1&&own.key===cat);
  if(!node||!node.chips.some(chip=>chip.source===source))return;
  openFrom(node);
}
function openFrom(node){
  const open=state.open.fails;
  open.clear();
  for(const own of state.tree.top.children)open.add(own.id);
  for(let at=node;at;at=at.children[0])open.add(at.id);
  pick(node);
}
return Object.assign(refresh,{renameLots,follow,
  chosen:()=>({lots:state.lots,rows:selectedRows(),scope:scope()}),
  choose:({lots,rows,scope:wanted})=>{
    const field=part('scope');
    if([...field.options].some(option=>option.value===wanted))field.value=wanted;
    state.lots=new Set(lots);
    state.wafers=new Set(rows.map(row=>row.id));
    return update();
  }});
})();
