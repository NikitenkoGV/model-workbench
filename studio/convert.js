'use strict';

const processKinds=['flowchart','activity','bpmn','state','epc'];
const dataKinds=['crow','idef1x','class','chen','storage'];
function conversionTargets(kind){
  if(processKinds.includes(kind))return processKinds.filter(item=>item!==kind);
  if(dataKinds.includes(kind))return dataKinds.filter(item=>item!==kind);
  return {
    sequence:['activity','flowchart','bpmn'],
    idef0:['dfd'],dfd:['idef0'],
    archimate:['deployment','usecase'],deployment:['archimate'],usecase:['archimate']
  }[kind];
}

function convertedNode(source,type,label=source.label){
  const shape=shapes[type];
  const w=shape.width,h=shape.height;
  return {id:source.id,type,label,w,h,x:source.x+(source.w-w)/2,y:source.y+(source.h-h)/2};
}

function readBpmnFlow(warn){
  const nodes=[],edges=[];
  for(const item of diagramItems()){
    const bo=item.businessObject;
    if(bo.$type==='bpmn:SequenceFlow'){
      const expression=bo.conditionExpression?.body;
      const label=[bo.name,expression].filter(Boolean).join(' · ');
      edges.push({id:item.id,from:item.source.id,to:item.target.id,label});
      continue;
    }
    if(!bo.$instanceOf('bpmn:FlowNode')||bo.$parent?.$type!=='bpmn:Process'){
      warn('Пулы, дорожки, сообщения, данные и внутренние шаги подпроцессов остаются в BPMN.');
      continue;
    }
    const type=bo.$type.split(':')[1];
    let role='action';
    if(type==='StartEvent')role='initial';
    else if(type==='EndEvent')role='final';
    else if(type==='ParallelGateway')role='fork';
    else if(bo.$instanceOf('bpmn:Gateway'))role='choice';
    if(bo.eventDefinitions?.length||bo.documentation?.length||!['Task','StartEvent','EndEvent','ExclusiveGateway','ParallelGateway'].includes(type)){
      warn('Сохранён основной поток. Специализация задач, события и документация упрощены.');
    }
    nodes.push({id:item.id,x:item.x,y:item.y,w:item.width,h:item.height,label:bo.name||'',type:role});
  }
  const ids=new Set(nodes.map(n=>n.id));
  return {nodes,edges:edges.filter(e=>ids.has(e.from)&&ids.has(e.to))};
}

function sequenceSteps(data,warn){
  warn('Сообщения становятся шагами в порядке отправки. Линии жизни указаны в подписях.');
  const participants=new Map(data.nodes.map(n=>[n.id,n.label]));
  const messages=[...data.edges].sort((a,b)=>a.level-b.level);
  if(!messages.length)throw Error('Для построения процесса добавьте сообщения.');
  const nodes=messages.map((edge,i)=>({
    id:edge.id,type:'action',x:110,y:150+i*145,w:220,h:85,
    label:participants.get(edge.from)+' → '+participants.get(edge.to)+'\n'+(edge.label||lines[edge.type].label)
  }));
  nodes.unshift({id:freshId(),type:'initial',label:'',x:208,y:42,w:24,h:24});
  nodes.push({id:freshId(),type:'final',label:'',x:208,y:175+messages.length*145,w:24,h:24});
  const edges=nodes.slice(1).map((n,i)=>({id:freshId(),from:nodes[i].id,to:n.id,label:''}));
  return {nodes,edges};
}

function spaceProcessNodes(nodes){
  // Keep the relative layout but leave room for labels and wider symbols.
  const sorted=[...nodes].sort((a,b)=>a.x+a.w/2-b.x-b.w/2);
  const placed=[];
  for(const node of sorted){
    let x=node.x;
    for(const other of placed){
      if(Math.abs(other.y+other.h/2-node.y-node.h/2)<(other.h+node.h)/2+15){
        x=Math.max(x,other.x+other.w+95);
      }
    }
    node.x=x;
    placed.push(node);
  }
  const vertical=[...nodes].sort((a,b)=>a.y+a.h/2-b.y-b.h/2);
  placed.length=0;
  for(const node of vertical){
    for(const other of placed){
      if(node.x<other.x+other.w&&node.x+node.w>other.x)node.y=Math.max(node.y,other.y+other.h+65);
    }
    placed.push(node);
  }
}

function processGraph(source,target,data,warn){
  if(source==='bpmn')data=readBpmnFlow(warn);
  if(source==='sequence')data=sequenceSteps(data,warn);
  if(source==='state'||target==='state')warn('Проверьте формулировки состояний, действий и условий перехода.');
  if(source==='epc')warn('Роли и ассоциации EPC остаются в исходнике. Промежуточные события становятся шагами.');
  if(target==='epc')warn('Развилки представлены логическими операторами. Между соседними функциями добавлены события для уточнения.');
  const nodes=[],edges=[];
  const flows=data.edges.filter(e=>e.type!=='assoc');
  const incoming=new Set(flows.map(e=>e.to)),outgoing=new Set(flows.map(e=>e.from));
  for(const n of data.nodes){
    if(n.type==='role')continue;
    let role=n.type;
    if(['event','terminal'].includes(role)){
      role=!incoming.has(n.id)?'initial':!outgoing.has(n.id)?'final':'action';
    }
    if(role==='operator')role=n.meta?.operator==='and'?'fork':'choice';
    if(role==='state'||role==='step'||role==='io')role='action';
    const start=role==='initial',end=role==='final',parallel=role==='fork';
    const gateway=parallel||role==='choice';
    let type=role,label=n.label;
    if(target==='flowchart'){
      type=start||end?'terminal':gateway?'choice':'step';
      label=label||(start?'Начало':end?'Конец':parallel?'AND':'');
    }else if(target==='state'){
      type=gateway?'choice':start||end?role:'state';
    }else if(target==='epc'){
      type=start||end?'event':gateway?'operator':'action';
      label=gateway?(parallel?'AND':'XOR'):label||(start?'Начало':'Завершено');
    }
    if(parallel&&['state','flowchart'].includes(target))warn('Параллельные ветви отображены ромбом. Проверьте синхронизацию.');
    const node=convertedNode(n,type,label);
    if(type==='operator')node.meta={operator:parallel?'and':'xor'};
    if(type==='action'&&source==='sequence'){
      Object.assign(node,{w:n.w,h:n.h,x:n.x,y:n.y});
    }
    if(['initial','final','fork'].includes(type)&&label&&target!=='bpmn')warn('Подписи начальных, конечных узлов и синхронизаций доступны в свойствах.');
    if(target==='epc'){node.x*=1.8;node.y*=1.8}
    nodes.push(node);
  }
  spaceProcessNodes(nodes);
  const index=new Map(nodes.map(node=>[node.id,node]));
  for(const e of flows){
    const from=index.get(e.from),to=index.get(e.to);
    if(!from||!to)continue;
    const edge={id:e.id,from:e.from,to:e.to,type:'flow',label:e.label};
    if(target==='epc'&&from.type===to.type&&['action','event'].includes(from.type)){
      const type=from.type==='action'?'event':'action';
      const between=convertedNode({...from,id:freshId(),x:(from.x+to.x)/2,y:(from.y+to.y)/2},type,
        type==='event'?'Шаг завершён':'Обработать событие');
      nodes.push(between);
      edge.to=between.id;
      edges.push({id:freshId(),from:between.id,to:to.id,type:'flow',label:''});
    }
    edges.push(edge);
  }
  if(target==='epc')spaceProcessNodes(nodes);
  return {nodes,edges};
}

// Graph IDs can be arbitrary strings. Give BPMN elements XML-safe IDs and
// keep the correspondence for requirement links.
function writeBpmnFlow(graph,ids){
  const ns='http://www.omg.org/spec/BPMN/20100524/';
  const xml=document.implementation.createDocument(ns+'MODEL','bpmn:definitions');
  const root=xml.documentElement;
  root.setAttribute('targetNamespace','urn:model-workbench:conversion');
  const dd='http://www.omg.org/spec/DD/20100524/';
  const namespaces={bpmn:ns+'MODEL',bpmndi:ns+'DI',dc:dd+'DC',di:dd+'DI'};
  function add(parent,name,attributes){
    const el=xml.createElementNS(namespaces[name.split(':')[0]],name);
    for(const [key,value] of Object.entries(attributes))el.setAttribute(key,value);
    parent.append(el);
    return el;
  }
  const process=add(root,'bpmn:process',{id:'Process_1',isExecutable:false});
  const diagram=add(root,'bpmndi:BPMNDiagram',{id:'Diagram_1'});
  const plane=add(diagram,'bpmndi:BPMNPlane',{id:'Plane_1',bpmnElement:'Process_1'});
  const types={initial:'startEvent',final:'endEvent',fork:'parallelGateway',choice:'exclusiveGateway',action:'task'};
  const boxes=new Map();
  for(const n of graph.nodes){
    const id='Node_'+boxes.size;
    ids.set(n.id,id);
    const type=types[n.type];
    const w=type==='task'?n.w:type.endsWith('Event')?36:50;
    const h=type==='task'?n.h:w;
    const box={x:n.x+n.w/2,y:n.y+n.h/2,w,h};
    boxes.set(n.id,box);
    add(process,'bpmn:'+type,{id,name:n.label});
    const shape=add(plane,'bpmndi:BPMNShape',{id:id+'_di',bpmnElement:id});
    add(shape,'dc:Bounds',{x:box.x-w/2,y:box.y-h/2,width:w,height:h});
  }
  graph.edges.forEach((e,i)=>{
    const id='Flow_'+i;
    ids.set(e.id,id);
    add(process,'bpmn:sequenceFlow',{id,name:e.label,sourceRef:ids.get(e.from),targetRef:ids.get(e.to)});
    const line=add(plane,'bpmndi:BPMNEdge',{id:id+'_di',bpmnElement:id});
    const a=boxes.get(e.from),b=boxes.get(e.to);
    const dx=b.x-a.x,dy=b.y-a.y;
    const points=[];
    if(a===b){
      const x=a.x+a.w/2,y=a.y-a.h/2;
      points.push([x,a.y],[x+40,a.y],[x+40,y-35],[a.x,y-35],[a.x,y]);
    }else if(Math.abs(dx)>=Math.abs(dy)){
      const left=a.x+Math.sign(dx)*a.w/2,right=b.x-Math.sign(dx)*b.w/2;
      points.push([left,a.y]);
      if(dy)points.push([(left+right)/2,a.y],[(left+right)/2,b.y]);
      points.push([right,b.y]);
    }else{
      const top=a.y+Math.sign(dy)*a.h/2,bottom=b.y-Math.sign(dy)*b.h/2;
      points.push([a.x,top]);
      if(dx)points.push([a.x,(top+bottom)/2],[b.x,(top+bottom)/2]);
      points.push([b.x,bottom]);
    }
    for(const [x,y] of points)add(line,'di:waypoint',{x,y});
  });
  return new XMLSerializer().serializeToString(xml);
}

function chenTables(data,ids,warn){
  const nodes=[],edges=[];
  const related=new Map(data.nodes.map(n=>[n.id,[]]));
  const byId=new Map(data.nodes.map(n=>[n.id,n]));
  for(const edge of data.edges){
    related.get(edge.from).push({edge,node:byId.get(edge.to)});
    related.get(edge.to).push({edge,node:byId.get(edge.from)});
  }
  for(const n of data.nodes){
    const links=related.get(n.id);
    if(n.type==='entity'){
      const fields=[];
      for(const {node,edge} of links){
        if(node.type!=='attribute')continue;
        fields.push((node.meta?.attributeKind==='key'?'PK ':'')+node.label);
        ids.set(node.id,n.id);
        ids.set(edge.id,n.id);
      }
      nodes.push({...n,label:[n.label,...fields].join('\n')});
    }else if(n.type==='relation'){
      const legs=links.filter(link=>link.node.type==='entity');
      if(legs.length!==2){
        warn('Пропущено небинарное отношение «'+n.label+'».');
        continue;
      }
      function range(leg){
        const many=leg.edge.meta?.cardinality==='many';
        const total=leg.edge.meta?.participation==='total';
        return total?(many?'many':'one'):(many?'zeroMany':'zeroOne');
      }
      const [a,b]=legs;
      edges.push({id:n.id,from:a.node.id,to:b.node.id,label:n.label,
        meta:{sourceRange:range(a),targetRange:range(b)},identifying:n.meta?.relationKind==='identifying'});
      for(const leg of legs)ids.set(leg.edge.id,n.id);
    }
  }
  warn('Атрибуты сущностей объединены в поля. Проверьте типы и внешние ключи. Атрибуты отношений и специальные виды атрибутов не переносятся.');
  return {nodes,edges};
}

function tableChen(data,ids,warn){
  const nodes=[],edges=[];
  const positions=new Map();
  let y=40;
  for(const n of data.nodes){
    const [title,...fields]=n.label.split('\n');
    const entity={id:n.id,type:'entity',label:title,x:350,y:y+Math.max(0,fields.length-1)*42,w:180,h:64};
    if(n.meta?.identity==='dependent')entity.meta={entityKind:'weak'};
    nodes.push(entity);
    positions.set(n.id,entity);
    fields.forEach((value,i)=>{
      const field=parseTableField(value);
      const id=freshId();
      nodes.push({id,type:'attribute',label:field.name+(field.type?': '+field.type:''),
        x:25,y:y+i*84,w:240,h:64,meta:{attributeKind:field.key.includes('PK')?'key':'simple'}});
      edges.push({id:freshId(),type:'assoc',from:n.id,to:id,label:''});
    });
    y+=Math.max(fields.length,1)*84+115;
  }
  const slots=[];
  for(const edge of data.edges){
    const a=positions.get(edge.from),b=positions.get(edge.to);
    const center=(a.y+b.y)/2;
    let x=675;
    while(slots.some(p=>p.x===x&&Math.abs(p.y-center)<120))x+=215;
    slots.push({x,y:center});
    nodes.push({id:edge.id,type:'relation',label:edge.label||'Связь',x,y:center,w:175,h:88,
      meta:{relationKind:edge.identifying?'identifying':'regular'}});
    function leg(from,to,range){
      const cardinality=['many','zeroMany'].includes(range)?'many':'one';
      const participation=['one','many'].includes(range)?'total':'partial';
      edges.push({id:freshId(),type:'assoc',from,to,label:'',meta:{cardinality,participation}});
    }
    leg(a.id,edge.id,edge.meta.sourceRange);
    leg(edge.id,b.id,edge.meta.targetRange);
  }
  warn('Связи стали ромбами. Уточните их названия и участие сущностей. Ограничения SQL и отметки FK остаются в исходнике.');
  return {nodes,edges};
}

function convertData(source,target,data,database,ids,warn){
  if(source==='chen')data=chenTables(data,ids,warn);
  const sameDb=data.database===database;
  const physical=['crow','idef1x'].includes(target);
  const profile=databaseProfiles[database];
  if(source==='class')warn('Операции классов остаются в исходнике. Проверьте атрибуты, ключи и кратности.');
  if(source==='storage'||target==='storage')warn('Связи хранилищ логические. Проверьте идентификаторы и вложенные структуры.');
  if(source==='idef1x'&&data.edges.some(e=>!e.crowRanges))warn('Для связей без сохранённых кратностей использована оценка по ключам. Уточните обязательность участия.');
  if(target==='idef1x')warn('Тип связи определяется по вхождению FK в PK. Проверьте зависимости и отношения многие ко многим.');
  if(target==='class')warn('Связи перенесены как ассоциации. Методы классов задаются вручную.');
  if(physical&&!sameDb)warn('Проверьте подобранные типы полей и сопоставления FK перед экспортом SQL.');
  const nodes=data.nodes.map((n,i)=>{
    const [title,...rows]=n.label.split('\n');
    const fields=[];
    for(const row of rows){
      if(!row.trim())continue;
      if(source==='class'&&/^[^:]*\(/.test(row))continue;
      const field=parseTableField(source==='class'?row.replace(/^[+−#~-]\s*/,''):row);
      if(!field.name)continue;
      let type=field.type;
      if(target==='storage'||physical&&!sameDb&&!physicalType(type,database)){
        type=inferType(field.name,profile);
      }
      const prefix=field.key&&target!=='storage'?field.key+' ':'';
      fields.push(prefix+field.name+(type?': '+type:''));
    }
    const label=[title,...fields].join('\n');
    const node={id:n.id,type:target==='class'?'class':'table',label,
      x:n.x,y:n.y,w:Math.max(n.w,240),h:Math.max(n.h,48+fields.length*21),color:n.color};
    if(source==='chen'||source==='class'){
      node.x=40+(i%3)*365;
      node.y=40+Math.floor(i/3)*Math.max(240,...data.nodes.map(item=>120+item.label.split('\n').length*21));
    }
    if(physical&&sameDb)node.constraints=n.constraints;
    if(target==='idef1x')node.meta={identity:'independent'};
    return node;
  });
  const tables=new Map(nodes.map(n=>[n.id,n]));
  const edges=data.edges.map(e=>{
    const edge={id:e.id,from:e.from,to:e.to,label:e.label,type:'assoc'};
    let start=e.meta?.sourceRange||'one',end=e.meta?.targetRange||'zeroMany';
    if(source==='idef1x'&&e.crowRanges)[start,end]=e.crowRanges;
    if(source==='class'){
      const cardinalities=e.label.trim().split(/\s+/);
      const parse=value=>Object.keys(ranges).find(key=>ranges[key]===value)||(value==='1'?'one':null);
      start=parse(cardinalities[0])||start;
      end=parse(cardinalities[1])||end;
    }
    if(target==='class'&&!edge.label)edge.label=ranges[start]+'   '+ranges[end];
    if(target==='class'||target==='storage')return edge;
    if(['many','zeroMany'].includes(start)&&['one','zeroOne'].includes(end)&&target==='idef1x'){
      [edge.from,edge.to]=[edge.to,edge.from];
      [start,end]=[end,start];
    }
    const parent=tables.get(edge.from),child=tables.get(edge.to);
    const columns=node=>node.label.split('\n').slice(1).map(parseTableField);
    const keys=columns(parent).filter(field=>field.key.includes('PK'));
    const foreign=columns(child).filter(field=>field.key.includes('FK'));
    const matching=keys.map((key,i)=>foreign.find(field=>field.name===(e.mapping?.[i]||key.name)));
    const identifying=e.type==='identify'||e.identifying||keys.length>0&&matching.every(field=>field?.key.includes('PK'));
    if(source==='idef1x'&&!e.crowRanges&&matching.length&&matching.every(Boolean)){
      if(identifying&&columns(child).filter(f=>f.key.includes('PK')).length===keys.length)end='zeroOne';
    }
    const many=range=>range==='many'||range==='zeroMany';
    if(target==='idef1x'){
      if(source==='crow')edge.crowRanges=[start,end];
      edge.type=identifying?'identify':'nonIdentify';
      if(identifying)child.meta.identity='dependent';
      if(many(start)&&many(end))warn('Для связи «'+parent.label.split('\n')[0]+' ↔ '+child.label.split('\n')[0]+'» нужна промежуточная сущность.');
    }else{
      edge.type=many(start)&&many(end)?'manyMany':!many(start)&&!many(end)?'oneOne':end==='many'?'oneMany':'oneZeroMany';
      edge.meta={sourceRange:start,targetRange:end};
    }
    if(target==='chen')edge.identifying=identifying;
    if(physical&&sameDb&&edge.from===e.from)edge.mapping=e.mapping;
    return edge;
  });
  if(target==='chen')return tableChen({nodes,edges},ids,warn);
  return {nodes,edges,database:physical||target==='storage'?database:undefined};
}

function structuralGraph(source,target,data,warn){
  const translations={
    idef0:{function:'process',external:'external',interface:'external'},
    dfd:{process:'function',external:'external',store:'external'},
    deployment:{node:'tech',component:'app'},
    usecase:{actor:'role',use:'business'},
    archimate:target==='deployment'?{tech:'node',app:'component'}:{role:'actor',business:'use'}
  };
  if(source==='idef0')warn('Преобразуется открытый лист. Границы ICOM становятся внешними объектами. Уточните, какие стрелки передают данные.');
  if(source==='dfd')warn('Процессы становятся функциями, хранилища — внешними объектами. Добавьте управление и механизмы.');
  if(source==='archimate')warn(target==='deployment'?'Переносятся приложения и технические узлы.':'Переносятся роли и бизнес-процессы.');
  if(source==='usecase')warn('Границы системы остаются в исходнике. Акторы и прецеденты становятся ролями и процессами.');
  if(['usecase','archimate','deployment'].includes(source))warn('Зависимости представлены ассоциациями. Проверьте смысл и направление связей.');
  const nodes=[],edges=[];
  let number=0;
  for(const node of data.nodes){
    const type=translations[source][node.type];
    if(!type)continue;
    const link=data.edges.find(e=>e.from===node.id||e.to===node.id);
    const label=node.label||link?.label||shapes[type].label;
    const converted=convertedNode(node,type,label);
    if(type==='function')converted.code='A'+(++number);
    nodes.push(converted);
  }
  const lookup=new Map(nodes.map(node=>[node.id,node]));
  for(const edge of data.edges){
    if(!lookup.has(edge.from)||!lookup.has(edge.to))continue;
    let type='assoc';
    if(target==='dfd')type='flow';
    if(target==='idef0')type=lookup.get(edge.to).type==='function'?'input':'output';
    edges.push({id:edge.id,from:edge.from,to:edge.to,type,label:edge.label});
  }
  return {nodes,edges};
}

function convertDiagram(target,database){
  const source=current.kind;
  const data=pathIds.length?pageNode(current.data,pathIds).child:current.data;
  const warnings=new Set(),ids=new Map();
  const warn=message=>warnings.add(message);
  let graph;
  if(processKinds.includes(target))graph=processGraph(source,target,data,warn);
  else if(dataKinds.includes(target))graph=convertData(source,target,data,database,ids,warn);
  else graph=structuralGraph(source,target,data,warn);
  if(!graph.nodes.length)throw Error('На открытом листе нет подходящих элементов для этой нотации.');
  let result=graph;
  if(target==='bpmn'){
    result=writeBpmnFlow(graph,ids);
    warn('Создаётся один процесс. Подписи переходов переносятся как текст. Проверьте условия и типы событий.');
  }else{
    checkGraph(target,graph);
    for(const element of [...graph.nodes,...graph.edges])ids.set(element.id,element.id);
  }
  const bindings=[];
  let skipped=0;
  for(const rule of requirements){
    const destinations=new Set();
    for(const link of rule.links){
      if(link.docId!==current.id||JSON.stringify(link.path)!==JSON.stringify(pathIds))continue;
      if(ids.has(link.elementId))destinations.add(ids.get(link.elementId));
      else skipped++;
    }
    for(const elementId of destinations)bindings.push({rule,elementId});
  }
  if(skipped)warn('Без соответствия в новой модели останется привязок — '+skipped+'.');
  return {result,bindings,warnings,nodes:graph.nodes.length,edges:graph.edges.length};
}

function setupConversion(){
  const target=$('conversionTarget'),database=$('conversionDatabase');
  const dialog=$('convertDialog'),canvas=$('conversionPreview'),apply=$('convertCreate');
  let preview,revision=0,prepared;
  function clear(){
    revision++;
    preview?.destroy();
    preview=null;
    canvas.replaceChildren();
    prepared=null;
    apply.disabled=true;
  }
  async function render(){
    clear();
    const version=revision;
    const kind=target.value;
    $('conversionInfo').textContent='';
    $('conversionWarnings').replaceChildren();
    try{
      const converted=convertDiagram(kind,database.value);
      if(kind==='bpmn'){
        const viewer=new BpmnJS({container:canvas});
        preview=viewer;
        const imported=await viewer.importXML(converted.result);
        if(imported.warnings.length)throw Error('Не удалось отобразить BPMN целиком. '+imported.warnings[0].message);
        if(version!==revision)return;
        viewer.get('canvas').zoom('fit-viewport','auto');
      }else{
        const noop=()=>{};
        const view=createGraph(canvas,kind,structuredClone(converted.result),noop,noop,noop,noop);
        preview=view.graph;
        view.graph.setEnabled(false);
        view.fit();
      }
      $('conversionInfo').textContent='Фигур '+converted.nodes+' · Связей '+converted.edges+' · Привязок требований '+converted.bindings.length;
      $('conversionWarnings').replaceChildren(...Array.from(converted.warnings,text=>traceElement('li',text)));
      $('conversionLinks').disabled=!converted.bindings.length;
      prepared=converted;
      apply.disabled=false;
    }catch(error){
      if(version!==revision)return;
      clear();
      $('conversionInfo').textContent=error.message;
    }
  }
  function changeTarget(){
    $('conversionDbLabel').hidden=!isPhysical(target.value);
    const storage=target.value==='storage';
    fillDatabaseSelect(database,storage);
    if(!storage&&current.data.database&&!databaseProfiles[current.data.database].family)database.value=current.data.database;
    $('conversionName').value=current.name+' · '+modeName(target.value);
    render();
  }
  target.onchange=changeTarget;
  database.onchange=render;
  $('convertOpen').onclick=()=>enqueue(async()=>{
    await flush();
    $('conversionSource').textContent=current.name+' · '+modeName(current.kind);
    target.replaceChildren(...conversionTargets(current.kind).map(kind=>new Option(modeName(kind),kind)));
    $('conversionLinks').checked=true;
    dialog.showModal();
    changeTarget();
  });
  $('convertClose').onclick=()=>dialog.close();
  dialog.onclose=clear;
  apply.onclick=()=>{
    if(!prepared||apply.disabled)return;
    const created=doc(target.value,$('conversionName').value.trim()||modeName(target.value),prepared.result);
    const links=$('conversionLinks').checked?prepared.bindings:[];
    apply.disabled=true;
    dialog.close();
    enqueue(async()=>{
      await mount(created);
      for(const {rule,elementId} of links)rule.links.push({docId:created.id,path:[],elementId});
      persist();
      document.body.classList.remove('inspector-open','library-open');
    });
  };
}
