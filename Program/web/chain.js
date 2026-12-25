// Data Chain of Fail Tree: judge test, Function sweeps, Monitor sweeps, failure type and fail address of every failing chip.
// tools: the state and the helpers of Fail Tree. The numbers come from fail_chain.py.
function failChain(tools){
'use strict';
const {state,button,table,block,tally,plural,volts,share,sourceOf,waferLabel,typeName,catText,itemOf,ruleOf,status}=tools;
const own={known:new Map(),meta:null,wafer:null,gap:null,sweep:null,type:null,chip:null,rows:50,spread:0,places:null};
const box=()=>document.getElementById('tree-chain-view');
const links={judge:['Judge test','The judge test of the Cat lists its fail bits'],monitor:['Monitor repeats it','A Monitor sweep lists at least half of the same addresses'],
  address:['Addresses complete','No fail address is missing at the judge test'],cause:['Suspected cause','A rule of Logic fits']};
const stops={judge:'No judge test',monitor:'No Monitor repeats it',address:'Addresses missing',cause:'No rule fits',dc:'No fail bits'};
const repeats={same:'At the judge voltage',lower:'Only at lower voltage',unknown:"Can't tell",never:'Not repeated',nodata:'No data'};
const shortName=name=>name.replace(/ Monitor$/,'').replace(/ pBL$/,' pBL');
const gapOf=chip=>chip.chain.gap??(ruleOf(chip.rule)?null:'cause');
const lineOf=(chip,name)=>chip.chain.function[name]??chip.chain.monitors[name];
const sweepNames=()=>[...Object.keys(own.meta.functions),...Object.keys(own.meta.monitors)];
const isMonitor=name=>name in own.meta.monitors;
const chipsNow=()=>state.chips.filter(chip=>chip.chain&&(own.wafer===null||chip.source===own.wafer));
const bitsOf=chips=>chips.filter(chip=>gapOf(chip)!=='dc');
const counted=(rows,name=text=>text)=>rows.map(([key,count])=>name(key)+' ×'+nfmt.format(count)).join(' · ')||'—';
const vminText=([kind,voltage],steps)=>({vmin:volts(voltage),below:'≤'+volts(voltage),'no-fail':'No fail',upper:'—',uncertain:'?',missing:'—'})[kind]??'—';
const paintTitle=text=>el('p',text,'chain-lead');

async function load(ids,limits,key,current){
  if(own.key!==key){own.key=key;own.known.clear();}
  const missing=ids.filter(id=>!own.known.has(id));
  for(let i=0;i<missing.length;i+=5){
    status('');progress('Linking the sweeps',i,missing.length);
    const found=await api('fail-chain',{ids:missing.slice(i,i+5),limits});
    if(!current())return false;
    for(const map of found.wafers)own.known.set(map.source,map);
    own.meta={functions:found.functions,monitors:found.monitors,judges:found.judges};
  }
  const lines=new Map(ids.map(id=>[id,new Map(own.known.get(id).chips.map(chip=>[chip.x+','+chip.y,chip]))]));
  for(const chip of state.chips)chip.chain=lines.get(chip.source).get(chip.x+','+chip.y);
  if(!ids.includes(own.wafer))own.wafer=null;
  // The Monitor that repeats most fails comes first.
  if(!sweepNames().includes(own.sweep))own.sweep=monitorTally(state.chips)[0]?.[0]??sweepNames()[0];
  if(own.chip&&!state.chips.includes(own.chip))own.chip=state.chips.find(chip=>chip.source===own.chip.source&&chip.x===own.chip.x&&chip.y===own.chip.y)??null;
  return true;
}

// How many chips are left after every link.
function funnel(){
  const chips=chipsNow(),fails=bitsOf(chips),node=el('div',null,'chain-steps'),order=Object.keys(links);
  let left=fails.length;
  const card=(name,count,note,gap,title)=>{
    const step=button('',()=>{own.gap=own.gap===gap?null:gap;own.rows=50;paint();},'chain-step',title);
    step.setAttribute('aria-pressed',String(gap!==undefined&&own.gap===gap));
    step.append(el('small',name),el('b',nfmt.format(count)),el('span',note));
    if(gap===undefined)step.onclick=()=>{own.gap=null;paint();};
    node.append(step);
  };
  card('Chips with fail bits',left,plural(chips.length-left,'chip')+' without fail bits');
  for(const gap of order){
    const lost=fails.filter(chip=>gapOf(chip)===gap).length;
    left-=lost;
    card(links[gap][0],left,lost?'−'+nfmt.format(lost)+' stop here':'None stops here',gap,links[gap][1]+'. Click to list the chips that stop here.');
  }
  return node;
}
const complete=chips=>bitsOf(chips).filter(chip=>gapOf(chip)===null).length;
const judgeText=chips=>counted(tally(chips,chip=>catText(chip.cat)+(chip.voltage==null?'':' '+volts(chip.voltage))));
// Which Function patterns fail at the judge addresses, at the judge voltage.
const foundBy=chip=>Object.entries(chip.chain.function).filter(([,line])=>line.state==='same').map(([name])=>name).join(' + ')||(Object.values(chip.chain.function).some(line=>line.state!=='nodata')?'None':'No data');
const repeatText=chip=>chip.chain.lead?shortName(chip.chain.lead)+' '+volts(chip.chain.monitors[chip.chain.lead].at):repeats[chip.chain.repeat];
const waferHeads=['Wafer','Fail chips','Complete','Judge test','Function at the same addresses','Monitors at the judge voltage','0 bit Vmin','Failure type','Fail address','Suspected cause'];
function monitorTally(chips){
  const found=new Map();
  for(const chip of chips)for(const [name,line] of Object.entries(chip.chain.monitors))if(line.state==='same')found.set(name,(found.get(name)??0)+1);
  return [...found].sort((a,b)=>b[1]-a[1]);
}
const vminTally=chips=>tally(chips.filter(chip=>chip.chain.lead),chip=>vminText(chip.chain.monitors[chip.chain.lead].vmin));
function addressText(chips){
  const failures=chips.flatMap(chip=>chip.chain.failures.map(own=>[chip,own]));
  if(!failures.length)return '—';
  return plural(failures.length,'failure')+' in '+plural(new Set(failures.map(([chip,own])=>[chip.x,chip.y,own[1]].join())).size,'BLK');
}
function waferCells(id,chips){
  const fails=bitsOf(chips);
  return [waferLabel(sourceOf(id)),nfmt.format(chips.length),share(complete(chips),fails.length),judgeText(chips),counted(tally(fails,foundBy)),counted(monitorTally(fails),shortName),counted(vminTally(fails)),
    counted(tally(fails.filter(chip=>chip.main!=null),chip=>typeName(chip.main))),addressText(fails),counted(tally(chips,chip=>ruleOf(chip.rule)?.cause??'No rule fits').slice(0,2))];
}
const byLot=()=>[...state.wafersShown].sort((a,b)=>{const [one,two]=[a,b].map(map=>sourceOf(map.source));return numericOrder(one.lot,two.lot)||one.wafer-two.wafer;});
function waferBlock(){
  const groups=new Map(byLot().map(map=>[map.source,[]]));
  for(const chip of state.chips)groups.get(chip.source)?.push(chip);
  const chart=table(waferHeads,[...groups].map(([id,chips])=>{
    const cells=waferCells(id,chips),name=button(cells[0],()=>{own.wafer=own.wafer===id?null:id;own.rows=50;own.chip=null;paint();},'quiet','Show only this wafer below');
    name.setAttribute('aria-pressed',String(own.wafer===id));
    const done=el('span',null,'chain-done'),bar=el('i'),fill=el('i');
    fill.style.width=cells[2]==='—'?0:cells[2];
    bar.append(fill);
    done.append(bar,el('b',cells[2]));
    // Every "value ×count" stays in one piece.
    const pieces=text=>{const node=el('span',null,'chain-pieces');node.append(...text.split(' · ').map(piece=>el('span',piece)));return node;};
    return [name,cells[1],done,...cells.slice(3).map(pieces)];
  }),'chain-wafers');
  [...groups.keys()].forEach((id,at)=>chart.tBodies[0].rows[at].classList.toggle('chain-picked',own.wafer===id));
  const scroll=el('div',null,'fbm-scroll fbm-list tree-scroll');
  scroll.append(chart);
  return block('Chain of every wafer',scroll);
}

// Every sweep against the judge tests: the same addresses, and the Cat it foresees without looking at addresses.
function foreseen(name){
  const sum=new Map();
  for(const map of state.wafersShown)if(own.wafer===null||map.source===own.wafer)
    for(const [cat,found,count] of own.known.get(map.source)?.foresee[name]??[])sum.set(cat+'>'+found,(sum.get(cat+'>'+found)??0)+count);
  const rows=[...sum].map(([key,count])=>[...key.split('>').map(Number),count]),add=test=>rows.filter(test).reduce((all,row)=>all+row[2],0);
  return {rows,fails:add(([cat,found])=>cat&&found>=0),hit:add(([cat,found])=>cat&&cat===found),caught:add(([cat,found])=>cat&&found>0),
    passes:add(([cat,found])=>!cat&&found>=0),over:add(([cat,found])=>!cat&&found>0)};
}
const judgedChips=()=>chipsNow().filter(chip=>chip.state==='judged');
function sweepRow(name){
  const near=/retention/i.test(name)?.02:1e-9,lines=judgedChips().filter(chip=>lineOf(chip,name)?.steps.some(step=>step[1]!=null&&Math.abs(step[0]-chip.voltage)<=near+1e-9)).map(chip=>lineOf(chip,name)),count=kind=>lines.filter(line=>line.state===kind).length;
  const cells=[isMonitor(name)?'Monitor':'Function',nfmt.format(lines.length),share(count('same'),lines.length),share(count('lower'),lines.length),share(count('never'),lines.length),share(count('unknown'),lines.length)];
  if(!isMonitor(name))return [name,...cells,'—','—','—'];
  const {fails,hit,caught,passes,over}=foreseen(name);
  return [name,...cells,share(hit,fails),share(caught,fails),share(over,passes)];
}
const sweepHeads=['Sweep','Kind','Chips with a step at their judge voltage','Same address at the judge voltage','Only at lower voltage','Not repeated',"Can't tell",'Foresees the Cat','Fails when the judge fails','Fails when the judge passes'];
function sweepBlock(){
  const names=sweepNames(),chart=table(sweepHeads,names.map(name=>{
    const cells=sweepRow(name),pick=button(name,()=>{own.sweep=name;paint();},'quiet','Show this sweep in the tables below');
    pick.setAttribute('aria-pressed',String(own.sweep===name));
    return [pick,...cells.slice(1)];
  }),'chain-sweeps');
  names.forEach((name,at)=>chart.tBodies[0].rows[at].classList.toggle('chain-picked',own.sweep===name));
  const scroll=el('div',null,'fbm-scroll');
  scroll.append(chart);
  return block('Judge tests against every sweep',scroll);
}
// rows: [label, [counts]]. mark tells which cell means agreement.
function matrix(heads,rows,mark,title){
  const node=el('table',null,'fbm-table chain-matrix'),head=node.createTHead().insertRow(),body=node.createTBody();
  for(const text of heads)head.append(el('th',text));
  rows.forEach(({name,cells},at)=>{
    const line=body.insertRow(),all=cells.reduce((sum,count)=>sum+count,0);
    line.append(el('th',name));
    cells.forEach((count,column)=>{
      const cell=line.insertCell();
      cell.textContent=count?nfmt.format(count):'';
      if(count){cell.className='chain-count';cell.style.setProperty('--part',Math.round(6+34*count/all)+'%');}
      cell.classList.toggle('chain-agree',mark(at,column));
      cell.title=title(at,column,count,all);
    });
    line.insertCell().textContent=nfmt.format(all);
  });
  const scroll=el('div',null,'fbm-scroll');
  scroll.append(node);
  return scroll;
}
function voltageRows(name){
  const chips=judgedChips().filter(chip=>lineOf(chip,name)&&lineOf(chip,name).state!=='nodata'),steps=isMonitor(name)?own.meta.monitors[name]:[...own.meta.functions[name]];
  const kinds=[...new Set(chips.map(chip=>chip.voltage+'|'+chip.cat))].map(key=>key.split('|').map(Number)).sort((a,b)=>b[0]-a[0]||b[1]-a[1]);
  const columns=[...steps,'never','unknown'];
  return {steps,columns,rows:kinds.map(([voltage,cat])=>{
    const mine=chips.filter(chip=>chip.cat===cat&&chip.voltage===voltage).map(chip=>lineOf(chip,name));
    return {name:catText(cat)+' · '+volts(voltage),voltage,cells:columns.map(at=>mine.filter(line=>typeof at==='string'?line.state===at:line.at===at).length)};
  })};
}
function catRows(name){
  const {rows}=foreseen(name),order=[...new Set(own.meta.judges.map(([cat])=>cat))],seen=order.filter(cat=>rows.some(row=>row[0]===cat||row[1]===cat)),columns=[...seen,0,-1];
  const label=cat=>cat>0?catText(cat):cat?"Can't tell":'Pass';
  return {columns,label,rows:[...seen,0].filter(cat=>rows.some(row=>row[0]===cat)).map(cat=>({name:label(cat),cat,cells:columns.map(found=>rows.filter(row=>row[0]===cat&&row[1]===found).reduce((sum,row)=>sum+row[2],0))}))};
}
function crossBlock(){
  const name=own.sweep,sides=el('div',null,'tree-side chain-cross'),at=voltageRows(name),nodes=[];
  nodes.push(at.rows.length?matrix(['Judge test',...at.steps.map(volts),repeats.never,repeats.unknown,'Chips'],at.rows,(row,column)=>at.columns[column]===at.rows[row].voltage,
    (row,column,count,all)=>typeof at.columns[column]==='string'?nfmt.format(count)+' of '+plural(all,'chip'):name+' lists the same addresses from '+volts(at.columns[column])+' down\n'+nfmt.format(count)+' of '+plural(all,'chip')):
    el('p','No judged chip has data of this sweep.','hint'));
  sides.append(block('Highest voltage at which '+name+' lists the same addresses',...nodes));
  if(isMonitor(name)){
    const cats=catRows(name);
    sides.append(block('Cat that '+name+' foresees',cats.rows.length?matrix(['Cat',...cats.columns.map(cats.label),'Chips'],cats.rows,(row,column)=>cats.columns[column]===cats.rows[row].cat,
      (row,column,count,all)=>cats.rows[row].name+' judged, '+cats.label(cats.columns[column])+' foreseen\n'+nfmt.format(count)+' of '+plural(all,'chip')):el('p','No step at the voltage of a judge test.','hint')));
  }
  return sides;
}

// Where the failures lie. A chip that reached the address limit lists only its first BLKs, so it is left out.
const placed=()=>chipsNow().filter(chip=>chip.chain.failures.length&&!chip.cut&&(own.type===null||chip.chain.failures.some(failure=>failure[0]===own.type)));
const placeText=([,blk,wl,bl,io])=>['BLK '+blk,wl<0?'':'WL '+wl,bl<0?'':'BL '+bl,io<0?'':'IO '+io].filter(Boolean).join(' · ');
const spreadLead=({axes,clear})=>{
  const found=axes.flatMap(axis=>axis.bins.flatMap(([count,chance],at)=>chance<clear?[axis.name+' '+rangeOf(axis,at)+' fails in '+plural(count,'chip')+', '+axis.expected.toFixed(1)+' expected']:[]));
  return found.length?found.join(' · '):'No BLK, WL, BL or IO range fails in more chips than an even spread gives.';
};
const rangeOf=(axis,at)=>axis.wide===1?String(at):at*axis.wide+'–'+((at+1)*axis.wide-1);
function spreadBlock(){
  const chips=chipsNow().filter(chip=>chip.chain.failures.length),types=tally(chips.flatMap(chip=>[...new Set(chip.chain.failures.map(own=>own[0]))]),kind=>kind).sort((a,b)=>a[0]-b[0]);
  if(own.type!==null&&!types.some(([kind])=>kind===own.type))own.type=null;
  const tabs=el('span',null,'chips'),result=el('div',null,'chain-spread'),token=++own.spread;
  tabs.setAttribute('role','group');
  tabs.setAttribute('aria-label','Failure type');
  for(const [kind,count] of [[null,chips.length],...types]){
    const tab=button((kind===null?'All types':typeName(kind))+' '+nfmt.format(count),()=>{own.type=kind;paint();},own.type===kind?'active':'');
    tab.setAttribute('aria-pressed',String(own.type===kind));
    tabs.append(tab);
  }
  const used=placed();
  own.places=null;
  if(!used.length)result.append(el('p','No fail address to show.','hint'));
  else void (async()=>{
    try{
      const found=await api('fail-spread',{chips:used.map(chip=>chip.chain.failures.filter(failure=>own.type===null||failure[0]===own.type))});
      if(token!==own.spread)return;
      own.places={...found,chips:used};
      const charts=el('div',null,'chain-axes');
      for(const axis of found.axes){
        const high=Math.max(axis.expected,...axis.bins.map(([count])=>count),1),chart=el('div',null,'chain-axis'),bars=el('div',null,'chain-bars');
        axis.bins.forEach(([count,chance],at)=>{
          const bar=el('div',null,chance<found.clear?'chain-bar chain-clear':'chain-bar'),fill=el('i');
          fill.style.height=100*count/high+'%';
          bar.append(fill);
          bar.title=axis.name+' '+rangeOf(axis,at)+'\n'+plural(count,'chip')+' · '+axis.expected.toFixed(1)+' expected'+(chance<1?'\nchance '+(chance<.001?'< 0.1%':(100*chance).toFixed(1)+'%'):'');
          bars.append(bar);
        });
        const mean=el('span',null,'chain-mean');
        mean.style.bottom=100*axis.expected/high+'%';
        bars.append(mean);
        const ends=el('div',null,'chain-ends');
        ends.append(el('span','0'),el('span',String(axis.wide*16-1)));
        chart.append(el('b',axis.name),el('small',plural(axis.failures,'failure')+' · '+plural(axis.chips,'chip')+' · highest '+nfmt.format(Math.max(...axis.bins.map(([count])=>count)))),bars,ends);
        charts.append(chart);
      }
      result.replaceChildren(paintTitle(spreadLead(found)),charts);
      const cut=chips.filter(chip=>chip.cut).length;
      result.append(el('p','Chips per range. The line is an even spread.'+(cut?' '+plural(cut,'chip')+' with missing addresses left out.':''),'hint'));
      if(found.repeats.length){
        const scroll=el('div',null,'fbm-scroll fbm-list tree-scroll');
        scroll.append(table(['Same fail address','Chips','Where'],found.repeats.slice(0,50).map(([blk,wl,bl,io,at])=>[placeText([0,blk,wl,bl,io]),at.length,at.map(number=>{const chip=used[number];return waferLabel(sourceOf(chip.source))+' X'+chip.x+' Y'+chip.y;}).join(' · ')]),'chain-repeats'));
        result.append(el('p',plural(found.repeated,'address').replace(/addresss$/,'addresses')+' failing in several chips. Expected by chance: '+(found.expected<.01?'< 0.01':found.expected.toFixed(2))+' pairs.','chain-lead'),scroll);
      }
    }catch(error){if(token===own.spread)result.replaceChildren(el('p',error.message,'vm-error'));}
  })();
  return block('Fail address distribution',tabs,result);
}

// One chip: every sweep over the voltages. A cell has the fail bits, and how many judge addresses the sweep has listed down to here.
function growText(chip){
  const steps=own.meta.monitors[chip.chain.lead]??[],found=[];
  chip.chain.grows.forEach((step,at)=>{if(step&&step[0]!=null&&step[0]!==found.at(-1)?.[0])found.push([step[0],steps[at]]);});
  return found.map(([kind,voltage])=>typeName(kind)+' '+volts(voltage)).join(' → ')||'—';
}
function strip(chip){
  const row=sourceOf(chip.source),lines=[...Object.entries(chip.chain.function),...Object.entries(chip.chain.monitors)].filter(([,line])=>line.steps.length);
  const voltages=[...new Set(lines.flatMap(([,line])=>line.steps.map(step=>step[0])))].sort((a,b)=>b-a),chart=el('table',null,'fbm-table chain-strip'),head=chart.createTHead().insertRow(),body=chart.createTBody();
  for(const text of ['Sweep',...voltages.map(volts),'Same address from','0 bit Vmin'])head.append(el('th',text));
  voltages.forEach((voltage,at)=>head.cells[at+1].classList.toggle('fbm-now',voltage===chip.voltage));
  for(const [name,line] of lines){
    const tr=body.insertRow(),label=el('th',name);
    label.classList.toggle('chain-main',name===chip.chain.lead);
    tr.append(label);
    for(const voltage of voltages){
      const cell=tr.insertCell(),step=line.steps.find(own=>own[0]===voltage);
      if(!step||step[1]==null){cell.className='chain-none';cell.title='Not tested';continue;}
      const [,count,shared]=step,same=chip.listed>0&&2*shared>=chip.listed;
      cell.className=same?'chain-same':count?'chain-other':'';
      cell.append(el('b',nfmt.format(count)));
      if(count||shared)cell.append(el('small',nfmt.format(shared)+'/'+nfmt.format(chip.listed)));
      cell.title=name+' at '+volts(voltage)+'\n'+plural(count,'fail bit')+' · '+nfmt.format(shared)+' of '+nfmt.format(chip.listed)+' judge addresses';
    }
    tr.insertCell().textContent=line.at==null?repeats[line.state]:volts(line.at);
    tr.insertCell().textContent=line.vmin?vminText(line.vmin):'—';
  }
  const node=el('div',null,'chain-chip'),scroll=el('div',null,'fbm-scroll'),bar=el('div',null,'tree-title'),key=el('p',null,'chain-key');
  bar.append(el('h4',waferLabel(row)+' · X'+chip.x+' Y'+chip.y+' · '+catText(chip.cat)+(chip.voltage==null?'':' at '+volts(chip.voltage))));
  if(chip.chain.lead)bar.append(button('Vmin',safe(()=>refreshVmin.openFail({row,monitor:chip.chain.lead,x:chip.x,y:chip.y})),'quiet','Open Chip Vmin Check of '+chip.chain.lead));
  const item=chip.state==='judged'?'TNO '+chip.tno:chip.chain.lead;
  if(item&&chip.voltage!=null)bar.append(button('FBM',safe(()=>refreshFbm.openFail({row,item,voltage:chip.voltage,x:chip.x,y:chip.y})),'quiet','Open the failures of '+item));
  scroll.append(chart);
  const facts=el('ul',null,'chain-facts'),fact=(name,text)=>{const line=el('li');line.append(el('b',name+': '),text);facts.append(line);};
  fact('Judge',chip.state==='judged'?'TNO '+chip.tno+' '+itemOf(chip.tno).name+', '+plural(chip.count,'fail bit')+(chip.cut?' ('+nfmt.format(chip.listed)+' addresses recorded)':''):chip.state==='monitor'?'No judge data. Followed from the Monitors.':'No fail bits to follow.');
  if(chip.chain.failures.length){
    fact('Failure type',growText(chip)==='—'?typeName(chip.main):growText(chip)+' in '+chip.chain.lead);
    fact('Fail address',chip.chain.failures.slice(0,4).map(own=>typeName(own[0])+' at '+placeText(own)).join(' | ')+(chip.chain.failures.length>4?' | +'+(chip.chain.failures.length-4)+' more':''));
  }
  const rule=ruleOf(chip.rule);
  fact('Suspected cause',rule?rule.cause+' ('+rule.status+')':'No rule fits');
  fact('Chain',gapOf(chip)?'Stops: '+stops[gapOf(chip)]:'Complete');
  for(const [name,text] of [['chain-same','Fails at the judge addresses'],['chain-other','Fails at other addresses'],['chain-none','Not tested']]){const mark=el('i',null,name),label=el('span');label.append(mark,text);key.append(label);}
  node.append(bar,facts);
  if(lines.length)node.append(scroll,key);
  return node;
}
const chipHeads=['Lot','Wafer','X','Y','Cat','Judge test','VDDC','Fail bits','Function at the same address','Monitor repeats','0 bit Vmin','Failure type','Fail address','Suspected cause','Chain'];
const chipCells=chip=>{
  const row=sourceOf(chip.source),{failures,lead,monitors}=chip.chain;
  return [row.lot,lotWafer(row.wafer),chip.x,chip.y,catText(chip.cat),chip.state==='judged'?'TNO '+chip.tno+' '+itemOf(chip.tno).name:chip.state==='monitor'?'Monitors only':'—',volts(chip.voltage),chip.count==null?'—':nfmt.format(chip.count)+(chip.cut?' ＊':''),
    gapOf(chip)==='dc'?'—':foundBy(chip),gapOf(chip)==='dc'?'—':repeatText(chip),lead?vminText(monitors[lead].vmin):'—',growText(chip)==='—'?typeName(chip.main)??'—':growText(chip),
    failures.length?placeText(failures[0])+(failures.length>1?' +'+(failures.length-1):''):'—',ruleOf(chip.rule)?.cause??'No rule fits',gapOf(chip)?stops[gapOf(chip)]:'Complete'];
};
const listed=()=>chipsNow().filter(chip=>own.gap===null||gapOf(chip)===own.gap);
function chipBlock(){
  const chips=listed();
  if(!chips.length)return block('Chips',el('p',own.gap?'No chip stops at this link.':'No failing chip.','hint'));
  if(!chips.includes(own.chip))own.chip=chips.find(chip=>gapOf(chip)===own.gap&&chip.chain.lead)??chips[0];
  const lines=chips.slice(0,own.rows),chart=table(['',...chipHeads],lines.map(chip=>{
    const look=button('Show',()=>{own.chip=chip;paint();},'quiet','Show all sweeps of this chip');
    look.setAttribute('aria-pressed',String(chip===own.chip));
    return [look,...chipCells(chip)];
  }),'chain-chips');
  lines.forEach((chip,at)=>chart.tBodies[0].rows[at].classList.toggle('chain-picked',chip===own.chip));
  const scroll=el('div',null,'fbm-scroll fbm-list tree-scroll'),nodes=[strip(own.chip),scroll];
  scroll.append(chart);
  if(chips.length>lines.length)nodes.push(button('Show all '+nfmt.format(chips.length),()=>{own.rows=Infinity;paint();},'secondary'));
  return block('Chips'+(own.gap?' that stop here: '+stops[own.gap]:''),...nodes);
}
function paint(){
  const node=box(),tops=[...node.querySelectorAll('.tree-scroll')].map(own=>own.scrollTop);
  const chosen=own.wafer===null?null:button('All wafers',()=>{own.wafer=null;own.chip=null;paint();},'secondary','Now: '+waferLabel(sourceOf(own.wafer)));
  const fails=bitsOf(chipsNow()),lead=paintTitle((own.wafer===null?plural(state.wafersShown.length,'wafer'):waferLabel(sourceOf(own.wafer)))+': '+nfmt.format(complete(chipsNow()))+' of '+plural(fails.length,'chip')+' with fail bits have a complete chain.');
  if(chosen)lead.append(' ',chosen);
  node.replaceChildren(lead,funnel(),waferBlock(),chipBlock(),sweepBlock(),crossBlock(),spreadBlock());
  // The tables keep their place when something in them is chosen.
  [...node.querySelectorAll('.tree-scroll')].forEach((own,at)=>{own.scrollTop=tops[at]??0;});
}

// Vmin and failure type of the chips that a Monitor repeats, for the Test Flow branches.
function repeatedBy(tno,monitor){
  const judged=state.chips.filter(chip=>chip.chain&&chip.tno===tno&&chip.state==='judged'),lines=judged.flatMap(chip=>chip.monitors.filter(([own])=>own===monitor).map(([,count,shared])=>({chip,count,shared})));
  const same=lines.filter(({chip,count,shared})=>count>0&&chip.listed&&2*shared>=chip.listed).map(({chip})=>chip);
  return {tested:lines.length,same};
}
const vminOf=(chips,name)=>name in (own.meta?.monitors??{})?tally(chips.filter(chip=>chip.chain.monitors[name]),chip=>vminText(chip.chain.monitors[name].vmin)).map(([text,count])=>'Vmin '+text+' ×'+nfmt.format(count)).join(' · '):'';
function sheets(){
  const number=text=>/^[\d,]+$/.test(text)?Number(text.replaceAll(',','')):/^[\d.]+%$/.test(text)?{v:parseFloat(text)/100,percent:true,places:1}:text,clean=rows=>rows.map(row=>row.map(cell=>typeof cell==='string'?number(cell):cell));
  const before=own.wafer;
  own.wafer=null;
  try{
    const groups=byLot().map(map=>[map.source,state.chips.filter(chip=>chip.source===map.source)]),note='Same address: at least half of the fail addresses of the judge test · Vmin as in Vmin info. · Failure types as in FBM info.';
    const result=[{name:'Wafer Chain',title:'Chain of every wafer',note,heads:1,rows:[waferHeads,...clean(groups.map(([id,chips])=>waferCells(id,chips)))]},
      {name:'Chip Chain',title:'Chain of every failing chip',note,heads:1,rows:[chipHeads,...clean(state.chips.map(chipCells))]},
      {name:'Sweeps',title:'Judge tests against every sweep',note,heads:1,rows:[sweepHeads,...clean(sweepNames().map(sweepRow))]}];
    for(const name of sweepNames()){
      const at=voltageRows(name);
      if(at.rows.length)result.push({name:('V '+name).slice(0,31),title:'Highest voltage at which '+name+' lists the same addresses',note,heads:1,rows:[['Judge test',...at.steps.map(volts),repeats.never,repeats.unknown],...at.rows.map(row=>[row.name,...row.cells])]});
      const cats=isMonitor(name)?catRows(name):{rows:[]};
      if(cats.rows.length)result.push({name:('Cat '+name).slice(0,31),title:'Cat that '+name+' foresees',note:'Rows: Cat of the chip · Columns: Cat foreseen by the Monitor',heads:1,rows:[['Cat',...cats.columns.map(cats.label)],...cats.rows.map(row=>[row.name,...row.cells])]});
    }
    result.push({name:'Fail Address',title:'Failures at the judge test',note:'All: a BL runs through all WLs, a WL through all BLs and IOs',heads:1,rows:[['Lot','Wafer','X','Y','Cat','VDDC','Failure type','BLK','WL','BL','IO','Fail bits'],
      ...state.chips.flatMap(chip=>{const row=sourceOf(chip.source);return chip.chain.failures.map(([kind,...place])=>[row.lot,lotWafer(row.wafer),chip.x,chip.y,catText(chip.cat),volts(chip.voltage),typeName(kind),...place.slice(0,4).map(value=>value<0?'All':value),place[4]]);})]});
    return result;
  }finally{own.wafer=before;}
}
return {load,paint,sheets,repeatedBy,vminOf};
}
