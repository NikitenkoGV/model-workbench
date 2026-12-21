'use strict';

const fontList=['Arial','Segoe UI','Calibri','Verdana','Georgia','Times New Roman','Tahoma','Courier New','Consolas','sans-serif','serif','monospace'];
const designExtension={name:'Workbench',uri:'urn:model-workbench:design:1',prefix:'mw',types:[
  {name:'Appearance',extends:['bpmn:BaseElement'],properties:[{name:'appearance',isAttr:true,type:'String'}]}
]};
const sidePoints={left:[0,.5],right:[1,.5],top:[.5,0],bottom:[.5,1]};
const linePatterns={solid:'none',dash:'6 3',dot:'1 3',mixed:'6 3 1 3'};
function validDesign(c){
  const d=c.design;
  if(c.caption!=null&&!['x','y','dx','dy'].every(k=>Number.isFinite(c.caption[k])))return false;
  return d==null||typeof d==='object'&&!Array.isArray(d)&&Object.entries(d).every(([k,v])=>{
    switch(k){
      case 'family':return fontList.includes(v);
      case 'size':return Number.isInteger(v)&&v>=8&&v<=60;
      case 'weight':return Number.isInteger(v)&&v>=0&&v<=7;
      case 'lineWidth':return [1,1.5,2,2.5,3,4,5].includes(v);
      case 'linePattern':return typeof v==='string'&&Object.hasOwn(linePatterns,v);
      case 'lineColor':case 'color':return typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v);
      case 'pinned':return typeof v==='boolean';
      case 'mode':return ['manual','straight','auto'].includes(v);
      case 'start':case 'end':return typeof v==='string'&&(v==='auto'||Object.hasOwn(sidePoints,v));
      default:return false;
    }
  });
}
function edgeCaption(g){
  return g.x||g.y||g.offset?{x:g.x,y:g.y,dx:g.offset?.x||0,dy:g.offset?.y||0}:undefined;
}
function designStyle(d){
  return d&&Object.keys(d).length?'mwFormat='+encodeURIComponent(JSON.stringify(d))+';':'';
}
function readDesign(c){
  if(!c)return;
  const raw=c.businessObject?c.businessObject.get?.('mw:appearance'):/(?:^|;)mwFormat=([^;]+)/.exec(c.style||'')?.[1];
  if(!raw)return;
  try{
    const design=JSON.parse(decodeURIComponent(raw));
    if(validDesign({design}))return design;
  }catch{}
}
const pinned=c=>!!readDesign(c)?.pinned;
const isLink=c=>!!(c?.edge||c?.waypoints);
const eligible=c=>c&&!isLink(c)&&!c.host&&!['bpmn:Participant','bpmn:Lane'].includes(c.type);
const bounds=c=>c.geometry||c;
function setDesign(cell,changes){
  const d={...readDesign(cell),...changes};
  for(const key of Object.keys(d))if(d[key]===undefined)delete d[key];
  if(!validDesign({design:d}))return;
  if(cell.businessObject){
    modeler.get('modeling').updateProperties(cell,{'mw:appearance':Object.keys(d).length?encodeURIComponent(JSON.stringify(d)):undefined});
  }else{
    diagram.graph.model.setStyle(cell,(cell.style||'').replace(/mwFormat=[^;]*;?/g,'').replace(/;+$/,'')+';'+designStyle(d));
  }
}
function installGraphDesign(g){
  const original=g.getCellStyle.bind(g);
  g.getCellStyle=c=>{
    const base=original(c),d=readDesign(c);
    if(!d)return base;
    const s={...base};
    if(d.pinned){s.movable=0;s.resizable=0}
    if(d.family)s.fontFamily=d.family;
    if(d.size&&Number(base.fontSize)!==0)s.fontSize=d.size;
    if(d.color)s.fontColor=d.color;
    if(d.weight!=null)s.fontStyle=d.weight|(base.attributeKind==='key'?4:0);
    if(c.edge){
      if(d.lineColor)s.strokeColor=d.lineColor;
      if(d.lineWidth)s.strokeWidth=d.lineWidth;
      if(d.linePattern){
        s.dashed=d.linePattern==='solid'?0:1;
        if(s.dashed)s.dashPattern=linePatterns[d.linePattern];
      }
      if(d.mode==='straight'||d.mode==='manual'){
        delete s.edgeStyle;s.noEdgeStyle=1;s.rounded=0;
      }
      for(const [side,prefix] of [[d.start,'exit'],[d.end,'entry']]){
        if(!sidePoints[side])continue;
        [s[prefix+'X'],s[prefix+'Y']]=sidePoints[side];
      }
    }
    return s;
  };
  mxEdgeHandler.prototype.virtualBendsEnabled=true;
  mxEdgeHandler.prototype.addEnabled=true;
  mxEdgeHandler.prototype.removeEnabled=true;
}
function installBpmnDesign(instance){
  const stack=instance.get('commandStack'),registry=instance.get('elementRegistry');
  stack.register('workbench.edit',{preExecute:ctx=>ctx.run(),execute(){},revert(){}});
  instance.on(['commandStack.elements.move.canExecute','commandStack.shape.resize.canExecute'],5000,e=>{
    if((e.context.shapes||e.context.elements||[e.context.shape]).some(pinned))return false;
  });
  const origins=new WeakMap();
  function paint(){
    registry.forEach(cell=>{
      const d=readDesign(cell.labelTarget||cell);
      const group=registry.getGraphics(cell);
      if(!group)return;
      if(cell.waypoints){
        const path=group.querySelector(':scope > .djs-visual > path, :scope > .djs-visual > polyline');
        if(path){
          if(!origins.has(path))origins.set(path,[path.style.strokeWidth,path.style.strokeDasharray]);
          const [width,dash]=origins.get(path);
          path.style.strokeWidth=d?.lineWidth||width;
          path.style.strokeDasharray=linePatterns[d?.linePattern]||dash;
        }
      }
      for(const t of group.querySelectorAll(':scope > .djs-visual text')){
        if(!d&&!origins.has(t))continue;
        if(!origins.has(t)){
          const spans=[...t.querySelectorAll('tspan')].map(el=>({
            el,x:el.getAttribute('x'),y:el.getAttribute('y'),width:el.getComputedTextLength()
          }));
          origins.set(t,{spans,css:t.getAttribute('style')||'',size:parseFloat(t.style.fontSize)||12});
        }
        const {spans,css,size}=origins.get(t);
        t.setAttribute('style',css);
        if(!d){
          for(const {el,x,y} of spans){el.setAttribute('x',x);el.setAttribute('y',y)}
          continue;
        }
        if(d.family)t.style.fontFamily=d.family;
        if(d.size)t.style.fontSize=d.size+'px';
        if(d.color)t.style.fill=d.color;
        if(d.weight!=null){
          t.style.fontWeight=d.weight&1?'bold':'normal';
          t.style.fontStyle=d.weight&2?'italic':'normal';
          t.style.textDecoration=d.weight&4?'underline':'none';
        }
        const center=(Number(spans[0]?.y)+Number(spans.at(-1)?.y))/2;
        for(const {el,x,y,width} of spans){
          el.setAttribute('x',Number(x)+(width-el.getComputedTextLength())/2);
          el.setAttribute('y',center+(Number(y)-center)*(d.size||size)/size+((d.size||size)-size)*.32);
        }
      }
    });
  }
  instance.on('commandStack.changed',500,paint);
  paint();
}
function editDesign(run){
  if(modeler)modeler.get('commandStack').execute('workbench.edit',{run});
  else{
    const m=diagram.graph.model;
    m.beginUpdate();
    try{run()}finally{m.endUpdate()}
  }
}
function designSelection(){
  return modeler?[...new Set(modeler.get('selection').get().map(c=>c.labelTarget||c))]:diagram?.graph.getSelectionCells()||[];
}
const weights=['fontBold','fontItalic','fontUnder'];
function displayDesign(cell){
  if(diagram)refreshGeometryTools();
  const c=cell?.labelTarget||cell;
  $('designPanel').hidden=!c;
  if(!c)return;
  const edge=isLink(c),d=readDesign(c)||{},s=diagram?.graph.getCellStyle(c)||{};
  const selected=designSelection().filter(eligible),fixed=selected.length&&selected.every(pinned);
  $('pin').hidden=!selected.length;
  $('pin').textContent=fixed?'Открепить':'Закрепить';
  $('pin').setAttribute('aria-pressed',String(!!fixed));
  $('spreadTools').hidden=selected.length<2;
  $('spreadX').disabled=$('spreadY').disabled=selected.length<3;
  $('fontFamily').value=d.family||'Arial';
  $('fontSize').value=d.size||Number(s.fontSize)||12;
  $('fontColor').value=d.color||s.fontColor||'#203633';
  weights.forEach((id,i)=>$(id).setAttribute('aria-pressed',String(!!((d.weight??s.fontStyle??0)&(1<<i)))));
  const links=designSelection().filter(isLink);
  $('captionTools').hidden=!links.length;
  if(links.length){
    const count=links.filter(captionInfo).length;
    $('captionActions').hidden=!count;
    $('captionHint').textContent=count?'Подписей для перемещения · '+count+'. Положительные значения сдвигают вправо и вниз.':'Сначала задайте текст связи.';
  }
  $('strokeTools').hidden=!links.length;
  if(links.length){
    const first=links[0],style=linkStyle(first);
    $('linkColor').value=style.lineColor||(modeler?'#000000':'#46605d');
    $('linkWidth').value=style.lineWidth||'';
    $('linkDash').value=style.linePattern||'';
    $('strokeHint').textContent=(links.length>1?'Связей выбрано · '+links.length+'. Показан стиль первой. ':'')+
      'Рисунок линии может обозначать тип связи. Для стандартного вида выберите «По нотации».';
    const peers=$('linkPeers');
    peers.hidden=links.length!==1;
    if(!peers.hidden){
      const count=otherLinks(first).length;
      peers.disabled=!count;
      peers.textContent='Применить к остальным «'+typeName(first)+'» · '+count;
    }
  }
  $('lineTools').hidden=!edge;
  $('positionTools').hidden=!eligible(c)||pinned(c);
  $('sizeFit').hidden=!!modeler||edge||pinned(c);
  if(edge){
    $('ports').hidden=!!modeler||['idef0','sequence'].includes(current.kind);
    $('lineStart').value=d.start||'auto';$('lineEnd').value=d.end||'auto';
    const bends=modeler?c.waypoints.length-2:c.geometry.points?.length||0;
    $('routeMode').value=modeler?(bends?'manual':'straight'):bends?'manual':d.mode||'auto';
    $('bendUndo').disabled=bends<1;
    $('routeHint').textContent=modeler?'Тяните линию или её углы на холсте. Для автоматической трассировки восстановите маршрут.':
      'Тяните конец стрелки к другой фигуре. В ручном режиме тяните маркеры. Shift + щелчок по линии добавит точку, по маркеру — удалит.';
  }else{
    for(const [key,prop] of Object.entries({X:'x',Y:'y',W:'width',H:'height'}))$('design'+key).value=Math.round(bounds(c)[prop]);
    $('designDims').hidden=!!modeler;
  }
}
function fontSettings(){
  const size=Math.round(Math.max(8,Math.min(60,Number($('fontSize').value)||14)));
  const weight=weights.reduce((n,id,i)=>n+($(id).getAttribute('aria-pressed')==='true'?1<<i:0),0);
  return {family:$('fontFamily').value,size,color:$('fontColor').value,weight};
}
function fitLabel(c,onlyGrow=false){
  if(pinned(c)||!c.vertex||['life','initial','final','fork','boundary'].includes(c.notationType))return;
  const graph=diagram.graph,s=graph.getCellStyle(c),g=c.geometry.clone();
  const ctx=document.createElement('canvas').getContext('2d');
  ctx.font=(s.fontStyle&1?'bold ':'')+(s.fontStyle&2?'italic ':'')+s.fontSize+'px "'+s.fontFamily+'"';
  const lines=String(c.value).split('\n'),pad=['choice','relation'].includes(c.notationType)?2:1.15;
  const w=Math.ceil((20+Math.max(...lines.map(line=>ctx.measureText(line).width)))*pad);
  const h=Math.ceil((18+lines.length*Math.round(s.fontSize*1.2))*pad);
  g.width=Math.max(onlyGrow?g.width:50,w);g.height=Math.max(onlyGrow?g.height:32,h);
  graph.model.setGeometry(c,g);
}
function otherLinks(source){
  return diagramItems().filter(c=>c!==source&&isLink(c)&&
    (modeler?c.type===source.type:c.notationType===source.notationType));
}
function linkStyle(c){
  const {lineWidth,linePattern,lineColor}=readDesign(c)||{};
  const stroke=c.di?.get('color:border-color')||c.di?.get('bioc:stroke');
  return {lineWidth,linePattern,lineColor:c.businessObject?(/^#[0-9a-f]{6}$/i.test(stroke)?stroke:undefined):lineColor};
}
function writeStroke(c,patch){
  const {lineColor,...rest}=patch;
  if(modeler&&Object.hasOwn(patch,'lineColor'))modeler.get('modeling').setColor([c],{stroke:lineColor});
  if(!modeler||Object.keys(rest).length)setDesign(c,modeler?rest:patch);
}
function applyStroke(patch,targets=designSelection().filter(isLink)){
  if(!targets.length)return;
  editDesign(()=>targets.forEach(c=>writeStroke(c,patch)));
  displayDesign(designSelection()[0]);
}
function applyFont(patch,targets=designSelection(),fill,stroke){
  editDesign(()=>targets.forEach(c=>{
    setDesign(c,patch);
    if(stroke&&isLink(c))writeStroke(c,stroke);
    if(fill&&!isLink(c)){
      if(modeler)modeler.get('modeling').setColor([c],{fill});
      else diagram.graph.setCellStyles(mxConstants.STYLE_FILLCOLOR,fill,[c]);
    }
    if(!modeler&&c.vertex&&['class','table'].includes(c.notationType))fitLabel(c,true);
  }));
  displayDesign(designSelection()[0]);
}
function routeLink(c,mode,operation){
  if(!isLink(c))return;
  if(modeler){
    const modeling=modeler.get('modeling');
    if(mode==='auto'){modeling.layoutConnection(c,{waypoints:[]});return}
    const pts=c.waypoints.map(p=>({...p}));
    if(mode==='straight')pts.splice(1,pts.length-2);
    else if(operation==='remove'&&pts.length>2)pts.splice(-2,1);
    else if(operation==='add'||pts.length===2)insertBend(pts);
    modeling.updateWaypoints(c,pts);
    return;
  }
  const graph=diagram.graph,g=c.geometry.clone(),state=graph.view.getState(c);
  if(mode==='manual'){
    let pts=state.absolutePoints.filter(Boolean).map(p=>new mxPoint(p.x/graph.view.scale-graph.view.translate.x,p.y/graph.view.scale-graph.view.translate.y));
    if(operation==='remove')g.points=(g.points||[]).slice(0,-1);
    else{
      if(readDesign(c)?.mode==='manual')pts=[pts[0],...(g.points||[]),pts.at(-1)];
      if(operation==='add'||pts.length===2)insertBend(pts);
      g.points=pts.slice(1,-1).map(p=>new mxPoint(p.x,p.y));
    }
  }else g.points=null;
  graph.model.setGeometry(c,g);
  setDesign(c,operation==='reset'?{mode:undefined,start:undefined,end:undefined}:{mode});
}
function changePort(c,start,side){
  setDesign(c,{[start?'start':'end']:side});
  const g=c.geometry.clone();
  if(!g.points?.length||!sidePoints[side]||readDesign(c)?.mode!=='manual')return;
  const box=(start?c.source:c.target).geometry;
  const [x,y]=sidePoints[side];
  const anchor=new mxPoint(box.x+x*box.width+(x-.5)*60,box.y+y*box.height+(y-.5)*60);
  const pts=start?g.points:g.points.reverse();
  const old=pts[0],cx=box.x+box.width/2,cy=box.y+box.height/2;
  if(pts.length>1&&((old.x===cx&&Math.abs(old.y-cy)===box.height/2+30)||
    (old.y===cy&&Math.abs(old.x-cx)===box.width/2+30)))pts.shift();
  const next=pts[0];
  if(x===.5&&(next.x<box.x-10||next.x>box.x+box.width+10))pts.unshift(new mxPoint(next.x,anchor.y));
  if(y===.5&&(next.y<box.y-10||next.y>box.y+box.height+10))pts.unshift(new mxPoint(anchor.x,next.y));
  pts.unshift(anchor);
  g.points=start?pts:pts.reverse();
  diagram.graph.model.setGeometry(c,g);
}
function insertBend(pts){
  let longest=-1,index=1;
  for(let i=1;i<pts.length;i++){
    const len=Math.hypot(pts[i].x-pts[i-1].x,pts[i].y-pts[i-1].y);
    if(len>longest){longest=len;index=i}
  }
  const a=pts[index-1],b=pts[index],horizontal=Math.abs(a.x-b.x)>=Math.abs(a.y-b.y);
  pts.splice(index,0,{x:Math.round((a.x+b.x)/2)+(horizontal?0:38),y:Math.round((a.y+b.y)/2)+(horizontal?38:0)});
}

function layoutGroups(nodes,links,mode){
  if(current.kind==='sequence')return nodes.sort((a,b)=>a.geometry.x-b.geometry.x).map(n=>[n]);
  if(mode==='grid'){
    const width=Math.ceil(Math.sqrt(nodes.length))||1;
    return Array.from({length:Math.ceil(nodes.length/width)},(_,i)=>nodes.slice(i*width,(i+1)*width));
  }
  const parents=new Map(nodes.map(n=>[n,new Set()]));
  for(const e of links)if(parents.has(e.source)&&parents.has(e.target)&&e.source!==e.target)parents.get(e.target).add(e.source);
  const groups=[];
  while(parents.size){
    const ready=[...parents.keys()].filter(n=>!parents.get(n).size);
    if(!ready.length)ready.push(parents.keys().next().value);
    groups.push(ready);
    for(const n of ready)parents.delete(n);
    for(const set of parents.values())for(const n of ready)set.delete(n);
  }
  return groups;
}
function placeNode(c,x,y){
  if(pinned(c))return;
  if(modeler){
    modeler.get('modeling').moveShape(c,{x:Math.round(x-c.x),y:Math.round(y-c.y)},c.parent,{layout:false,autoResize:false});
  }else{
    const g=c.geometry.clone();
    g.x=Math.round(x);g.y=Math.round(y);diagram.graph.model.setGeometry(c,g);
  }
}
function laneOf(c){
  if(!modeler)return null;
  return diagramItems().find(l=>l.type==='bpmn:Lane'&&l.businessObject.flowNodeRef?.includes(c.businessObject))||c.parent;
}
function distribute(axis){
  const list=designSelection().filter(eligible).sort((a,b)=>bounds(a)[axis]-bounds(b)[axis]);
  if(list.length<3)return;
  if(modeler&&new Set(list.map(laneOf)).size>1)return status('Выберите фигуры внутри одной дорожки или процесса.');
  const size=axis==='x'?'width':'height',moves=[];
  let from=0;
  for(let to=1;to<list.length;to++){
    if(!pinned(list[to])&&to!==list.length-1)continue;
    const start=bounds(list[from])[axis];
    const width=list.slice(from,to).reduce((sum,c)=>sum+bounds(c)[size],0);
    const gap=(bounds(list[to])[axis]-start-width)/(to-from);
    if(gap<0)return status('Недостаточно места. Раздвиньте крайние или закреплённые фигуры.');
    let pos=start;
    for(let i=from+1;i<to;i++){
      pos+=bounds(list[i-1])[size]+gap;
      const g=bounds(list[i]);
      moves.push([list[i],axis==='x'?pos:g.x,axis==='y'?pos:g.y]);
    }
    from=to;
  }
  if(!moves.length)return status('Между опорными фигурами нет свободных элементов.');
  editDesign(()=>{
    moves.forEach(args=>placeNode(...args));
    if(modeler)for(const e of new Set(moves.flatMap(([n])=>[...n.incoming,...n.outgoing])))routeLink(e,'auto');
  });
}
function arrange(mode,gap,selectedOnly=false){
  const all=diagramItems(),chosen=new Set(designSelection());
  const nodes=all.filter(n=>!isLink(n)),targets=[];
  const active=n=>!pinned(n)&&(!selectedOnly||chosen.has(n));
  const links=all.filter(c=>isLink(c)&&(!selectedOnly||chosen.has(c)||chosen.has(c.source)||chosen.has(c.target)));
  const laneMode=modeler&&nodes.some(n=>['bpmn:Lane','bpmn:Participant'].includes(n.type));
  if(mode!=='routes'&&laneMode){
    const groups=new Map();
    for(const n of nodes){
      if(!eligible(n)||!n.businessObject.$instanceOf('bpmn:FlowNode')||n.parent?.type==='bpmn:SubProcess')continue;
      const lane=laneOf(n);
      if(!lane||!lane.width)continue;
      if(!groups.has(lane))groups.set(lane,[]);
      groups.get(lane).push(n);
    }
    for(const [lane,list] of groups){
      list.sort((a,b)=>a.x-b.x);
      let left=lane.x+40,part=[];
      for(const stop of [...list,null]){
        if(stop&&active(stop)){part.push(stop);continue}
        const free=(stop?stop.x-12:lane.x+lane.width-20)-left-part.reduce((v,n)=>v+n.width,0);
        if(free>=12*(part.length-1)&&part.every(n=>n.height<=lane.height)){
          const step=Math.min(gap,free/Math.max(1,part.length-1));
          let x=left+(free-step*(part.length-1))/2;
          for(const n of part){targets.push([n,x,lane.y+(lane.height-n.height)/2]);x+=n.width+step}
        }
        part=[];
        if(stop)left=stop.x+stop.width+12;
      }
    }
  }else if(mode!=='routes'){
    const movable=nodes.filter(n=>eligible(n)&&active(n)&&n.parent?.type!=='bpmn:SubProcess'&&n.notationType!=='boundary');
    const obstacles=nodes.filter(n=>!active(n)&&eligible(n)&&n.notationType!=='boundary').map(bounds);
    const horizontal=mode==='lr'||current.kind==='sequence';
    const groups=layoutGroups(movable,links,mode);
    const main=horizontal?'width':'height',cross=horizontal?'height':'width';
    const axis=horizontal?'x':'y',other=horizontal?'y':'x';
    const totals=groups.map(list=>list.reduce((v,n)=>v+bounds(n)[cross]+gap,0)-gap);
    const extent=Math.max(0,...totals);
    const start=k=>selectedOnly&&movable.length?Math.min(...movable.map(c=>bounds(c)[k])):60;
    let pos=start(axis);
    groups.forEach((list,i)=>{
      const size=Math.max(...list.map(c=>bounds(c)[main]));
      let off=start(other)+(mode==='grid'||current.kind==='sequence'?0:(extent-totals[i])/2);
      for(const n of list){
        const g=bounds(n),sequence=current.kind==='sequence';
        let p=pos+(size-g[main])/2;
        for(const box of obstacles.slice().sort((a,b)=>a[sequence?axis:other]-b[sequence?axis:other])){
          if(p+g[main]+10<=box[axis]||p>=box[axis]+box[main]+10||off+g[cross]+10<=box[other]||off>=box[other]+box[cross]+10)continue;
          if(sequence){pos=p=box[axis]+box[main]+gap}
          else off=box[other]+box[cross]+gap;
        }
        targets.push([n,horizontal?p:off,horizontal?off:p]);
        off+=g[cross]+gap;
      }
      pos+=size+gap;
    });
  }
  editDesign(()=>{
    for(const args of targets)placeNode(...args);
    for(const c of links)routeLink(c,'auto','reset');
  });
  $('fit').click();
  displayDesign(designSelection()[0]);
}
// All coordinates below are in diagram units, independent of the current zoom.
function captionInfo(c){
  if(!isLink(c))return;
  if(modeler){
    const l=c.label;
    if(!l||l.hidden||!c.businessObject.name?.trim())return;
    return {c,x:l.x+l.width/2,y:l.y+l.height/2,w:l.width,h:l.height};
  }
  const graph=diagram.graph,{scale,translate}=graph.view;
  const box=graph.view.getState(c)?.text?.boundingBox;
  if(!box||!String(graph.getLabel(c)||'').trim())return;
  return {c,x:(box.x+box.width/2)/scale-translate.x,y:(box.y+box.height/2)/scale-translate.y,
    w:box.width/scale,h:box.height/scale};
}
function captionPath(c){
  if(modeler)return c.waypoints;
  const view=diagram.graph.view;
  return (view.getState(c)?.absolutePoints||[]).filter(Boolean).map(p=>({
    x:p.x/view.scale-view.translate.x,y:p.y/view.scale-view.translate.y
  }));
}
function alongPath(points,ratio){
  const lengths=points.slice(1).map((p,i)=>Math.hypot(p.x-points[i].x,p.y-points[i].y));
  let distance=lengths.reduce((sum,n)=>sum+n,0)*ratio;
  for(let i=0;i<lengths.length;i++){
    const len=lengths[i],p=points[i],q=points[i+1];
    if(distance<=len&&len)return {x:p.x+(q.x-p.x)*distance/len,y:p.y+(q.y-p.y)*distance/len};
    distance-=len;
  }
  return points.at(-1);
}
function crossesCaption(a,b,box){
  let low=0,high=1;
  for(const [axis,size] of [['x','w'],['y','h']]){
    const delta=b[axis]-a[axis],offset=box[axis]-a[axis],half=box[size]/2+3;
    if(!delta){if(Math.abs(offset)>half)return false;continue}
    const u=(offset-half)/delta,v=(offset+half)/delta;
    low=Math.max(low,Math.min(u,v));high=Math.min(high,Math.max(u,v));
    if(low>high)return false;
  }
  return true;
}
function arrangeCaptions(selected){
  const boxes=[],segments=[],moving=new Set(selected.map(l=>l.c));
  for(const c of diagramItems()){
    if(isLink(c)){
      const path=captionPath(c);
      for(let i=1;i<path.length;i++)segments.push([path[i-1],path[i]]);
      const label=captionInfo(c);
      if(label&&!moving.has(c))boxes.push(label);
    }else if(!['bpmn:Participant','bpmn:Lane','bpmn:SubProcess'].includes(c.type)&&c.notationType!=='boundary'){
      const {x,y,width:w,height:h}=bounds(c);
      boxes.push({x:x+w/2,y:y+h/2,w,h});
    }
  }
  let crowded=0;
  const moves=selected.map(label=>{
    let best=null,score=Infinity;
    const path=captionPath(label.c);
    for(const ratio of [.5,.35,.65,.2,.8]){
      const p=alongPath(path,ratio);
      if(!p)continue;
      for(const gap of [8,24,44]){
        const dx=label.w/2+gap,dy=label.h/2+gap;
        for(const [x,y] of [[0,-dy],[0,dy],[dx,0],[-dx,0],[dx,-dy],[-dx,-dy],[dx,dy],[-dx,dy]]){
          const box={...label,ratio,x:p.x+x,y:p.y+y};
          let cost=Math.abs(ratio-.5)*60+Math.hypot(x,y);
          if(cost>=score)continue;
          if(box.x<box.w/2||box.y<box.h/2)cost+=10000;
          for(const other of boxes){
            if(Math.abs(box.x-other.x)<(box.w+other.w)/2+5&&
               Math.abs(box.y-other.y)<(box.h+other.h)/2+5)cost+=10000;
            if(cost>=score)break;
          }
          if(cost>=score)continue;
          for(const [a,b] of segments){
            if(crossesCaption(a,b,box))cost+=1000;
            if(cost>=score)break;
          }
          if(cost<score){score=cost;best=box}
        }
      }
    }
    if(score>=1000)crowded++;
    boxes.push(best||label);
    return best||label;
  });
  if(crowded)status('Не всем подписям хватило места. Проверьте пересечения · '+crowded);
  return moves;
}
function moveCaptions(action){
  const labels=designSelection().map(captionInfo).filter(Boolean);
  if(!labels.length)return;
  const dx=$('captionX').valueAsNumber,dy=$('captionY').valueAsNumber;
  if(action==='shift'&&![dx,dy].every(n=>Number.isFinite(n)&&Math.abs(n)<=10000))
    return status('Укажите оба смещения от −10 000 до 10 000.');
  const targets=action==='auto'?arrangeCaptions(labels):labels.map(l=>{
    if(action==='shift')return {x:l.x+dx,y:l.y+dy};
    return alongPath(captionPath(l.c),Number(action))||l;
  });
  editDesign(()=>labels.forEach((l,i)=>{
    const x=Math.round(targets[i].x-l.x),y=Math.round(targets[i].y-l.y);
    if(modeler){
      if(!x&&!y)return;
      const shape=l.c.label;
      modeler.get('modeling').moveShape(shape,{x,y},shape.parent,{layout:false,autoResize:false});
    }else{
      const g=l.c.geometry.clone();
      if(action==='shift'){
        g.offset=new mxPoint((g.offset?.x||0)+x,(g.offset?.y||0)+y);
      }else{
        // Anchor to a fraction of the route so labels follow future endpoint moves.
        const view=diagram.graph.view,state=view.getState(l.c);
        const old=view.getPoint(state,g);
        g.x=2*(targets[i].ratio??(action==='auto' ? 0.5 : Number(action)))-1;
        g.y=0;g.offset=null;
        if(action==='auto'){
          const anchor=view.getPoint(state,g);
          g.offset=new mxPoint(Math.round(x+(old.x-anchor.x)/view.scale),
            Math.round(y+(old.y-anchor.y)/view.scale));
        }
      }
      diagram.graph.model.setGeometry(l.c,g);
    }
  }));
}

function setupDesign(){
  for(const button of $('captionTools').querySelectorAll('[data-caption]'))
    button.onclick=()=>moveCaptions(button.dataset.caption);
  document.addEventListener('keydown',e=>{
    if(!diagram||e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||document.querySelector('dialog[open]')||
       e.target.matches('input,textarea,select,[contenteditable=true]'))return;
    const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    const vertices=designSelection().filter(c=>c.vertex&&!pinned(c));
    if(!delta||!vertices.length)return;
    e.preventDefault();
    const step=e.shiftKey?10:1;
    diagram.graph.moveCells(vertices,step*delta[0],step*delta[1],false);
  });
  $('linkColor').onchange=e=>applyStroke({lineColor:e.target.value});
  $('linkWidth').onchange=e=>applyStroke({lineWidth:Number(e.target.value)||undefined});
  $('linkDash').onchange=e=>applyStroke({linePattern:e.target.value||undefined});
  $('linkReset').onclick=()=>applyStroke({lineColor:undefined,lineWidth:undefined,linePattern:undefined});
  $('linkPeers').onclick=()=>{
    const source=designSelection().find(isLink);
    if(source)applyStroke(linkStyle(source),otherLinks(source));
  };
  let clipboard;
  $('copyStyle').onclick=()=>{
    const c=designSelection()[0];
    const color=modeler?c.di?.get('bioc:fill'):diagram.graph.getCellStyle(c).fillColor;
    clipboard={font:fontSettings(),stroke:isLink(c)?linkStyle(c):undefined,fill:!isLink(c)&&/^#[0-9a-f]{6}$/i.test(color)?color:undefined};
    $('pasteStyle').disabled=false;
    status('Стиль скопирован. Выделите получателей и нажмите «Вставить стиль».');
  };
  $('pasteStyle').onclick=()=>applyFont(clipboard.font,designSelection(),clipboard.fill,clipboard.stroke);
  $('pin').onclick=()=>{
    const targets=designSelection().filter(eligible);
    const patch={pinned:targets.every(pinned)?undefined:true};
    editDesign(()=>targets.forEach(c=>setDesign(c,patch)));
    displayDesign(designSelection()[0]);
  };
  $('spreadX').onclick=()=>distribute('x');
  $('spreadY').onclick=()=>distribute('y');
  for(const font of fontList)$('fontFamily').add(new Option(font,font));
  for(const id of ['lineStart','lineEnd']){
    for(const [key,label] of Object.entries({auto:'Авто',left:'Слева',right:'Справа',top:'Сверху',bottom:'Снизу'}))$(id).add(new Option(label,key));
    $(id).onchange=()=>{
      const selected=designSelection().filter(isLink);
      editDesign(()=>selected.forEach(c=>changePort(c,id==='lineStart',$(id).value)));
      displayDesign(selected[0]);
    };
  }
  for(const [id,key] of [['fontSize','size'],['fontFamily','family'],['fontColor','color']])$(id).onchange=()=>applyFont({[key]:fontSettings()[key]});
  for(const id of weights)$(id).onclick=()=>{
    $(id).setAttribute('aria-pressed',String($(id).getAttribute('aria-pressed')!=='true'));
    applyFont({weight:fontSettings().weight});
  };
  $('fontAll').onclick=()=>applyFont(fontSettings(),diagramItems());
  $('fontReset').onclick=()=>applyFont({size:undefined,family:undefined,color:undefined,weight:undefined});
  function route(mode,op){
    const cells=designSelection().filter(isLink);
    editDesign(()=>cells.forEach(c=>routeLink(c,mode,op)));
    if(diagram){
      diagram.graph.clearSelection();diagram.graph.setSelectionCells(cells);
    }
    displayDesign(cells[0]);
  }
  $('routeMode').onchange=()=>route($('routeMode').value);
  $('bendAdd').onclick=()=>route('manual','add');
  $('bendUndo').onclick=()=>route('manual','remove');
  $('routeReset').onclick=()=>route('auto','reset');
  $('positionApply').onclick=()=>{
    const c=designSelection()[0];
    const [x,y,w,h]=['X','Y','W','H'].map(k=>$('design'+k).valueAsNumber);
    if(!eligible(c)||pinned(c)||![x,y,w,h].every(Number.isFinite)||w<1||h<1)return;
    editDesign(()=>{
      placeNode(c,x,y);
      if(diagram){
        const g=c.geometry.clone();g.width=w;g.height=h;diagram.graph.model.setGeometry(c,g);
      }else for(const e of new Set([...c.incoming,...c.outgoing]))routeLink(e,'auto');
    });
    displayDesign(c);
  };
  $('sizeFit').onclick=()=>{editDesign(()=>designSelection().forEach(c=>fitLabel(c)));displayDesign(designSelection()[0])};
  $('layoutOpen').onclick=()=>{
    const sequence=current.kind==='sequence';
    const lanes=modeler&&diagramItems().some(n=>['bpmn:Lane','bpmn:Participant'].includes(n.type));
    const boundary=diagramItems().some(n=>n.notationType==='boundary');
    for(const option of $('layoutMode').options)option.disabled=!!((sequence||lanes)&&['tb','grid'].includes(option.value));
    $('layoutMode').value=boundary?'routes':'lr';
    $('layoutScope').hidden=designSelection().filter(eligible).length<2;
    $('layoutSelected').checked=false;
    $('pinCount').textContent='Закреплено фигур · '+diagramItems().filter(pinned).length;
    $('layoutHelp').textContent=lanes?'Горизонтальное выравнивание внутри дорожек с достаточным местом. Вложенные процессы сохраняют своё положение.':
      sequence?'Участники выстроятся в ряд с сохранением порядка сообщений.':
      boundary?'Границы системы остаются на месте. Проверьте расположение прецедентов.':
      'Фигуры распределяются по направлению связей. Можно закрепить фигуры в свойствах, чтобы сохранить их положение.';
    $('layoutMode').onchange();$('layoutDialog').showModal();
  };
  $('layoutMode').onchange=()=>$('gapLabel').hidden=$('layoutMode').value==='routes';
  $('layoutClose').onclick=()=>$('layoutDialog').close();
  $('layoutApply').onclick=()=>{
    $('layoutDialog').close();
    arrange($('layoutMode').value,Math.min(300,Math.max(20,$('layoutGap').valueAsNumber||70)),$('layoutSelected').checked);
  };
}
