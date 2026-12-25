// The look that needs a script: light and dark, folding and new wafer maps. Everything else about it is in theme.css.
// Animations and glass can be turned off in Setting. Until someone chooses there, the system decides.
const calm=()=>document.documentElement.classList.contains('calm');
{
  const effects=$('effects'),windows=matchMedia('(prefers-reduced-motion:reduce)');
  const show=()=>{
    const saved=pageStore.get('studio.effects');
    effects.checked=saved?saved==='on':!windows.matches;
    document.documentElement.classList.toggle('calm',!effects.checked);
  };
  effects.onchange=()=>{pageStore.set('studio.effects',effects.checked?'on':'off');show();};
  windows.addEventListener('change',show);
  show();
}
{
  const link=$('link-pages');
  link.checked=linkedChoice.on();
  link.onchange=()=>pageStore.set('studio.linkPages',link.checked?'on':'off');
}
{
  const root=document.documentElement,button=el('button');
  button.id='look';
  button.type='button';
  const svg=exportSvgNode('svg',{viewBox:'0 0 24 24',width:20,height:20,fill:'none',stroke:'currentColor','stroke-width':1.8,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'});
  const sun=exportSvgNode('g',{});
  sun.append(exportSvgNode('circle',{cx:12,cy:12,r:4}),exportSvgNode('path',{d:'M12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21M5.6 5.6l1.1 1.1M17.3 17.3l1.1 1.1M18.4 5.6l-1.1 1.1M6.7 17.3l-1.1 1.1'}));
  svg.append(sun,exportSvgNode('path',{class:'moon',d:'M20 14.2A8.3 8.3 0 0 1 9.8 4a8.3 8.3 0 1 0 10.2 10.2z'}));
  button.append(svg);
  document.querySelector('.top').append(button);
  const show=dark=>{
    root.classList.toggle('dark',dark);
    button.title=dark?'Light mode':'Dark mode';
    button.setAttribute('aria-label',button.title);
  };
  button.onclick=()=>{
    const dark=!root.classList.contains('dark');
    pageStore.set('studio.dark',dark);
    // The two looks fade into each other as one picture.
    if(!document.startViewTransition||calm())return void show(dark);
    root.classList.add('still');
    document.startViewTransition(()=>show(dark)).finished.finally(()=>root.classList.remove('still'));
  };
  show(pageStore.get('studio.dark')==='true');
  // Pictures and Excel files are read from the page, and they are light whatever the window looks like.
  // The page goes back before it is painted, so nothing of this shows.
  let lit=false;
  const inLight=read=>(...values)=>{
    if(!lit&&root.classList.contains('dark')){
      lit=true;
      root.classList.add('still');
      root.classList.remove('dark');
      queueMicrotask(()=>{
        root.classList.add('dark');
        root.offsetWidth;
        root.classList.remove('still');
        lit=false;
      });
    }
    return read(...values);
  };
  const settled=read=>(node,...rest)=>{
    for(const move of node.getAnimations?.({subtree:true})??[])if(move.effect?.getTiming().iterations!==Infinity)move.finish();
    return read(node,...rest);
  };
  chartExportDocument=inLight(chartExportDocument);
  drawnPage=inLight(settled(drawnPage));
  sheetCell=inLight(sheetCell);
}
const spring=getComputedStyle(document.documentElement).getPropertyValue('--spring').trim()||'ease-out';
// The sidebar glides open and shut. The page takes its new width at once and slides along, so its charts are laid out only once.
{
  const toggle=$('sidebar-toggle'),fold=toggle.onclick,side=$('workspace-sidebar'),main=document.querySelector('main');
  toggle.onclick=()=>{
    const wide=side.offsetWidth,left=main.offsetLeft;
    fold();
    if(calm()||!wide||!side.offsetWidth)return;
    const timing={duration:480,easing:'cubic-bezier(.2,.8,.2,1)'};
    document.body.style.overflowX='clip';
    side.animate([{width:wide+'px'},{width:side.offsetWidth+'px'}],timing);
    main.animate([{transform:'translateX('+(left-main.offsetLeft)+'px)'},{transform:'none'}],timing).onfinish=()=>{document.body.style.overflowX='';};
  };
}
// Columns of the 0-n bit table: the others glide to their new places, new ones fade in.
{
  const button='.vm-range-tools button[aria-expanded]';
  const cellsOf=()=>[...document.querySelectorAll('.vm-range-table')].filter(table=>table.offsetWidth).flatMap(table=>[...table.rows])
    .filter(row=>{const box=row.getBoundingClientRect();return box.bottom>0&&box.top<innerHeight;}).flatMap(row=>[...row.cells]);
  let before;
  addEventListener('click',event=>{before=event.target.closest?.(button)&&!calm()?new Map(cellsOf().map(cell=>[cell,cell.getBoundingClientRect()])):null;},true);
  addEventListener('click',()=>{
    if(!before)return;
    const timing={duration:420,easing:'cubic-bezier(.2,.8,.2,1)'};
    const moves=cellsOf().map(cell=>[cell,cell.getBoundingClientRect(),before.get(cell)]);
    for(const [cell,now,old] of moves){
      if(!now.width)continue;
      if(!old?.width)cell.animate([{opacity:0,transform:'translateX(-24px)'},{opacity:1,transform:'none'}],timing);
      else if(Math.abs(old.left-now.left)>1)cell.animate([{transform:'translateX('+(old.left-now.left)+'px)'},{transform:'none'}],timing);
    }
    before=null;
  });
}
// Folding: after a click on one of these, the card around it glides to its new height.
{
  const folds='[aria-expanded]:not(#sidebar-toggle),#split-fold-all,#split-fold-lots,#split-compact,label:has(>input[type=checkbox]),input[type=checkbox],.vm-range-tools button,.picker button';
  const boxes='#yt-find,#yt-table,#yt-first-fail,.card';
  addEventListener('click',event=>{
    const fold=event.target.closest?.(folds),box=fold?.closest(boxes);
    if(!box||calm())return;
    const before=box.offsetHeight;
    // The observer runs before the next picture is painted, so the new height never flashes up.
    const watch=new ResizeObserver(()=>{
      const after=box.offsetHeight;
      if(Math.abs(after-before)<10)return;
      watch.disconnect();
      const {boxSizing,overflow}=box.style;
      box.style.boxSizing='border-box';box.style.overflow='clip';
      const move=box.animate([{height:before+'px'},{height:after+'px'}],{duration:Math.min(560,300+Math.abs(after-before)*.35),easing:'cubic-bezier(.2,.8,.2,1)'});
      move.onfinish=move.oncancel=()=>Object.assign(box.style,{boxSizing,overflow});
    });
    watch.observe(box);
    setTimeout(()=>watch.disconnect(),1200);
  },true);
}
// New content arrives with a movement of its own. What is only drawn again, for example by a slider, stays still.
{
  const maps='article.wm-tile,article.vm-map-card',nameOf=map=>map.querySelector('h3,strong')?.textContent??'';
  const ease='cubic-bezier(.2,.8,.2,1)',pages=new Map();
  let busy=0,held=false;
  addEventListener('pointerdown',()=>{held=true;},true);
  for(const name of ['pointerup','pointercancel','blur'])addEventListener(name,()=>{held=false;},true);
  addEventListener('input',event=>{if(['range','number','text'].includes(event.target.type))busy=performance.now();},true);
  const still=()=>calm()||held||performance.now()-busy<900;
  const onScreen=node=>{const box=node.getBoundingClientRect();return box.width&&box.top<innerHeight&&box.bottom>0;};
  const arrive=(nodes,frames,{step=30,most=420,...timing}={})=>nodes.forEach((node,i)=>
    node.animate(frames,{duration:480,easing:ease,fill:'backwards',...timing,delay:(timing.delay??0)+Math.min(i*step,most)}));
  const rise=[{opacity:0,transform:'translateY(14px)'},{opacity:1,transform:'none'}];

  // Wafer maps: a new one opens from its center, the others glide to their new places.
  function mapsOf(page){
    const cards=[...page.querySelectorAll(maps)].filter(card=>card.offsetWidth),last=pages.get(page)??{places:new Map(),empty:-1e9};
    if(!cards.length){
      if(last.places.size&&!last.gone)last.gone=performance.now();
      return;
    }
    // A short empty page only means that the maps are being read again.
    const known=last.gone&&performance.now()-last.gone>1500?new Map():last.places;
    const spot=card=>[card.offsetLeft,card.offsetTop];
    pages.set(page,{places:new Map(cards.map(card=>[card.parentNode.id+nameOf(card),spot(card)]))});
    if(still())return;
    const fresh=[];
    for(const card of cards){
      const from=known.get(card.parentNode.id+nameOf(card));
      if(!onScreen(card))continue;
      if(!from){fresh.push(card);continue;}
      const [x,y]=spot(card),dx=from[0]-x,dy=from[1]-y;
      if((dx||dy)&&Math.abs(dy)<innerHeight)card.animate([{transform:`translate(${dx}px,${dy}px)`},{transform:'none'}],{duration:520,easing:ease});
    }
    arrive(fresh,[{opacity:0,transform:'translateY(22px) scale(.93)'},{opacity:1,transform:'none'}],{step:45,duration:620,easing:spring});
    arrive(fresh.map(card=>card.querySelector('.wm-pane,.vm-plane')).filter(Boolean),
      [{clipPath:'circle(0% at 50% 50%)'},{clipPath:'circle(75% at 50% 50%)'}],{step:45,delay:90,duration:760});
  }

  // Lots and Monitors that were not in their box before.
  const lists='#lot-wafer-cards,#db-picks,#yt-picks,#vm-wafers,#fbm-wafers,#cor-wafers,#tree-wafers,#report-wafers,.vm-drop,#split-tree',listed=new WeakMap();
  function listOf(list){
    const text=node=>(node.querySelector('.pill')??node.querySelector('[data-name]')??node).textContent;
    const known=listed.get(list)??new Set(),nodes=[...list.children];
    listed.set(list,new Set(nodes.map(text)));
    if(still())return;
    const fresh=nodes.filter(node=>!known.has(text(node))&&onScreen(node));
    if(list.classList.contains('vm-drop'))arrive(fresh,[{opacity:0,transform:'scale(.7)'},{opacity:1,transform:'none'}],{easing:spring,duration:520});
    else arrive(fresh,[{opacity:0,transform:'translateX(-18px)'},{opacity:1,transform:'none'}]);
  }

  const charts='.lot-plot-scroll,.vm-box-frame,.vm-curve-frame,.vm-chart-frame,.split-cmp-chart,#fbm-spread';
  const tables='table:not(.split-table)';
  const inside=(node,selector)=>node.matches(selector)?[node]:[...node.querySelectorAll(selector)];
  new MutationObserver(changes=>{
    const mapPages=new Set(),changed=new Set(),frames=new Set(),sheets=new Set(),grids=new Set(),bars=new Set();
    for(const {target,addedNodes} of changes){
      const page=target.closest?.('.page');
      if(!page||page.hidden)continue;
      mapPages.add(page);
      const list=target.closest(lists);
      if(list===target)changed.add(list);
      for(const node of addedNodes){
        if(node.nodeType!==1)continue;
        const frame=target.closest(charts);
        if(frame&&node.matches('svg'))frames.add(node);
        for(const box of inside(node,charts))for(const svg of box.querySelectorAll('svg'))frames.add(svg);
        for(const table of inside(node,tables))sheets.add(table);
        if(node.matches('tr')&&target.closest(tables))sheets.add(target.closest(tables));
        for(const grid of inside(node,'.vm-blk-grid'))grids.add(grid);
        if(target.matches('.vm-blk-grid'))grids.add(target);
        for(const bar of inside(node,'.yt-count-bar'))bars.add(bar);
      }
    }
    for(const page of mapPages)if(changes.some(change=>page.contains(change.target)&&!change.target.closest('table,svg')))mapsOf(page);
    changed.forEach(listOf);
    if(still())return;
    const seen=set=>[...set].filter(node=>node.isConnected&&onScreen(node));
    arrive(seen(frames),[{clipPath:'inset(0 100% 0 0)'},{clipPath:'inset(0 0 0 0)'}],{duration:850,step:90});
    for(const table of seen(sheets))arrive([...table.querySelectorAll('tbody tr')].slice(0,30),rise,{step:22,duration:360});
    arrive(seen(grids),[{clipPath:'inset(0 0 100% 0)'},{clipPath:'inset(0 0 0 0)'}],{duration:800});
    arrive(seen(bars),[{transform:'scaleY(0)',transformOrigin:'50% 100%'},{transform:'none',transformOrigin:'50% 100%'}],{duration:620,easing:spring});
  }).observe(document.body,{childList:true,subtree:true});
}
