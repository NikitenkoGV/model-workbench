// Fields are stored independently from the label. Enumerated values are safe
// to use in mxGraph styles; the same shapes paint both the canvas and SVG.
const ranges={'zeroOne':'0..1','one':'1..1','zeroMany':'0..*','many':'1..*'};
const fields={
  entityKind:['Сущность',{regular:'Сильная',weak:'Слабая'}],
  relationKind:['Отношение',{regular:'Обычное',identifying:'Идентифицирующее'}],
  attributeKind:['Атрибут',{simple:'Обычный',key:'Ключевой',multi:'Многозначный',derived:'Производный'}],
  cardinality:['Кратность',{one:'1',many:'N'}],participation:['Участие',{partial:'Частичное',total:'Полное'}],
  sourceRange:['Начало связи',ranges],targetRange:['Конец связи',ranges],
  port:['Место на стороне блока',{p20:'20%',p35:'35%',p50:'50%',p65:'65%',p80:'80%'}],
  operator:['Оператор',{and:'AND',or:'OR',xor:'XOR'}],
  identity:['Сущность IDEF1X',{independent:'Независимая',dependent:'Зависимая'}]
};
function chenLeg(edge){
  const pair=[edge.source?.notationType,edge.target?.notationType];
  return pair.includes('entity') && pair.includes('relation');
}
function defaults(kind,c){
  if(kind==='chen'){
    if(c.notationType==='relation')return {relationKind:'regular'};
    if(c.notationType==='entity')return {entityKind:'regular'};
    if(c.notationType==='attribute')return {attributeKind:'simple'};
    if(c.edge && chenLeg(c))return {cardinality:/^[NM*]$/i.test(c.value)?'many':'one',participation:'partial'};
  }
  if(kind==='crow' && c.edge)return {sourceRange:c.notationType==='manyMany'?'many':'one',targetRange:({oneMany:'many',oneZeroMany:'zeroMany',oneOne:'one',manyMany:'many'})[c.notationType]};
  if(kind==='idef0'&&c.edge)return {port:'p50'};
  if(kind==='epc'&&c.notationType==='operator')return {operator:({AND:'and',OR:'or',XOR:'xor'})[c.value]||'xor'};
  if(kind==='idef1x'&&c.notationType==='table')return {identity:'independent'};
  return {};
}
function semanticValues(kind,c){
  const values=defaults(kind,c);
  for(const part of (c.style||'').split(';')){
    const [key,value]=part.split('=');
    if(Object.hasOwn(values,key) && Object.hasOwn(fields[key][1],value))values[key]=value;
  }
  return values;
}
function semanticStyle(kind,c,meta){
  let s='';
  for(const [key,val] of Object.entries(meta))s+=key+'='+val+';';
  if(meta.relationKind==='identifying')s+='shape=doubleDiamond;';
  if(meta.entityKind==='weak')s+='shape=doubleBox;';
  if(meta.attributeKind==='key')s+='fontStyle=4;';
  if(meta.attributeKind==='multi')s+='shape=doubleEllipse;';
  if(meta.attributeKind==='derived')s+='dashed=1;';
  if(meta.participation==='total')s+='shape=participationLines;';
  if(kind==='chen'&&c.edge)s+='edgeStyle=none;rounded=0;';
  if(meta.sourceRange)s+='startArrow='+meta.sourceRange+';endArrow='+meta.targetRange+';';
  if(meta.identity)s+='shape=keyParts;';
  if(meta.identity==='dependent')s+='rounded=1;arcSize=20;';
  if(meta.port){
    const t=Number(meta.port.slice(1))/100;
    const points={input:[1,t,0,t],output:[1,t,0,t],control:[.5,1,t,0],mechanism:[.5,0,t,1]};
    let [ex,ey,ix,iy]=points[c.notationType];
    if(c.source?.notationType==='function'){ex=1;ey=t}
    s+='exitX='+ex+';exitY='+ey+';entryX='+ix+';entryY='+iy+';';
  }
  return s;
}
function registerSemanticShapes(){
  function framed(name,base,inner){
    function Shape(){base.call(this)}
    mxUtils.extend(Shape,base);
    Shape.prototype.paintVertexShape=function(c,x,y,w,h){
      base.prototype.paintVertexShape.call(this,c,x,y,w,h);
      inner.call(this,c,x,y,w,h);
    };
    mxCellRenderer.registerShape(name,Shape);
  }
  framed('doubleBox',mxRectangleShape,(c,x,y,w,h)=>{c.rect(x+4,y+4,w-8,h-8);c.stroke()});
  framed('doubleDiamond',mxRhombus,(c,x,y,w,h)=>{
    c.begin();c.moveTo(x+w/2,y+5);c.lineTo(x+w-8,y+h/2);c.lineTo(x+w/2,y+h-5);c.lineTo(x+8,y+h/2);c.close();c.stroke();
  });
  framed('keyParts',mxRectangleShape,function(c,x,y,w,h){
    const keys=String(this.state.cell.value).split('\n').slice(1).filter(row=>/^PK\b/i.test(row)).length;
    const line=Math.round(this.state.style.fontSize*1.2),top=7+line;
    const split=Math.min(h-3,top+keys*line);
    c.begin();c.moveTo(x,y+top);c.lineTo(x+w,y+top);
    if(keys){c.moveTo(x,y+split);c.lineTo(x+w,y+split)}c.stroke();
  });
  framed('icomBox',mxRectangleShape,function(c,x,y,w,h){
    c.setFontSize(12);c.setFontColor('#284a44');
    c.text(x+w-6,y+h-17,0,0,this.state.cell.code||'','right','top',false,'',null,false);
  });
  framed('classParts',mxRectangleShape,function(c,x,y,w,h){
    const rows=String(this.state.cell.value).split('\n');
    const operations=rows.findIndex((line,i)=>i>0 && /^[^:]*\(/.test(line));
    const line=Math.round(this.state.style.fontSize*1.2);
    c.begin();c.moveTo(x,y+7+line);c.lineTo(x+w,y+7+line);
    if(operations>0){const split=y+7+operations*line;c.moveTo(x,split);c.lineTo(x+w,split)}
    c.stroke();
  });
  function Participation(){mxConnector.call(this)}
  mxUtils.extend(Participation,mxConnector);
  Participation.prototype.paintEdgeShape=function(c,pts){
    const a=pts[0],b=pts[pts.length-1],len=Math.hypot(b.x-a.x,b.y-a.y)||1;
    const dx=2.3*(b.y-a.y)/len,dy=2.3*(a.x-b.x)/len;
    c.begin();
    for(const sign of [-1,1]){c.moveTo(a.x+sign*dx,a.y+sign*dy);for(const p of pts.slice(1))c.lineTo(p.x+sign*dx,p.y+sign*dy)}
    c.stroke();
  };
  mxCellRenderer.registerShape('participationLines',Participation);
}
function semanticInspector(kind,cell){
  const area=document.getElementById('semanticFields');
  area.replaceChildren();
  if(!cell || !diagram)return;
  function choices(label,choices,value,change){
    const wrapper=document.createElement('label'),select=document.createElement('select');
    select.setAttribute('aria-label',label);wrapper.append(label,select);
    for(const [id,title] of Object.entries(choices))select.add(new Option(title,id));
    select.value=value;select.onchange=()=>change(select.value);
    area.append(wrapper);
  }
  const addSetting=(item,key,label)=>{
    const value=semanticValues(kind,item)[key];
    choices(label||fields[key][0],fields[key][1],value,v=>diagram.applyMeta(item,{[key]:v}));
  };
  if(cell.edge && kind!=='crow' && catalog[kind].edges.length>1){
    const types=Object.fromEntries(catalog[kind].edges.map(id=>[id,lines[id].label]));
    choices('Тип выбранной связи',types,cell.notationType,value=>diagram.changeLine(cell,value));
  }
  for(const key of Object.keys(semanticValues(kind,cell)))addSetting(cell,key);
  if(kind==='chen' && cell.notationType==='relation'){
    for(const edge of diagram.graph.getConnections(cell)){
      if(!chenLeg(edge))continue;
      const entity=edge.source===cell?edge.target:edge.source;
      addSetting(edge,'cardinality','Кратность · '+entity.value);
      addSetting(edge,'participation','Участие · '+entity.value);
    }
  }
  if(kind==='sequence' && cell.edge){
    const g=diagram.graph,edges=g.getChildEdges(g.getDefaultParent()).sort((a,b)=>a.level-b.level);
    for(const [text,offset] of [['↑ Раньше',-1],['↓ Позже',1]]){
      const button=document.createElement('button');button.textContent=text;
      button.disabled=!edges[edges.indexOf(cell)+offset];
      button.onclick=()=>diagram.moveMessage(cell,offset);area.append(button);
    }
  }
  if(kind==='state' && cell.edge){
    const match=/^([^\[\/]*)(?:\s*\[([^\]]*)\])?(?:\s*\/\s*(.*))?$/.exec(cell.value);
    if(match){
      const inputs=['Событие перехода','Условие','Эффект'].map((name,i)=>{
        const label=document.createElement('label'),input=document.createElement('input');
        input.value=(match[i+1]||'').trim();label.append(name,input);area.append(label);return input;
      });
      for(const input of inputs)input.onchange=()=>{
        const [event,guard,effect]=inputs.map(i=>i.value.trim());
        const value=[event,guard?'['+guard+']':'',effect?'/ '+effect:''].filter(Boolean).join(' ');
        diagram.graph.getModel().setValue(cell,value);document.getElementById('label').value=value;
      };
    }
  }
  if(kind==='idef0'&&cell.notationType==='function'){
    const b=document.createElement('button');b.textContent='Декомпозиция '+cell.code+' →';
    b.onclick=()=>openChild(cell);area.append(b);
  }
}

// Structural checks are advisory: diagrams remain editable while incomplete.
function modelIssues(kind,nodes,edges){
  const issues=[];
  const issue=(cell,text)=>issues.push([cell,text]);
  const incoming=n=>edges.filter(e=>e.target===n), outgoing=n=>edges.filter(e=>e.source===n);
  for(const n of nodes){
    const type=n.notationType,ins=incoming(n),outs=outgoing(n);
    if(kind==='chen' && type==='relation' && [...ins,...outs].filter(chenLeg).length<2)issue(n,'У отношения меньше двух ролей сущностей.');
    if(kind==='chen' && semanticValues(kind,n).entityKind==='weak'){
      const owner=[...ins,...outs].some(e=>semanticValues(kind,e).participation==='total' && semanticValues(kind,e.source===n?e.target:e.source).relationKind==='identifying');
      if(!owner)issue(n,'Свяжите слабую сущность с идентифицирующим отношением и укажите полное участие.');
    }
    if(kind==='idef0'&&type==='function'){
      if(!ins.some(e=>e.notationType==='control'))issue(n,'Для функции не указан управляющий фактор сверху.');
      if(!outs.length)issue(n,'У функции нет выхода.');
    }
    if(kind==='dfd' && type==='process' && (!ins.length||!outs.length))issue(n,'Для процесса укажите входящий и исходящий потоки данных.');
    if(['flowchart','activity'].includes(kind)&&type==='choice'&&ins.length===1 && outs.length<2)issue(n,'У решения пока меньше двух исходящих ветвей.');
    if(kind==='epc' && type==='operator' && !((ins.length===1 && outs.length>1)||(ins.length>1 && outs.length===1)))issue(n,'Оператор должен разделять или объединять ветви.');
  }
  for(const e of edges){
    const a=e.source.notationType,b=e.target.notationType;
    if(kind==='dfd' && a!=='process' && b!=='process')issue(e,'Поток данных должен проходить через процесс.');
    if(kind==='dfd' && !e.value.trim())issue(e,'Назовите передаваемые данные.');
    if(kind==='usecase' && ['include','extend'].includes(e.notationType) && (a!=='use'||b!=='use'))issue(e,'Эта зависимость связывает два прецедента.');
    if(kind==='chen' && a==='entity' && b==='entity')issue(e,'Свяжите сущности через именованный ромб отношения.');
    if(kind==='epc'&&e.notationType==='flow'&&a===b&&['action','event'].includes(a))issue(e,'В цепочке чередуются функции и события.');
  }
  return issues;
}
