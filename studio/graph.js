function registerNotationShapes() {
  registerSemanticShapes();
  const paths={
    bullseye:'<ellipse x="0" y="0" w="100" h="100"/><fillstroke/><fillcolor color="#21413b"/><ellipse x="16" y="16" w="68" h="68"/><fill/>',
    componentBox:'<rect x="4" y="0" w="96" h="100"/><fillstroke/><rect x="0" y="20" w="12" h="12"/><fillstroke/><rect x="0" y="48" w="12" h="12"/><fillstroke/>',
    processBox:'<roundrect x="0" y="0" w="100" h="100" arcsize="12"/><fillstroke/><path><move x="78" y="18"/><line x="91" y="18"/><move x="86" y="10"/><line x="91" y="18"/><line x="86" y="26"/></path><stroke/>',
    stick:'<ellipse x="34" y="0" w="32" h="24"/><fillstroke/><path><move x="50" y="24"/><line x="50" y="66"/><move x="5" y="39"/><line x="95" y="39"/><move x="50" y="66"/><line x="9" y="98"/><move x="50" y="66"/><line x="91" y="98"/></path><stroke/>',
    lifeline:'<rect x="0" y="0" w="100" h="13"/><fillstroke/><dashed dashed="1"/><path><move x="50" y="13"/><line x="50" y="100"/></path><stroke/>',
    slant:'<path><move x="15" y="0"/><line x="100" y="0"/><line x="85" y="100"/><line x="0" y="100"/><close/></path><fillstroke/>',
    store:'<path><move x="0" y="0"/><line x="100" y="0"/><move x="0" y="100"/><line x="100" y="100"/></path><stroke/>',
    cubeBox:'<path><move x="0" y="15"/><line x="12" y="0"/><line x="100" y="0"/><line x="100" y="85"/><line x="88" y="100"/><line x="0" y="100"/><close/></path><fillstroke/><path><move x="0" y="15"/><line x="88" y="15"/><line x="100" y="0"/><move x="88" y="15"/><line x="88" y="100"/></path><stroke/>'
  };
  for(const [name,path] of Object.entries(paths)){
    const xml='<shape w="100" h="100"><foreground>'+path+'</foreground></shape>';
    mxStencilRegistry.addStencil(name,new mxStencil(mxUtils.parseXml(xml).documentElement));
  }
  function Compartments(){mxRectangleShape.call(this)}
  mxUtils.extend(Compartments,mxRectangleShape);
  Compartments.prototype.paintVertexShape=function(canvas,x,y,w,h){
    mxRectangleShape.prototype.paintVertexShape.call(this,canvas,x,y,w,h);
    const top=7+Math.round(this.state.style.fontSize*1.2);
    canvas.begin();canvas.moveTo(x,y+top);canvas.lineTo(x+w,y+top);canvas.stroke();
  };
  mxCellRenderer.registerShape('boxParts',Compartments);
  for(const name of ['one','zeroOne','many','zeroMany']){
    mxMarker.addMarker(name,(canvas,shape,type,end,ux,uy)=>{
      const x=end.x,y=end.y;
      return ()=>{
        const point=(d,n)=>[x-ux*d-uy*n,y-uy*d+ux*n];
        const stroke=(a,b)=>{canvas.begin();canvas.moveTo(...a);canvas.lineTo(...b);canvas.stroke()};
        if(name==='one'||name==='zeroOne'){
          stroke(point(6,-6),point(6,6));
          if(name==='one')stroke(point(13,-6),point(13,6));
          else {const [cx,cy]=point(18,0);canvas.setFillColor('#ffffff');canvas.ellipse(cx-4,cy-4,8,8);canvas.fillAndStroke()}
        }
        else{
          stroke(point(0,-7),point(13,0));stroke(point(0,7),point(13,0));
          if(name==='many')stroke(point(15,-6),point(15,6));
          else {const [cx,cy]=point(18,0);canvas.setFillColor('#ffffff');canvas.ellipse(cx-4,cy-4,8,8);canvas.fillAndStroke()}
        }
      };
    });
  }
}
function createGraph(container,kind,documentData,onChange,onSelect,edgeKind,toolKind,pageCode) {
  const spec=catalog[kind], graph=new mxGraph(container);
  graph.setHtmlLabels(false);graph.setAllowDanglingEdges(false);graph.setConnectable(true);
  graph.setMultigraph(true);graph.setCellsCloneable(false);graph.setPanning(true);
  graph.panningHandler.useLeftButtonForPanning=false;
  graph.setCellsDisconnectable(true);graph.setDisconnectOnMove(false);graph.setDropEnabled(false);
  graph.setTooltips(true);new mxRubberband(graph);graph.maximumZoomFactor=1.2;
  const model=graph.getModel(),parent=graph.getDefaultParent(),history=new mxUndoManager(80);
  const vertexStyle=(type,color)=>'whiteSpace=wrap;fontFamily=Arial;fontSize=14;fontColor=#203633;strokeWidth=1.5;strokeColor=#375d57;'+shapes[type].style.replace(/fillColor=[^;]*/g,'')+';fillColor='+(color||/fillColor=([^;]+)/.exec(shapes[type].style)?.[1]||'#f4fbf7')+';';
  function connectionStyle(type,a,b,level){
    let style='edgeStyle=orthogonalEdgeStyle;rounded=1;strokeColor=#46605d;strokeWidth=1.6;fontFamily=Arial;fontSize=12;fontColor=#203633;labelBackgroundColor=#ffffff;jettySize=16;'+lines[type].style+';';
    if(kind==='sequence' && a && b){
      const g1=a.geometry,g2=b.geometry;
      const y=Math.max(g1.y,g2.y)+55+level*36;
      const y1=Math.min(.97,(y-g1.y)/g1.height),y2=Math.min(.97,(y-g2.y)/g2.height);
      style+='edgeStyle=none;exitPerimeter=0;entryPerimeter=0;exitX=0.5;entryX=0.5;exitY='+y1+';entryY='+y2+';verticalAlign=bottom;';
    }
    return style;
  }
  // Sequence messages attach to the dashed lifeline, including after a resize.
  const baseStyle=graph.getCellStyle.bind(graph);
  if(kind==='sequence')graph.getCellStyle=c=>{
    const style=baseStyle(c);
    if(!c?.edge || !c.source || !c.target)return style;
    const a=c.source.geometry,b=c.target.geometry;
    const y=Math.max(a.y,b.y)+55+(c.level||0)*36;
    return {...style,exitY:Math.min(.97,(y-a.y)/a.height),entryY:Math.min(.97,(y-b.y)/b.height)};
  };
  installGraphDesign(graph);
  if(container===$('canvas'))installSnapping(graph);
  const originalLabel=graph.convertValueToString.bind(graph);
  graph.convertValueToString=c=>{
    const meta=semanticValues(kind,c);
    if(meta.cardinality){
      const suffix=/^[1NM*]$/i.test(c.value)?'':c.value;
      return [meta.cardinality==='one'?'1':'N',suffix].filter(Boolean).join(' · ');
    }
    if(meta.operator)return {and:'∧',or:'∨',xor:'XOR'}[meta.operator];
    return originalLabel(c);
  };
  function styleFor(c,values){
    const base=c.vertex?vertexStyle(c.notationType,graph.getCellStyle(c).fillColor):
      connectionStyle(c.notationType,c.source,c.target,c.level);
    return base+semanticStyle(kind,c,values)+designStyle(readDesign(c));
  }
  function applyMeta(c,changes){
    const values=Object.assign(semanticValues(kind,c),changes);
    model.setStyle(c,styleFor(c,values));
  }
  graph.addListener(mxEvent.CONNECT_CELL,(_,event)=>{
    const edge=event.getProperty('edge'),terminal=event.getProperty('terminal');
    if(!terminal||!edge.notationType)return;
    if(terminal!==event.getProperty('previous')&&(edge.mapping||edge.crowRanges)){
      model.execute({mapping:undefined,ranges:undefined,execute(){
        [edge.mapping,this.mapping]=[this.mapping,edge.mapping];
        [edge.crowRanges,this.ranges]=[this.ranges,edge.crowRanges];
      }});
    }
    applyMeta(edge,{});
  });
  function nextCode(){
    const used=new Set(graph.getChildVertices(parent).map(c=>c.code));
    if(!pageCode && !used.has('A0'))return 'A0';
    const prefix=(!pageCode||pageCode==='A0')?'A':pageCode.slice(0);
    let i=1;while(used.has(prefix+i))i++;return prefix+i;
  }
  function insertNode(type,label,x,y,w,h,id,color,meta={},code,child){
    const c=graph.insertVertex(parent,id??freshId(),label,x,y,w??shapes[type].width,h??shapes[type].height,vertexStyle(type,color));
    c.notationType=type;
    if(kind==='idef0'&&type==='function'){c.code=code||nextCode();c.child=child}
    applyMeta(c,meta);
    return c;
  }
  function insertLink(type,a,b,label,id,level,meta){
    const slot=level??graph.getChildEdges(parent).length;
    if(kind==='sequence'){
      for(const participant of [a,b]){
        const geometry=participant.geometry.clone();
        const needed=Math.max(a.geometry.y,b.geometry.y)-geometry.y+85+slot*36;
        if(geometry.height<needed){geometry.height=needed;model.setGeometry(participant,geometry)}
      }
    }
    const c=graph.insertEdge(parent,id??freshId(),label,a,b,connectionStyle(type,a,b,slot));
    c.notationType=type;c.level=slot;
    if(kind==='idef0' && !meta){
      const siblings=graph.getChildEdges(parent).filter(e=>e!==c && e.notationType===type &&
        (type==='output'?e.source===a:e.target===b));
      const taken=new Set(siblings.map(e=>semanticValues(kind,e).port));
      meta={port:['p50','p20','p80','p35','p65'].find(p=>!taken.has(p))||'p50'};
    }
    applyMeta(c,meta||{});
    return c;
  }
  model.beginUpdate();
  try{
    if(documentData){
      const lookup=new Map();
      for(const n of documentData.nodes){
        const node=insertNode(n.type,n.label,n.x,n.y,n.w,n.h,n.id,n.color,n.meta,n.code,n.child);
        node.constraints=n.constraints;
        node.style+=designStyle(n.design);
        lookup.set(n.id,node);
      }
      for(const e of documentData.edges){
        const c=insertLink(e.type,lookup.get(e.from),lookup.get(e.to),e.label,e.id,e.level,e.meta);
        c.mapping=e.mapping;
        c.style+=designStyle(e.design);
        if(e.caption){
          c.geometry.x=e.caption.x;c.geometry.y=e.caption.y;
          c.geometry.offset=new mxPoint(e.caption.dx,e.caption.dy);
        }
        if(kind==='idef1x')c.crowRanges=e.crowRanges;
        if(e.points?.length)c.geometry.points=e.points.map(p=>new mxPoint(p.x,p.y));
      }
    }else{
      const nodes=spec.nodes.map(([t,l,x,y])=>insertNode(t,l,x,y));
      const edges=spec.links.map(([a,b,t,l])=>insertLink(t||spec.edges[0],nodes[a],nodes[b],l||''));
      if(kind==='chen'){
        applyMeta(nodes[1],{relationKind:'identifying'});applyMeta(nodes[2],{entityKind:'weak'});
        applyMeta(nodes[3],{attributeKind:'key'});applyMeta(edges[1],{participation:'total'});
      }
    }
  }finally{model.endUpdate()}
  model.addListener(mxEvent.UNDO,(_,evt)=>history.undoableEditHappened(evt.getProperty('edit')));
  model.addListener(mxEvent.CHANGE,onChange);
  graph.getSelectionModel().addListener(mxEvent.CHANGE,()=>onSelect(graph.getSelectionCell()));
  graph.connectionHandler.insertEdge=(_,id,label,a,b)=>{
    const type=edgeKind();
    return insertLink(type,a,b,['include','extend'].includes(type)?lines[type].label:'',id);
  };
  function snapshot(){
    return {database:isPhysical(kind)?documentData?.database||'pg':undefined,nodes:graph.getChildVertices(parent).map(c=>({
      id:c.id,design:readDesign(c),type:c.notationType,label:c.value,constraints:c.constraints,meta:semanticValues(kind,c),code:c.code,child:c.child,x:c.geometry.x,y:c.geometry.y,w:c.geometry.width,h:c.geometry.height,color:graph.getCellStyle(c).fillColor
    })),edges:graph.getChildEdges(parent).map(c=>({id:c.id,design:readDesign(c),caption:edgeCaption(c.geometry),type:c.notationType,label:c.value,meta:semanticValues(kind,c),from:c.source.id,to:c.target.id,mapping:c.mapping,crowRanges:c.crowRanges,level:c.level,points:c.geometry.points?.map(({x,y})=>({x,y}))}))};
  }
  function exportSVG(only){
    const s=graph.view.scale;
    let bounds=only?null:graph.getGraphBounds();
    if(only){
      for(const cell of only){
        const box=graph.view.getBoundingBox(graph.view.getState(cell),false);
        if(box){if(bounds)bounds.add(box);else bounds=box}
      }
      if(!bounds)throw Error('Нет видимых элементов для экспорта.');
    }
    const doc=mxUtils.createXmlDocument(),root=doc.createElementNS(mxConstants.NS_SVG,'svg');
    root.setAttribute('xmlns',mxConstants.NS_SVG);root.setAttribute('width',Math.ceil(bounds.width/s+32));root.setAttribute('height',Math.ceil(bounds.height/s+32));
    const canvas=new mxSvgCanvas2D(root);canvas.translate(16-bounds.x/s,16-bounds.y/s);canvas.scale(1/s);
    const exporter=new mxImageExport();
    if(only){
      const draw=exporter.drawCellState.bind(exporter);
      exporter.drawCellState=(state,ctx)=>{if(only.has(state.cell))draw(state,ctx)};
    }
    exporter.drawState(graph.view.getState(graph.model.root),canvas);
    return mxUtils.getXml(root);
  }
  let linkSource=null;
  graph.addListener(mxEvent.CLICK,(_,evt)=>{
    if(toolKind()!=='connect')return;
    const c=evt.getProperty('cell');
    if(!c?.vertex)return;
    if(!linkSource || !model.contains(linkSource)){linkSource=c;return}
    if(linkSource!==c){
      const type=edgeKind();
      const edge=insertLink(type,linkSource,c,['include','extend'].includes(type)?lines[type].label:'');
      linkSource=null;graph.setSelectionCell(edge);
    }
  });
  return {graph,history,snapshot,exportSVG,applyMeta,
    moveMessage(cell,offset){
      const sequence=graph.getChildEdges(parent).sort((a,b)=>a.level-b.level);
      const index=sequence.indexOf(cell),other=sequence[index+offset];
      if(!other)return;
      model.beginUpdate();
      try{
        [sequence[index],sequence[index+offset]]=[other,cell];
        sequence.forEach((edge,level)=>{
          if(edge.level===level)return;
          model.execute({previous:level,execute(){
            const old=edge.level;edge.level=this.previous;this.previous=old;
          }});
          model.setStyle(edge,connectionStyle(edge.notationType,edge.source,edge.target,level)+designStyle(readDesign(edge)));
        });
      }finally{model.endUpdate()}
      graph.refresh();onSelect(cell);
    },
    changeLine(cell,type){
      if(!spec.edges.includes(type))return;
      model.beginUpdate();
      try{
        const change={previous:type,execute(){
          const old=cell.notationType;cell.notationType=this.previous;this.previous=old;
        }};
        model.execute(change);
        if(['include','extend'].includes(type))model.setValue(cell,lines[type].label);
        else if(['«include»','«extend»'].includes(cell.value))model.setValue(cell,'');
        model.setStyle(cell,styleFor(cell,defaults(kind,cell)));
      }finally{model.endUpdate()}
      onSelect(cell);
    },
    clearSource:()=>{linkSource=null},
    add(type,label=shapes[type].label){
      const count=graph.getChildVertices(parent).length;
      let c;
      model.beginUpdate();
      try{
        if(type==='table'){
          const existing=graph.getChildVertices(parent);
          let x=40,y=40;
          while(existing.some(({geometry:g})=>x<g.x+g.width+30&&x+305>g.x&&y<g.y+g.height+30&&y+195>g.y)){
            x+=320;
            if(x>800){x=40;y+=210}
          }
          c=insertNode(type,label,x,y,275,165);
        }else c=insertNode(type,label,50+(count%4)*170,65+Math.floor(count/4)*100);
      }finally{model.endUpdate()}
      graph.setSelectionCell(c);graph.scrollCellToVisible(c);return c;
    },
    recolor(color){graph.setCellStyles(mxConstants.STYLE_FILLCOLOR,color,graph.getSelectionCells().filter(c=>c.vertex))},
    fit(){
      if(graph.minimumContainerSize){
        graph.minimumContainerSize=null;
        graph.view.setTranslate(0,0);
        graph.sizeDidChange();
      }
      if(graph.getChildCells(parent).length){
        graph.fit(32,false,12);
        if(graph.view.scale>1.2)graph.zoomTo(1.2,true);
      }else graph.zoomActual();
    }
  };
}
