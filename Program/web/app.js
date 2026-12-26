
const $ = id => document.getElementById(id);
// The keyboard of a Mac has Command where Windows has Ctrl. Both keys work, the page names the usual one.
const onMac=/^Mac/.test(navigator.platform),keyNames=text=>onMac?text.replace(/\bCtrl\b/g,'⌘'):text;
document.documentElement.classList.toggle('mac',onMac);
const labels = {import:'Raw Data',maps:'Maps',yield:'Yield Table',tree:'Fail Tree',report:'Report',vmin:'Vmin info.',fbm:'FBM info.',correlation:'Correlation',margin:'WAT Analysis',split:'Split Analysis',analysis:'Similar Wafers',lot:'Database',settings:'Setting',guide:'Guide'};
// Pages that answer one question share an entry of the sidebar. Their tabs stand in the title bar.
const workspaces={wafer:['Wafer Analysis','lot','yield','maps','analysis','margin','tree','report'],bits:['Vmin & Fail Bits','vmin','fbm','correlation']};
// stamp changes with the data or Flows; shown holds the stamp each page was last loaded with.
const s = {page:'import', files:[], busy:false, stamp:0, shown:new Map(), scrolls:new Map()};
const fileLabels = new Map();
const nfmt = new Intl.NumberFormat('en-US');
function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function put(id, ...nodes) { $(id).replaceChildren(...nodes); }
function options(select, values, selected) {
  select.replaceChildren(...Object.entries(values).map(([key, text]) => {
    const opt = el('option', text); opt.value = key; return opt;
  }));
  if (String(selected) in values) select.value = selected;
}
async function api(path, body) {
  const [action, query] = path.split('?', 2),done=quietActions.has(action)?null:startWork(/^(save-|report-create|vmin-export)/.test(action)?'Saving the file':'Calculating');
  try{
    const data = await window.pywebview.api.request(action, body ?? Object.fromEntries(new URLSearchParams(query)));
    if (data.bridge_error) throw new Error(data.bridge_error);
    return data;
  }finally{done?.();}
}
// The bar at the bottom of the window: the computer is at work, nothing is wrong with the data.
// It comes up by itself when an answer takes a moment. A file window waits for the user, so it has no bar.
const quietActions=new Set(['status','pick','page-settings','lot-folder','chart-folder','flow-folder','lot-output-open','measurement-open']);
const work={open:0,since:0,usual:'',step:null,wait:0,clock:0};
function startWork(usual){
  clearTimeout(work.wait);
  if(!work.open++){
    // A step holds for the next answer only.
    if(work.step?.used)work.step=null;
    work.usual=usual;
    if(!$('work').hidden)paintWork();
  }
  if(work.step)work.step.used=true;
  // Steps that follow each other closely are one piece of work.
  if(!work.since)work.since=performance.now();
  if($('work').hidden)work.wait=setTimeout(showWork,Math.max(0,400-(performance.now()-work.since)));
  return ()=>{
    if(--work.open)return;
    clearTimeout(work.wait);
    work.wait=setTimeout(()=>{clearInterval(work.clock);Object.assign(work,{since:0,step:null});$('work').hidden=true;},250);
  };
}
// What a page is doing. With a total the bar shows the part that is done, otherwise it only moves.
function progress(text,done=0,total=0){
  work.step={text,done,total};
  if(!$('work').hidden)paintWork();
}
function showWork(){
  $('work').hidden=false;
  clearInterval(work.clock);
  work.clock=setInterval(paintWork,1000);
  paintWork();
}
function paintWork(){
  const {text,done,total}=work.step??{text:work.usual,done:0,total:0},bar=$('work-bar'),seconds=Math.floor((performance.now()-work.since)/1000);
  if($('work-text').textContent!==text)$('work-text').textContent=text;
  $('work-count').textContent=[total?nfmt.format(done)+' / '+nfmt.format(total)+' wafers':'',seconds>=3?seconds+' s':''].filter(Boolean).join(' · ');
  bar.classList.toggle('work-moving',!done);
  bar.firstChild.style.transform=done?'scaleX('+done/total+')':'translateX('+seconds%4*100+'%)';  // The animation replaces the steps.
  if(done)bar.setAttribute('aria-valuenow',Math.round(done/total*100));
  else bar.removeAttribute('aria-valuenow');
}
function notice(text, type='') {
  const node = $('notice'); node.hidden = !text; $('notice-text').textContent = text;
  node.className = type;
  // The message of a running task stays until the task ends.
  $('notice-close').hidden = type === 'busy';
}
$('notice-close').onclick = () => notice('');
function safe(fn) {
  return async event => {
    try { await fn(event); }
    catch (error) { notice(error.message, 'failure'); }
  };
}
function renderNavigation(page) {
  for(const button of document.querySelectorAll('.sidebar .nav')){
    const own=workspaces[button.dataset.group]?.includes(page),selected=own||button.dataset.page===page;
    if(own)button.dataset.page=page;  // The entry opens the tab that was used last.
    button.classList.toggle('selected',selected);
    button.setAttribute('aria-current',selected?'page':'false');
  }
  document.body.dataset.page=page;
  const [name,...pages]=Object.values(workspaces).find(own=>own.includes(page))??[labels[page]],tabs=$('page-tabs');
  $('breadcrumb').textContent=name;
  tabs.hidden=!pages.length;
  tabs.setAttribute('aria-label',name);
  if(tabs.dataset.pages!==pages.join())tabs.replaceChildren(...pages.map(own=>{
    const tab=el('button',labels[own]);
    tab.type='button';
    tab.dataset.page=own;
    return tab;
  }));
  tabs.dataset.pages=pages.join();
  for(const tab of tabs.children){
    tab.classList.toggle('active',tab.dataset.page===page);
    tab.setAttribute('aria-current',tab.dataset.page===page?'page':'false');
  }
  tabs.querySelector('.active')?.scrollIntoView({block:'nearest',inline:'nearest'});
}
// The desktop window has no browser storage, so page choices are kept in the settings file.
const pageStore={
  waiting:{},timer:0,
  get:key=>savedPage[key]??null,
  set(key,value){
    if(savedPage[key]===String(value))return;
    savedPage[key]=pageStore.waiting[key]=String(value);
    clearTimeout(pageStore.timer);
    pageStore.timer=setTimeout(safe(async()=>{
      const values=pageStore.waiting;
      pageStore.waiting={};
      await api('page-settings',values);
    }),300);
  }
};
function setRail(collapsed){
  document.body.classList.toggle('rail',collapsed);
  const toggle=$('sidebar-toggle');
  toggle.setAttribute('aria-expanded',String(!collapsed));
  toggle.title=collapsed?'Expand sidebar':'Collapse sidebar';
  toggle.setAttribute('aria-label',toggle.title);
}
$('sidebar-toggle').onclick=()=>{
  const collapsed=!document.body.classList.contains('rail');
  setRail(collapsed);
  pageStore.set('studio.rail',collapsed);
};
function hasGeneralFlow(){return Object.values(s.generalSaved??{}).some(f=>f.rows.length);}
function preferredLot(){const lot=s.preferred;s.preferred=null;return lot;}
// Hidden elements lose their scroll offsets, so keep them for the next visit.
function keepScroll(){
  const inner=[...$('page-'+s.page).querySelectorAll('*')].filter(node=>node.scrollTop||node.scrollLeft)
    .map(node=>[node,node.scrollLeft,node.scrollTop]);
  s.scrolls.set(s.page,{top:scrollY,inner});
}
function restoreScroll(){
  const {top,inner}=s.scrolls.get(s.page)??{top:0,inner:[]};
  for(const [node,x,y] of inner)node.scrollTo(x,y);
  window.scrollTo(0,top);
}
// Content width of the open page, for charts that finish drawing while their own page is hidden.
function pageWidth(){
  const node=$('page-'+s.page), {paddingLeft,paddingRight}=getComputedStyle(node);
  return node.clientWidth-parseFloat(paddingLeft)-parseFloat(paddingRight);
}
const refreshPage={yield:()=>refreshYield(),tree:()=>refreshTree(),report:()=>refreshReport(),vmin:()=>refreshVmin(),fbm:()=>refreshFbm(),correlation:()=>refreshCorrelation(),margin:()=>refreshMargin(),split:()=>refreshSplit(),lot:()=>refreshLot(preferredLot()),maps:()=>loadDbMap('catalog'),analysis:()=>refreshAnalysis()};
// own: the page was just given its Lots and wafers, so it does not take over those of the page before.
async function navigate(page,{own=false}={}) {
  const moved=s.page!==page;
  if(moved){keepScroll();linkedChoice.leave(s.page);}
  s.page = page;
  for (const key of Object.keys(labels)) $('page-' + key).hidden = key !== page;
  renderNavigation(page);
  if(page==='import'&&s.generalSaved)renderFiles();
  if(moved)restoreScroll();
  if(page==='lot'||page==='maps'||page==='vmin')void refreshZoneWafer();
  if(page==='vmin')safe(refreshVmin.paintZones)();
  if(page==='settings')return Promise.all([refreshFlows(),paintTemperatures()]);
  if(page==='guide')return openGuide();
  // A page keeps its content until the data or Flows change.
  if(!refreshPage[page])return;
  if(s.shown.get(page)!==s.stamp){
    s.shown.set(page,s.stamp);
    own||=page==='lot'&&!!s.preferred;
    try{await refreshPage[page]();}
    catch(error){s.shown.delete(page);throw error;}
  }
  if(moved&&!own&&s.page===page)await linkedChoice.enter(page);
}
document.addEventListener('click', safe(event => {
  const btn = event.target.closest('button[data-page]');
  if (btn) return navigate(btn.dataset.page);
}));
function rememberFiles(data) {
  data.paths.forEach((path,i)=>fileLabels.set(path,data.labels[i]));
}
function renderFiles() {
  const list=s.files, id='full-files', count='file-count';
  const mode=$('raw-output').value;
  for(const [type,button] of Object.entries({weekly:'run-weekly',measurement:'run-measurement',archive:'run-lot-archive'})){
    $(button).hidden=type!==mode;
    $(button).disabled=s.busy||!list.length;
  }
  $('pick-plan').hidden=mode!=='weekly';
  $('pick-plan').disabled=s.busy||!list.length;
  $('clear-plan').hidden=mode!=='weekly'||!s.plan;
  $('pick-plan').textContent=s.plan?'Plan · '+s.planCount+' lots':'Wafer plan CSV (optional)';
  $('plots-option').hidden=mode!=='measurement';
  const flows=Object.entries(s.generalSaved??{}).filter(([,f])=>f.rows.length);
  const unread=(s.flowFiles??[]).filter(file=>file.error).length;
  $('flow-summary').textContent=[...flows.map(([v,f])=>v+' · '+f.rows.length+' TNOs · '+flowGroups(f)+' groups'),
    ...(unread?[unread+(unread===1?' file':' files')+' not read, see Setting']:[])].join(' / ')||'No Test Flow files';
  $('output-help').textContent=mode==='measurement'&&!flows.length?'Add a Test Flow file first.':'';
  const container = $(id);
  container.classList.toggle('empty', !list.length);
  $(count).textContent = list.length ? list.length + ' files' : 'No files selected';
  if (!list.length) return put(id, el('span', 'Select one or more .asc files'));
  put(id, ...list.map((path, i) => {
    const row = el('div', null, 'file-row');
    const name = fileLabels.get(path) || 'Raw Data #'+(i+1);
    const description = el('div');
    description.append(el('span', name), el('br'), el('small','Source '+(i+1)));
    const remove = el('button','Remove','quiet'); remove.disabled = s.busy;
    remove.onclick = () => { list.splice(i,1); renderFiles(); };
    row.append(el('b','ASC','file-icon'), description, remove); return row;
  }));
}
function setBusy(value) {
  s.busy = value;
  for(const id of ['pick-full','pick-folder','pick-plan','clear-plan','raw-output','measurement-demo']) $(id).disabled = value;
  renderFiles();
}
function setRawFiles(data){
  if(!data.paths.length)return;
  rememberFiles(data);
  s.files=data.paths;
  document.querySelector('.raw-demos').open=false;
  put('measurement-results');
  renderFiles();
}
async function selectAsc(){
  setRawFiles(await api('pick',{kind:'asc'}));
}
function showPaths(output, warnings) {
  const block = el('section',null,'card paths');
  if (output.length) {
    block.append(el('h2',output.length === 1 ? 'Created 1 file' : 'Created '+output.length+' files'));
    const list = el('ul');
    for(const path of output) list.append(el('li',path));
    block.append(list);
  }
  if(warnings.length) {
    const details = el('details'); details.open = true;
    details.append(el('summary',warnings.length+' import diagnostics'));
    for(const warning of warnings) details.append(el('p',warning));
    block.append(details);
  }
  return block;
}
async function waitJob(kind) {
  const done=startWork('Processing the raw data');
  try{await followJob(kind);}finally{done();}
}
async function followJob(kind) {
  setBusy(true);
  for (;;) {
    const result = await api('status');
    notice(result.error || result.message, result.error ? 'failure' : result.working ? 'busy' : '');
    if (result.working) { await new Promise(resolve=>setTimeout(resolve,350)); continue; }
    setBusy(false);
    if(kind==='raw-audit')s.shown.delete('lot');
    else s.stamp++;
    if (['lot-import','measurement'].includes(kind) && !result.error) {
      if(s.page==='import'&&result.lot_import){s.preferred=result.lot_import;lotState.selected=null;}
      if(s.page==='lot'){await refreshLot(result.lot_import);s.shown.set('lot',s.stamp);}
    }
    if (kind==='lot-import'&&!result.error&&result.lot_import&&!result.warnings.length&&s.page==='import')await navigate('lot');
    if (['lot-import','measurement'].includes(kind) && (result.output.length||result.warnings.length)) {
      const block = showPaths(result.output,result.warnings);
      if(result.coverage?.length){
        const rows=result.coverage.map(c=>[c.lot,testVersionLabel(c.version),c.expected??'—',c.received,c.files,
          c.missing||'—',c.unexpected||'—',c.overlap||'—',c.status]);
        const grid=el('div',null,'table-scroll');
        const sheet=el('table'),head=el('thead'),body=el('tbody'),tr=el('tr');
        for(const title of ['Lot','Version','Expected','Received','Files','Missing','Unexpected','Repeated WNO','Status'])tr.append(el('th',title));
        head.append(tr);
        for(const row of rows){
          const line=el('tr');
          for(const value of row)line.append(el('td',value));
          body.append(line);
        }
        sheet.append(head,body);grid.append(sheet);block.prepend(grid);
      }
      block.querySelectorAll('li').forEach((row,index)=>{
        const open = el('button','Open report','secondary');
        open.onclick = safe(()=>api('measurement-open',{path:result.output[index]}));
        row.append(open);
      });
      const details=el('details',null,'card lot-import-results');
      details.append(el('summary','Results · '+result.output.length+(result.output.length===1?' report':' reports')+' · '+result.warnings.length+(result.warnings.length===1?' diagnostic':' diagnostics')),block);
      details.open=true;
      put(s.page==='lot'?'library-results':'measurement-results',details);
    }
    if (kind==='raw-audit' && result.output.length) notice('Exported '+result.output.join('\n'));
    break;
  }
}
async function run(kind, data) {
  await api(kind,data);
  try { await waitJob(kind); } finally { setBusy(false); }
}
$('pick-full').onclick = safe(()=>selectAsc());
$('pick-folder').onclick=safe(async()=>setRawFiles(await api('pick',{kind:'raw-folder'})));
$('pick-plan').onclick=safe(async()=>{
  const picked=await api('pick',{kind:'plan'});
  if(picked.plan){s.plan=picked.plan;s.planCount=picked.lots;renderFiles();}
});
$('clear-plan').onclick=()=>{s.plan=null;renderFiles();};
$('run-weekly').onclick=safe(()=>{
  put('measurement-results');
  return run('measurement',{weekly:true,paths:s.files,plan:s.plan});
});
$('raw-output').onchange=()=>{renderFiles();put('measurement-results');};
$('raw-review').onclick=safe(()=>navigate('settings'));
$('raw-flow').onclick=$('open-flow-folder').onclick=safe(()=>api('flow-folder',{}));
$('measurement-demo').onclick = safe(async()=>{
  const demo = await api('measurement-demo', {integrated:hasGeneralFlow()});
  $('raw-output').value='measurement';setRawFiles(demo);
});
$('run-lot-archive').onclick = safe(()=>{
  put('measurement-results');
  return run('lot-import',{paths:s.files});
});
$('run-measurement').onclick = safe(()=>{
  put('measurement-results');
  return run('measurement',{paths:s.files,use_general:hasGeneralFlow(),include_plots:$('measurement-plots').checked});
});
function exportSvgNode(tag,attrs={},text) {
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
  if(text!=null)node.textContent=text;
  return node;
}
// panel is an optional drawing for the right end of the title row: panel(room) gives {node,width,height}.
function chartExportDocument(source,label,legend,context,panel) {
  const box=source.viewBox.baseVal;
  let width=box.width;
  const height=box.height, graphic=source.cloneNode(true);
  // A dot selected on screen keeps its usual look in the image.
  const picked=[...source.querySelectorAll('.picked')];
  for(const node of picked)node.classList.remove('picked');
  const originals=[source,...source.querySelectorAll('*')],clones=[graphic,...graphic.querySelectorAll('*')];
  const properties=['fill','fill-opacity','stroke','stroke-width','stroke-opacity','stroke-dasharray','stroke-linecap','stroke-linejoin','opacity','font-family','font-size','font-weight','font-style','letter-spacing','text-anchor','dominant-baseline','paint-order'];
  originals.forEach((node,index)=>{
    const style=getComputedStyle(node);
    clones[index].removeAttribute('style');
    for(const key of properties)clones[index].style.setProperty(key,style.getPropertyValue(key));
    clones[index].removeAttribute('tabindex');
  });
  for(const node of picked)node.classList.add('picked');
  graphic.setAttribute('x',16);graphic.setAttribute('y',0);
  graphic.setAttribute('width',width);graphic.setAttribute('height',height);
  graphic.style.display='block';
  width+=32;
  if(!width||!height)throw new Error('Display the chart before exporting it.');
  width=Math.max(560,Math.ceil(width));
  const side=panel?panel(width-32):null;
  // Narrow images keep the panel below the title instead of squeezing the text.
  const beside=side&&width-32-side.width-28>=380;
  const lines=(text,room=width-32,letter=7.4)=>{
    // Break between words. Only a word longer than the line is cut.
    const limit=Math.max(20,Math.floor(room/letter)),parts=[''];
    for(let word of text.split(' ')){
      if(parts.at(-1)&&(parts.at(-1)+' '+word).length>limit)parts.push('');
      for(;word.length>limit;word=word.slice(limit))parts.splice(-1,1,word.slice(0,limit),'');
      parts.push((parts.at(-1)?parts.pop()+' ':(parts.pop(),''))+word);
    }
    return parts;
  };
  const room=beside?width-32-side.width-28:width-32;
  // Maps show the measurement and its voltage as a large highlighted title.
  const tall=side?46:24,titles=side?lines(label,room-24,15):lines(label,room),contexts=context.split('\n').flatMap(line=>lines(line,room));
  const written=16+titles.length*tall+contexts.length*19+12;
  const header=!side?written:beside?Math.max(written,side.height+28):written+side.height+14;
  const legendItems=legend?[...legend.children].map(item=>({text:item.textContent.trim(),color:getComputedStyle(item.querySelector('i')||item).backgroundColor})):[];
  const legendLines=legendItems.flatMap(item=>lines(item.text).map((text,index)=>({...item,text,first:index===0})));
  const totalHeight=Math.ceil(header+height+legendLines.length*22+(legendLines.length?30:16));
  const result=exportSvgNode('svg',{xmlns:'http://www.w3.org/2000/svg',width,height:totalHeight,viewBox:`0 0 ${width} ${totalHeight}`,role:'img','aria-label':label});
  result.append(exportSvgNode('rect',{width:'100%',height:'100%',fill:'#ffffff',stroke:'#587087','stroke-width':3}),exportSvgNode('title',{},label),exportSvgNode('desc',{},context));
  const pen=document.createElement('canvas').getContext('2d');
  pen.font='700 26px "Segoe UI", Arial, sans-serif';
  titles.forEach((text,i)=>side?result.append(
    exportSvgNode('rect',{x:16,y:14+i*tall,width:Math.ceil(pen.measureText(text).width)+28,height:40,rx:6,fill:'#08756b'}),
    exportSvgNode('text',{x:30,y:43+i*tall,fill:'#ffffff','font-family':'Segoe UI, Arial, sans-serif','font-size':26,'font-weight':700},text)):result.append(exportSvgNode('text',{x:16,y:30+i*24,fill:'#17324d','font-family':'Segoe UI, Arial, sans-serif','font-size':18,'font-weight':600},text)));
  contexts.forEach((text,i)=>result.append(exportSvgNode('text',{x:16,y:24+titles.length*tall+i*19,fill:'#526579','font-family':'Segoe UI, Arial, sans-serif','font-size':13,'font-weight':700},text)));
  if(side){
    side.node.setAttribute('transform',beside?`translate(${width-16-side.width} 14)`:`translate(16 ${written})`);
    result.append(side.node);
  }
  const group=exportSvgNode('g',{transform:`translate(0 ${header})`});group.append(graphic);result.append(group);
  legendLines.forEach((item,i)=>{
    const y=header+height+30+i*22;
    if(item.first)result.append(exportSvgNode('rect',{x:16,y:y-11,width:12,height:12,fill:item.color,stroke:'#9eafbd'}));
    result.append(exportSvgNode('text',{x:36,y,fill:'#304b62','font-family':'Segoe UI, Arial, sans-serif','font-size':13,'font-weight':700},item.text));
  });
  return result;
}
async function exportChartImage(source,label,legend,format,panel) {
  const scope=source.dataset.lotExport?JSON.parse(source.dataset.lotExport):{};
  await saveChartDocument(chartExportDocument(source,label,legend,source.dataset.lotContext,panel),label,format,scope);
}
async function saveChartDocument(svg,label,format,scope){
  const serialized=new XMLSerializer().serializeToString(svg);
  let content=serialized;
  if(format==='png'){
    const width=Number(svg.getAttribute('width')),height=Number(svg.getAttribute('height'));
    const scale=Math.min(3,16000/width,16000/height,Math.sqrt(32000000/(width*height)));
    const url=URL.createObjectURL(new Blob([serialized],{type:'image/svg+xml;charset=utf-8'}));
    try{
      const image=new Image();
      await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('Unable to render chart image.'));image.src=url;});
      const canvas=document.createElement('canvas');canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale);
      const ctx=canvas.getContext('2d');if(!ctx)throw new Error('PNG rendering is unavailable.');
      ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
      content=canvas.toDataURL('image/png').split(',')[1];
    }finally{URL.revokeObjectURL(url);}
  }
  await showSaved(await api('save-chart',{format,content,filename:label,...scope}));
}
// Draws page content such as HTML maps and tables as it looks now: colors, borders and text.
function drawnPage(node){
  const origin=node.getBoundingClientRect(),width=Math.ceil(origin.width),height=Math.ceil(origin.height);
  const svg=exportSvgNode('svg',{viewBox:'0 0 '+width+' '+height,width,height});
  const visible=color=>color!=='transparent'&&!/^rgba.*, 0\)$/.test(color);
  const line=(x1,y1,x2,y2,stroke,size)=>svg.append(exportSvgNode('line',{x1,y1,x2,y2,stroke,'stroke-width':size}));
  const text=(value,box,style)=>{
    if(!value.trim())return;
    svg.append(exportSvgNode('text',{x:box.left-origin.left,y:box.top-origin.top+box.height*.8,fill:style.color,
      'font-family':style.fontFamily,'font-size':style.fontSize,'font-weight':style.fontWeight},value.trim()));
  };
  const walk=element=>{
    if(element.matches('button.quiet,button.secondary,.wm-grip'))return;
    const box=element.getBoundingClientRect(),style=getComputedStyle(element);
    if(!box.width||!box.height||style.visibility==='hidden')return;
    const x=box.left-origin.left,y=box.top-origin.top;
    if(element instanceof SVGSVGElement){
      const copy=element.cloneNode(true);
      copy.removeAttribute('class');
      for(const [key,value] of Object.entries({x,y,width:box.width,height:box.height}))copy.setAttribute(key,value);
      return void svg.append(copy);
    }
    const sides=['Top','Right','Bottom','Left'].map(side=>[parseFloat(style['border'+side+'Width']),style['border'+side+'Color'],style['border'+side+'Style']])
      .map(([size,color,look])=>look==='none'||!visible(color)?null:[size,color]);
    const framed=sides.every(side=>side&&side[0]&&String(side)===String(sides[0])),size=framed?sides[0][0]:0;
    if(framed||visible(style.backgroundColor))svg.append(exportSvgNode('rect',{x:x+size/2,y:y+size/2,width:box.width-size,height:box.height-size,
      rx:Math.min(parseFloat(style.borderTopLeftRadius)||0,(box.width-size)/2,(box.height-size)/2),fill:visible(style.backgroundColor)?style.backgroundColor:'none',...(framed?{stroke:sides[0][1],'stroke-width':size}:{})}));
    if(!framed){
      const [top,right,bottom,left]=sides,x2=x+box.width,y2=y+box.height;
      if(top?.[0])line(x,y,x2,y,top[1],top[0]);
      if(right?.[0])line(x2,y,x2,y2,right[1],right[0]);
      if(bottom?.[0])line(x,y2,x2,y2,bottom[1],bottom[0]);
      if(left?.[0])line(x,y,x,y2,left[1],left[0]);
    }
    for(const child of element.childNodes){
      if(child.nodeType===1)walk(child);
      if(child.nodeType!==3||!child.data.trim())continue;
      const range=document.createRange();
      range.selectNodeContents(child);
      if(range.getClientRects().length===1){text(child.data,range.getBoundingClientRect(),style);continue;}
      // Wrapped text: one piece per line.
      let from=0,at=null;
      for(let i=0;i<=child.length;i++){
        if(i<child.length){range.setStart(child,i);range.setEnd(child,i+1);}
        const next=i<child.length?range.getBoundingClientRect():null;
        if(next&&!next.width)continue;
        if(at&&(!next||next.top>at.top+2)){text(child.data.slice(from,i),at,style);at=null;}
        if(next&&!at){at=next;from=i;}
      }
    }
  };
  walk(node);
  return svg;
}
async function exportPageImage(node,label,context,scope,format){
  const svg=withMapExportLayout(node,()=>drawnPage(node)),host=el('div',null,'wm-export-host');
  Object.assign(svg.dataset,{lotContext:context,lotExport:JSON.stringify(scope)});
  // Computed styles exist only while the drawing is in the page.
  host.append(svg);
  document.body.append(host);
  try{await exportChartImage(svg,label,null,format);}
  finally{host.remove();}
}
// Saves the data behind a chart to the same folder as its image.
async function saveTables(sheets,scope){
  await showSaved(await api('save-table',{sheets,...scope}));
}
async function showSaved(result){
  s.shown.delete('lot'); // Saved outputs lists the new file.
  if(!result.cancelled){
    notice(result.paths?.length>1?'Saved comparison to '+result.paths.length+' Lot folders · '+result.path:'Saved '+result.path);
    if(s.page==='lot')await loadLotSelection(true);
  }
}
// A button that stays disabled while its file is being saved.
function exportButton(text,title,save){
  const button=el('button',text,'quiet');
  button.type='button';
  button.title=title;
  button.onclick=safe(async()=>{
    if(s.busy)throw new Error('Wait for the current operation to finish.');
    button.disabled=true;
    try{await save();}finally{button.disabled=false;}
  });
  return button;
}
const hexColor=color=>{
  const parts=/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(color);
  return parts&&parts[4]!=='0'?'#'+parts.slice(1,4).map(v=>Number(v).toString(16).padStart(2,'0')).join(''):null;
};
// Reads a displayed cell as a number, a percentage or text, with its colors.
function sheetCell(node,colors=true){
  const text=node.textContent.trim(),plain=text.replaceAll(',','');
  const percent=/^-?[\d.]+%$/.test(plain),number=percent||/^-?\d+(\.\d+)?$/.test(plain);
  // Keep the decimals on screen, such as 0.60.
  const cell={v:node.dataset.value!=null?Number(node.dataset.value):number?parseFloat(plain)/(percent?100:1):text,
    percent,places:number?plain.replace('%','').split('.')[1]?.length:undefined};
  if(colors){
    const style=getComputedStyle(node);
    Object.assign(cell,{fill:hexColor(style.backgroundColor),ink:hexColor(style.color)});
  }
  return cell;
}
// Lays out one map with its X and Y coordinates. Points are [x, y, cell].
function sheetMap(points){
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const x0=Math.min(...xs),y0=Math.min(...ys),width=Math.max(...xs)-x0+2,height=Math.max(...ys)-y0+2;
  const rows=Array.from({length:height},()=>Array(width).fill(null));
  rows[0]=['Y/X',...Array.from({length:width-1},(_,i)=>x0+i)].map(v=>({v,bold:true}));
  for(let y=1;y<height;y++)rows[y][0]={v:y0+y-1,bold:true};
  for(const [x,y,cell] of points)rows[y-y0+1][x-x0+1]=cell;
  return rows;
}
// Lots, versions and wafers of the given sources, as the save actions expect them.
function lotScopes(sources){
  const scopes=new Map();
  for(const {lot,realLot,version,wafer} of sources){
    const lot_key=lotPrefix(realLot??lot),key=lot_key+'|'+version;
    if(!scopes.has(key))scopes.set(key,{lot_key,version,wafers:new Set()});
    scopes.get(key).wafers.add(Number(wafer));
  }
  return [...scopes.values()].map(scope=>({...scope,wafers:[...scope.wafers].sort(waferNumberOrder)}));
}
// Folders inside the Lot folder: the reading type, then the item name.
function chartFolders(kind,entry,tno){
  const info=itemInfo(entry);
  const current=info.isb?'ISB':info.group==='Other'?'Current':info.group;
  const category={CURRENT:current,PIN:'Pin Voltage',FBC:'FBC',VMIN:'Vmin','FBC by BLK':'FBC by BLK'}[kind];
  return {category,item:entry?.name?.trim()||'TNO'+tno};
}
// Copies an HTML table, repeating cells that span rows or columns as blanks.
function sheetTable(table){
  const rows=[];
  [...table.rows].forEach((row,y)=>{
    rows[y]??=[];
    let x=0;
    for(const node of row.cells){
      while(rows[y][x]!==undefined)x++;
      const cell=sheetCell(node);
      if(node.tagName==='TH')cell.bold=true;
      for(let dy=0;dy<node.rowSpan&&y+dy<table.rows.length;dy++)for(let dx=0;dx<node.colSpan;dx++){
        rows[y+dy]??=[];
        rows[y+dy][x+dx]=dy||dx?{...cell,v:''}:cell;
      }
      x+=node.colSpan;
    }
  });
  return rows;
}
// Places maps side by side on one sheet, in the order shown on screen.
function sheetMosaic(tiles,across){
  const width=Math.max(...tiles.map(tile=>Math.max(...tile.rows.map(row=>row.length))))+1;
  const rows=[];
  for(let from=0;from<tiles.length;from+=across){
    const line=tiles.slice(from,from+across),start=rows.length;
    const height=Math.max(...line.map(tile=>tile.rows.length))+2;
    for(let y=0;y<height;y++)rows.push(Array(width*line.length).fill(null));
    line.forEach((tile,i)=>{
      rows[start][i*width]={v:tile.name,bold:true};
      tile.rows.forEach((row,y)=>row.forEach((cell,x)=>{rows[start+1+y][i*width+x]=cell;}));
    });
  }
  return rows;
}

function chartExportActions(source,label,legend=()=>null) {
  const bar=el('div',null,'chart-export-actions');
  for(const format of ['svg','png']){
    const button=el('button','Export '+format.toUpperCase(),'quiet');button.type='button';
    button.setAttribute('aria-label','Export '+label+' as '+format.toUpperCase());
    button.onclick=safe(async()=>{
      if(s.busy)throw new Error('Wait for the current operation to finish.');
      button.disabled=true;
      try{await exportChartImage(source,label,legend(),format);}finally{button.disabled=false;}
    });bar.append(button);
  }
  return bar;
}

// Chart titles can be typed over. They last until Studio closes, because the same item
// may show other wafers next time. A blank title restores the usual one.
const chartTitles=new Map();
function titleEditor(key,usual,changed){
  const title=el('h3',chartTitles.get(key)??usual,'chart-title'),box=el('div',null,'chart-title-row');
  const edit=el('button','✎','quiet'),reset=el('button','Reset title','quiet');
  let before=title.textContent;
  title.contentEditable='plaintext-only';
  title.spellcheck=false;
  title.title='Click to edit. Enter saves, Esc cancels.';
  title.setAttribute('role','textbox');
  title.setAttribute('aria-label','Chart title');
  const save=text=>{
    if(text&&text!==usual)chartTitles.set(key,text);
    else chartTitles.delete(key);
    changed();
  };
  title.onfocus=()=>{before=title.textContent;};
  title.onkeydown=event=>{
    if(event.isComposing)return;  // Enter also confirms Chinese input.
    if(event.key==='Enter'){event.preventDefault();title.blur();}
    if(event.key==='Escape'){title.textContent=before;title.blur();}
  };
  title.onblur=()=>{
    const text=title.textContent.replace(/\s+/g,' ').trim().slice(0,200);
    if(text!==before)save(text);
  };
  edit.type=reset.type='button';
  edit.title='Edit title';
  edit.setAttribute('aria-label','Edit title');
  edit.onclick=()=>{title.focus();getSelection().selectAllChildren(title);};
  reset.hidden=!chartTitles.has(key);
  reset.onclick=()=>save('');
  box.append(title,edit,reset);
  return box;
}

// Legend entries line up in columns, below each other: between the rows of several legends,
// and within one legend that needs more than one row.
function alignLegends(legends,together){
  legends=legends.filter(legend=>legend.offsetWidth&&legend.children.length);
  const items=legends.map(legend=>[...legend.children]);
  for(const item of items.flat())item.style.minWidth='';
  const width=item=>Math.ceil(item.getBoundingClientRect().width);
  if(together&&items.length>1){
    const columns=[];
    for(const row of items)row.forEach((item,i)=>{columns[i]=Math.max(columns[i]??0,width(item));});
    for(const row of items)row.forEach((item,i)=>{item.style.minWidth=columns[i]+'px';});
  }else{
    // Measure both panes before changing either one's layout.
    const widths=items.map(row=>row.at(-1).offsetTop>row[0].offsetTop+4?Math.max(...row.map(width)):0);
    items.forEach((row,i)=>{
      if(widths[i])for(const item of row)item.style.minWidth=widths[i]+'px';
    });
  }
}
// Charts side by side are aligned on their own, charts below each other together.
function keepLegendsAligned(host,together){
  const align=()=>alignLegends([...host.querySelectorAll('.chart-legend')],together);
  new MutationObserver(changes=>{
    // Curve, marker and cursor updates leave the HTML legends in place.
    if(changes.some(change=>!change.target.closest('svg')))align();
  }).observe(host,{childList:true,subtree:true});
  new ResizeObserver(align).observe(host);
}

function chartLegend(labels, colors) {
  const legend = el('div',null,'legend chart-legend');
  for (const [index,label] of labels.entries()) {
    const item=el('span'), swatch=el('i');
    swatch.style.backgroundColor=colors[index];
    item.append(swatch,label);legend.append(item);
  }
  return legend;
}
function itemInfo(entry){
  const normalize=value=>String(value??'').toUpperCase().replace(/[_\s]+/g,' ').trim();
  const name=normalize(entry?.name), type=normalize(entry?.type);
  if(/(^|[^A-Z0-9])PASS[\s-]*CAT(?:EGORY)?(?![A-Z])/.test(name))
    return {group:'Pass Cat',expected:'Reference only',marker:true};
  const open=/\bOPEN\b/.test(name), short=/\bSHORT\b/.test(name);
  const isb=/\bISB/.test(name)||(/\bISB/.test(type)&&!open&&!short&&!/\bLEAK/.test(name));
  if(isb)return {group:type==='ISB JUDGE'?'ISB Judge':type.startsWith('ISB')?entry.type:'ISB (unassigned)',expected:'CURRENT',isb:true};
  const current=/\b(CURRENT|IDD\w*)\b/.test(name)&&!/\bSTRESS TIME\b/.test(name);
  const expected=/\b(VMIN|MIN VDD\w*)\b/.test(name)?'VMIN':/\bFCNTD\b/.test(name)?'FBC':current?'CURRENT':'';
  if(/\bLEAK(?:AGE)?\b/.test(name+' '+type))return {group:'Leak',expected:expected||'CURRENT'};
  if(open||short)return {group:open&&short?'Open + Short':open?'Open':'Short',expected:'Pin voltage'};
  if(!name&&/\b(OPEN|SHORT)\b/.test(type))return {group:type.includes('OPEN')&&type.includes('SHORT')?'Open + Short':type.includes('OPEN')?'Open':'Short',expected:'Pin voltage'};
  return {group:entry?.type||'Other',expected};
}

// Test Flows come from the files in Database/TNO_Flows.
function flowGroups(flow){return new Set(flow.rows.map(row=>row.type).filter(Boolean)).size;}
function renderFlows(){
  const files=[...s.flowFiles];
  if(s.generalSaved['Ver.EA']?.rows.length&&!files.some(file=>file.version==='Ver.EA'&&!file.error))
    files.unshift({name:'Built-in list',version:'Ver.EA',note:'Used while no Ver.EA file can be read'});
  $('flow-folder-path').textContent=s.flowFolder;
  put('flow-files',...files.map(file=>{
    const row=el('tr'),flow=file.error?null:s.generalSaved[file.version];
    const status=el('td',file.error||file.note||'Loaded',file.error?'flow-error':file.note?'':'flow-ok');
    row.append(el('td',file.version??'—'),el('td',file.name),el('td',flow?flow.rows.length:'—'),el('td',flow?flowGroups(flow):'—'),status);
    return row;
  }));
}
// High or low temperature of a stage, chosen in Setting. The raw data do not hold it.
const temperatureNames={high:'High temp',low:'Low temp'},temperatureOf=stage=>temperatureNames[s.temperatures?.[stage]];
// WT2 High temp. A stage without a choice stays as it is.
const stageText=stage=>[stage,temperatureOf(stage)].filter(Boolean).join(' ');
// Several stages: WT1-WT2, or WT2 High temp + WT3 Low temp.
const stagesText=stages=>{const own=[...new Set(stages)].sort(numericOrder);return own.map(stageText).join(own.some(temperatureOf)?' + ':'-');};
// A Flow / Stage menu also says when the choice is missing. Its values stay Ver.EA · WT2.
function stageMenuText(text){
  const stage=/(?:^| · )(WT[23])$/.exec(text)?.[1];
  return stage?text+' · '+(temperatureOf(stage)??'Temperature not set'):text;
}
async function paintTemperatures(change={}){
  const {stages,temperatures,wafers,unknown}=await api('stage-temperatures',change);
  if(JSON.stringify(s.temperatures)!==JSON.stringify(temperatures)){s.temperatures=temperatures;s.stamp++;}
  put('stage-temperatures',...stages.map(stage=>{
    const row=el('tr'),field=el('td'),chips=el('div',null,'chips stage-temperature'),count=wafers[stage]??0,chosen=temperatures[stage];
    chips.setAttribute('role','group');
    chips.setAttribute('aria-label','Temperature of '+stage);
    for(const [value,label] of [['high','High'],['low','Low']]){
      const button=el('button',label,value===chosen?'active':'');
      button.type='button';
      button.setAttribute('aria-pressed',String(value===chosen));
      button.title=value===chosen?'Click again to take the choice away':stage+' is tested at '+label.toLowerCase()+' temperature';
      button.onclick=safe(async()=>{
        await paintTemperatures({stage,temperature:value===chosen?null:value});
        document.querySelector('#stage-temperatures [aria-label="Temperature of '+stage+'"]')?.children[value==='high'?0:1].focus({preventScroll:true});
      });
      chips.append(button);
    }
    field.append(chips);
    const text=!stage.startsWith('WT')?'Not read yet. The choice is kept for later.':
      count?nfmt.format(count)+(count===1?' wafer':' wafers')+(chosen?'':' · Choose High or Low'):'No test data';
    row.append(el('td',stage),field,el('td',text,count?chosen?'flow-ok':'flow-error':''));
    return row;
  }));
  const steps=Object.entries(unknown);
  $('stage-unknown').hidden=!steps.length;
  $('stage-unknown').textContent=steps.length?'Stage not known, so no temperature is shown: '+steps.map(([step,count])=>step+' ('+nfmt.format(count)+(count===1?' wafer)':' wafers)')).join(', '):'';
}
let flowRevision=0;
async function refreshFlows(start=false){
  const revision=++flowRevision;
  const {versions,files,folder,sweeps,temperatures}=await api('flows',{start});
  if(revision!==flowRevision)return;
  const known=file=>file.name+file.error,before=new Set((s.flowFiles??[]).map(known));
  const problems=files.filter(file=>file.error&&!before.has(known(file)));
  const changed=JSON.stringify([s.generalSaved,s.temperatures])!==JSON.stringify([versions,temperatures]);
  Object.assign(s,{temperatures,generalSaved:versions,flowSweeps:sweeps,flowFiles:files,flowFolder:folder});
  renderFlows();
  renderFiles();
  if(changed)s.stamp++;
  if(!start&&problems.length&&s.page!=='settings')notice(problems.map(file=>file.name+': '+file.error).join(' · '),'warning');
  // Show the new names and voltages on the open page. At the start, a page may be open before the Flows are read.
  if(changed&&refreshPage[s.page])await navigate(s.page);
}
// Address failure types: name, short code, fill and text colour. The first type found stands for a chip.
const failureTypes=[['Huge-Bits','HB','#7d1128','#fff'],['BL Whole','BLw','#123f94','#fff'],['BL Partial','BLp','#2f6fe0','#fff'],['BL Scattered','BLs','#9dbff5','#17334b'],
  ['WL Whole','WLw','#a84f00','#fff'],['WL Partial','WLp','#ee8a1d','#17334b'],['WL Scattered','WLs','#ffc98a','#17334b'],['4-Bits','4','#e39ad0','#17334b'],
  ['2-Bits (V)','V','#0b6b57','#fff'],['2-Bits (H)','H','#6fcf9f','#17334b'],['Others','X','#8b96a3','#17334b'],['1-Bit','1','#f7e27a','#17334b']];
const failureOrder=[11,8,9,7,0,10,1,2,3,4,5,6];  // Areas, then lines, for lists to choose from.
const failureLines={BL:[1,2,3],WL:[4,5,6]};  // Whole, partial and scattered.
// One letter per type for a chip with several types, small shapes first: 1BW is 1-Bit, BL and WL.
const typeLetters=[['1',[11]],['V',[8]],['H',[9]],['4',[7]],['G',[0]],['B',[1,2,3]],['W',[4,5,6]],['X',[10]]];
// Up to three letters, each with the first type it stands for. Of more types, those that come first in failureTypes stay.
function typeParts(kinds){
  const found=typeLetters.map(([letter,own])=>[letter,own.find(kind=>kinds.includes(kind))]).filter(([,kind])=>kind!==undefined);
  const kept=found.map(([,kind])=>kind).sort((a,b)=>a-b).slice(0,3);
  return {parts:found.filter(([,kind])=>kept.includes(kind)),more:found.length>3};
}
// All parts of a line together, and for a file name only the number of many types.
function failureNames(names,most=Infinity){
  const list=failureOrder.map(kind=>failureTypes[kind][0]).filter(name=>names.includes(name));
  for(const [line,kinds] of Object.entries(failureLines)){
    const parts=kinds.map(kind=>failureTypes[kind][0]);
    if(parts.every(name=>list.includes(name)))list.splice(list.indexOf(parts[0]),3,line);
  }
  return list.length>most?[list.length+' types']:list;
}
function failureKey(kind){
  const node=el('i',null,'fbm-key');
  node.style.background=failureTypes[kind][2];
  return node;
}
// Every map of the 256 BLKs starts with BLK 0 at the top left and goes down: BLK 0 to 15 are the first column.
const blkColumn=blk=>blk>>4,blkRow=blk=>blk&15,blkAt=(column,row)=>column*16+row;
// A BLK has 1,024 WL and 256 bits (16 BL x 16 IO) on each WL.
const failureLimits=[
  {name:'wl',key:'studio.fbmWl',label:'WL',usual:8,min:2,max:256},
  {name:'bl',key:'studio.fbmBl',label:'BL',usual:8,min:2,max:1024},
  {name:'huge',key:'studio.fbmHuge',label:'Huge-Bits',usual:16,min:5,max:262144},
  {name:'whole',key:'studio.fbmWhole',label:'Whole line',usual:90,min:51,max:100,unit:'%'}];
const failureLimit=({key,usual})=>Number(pageStore.get(key))||usual;
const failureAcross=()=>pageStore.get('studio.fbmAcross')==='true';
// The last Hard Fail test of Correlation, 0 for none. Report uses the same one. Without a choice the server takes the usual one.
const hardStop=()=>{const saved=pageStore.get('studio.hardStop');return saved?Number(saved):null;};
// changes: how often a type was changed by hand. Pages keep their results per rules, so they count again after one.
let handChanges=0;
const failureRules=()=>({...Object.fromEntries(failureLimits.map(limit=>[limit.name,failureLimit(limit)])),across:failureAcross(),changes:handChanges});
// The pages that show failure types are loaded again when they are opened next.
function failureTypesChanged(){
  s.shown.delete('tree');
  s.shown.delete('report');
  s.shown.delete('split'); // Its Recipe Tree.
  if(refreshVmin.typed())s.shown.delete('vmin');
}
function changeFailureRule(key,value){
  notice('');
  pageStore.set(key,value);
  s.shown.delete('fbm');
  failureTypesChanged();
}
put('failure-limits',...failureLimits.map(limit=>{
  const {key,label,usual,min,max,unit='bits'}=limit,row=el('tr'),field=el('td'),input=el('input');
  Object.assign(input,{type:'number',min,max,step:1,placeholder:usual,value:pageStore.get(key)??'',title:nfmt.format(min)+' to '+nfmt.format(max)});
  input.setAttribute('aria-label',label+' limit in '+unit);
  input.onchange=()=>{
    const value=Number(input.value);
    if(input.validity.badInput||input.value&&!(Number.isInteger(value)&&value>=min&&value<=max)){
      input.value=pageStore.get(key)??'';
      return notice(label+' limit must be a whole number from '+min+' to '+nfmt.format(max)+'.','warning');
    }
    changeFailureRule(key,input.value&&value);
  };
  field.append('≥ ',input,' '+unit);
  row.append(el('td',label),field);
  return row;
}),(()=>{
  const row=el('tr'),field=el('td'),select=el('select');
  options(select,{false:'Same IO only',true:'Across neighbouring IOs'},failureAcross());
  select.setAttribute('aria-label','Connected fail bits on a WL');
  select.onchange=()=>changeFailureRule('studio.fbmAcross',select.value);
  field.append(select);
  row.append(el('td','IO'),field);
  return row;
})());
// Files are usually edited in Excel, so look again when this window is used next.
window.addEventListener('focus',()=>{if(s.generalSaved&&!s.busy)safe(()=>refreshFlows())();});
const initialize = safe(async () => {
  renderNavigation(s.page);
  setRail((pageStore.get('studio.rail')??String(window.innerWidth<1050))==='true');
  await refreshFlows(true);
  const result=await api('status');
  if(result.working)await waitJob(result.job);
});
if (window.pywebview?.api?.request) initialize();
else window.addEventListener('pywebviewready', initialize, {once:true});
