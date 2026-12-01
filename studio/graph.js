function registerNotationShapes() {
  const paths={
    stick:'<ellipse x="34" y="0" w="32" h="24"/><fillstroke/><path><move x="50" y="24"/><line x="50" y="66"/><move x="5" y="39"/><line x="95" y="39"/><move x="50" y="66"/><line x="9" y="98"/><move x="50" y="66"/><line x="91" y="98"/></path><stroke/>',
    lifeline:'<rect x="0" y="0" w="100" h="13"/><fillstroke/><dashed dashed="1"/><path><move x="50" y="13"/><line x="50" y="100"/></path><stroke/>',
    slant:'<path><move x="15" y="0"/><line x="100" y="0"/><line x="85" y="100"/><line x="0" y="100"/><close/></path><fillstroke/>',
    store:'<path><move x="100" y="0"/><line x="0" y="0"/><line x="0" y="100"/><line x="100" y="100"/><move x="8" y="0"/><line x="8" y="100"/></path><stroke/>',
    boxParts:'<rect x="0" y="0" w="100" h="100"/><fillstroke/>',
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
    canvas.begin();canvas.moveTo(x,y+24);canvas.lineTo(x+w,y+24);canvas.stroke();
  };
  mxCellRenderer.registerShape('boxParts',Compartments);
  for(const name of ['one','many','zeroMany']){
    mxMarker.addMarker(name,(canvas,shape,type,end,ux,uy)=>{
      const x=end.x,y=end.y;
      return ()=>{
        const point=(d,n)=>[x-ux*d-uy*n,y-uy*d+ux*n];
        const stroke=(a,b)=>{canvas.begin();canvas.moveTo(...a);canvas.lineTo(...b);canvas.stroke()};
        if(name==='one')stroke(point(7,-6),point(7,6));
        else{
          stroke(point(0,-7),point(13,0));stroke(point(0,7),point(13,0));
          if(name==='many')stroke(point(15,-6),point(15,6));
          else {const [cx,cy]=point(18,0);canvas.setFillColor('#ffffff');canvas.ellipse(cx-4,cy-4,8,8);canvas.fillAndStroke()}
        }
      };
    });
  }
}
function createGraph(container,kind,documentData,onChange,onSelect,edgeKind,toolKind) {
  const spec=catalog[kind], graph=new mxGraph(container);
  graph.setHtmlLabels(false);graph.setAllowDanglingEdges(false);graph.setConnectable(true);
  graph.setMultigraph(true);graph.setCellsCloneable(false);graph.setPanning(true);
  graph.panningHandler.useLeftButtonForPanning=false;
  graph.setCellsDisconnectable(false);graph.setDropEnabled(false);
  graph.setTooltips(true);new mxRubberband(graph);graph.maximumZoomFactor=1.2;
  const model=graph.getModel(),parent=graph.getDefaultParent(),history=new mxUndoManager(80);
  const vertexStyle=(type,color)=>'whiteSpace=wrap;fontFamily=Arial;fontSize=14;fontColor=#203633;strokeWidth=1.5;strokeColor=#375d57;fillColor=#f4fbf7;'+shapes[type].style+';'+(color?'fillColor='+color+';':'');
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
  function insertNode(type,label,x,y,w,h,id,color){
    const c=graph.insertVertex(parent,id,label,x,y,w??shapes[type].width,h??shapes[type].height,vertexStyle(type,color));
    c.notationType=type;c.tint=color;return c;
  }
  function insertLink(type,a,b,label,id,level){
    const slot=level??graph.getChildEdges(parent).length;
    if(kind==='sequence'){
      for(const participant of [a,b]){
        const geometry=participant.geometry.clone();
        const needed=Math.max(a.geometry.y,b.geometry.y)-geometry.y+85+slot*36;
        if(geometry.height<needed){geometry.height=needed;model.setGeometry(participant,geometry)}
      }
    }
    const c=graph.insertEdge(parent,id,label,a,b,connectionStyle(type,a,b,slot));
    c.notationType=type;c.level=slot;return c;
  }
  model.beginUpdate();
  try{
    if(documentData){
      const lookup=new Map();
      for(const n of documentData.nodes)lookup.set(n.id,insertNode(n.type,n.label,n.x,n.y,n.w,n.h,n.id,n.color));
      for(const e of documentData.edges){
        const c=insertLink(e.type,lookup.get(e.from),lookup.get(e.to),e.label,e.id,e.level);
        if(e.points?.length)c.geometry.points=e.points.map(p=>new mxPoint(p.x,p.y));
      }
    }else{
      const nodes=spec.nodes.map(([t,l,x,y])=>insertNode(t,l,x,y));
      for(const [a,b,t,l] of spec.links)insertLink(t||spec.edges[0],nodes[a],nodes[b],l||'');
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
    return {nodes:graph.getChildVertices(parent).map(c=>({
      id:c.id,type:c.notationType,label:c.value,x:c.geometry.x,y:c.geometry.y,w:c.geometry.width,h:c.geometry.height,color:graph.getCellStyle(c).fillColor
    })),edges:graph.getChildEdges(parent).map(c=>({id:c.id,type:c.notationType,label:c.value,from:c.source.id,to:c.target.id,level:c.level,points:c.geometry.points?.map(({x,y})=>({x,y}))}))};
  }
  function exportSVG(){
    const bounds=graph.getGraphBounds(),s=graph.view.scale;
    const doc=mxUtils.createXmlDocument(),root=doc.createElementNS(mxConstants.NS_SVG,'svg');
    root.setAttribute('xmlns',mxConstants.NS_SVG);root.setAttribute('width',Math.ceil(bounds.width/s+32));root.setAttribute('height',Math.ceil(bounds.height/s+32));
    const canvas=new mxSvgCanvas2D(root);canvas.translate(16-bounds.x/s,16-bounds.y/s);canvas.scale(1/s);
    new mxImageExport().drawState(graph.view.getState(graph.model.root),canvas);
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
  return {graph,history,snapshot,exportSVG,clearSource:()=>{linkSource=null},
    add(type){
      const count=graph.getChildVertices(parent).length;
      const c=insertNode(type,shapes[type].label,50+(count%4)*170,65+Math.floor(count/4)*100);
      graph.setSelectionCell(c);graph.scrollCellToVisible(c);return c;
    },
    recolor(color){graph.setCellStyles(mxConstants.STYLE_FILLCOLOR,color,graph.getSelectionCells().filter(c=>c.vertex))},
    fit(){
      if(graph.getChildCells(parent).length){
        graph.fit(32,false,12);
        if(graph.view.scale>1.2)graph.zoomTo(1.2,true);
      }else graph.zoomActual();
    }
  };
}
