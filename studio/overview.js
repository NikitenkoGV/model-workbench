'use strict';

let mapPending=false,mapDirty=true,mapTransform,mapDrag;
const mapKey='mwb.overview.open';

function visibleArea(){
  if(modeler){
    const {x,y,width,height}=modeler.get('canvas').viewbox();
    return {x,y,width,height};
  }
  const {container,view:{scale,translate}}=diagram.graph;
  return {x:container.scrollLeft/scale-translate.x,y:container.scrollTop/scale-translate.y,
    width:container.clientWidth/scale,height:container.clientHeight/scale};
}

function mapShape(name,attrs){
  const node=document.createElementNS('http://www.w3.org/2000/svg',name);
  for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
  return node;
}

function drawObjects(){
  const nodes=[],links=[],selected=new Set(designSelection());
  let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity;
  function include(px,py){
    x=Math.min(x,px);right=Math.max(right,px);
    y=Math.min(y,py);bottom=Math.max(bottom,py);
  }
  for(const c of diagramItems()){
    if(isLink(c)){
      const path=captionPath(c);
      if(path.length<2)continue;
      links.push({c,path});
      for(const p of path)include(p.x,p.y);
    }else{
      const b=bounds(c);
      include(b.x,b.y);include(b.x+b.width,b.y+b.height);
      nodes.push({c,b});
    }
  }
  const layer=$('mapObjects');
  layer.replaceChildren();
  if(!Number.isFinite(x+y+right+bottom)){
    mapTransform=null;
    const hint=mapShape('text',{x:110,y:68,'text-anchor':'middle',fill:'#52675f','font-size':12});
    hint.textContent='На листе пока пусто';
    layer.append(hint);
    return;
  }
  const scale=Math.min(196/Math.max(1,right-x),106/Math.max(1,bottom-y));
  const ox=110-(x+right)*scale/2,oy=65-(y+bottom)*scale/2;
  mapTransform={scale,ox,oy,x,y,right,bottom};
  const frame=document.createDocumentFragment(),shapes=document.createDocumentFragment();
  for(const {c,b} of nodes){
    const container=['bpmn:Lane','bpmn:Participant','bpmn:SubProcess'].includes(c.type)||c.notationType==='boundary';
    const active=selected.has(c);
    (container?frame:shapes).append(mapShape('rect',{
      x:ox+b.x*scale,y:oy+b.y*scale,width:Math.max(2,b.width*scale),height:Math.max(2,b.height*scale),rx:1,
      stroke:active?'#b65011':container?'#b4c6bf':'#367569','stroke-width':active?1.8:0.8,
      fill:container?'none':active?'#ffcd8d':'#c6e7dc'
    }));
  }
  for(const {c,path} of links){
    frame.append(mapShape('polyline',{points:path.map(p=>[ox+p.x*scale,oy+p.y*scale].join(',')).join(' '),
      fill:'none',stroke:selected.has(c)?'#c75710':'#76968d','stroke-width':selected.has(c)?2:1}));
  }
  layer.append(frame,shapes);
}

function requestMap(redraw=true){
  if($('overview').hidden)return;
  if(redraw)mapDirty=true;
  if(mapPending)return;
  mapPending=true;
  requestAnimationFrame(()=>{
    mapPending=false;
    if($('overview').hidden||(!diagram&&!modeler))return;
    if(mapDirty){drawObjects();mapDirty=false}
    const rect=$('mapFrame');
    rect.style.display=mapTransform?'':'none';
    if(!mapTransform)return;
    const {scale,ox,oy}=mapTransform,v=visibleArea();
    const x=Math.max(2,ox+v.x*scale),y=Math.max(2,oy+v.y*scale);
    const w=Math.min(218,ox+(v.x+v.width)*scale)-x,h=Math.min(128,oy+(v.y+v.height)*scale)-y;
    if(w<=0||h<=0){rect.style.display='none';return}
    for(const [key,value] of Object.entries({x,y,width:w,height:h}))rect.setAttribute(key,value);
  });
}

function bindMap(){
  mapDrag=mapTransform=null;
  const update=()=>requestMap(false);
  if(modeler){
    modeler.on('canvas.viewbox.changed',update);
    modeler.on('root.set',()=>requestMap());
  }else{
    for(const event of [mxEvent.TRANSLATE,mxEvent.SCALE,mxEvent.SCALE_AND_TRANSLATE])
      diagram.graph.view.addListener(event,update);
  }
  requestMap();
}

function panMap(x,y){
  const v=visibleArea(),m=mapTransform;
  x=Math.min(m.right,Math.max(m.x,x+v.width/2))-v.width/2;
  y=Math.min(m.bottom,Math.max(m.y,y+v.height/2))-v.height/2;
  positionViewport(x,y);
}

function positionViewport(x,y){
  if(modeler){
    const v=visibleArea(),canvas=modeler.get('canvas'),s=canvas.zoom();
    canvas.scroll({dx:(v.x-x)*s,dy:(v.y-y)*s});
  }else{
    const g=diagram.graph,{container,view}=g,s=view.scale;
    const b=g.getGraphBounds();
    // Keep every shape reachable by scrollbar, including those left of the origin.
    const tx=Math.max(0,-x,view.translate.x-b.x/s);
    const ty=Math.max(0,-y,view.translate.y-b.y/s);
    const left=(x+tx)*s,top=(y+ty)*s;
    g.minimumContainerSize={width:left+container.clientWidth,height:top+container.clientHeight};
    if(tx!==view.translate.x||ty!==view.translate.y)view.setTranslate(tx,ty);
    else g.sizeDidChange();
    container.scrollLeft=left;
    container.scrollTop=top;
  }
  requestMap(false);
}

function setupOverview(){
  const svg=$('mapView'),toggle=$('mapToggle');
  function open(show){
    mapDrag=null;
    $('overview').hidden=!show;
    toggle.setAttribute('aria-expanded',String(show));
    try{localStorage.setItem(mapKey,String(show))}catch{}
    requestMap();
  }
  toggle.onclick=()=>open($('overview').hidden);
  $('mapClose').onclick=()=>{open(false);toggle.focus()};
  try{if(localStorage.getItem(mapKey)==='true')open(true)}catch{}
  $('canvas').addEventListener('scroll',()=>requestMap(false));
  new ResizeObserver(()=>requestMap(false)).observe($('canvas'));
  function point(e){
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    const {ox,oy,scale}=mapTransform;
    return {x:(p.x-ox)/scale,y:(p.y-oy)/scale};
  }
  svg.onpointerdown=e=>{
    if(!mapTransform||e.button!==0||mapDrag)return;
    svg.setPointerCapture(e.pointerId);
    const p=point(e),v=visibleArea();
    mapDrag={id:e.pointerId,p,v};
  };
  svg.onpointermove=e=>{
    if(mapDrag?.id!==e.pointerId)return;
    const {v,p}=mapDrag,q=point(e);
    if(!mapDrag.moved&&Math.hypot(q.x-p.x,q.y-p.y)*mapTransform.scale<2)return;
    mapDrag.moved=true;
    panMap(v.x+q.x-p.x,v.y+q.y-p.y);
  };
  svg.onpointerup=e=>{
    if(mapDrag?.id!==e.pointerId)return;
    const {moved,v}=mapDrag;
    mapDrag=null;
    if(!moved){
      const p=point(e);
      panMap(p.x-v.width/2,p.y-v.height/2);
    }
  };
  svg.onlostpointercapture=()=>{mapDrag=null};
  svg.onkeydown=e=>{
    e.stopPropagation();
    if(e.key==='Home'){$('fit').click();e.preventDefault();return}
    if(e.key==='Escape')return $('mapClose').click();
    const dir={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
    if(!dir||!mapTransform)return;
    e.preventDefault();
    const v=visibleArea();
    panMap(v.x+v.width*dir[0]/4,v.y+v.height*dir[1]/4);
  };
}
