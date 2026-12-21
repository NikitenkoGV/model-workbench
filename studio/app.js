'use strict';
const $=id=>document.getElementById(id);
const dbKey='model-workbench-studio-1';
const modeName=k=>k==='bpmn'?'BPMN 2.0':catalog[k].name;
const status=message=>{$('status').textContent=message};
let documents=[],current,modeler,diagram,connectMode=false,pending,session=0,queue=Promise.resolve();
let pathIds=[],requirements=[];
function pageNode(root,path){
  let data=root,node;
  for(const id of path){node=data.nodes.find(n=>n.id===id);data=node.child}
  return node;
}
function openChild(cell){
  enqueue(async()=>{
    await flush();
    const parent=pageNode(current.data,pathIds);
    const n=(parent?parent.child:current.data).nodes.find(n=>n.id===cell.id);
    if(!n.child){
      const links=diagram.graph.getConnections(cell);
      const counters={input:0,output:0,control:0,mechanism:0};
      const inherited=links.map((edge,index)=>{
        const role=edge.target===cell?edge.notationType:'output';
        const i=counters[role]++;
        const points={input:[20,90+i*70],output:[720,90+i*70],control:[180+i*160,25],mechanism:[180+i*160,410]};
        const [x,y]=points[role];
        return {id:'port'+index,type:'interface',label:edge.value || (edge.source===cell?edge.target:edge.source).value,x,y,w:120,h:30};
      });
      n.child={nodes:inherited,edges:[]};cell.child=n.child;
    }
    await mount(current,[...pathIds,n.id]);
  });
}
$('up').onclick=()=>enqueue(()=>mount(current,pathIds.slice(0,-1)));
const freshId=()=>crypto.randomUUID();
function doc(kind,name,data){return {id:freshId(),kind,name,data}}
function enqueue(action) {
  queue=queue.then(action).catch(error=>status('Ошибка: '+error.message));
  return queue;
}
function persist() {
  try{localStorage.setItem(dbKey,JSON.stringify({documents,requirements,active:current.id}));status('Сохранено в этом браузере')}
  catch{status('Память браузера недоступна. Скачайте комплект проекта.')}
}
async function flush() {
  clearTimeout(pending);
  const target=current,version=session;
  if(!target)return;
  if(diagram)diagram.graph.stopEditing(false);
  const data=modeler?(await modeler.saveXML({format:true})).xml:diagram?.snapshot();
  if(version===session && data!=null){
    if(data.database==='custom')data.customProfile=target.data.customProfile;
    if(pathIds.length)pageNode(target.data,pathIds).child=data;else target.data=data;
    persist()}
}
function changed(){
  requestMap();
  if(diagram)displayDesign(diagram.graph.getSelectionCell());
  showIssues();refreshFinder();
  clearTimeout(pending);
  pending=setTimeout(()=>enqueue(flush),0);
}
document.addEventListener('visibilitychange',()=>{if(document.hidden && current)enqueue(flush)});
function options(){
  const groups=new Map();
  for(const d of documents){
    if(!groups.has(d.kind)){
      const group=document.createElement('optgroup');group.label=modeName(d.kind);groups.set(d.kind,group);
    }
    groups.get(d.kind).append(new Option(d.name,d.id));
  }
  $('documents').replaceChildren(...groups.values());
  $('documents').value=current.id;
}
function selection(cell) {
  requestMap();
  displayDesign(cell);
  renderTraceInspector(cell);describeSelection(cell);semanticInspector(current?.kind,cell);
  if(cell?.notationType==='table')tableFields(cell);
  const b=modeler?cell?.businessObject:null;
  const conditional=b?.$type==='bpmn:SequenceFlow' && b.sourceRef &&
    ['bpmn:Task','bpmn:Activity','bpmn:ExclusiveGateway','bpmn:InclusiveGateway','bpmn:ComplexGateway'].some(type=>b.sourceRef.$instanceOf(type));
  $('conditionField').hidden=!conditional;
  $('condition').value=conditional?(b.conditionExpression?.body || ''):'';
  $('editAttributes').hidden=$('fields').hidden=cell?.notationType!=='table';
  $('label').disabled=!cell;
  $('label').value=(b?b.name:cell?.value)||'';
  $('paint').disabled=!cell || (!b && !cell.vertex);
  $('delete').disabled=!cell;
}
function checkGraph(kind,data) {
  const spec=catalog[kind];
  if(!spec||!data||!Array.isArray(data.nodes)||!Array.isArray(data.edges))throw Error('Некорректная диаграмма');
  if(isPhysical(kind)&&data.database!=null&&(typeof data.database!=='string'||!Object.hasOwn(databaseProfiles,data.database)))throw Error('Неизвестный профиль СУБД');
  if(isPhysical(kind)&&Boolean(databaseProfiles[data.database]?.family)!==(kind==='storage'))throw Error('Профиль не соответствует типу модели');
  if(data.customProfile!=null&&(data.database!=='custom'||!validCustomProfile(data.customProfile)))throw Error('Некорректные типы пользовательской СУБД');
  const names=value=>Array.isArray(value)&&value.every(name=>typeof name==='string'&&name.length>0);
  const ids=new Set(['0','1']);
  const checkId=id=>{if(typeof id!=='string'||ids.has(id)||['__proto__','constructor','prototype'].includes(id))throw Error('Некорректный ID');ids.add(id)};
  for(const n of data.nodes){
    checkId(n.id);
    if(n.constraints!=null&&(!names(n.constraints.required)||!Array.isArray(n.constraints.unique)||
       !n.constraints.unique.every(key=>names(key)&&key.length)))throw Error('Некорректные ограничения таблицы');
    if(!spec.palette.includes(n.type)||typeof n.label!=='string'||![n.x,n.y,n.w,n.h].every(Number.isFinite)||n.w<=0||n.h<=0 ||
       (n.color!=null && !/^(#[a-f0-9]{6}|none)$/i.test(n.color)))throw Error('Некорректная фигура');
  }
  for(const c of [...data.nodes,...data.edges]){
    if(!validDesign(c))throw Error("Некорректное оформление");
    if(c.meta!=null && (typeof c.meta!=='object' || Object.entries(c.meta).some(([k,v])=>!Object.hasOwn(fields,k)||typeof v!=='string'||!Object.hasOwn(fields[k][1],v))))throw Error('Некорректное обозначение');
  }
  for(const n of data.nodes){
    if(n.code!=null && !/^A[0-9]+$/.test(n.code))throw Error('Некорректный номер блока');
    if(n.child!=null){if(kind!=='idef0'||n.type!=='function')throw Error('Некорректная декомпозиция');checkGraph(kind,n.child)}
  }
  const vertices=new Set(data.nodes.map(n=>n.id));
  for(const e of data.edges){
    checkId(e.id);
    if(e.crowRanges!=null&&(!Array.isArray(e.crowRanges)||e.crowRanges.length!==2||e.crowRanges.some(v=>typeof v!=='string'||!Object.hasOwn(ranges,v))))throw Error('Некорректная кратность связи');
    if(e.mapping!=null&&!names(e.mapping))throw Error('Некорректные поля внешнего ключа');
    if(!spec.edges.includes(e.type)||!vertices.has(e.from)||!vertices.has(e.to)||typeof e.label!=='string'||
       (e.level!=null && !Number.isFinite(e.level))||
       (e.points!=null && (!Array.isArray(e.points)||!e.points.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)))))throw Error('Некорректная связь');
  }
}
function translate(text,replacements={}) {
  const labels={'Create StartEvent':'Начальное событие','Create IntermediateThrowEvent':'Промежуточное событие','Create EndEvent':'Конечное событие','Create Task':'Задача','Create ExclusiveGateway':'Исключающий шлюз','Create Pool/Participant':'Пул / участник','Create DataObjectReference':'Объект данных','Create DataStoreReference':'Хранилище данных','Change element':'Изменить тип','Remove':'Удалить','Append Task':'Добавить задачу','Add lane above':'Добавить дорожку выше','Add lane below':'Добавить дорожку ниже'};
  return (labels[text]||text).replace(/\{([^}]+)\}/g,(m,k)=>replacements[k]??m);
}
async function mount(target,nextPath=[],record=true){
  if(current)await flush();
  // Parse imported BPMN before tearing down the current diagram.
  let next;
  if(target.kind==='bpmn'){
    next=new BpmnJS({moddleExtensions:{mw:designExtension},additionalModules:[{translate:['value',translate]}]});
    try{
      if(target.data)await next.importXML(target.data);
      else await next.createDiagram();
    }catch(error){next.destroy();throw error}
  }else if(target.data)checkGraph(target.kind,target.data);
  if(record&&current&&!viewNav.matches(target,nextPath))viewNav.remember();
  ++session;clearTimeout(pending);modeler?.destroy();diagram?.graph.destroy();
  modeler=null;diagram=null;current=target;pathIds=nextPath;connectMode=false;
  if(!documents.some(d=>d.id===target.id))documents.push(target);
  $('canvas').classList.remove('graphPaper');
  $('canvas').replaceChildren();$('connect').classList.remove('active');
  $('findElement').value='';
  $('title').value=target.name;$('notation').value=target.kind;$('kind').textContent=modeName(target.kind);
  const page=nextPath.length?pageNode(target.data,nextPath):null;
  if(target.kind==='idef0')$('kind').textContent+=' · '+(page?.code||'A-0');
  $('up').hidden=!page;
  displayProfile(target.kind,target.data?.database||'pg');
  $('sqlOpen').hidden=!isPhysical(target.kind);
  $('sqlOpen').textContent=target.kind==='storage'?'Код и подключение':'SQL и подключение';
  $('issues').hidden=!['idef0','chen','dfd','usecase','flowchart','activity','epc'].includes(target.kind);$('issues').open=false;$('issueList').replaceChildren();
  $('palette').hidden=!!next;$('bpmnHelp').hidden=!next;selection(null);options();
  if(next){
    modeler=next;modeler.attachTo($('canvas'));installBpmnDesign(modeler);
    modeler.on('commandStack.changed',()=>{changed();selection(modeler.get('selection').get()[0])});
    modeler.on('canvas.viewbox.changed',refreshZoom);
    modeler.on('selection.changed',event=>selection(event.newSelection[0]));
    modeler.get('canvas').zoom('fit-viewport','auto');
  }else{
    const spec=catalog[target.kind];
    $('edgeType').replaceChildren(...spec.edges.map(t=>new Option(lines[t].label,t)));
    $('shapes').replaceChildren(...spec.palette.map(type=>{
      const b=document.createElement('button');b.textContent=target.kind==='storage'?databaseProfiles[target.data.database].unit:shapes[type].label;b.onclick=()=>diagram.add(type,type==='table'?newTableLabel():undefined);return b;
    }));
    diagram=createGraph($('canvas'),target.kind,page?page.child:target.data,changed,selection,()=>$('edgeType').value,()=>connectMode?'connect':'select',page?.code);
    for(const event of [mxEvent.SCALE,mxEvent.SCALE_AND_TRANSLATE])diagram.graph.view.addListener(event,refreshZoom);
    diagram.fit();
  }
  bindMap();refreshZoom();refreshFinder();refreshGeometryTools();
  await flush();
}
function showIssues(){
  if(!diagram || !$('issues').open)return;
  const g=diagram.graph,p=g.getDefaultParent(),list=$('issueList');
  const issues=modelIssues(current.kind,g.getChildVertices(p),g.getChildEdges(p));
  list.replaceChildren();
  if(!issues.length)list.textContent='Замечаний по встроенным правилам нет.';
  for(const [cell,text] of issues){
    const b=document.createElement('button');b.textContent=(cell.value||'Связь')+' · '+text;
    b.onclick=()=>{g.setSelectionCell(cell);g.scrollCellToVisible(cell)};
    list.append(b);
  }
}
$('issues').ontoggle=showIssues;
function download(name,contents,type) {
  const url=URL.createObjectURL(new Blob([contents],{type})),a=document.createElement('a');
  a.href=url;a.download=name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'-');a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
$('notation').add(new Option('BPMN 2.0','bpmn'));
for(const [id,spec] of Object.entries(catalog))$('notation').add(new Option(spec.name,id));
$('documents').onchange=e=>{const target=documents.find(d=>d.id===e.target.value);enqueue(()=>mount(target))};
function create(example){
  const k=$('notation').value;
  let data=k==='bpmn'?(example?orderProcess():null):(example?null:{nodes:[],edges:[]});
  if(isPhysical(k)){
    const database=$('database').value;
    if(k==='storage'){
      data=example?storeExample(database):{nodes:[],edges:[]};
    }else if(example){
      const profile=databaseProfiles[database];
      data=templateSheet(k,[
        ['orders','table','orders\nPK order_id: '+profile.id+'\ncreated_at: '+profile.time,70,90,{},245,120],
        ['order_lines','table','order_lines\nPK, FK order_id: '+profile.id+'\nPK line_no: '+profile.count+'\nquantity: '+profile.count,430,90,k==='idef1x'?{identity:'dependent'}:{},260,125]
      ],[['orders','order_lines',k==='crow'?'oneMany':'identify','содержит']]);
    }
    data.database=database;
  }
  if(data?.database==='custom'&&current.data?.customProfile)data.customProfile=structuredClone(current.data.customProfile);
  const title=isPhysical(k)?modeName(k)+' · '+databaseProfiles[data.database].name:modeName(k);
  enqueue(()=>mount(doc(k,title+(example?' · Пример':' · Новая схема'),data)));
}
$('example').onclick=()=>create(true);$('new').onclick=()=>create(false);
$('copy').onclick=()=>enqueue(async()=>{await flush();await mount(doc(current.kind,current.name+' · TO-BE',structuredClone(current.data)))});
$('title').onchange=e=>{current.name=e.target.value.trim()||modeName(current.kind);e.target.value=current.name;options();persist()};
$('label').onchange=e=>{
  if(modeler){const item=modeler.get('selection').get()[0];if(item)modeler.get('modeling').updateLabel(item,e.target.value)}
  else{const c=diagram.graph.getSelectionCell();if(c){diagram.graph.getModel().setValue(c,e.target.value);if(c.notationType==='table')tableFields(c)}}
};
$('condition').onchange=e=>{
  const selected=modeler.get('selection').get()[0];
  const body=e.target.value.trim();
  const expression=body?modeler.get('moddle').create('bpmn:FormalExpression',{body}):undefined;
  if(expression)expression.$parent=selected.businessObject;
  modeler.get('modeling').updateProperties(selected,{conditionExpression:expression});
};
$('paint').onclick=()=>{
  if(modeler)modeler.get('modeling').setColor(modeler.get('selection').get(),{fill:$('fill').value,stroke:'#36564e'});
  else diagram.recolor($('fill').value);
};
$('delete').onclick=()=>modeler?modeler.get('modeling').removeElements(modeler.get('selection').get()):diagram.graph.removeCells();
$('connect').onclick=()=>{connectMode=!connectMode;diagram.clearSource();$('connect').classList.toggle('active',connectMode);status(connectMode?'Щёлкните по началу связи, затем по концу.':'Выбор элементов')};
for(const action of ['undo','redo'])$(action).onclick=()=>{(modeler?modeler.get('commandStack'):diagram.history)[action]();if(diagram)selection(diagram.graph.getSelectionCell())};
$('fit').onclick=()=>modeler?modeler.get('canvas').zoom('fit-viewport','auto'):diagram.fit();
for(const [id,factor] of [['more',1.2],['less',1/1.2]])$(id).onclick=()=>{
  if(modeler){const c=modeler.get('canvas');c.zoom(Math.min(4,Math.max(.15,c.zoom()*factor)),'auto')}
  else diagram.graph.zoom(factor);refreshZoom();
};
$('save').onclick=()=>enqueue(async()=>{await flush();const b=current.kind==='bpmn';download(current.name+(b?'.bpmn':'.mwb.json'),b?current.data:JSON.stringify({format:'MWB/1',kind:current.kind,name:current.name,data:current.data},null,2),b?'application/xml':'application/json')});
$('sqlClose').onclick=()=>$('sqlDialog').close();
$('sqlOpen').onclick=()=>enqueue(async()=>{
  await flush();
  if(['crow','idef1x'].includes(current.kind))openSql();
  else if(current.kind==='storage')showStorageExport();
});
$('svg').onclick=()=>enqueue(async()=>{await flush();download(current.name+'.svg',modeler?(await modeler.saveSVG()).svg:diagram.exportSVG(),'image/svg+xml')});
$('open').onclick=()=>$('file').click();
$('file').onchange=e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  enqueue(async()=>{
    const raw=await file.text();
    if(/\.sql$/i.test(file.name)){showImportSql(raw,file.name.slice(0,-4));return}
    if(raw.trimStart().startsWith('<'))await mount(doc('bpmn',file.name.replace(/\.(bpmn|xml)$/i,''),raw));
    else{
      const data=JSON.parse(raw);
      if(['MWB-PROJECT/1','MWB-PROJECT/2'].includes(data.format)){await importWorkspace(data);return}
      if(data.format!=='MWB/1'||typeof data.name!=='string')throw Error('Ожидается файл .bpmn или .mwb.json');
      checkGraph(data.kind,data.data);await mount(doc(data.kind,data.name,data.data));
    }
  });
};
document.addEventListener('keydown',e=>{
  if(document.querySelector("dialog[open]")||!diagram||e.target.matches('input,textarea,select,[contenteditable=true]'))return;
  if(e.key==='Delete')$('delete').click();
  if((e.ctrlKey||e.metaKey)&&e.code==='KeyZ'){e.preventDefault();$(e.shiftKey?'redo':'undo').click()}
});
setupImageExport();viewNav.setup();setupOverview();setupDesign();setupTrace();setupConversion();setupProfiles();setupSqlImport();setupTemplates();setupWorkspace();registerNotationShapes();
enqueue(async()=>{
  let remembered;
  try{remembered=JSON.parse(localStorage.getItem(dbKey))}catch{}
  if(Array.isArray(remembered?.documents))documents=remembered.documents;
  if(Array.isArray(remembered?.requirements))requirements=remembered.requirements;
  const target=documents.find(d=>d.id===remembered?.active)||doc('bpmn','Обработка заказа · AS-IS',orderProcess());
  await mount(target);
});
