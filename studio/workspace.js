'use strict';
const taskNames={
  Task:'Задача',UserTask:'Пользовательская задача',ManualTask:'Ручная задача',
  ServiceTask:'Сервисная задача',ScriptTask:'Скриптовая задача',BusinessRuleTask:'Бизнес-правило',
  SendTask:'Отправка сообщения',ReceiveTask:'Получение сообщения'
};
const bpmnNames={...taskNames,StartEvent:'Начальное событие',EndEvent:'Конечное событие',
  ExclusiveGateway:'Исключающий шлюз',ParallelGateway:'Параллельный шлюз',InclusiveGateway:'Включающий шлюз',
  Participant:'Пул',Lane:'Дорожка',SubProcess:'Подпроцесс',DataObjectReference:'Объект данных',
  DataStoreReference:'Хранилище данных',SequenceFlow:'Поток управления',MessageFlow:'Поток сообщений',
  IntermediateCatchEvent:'Промежуточное событие ожидания',IntermediateThrowEvent:'Промежуточное событие отправки',
  BoundaryEvent:'Граничное событие',TextAnnotation:'Аннотация',Group:'Группа',Association:'Ассоциация'};
function typeName(cell){
  if(cell.businessObject){
    const type=cell.businessObject.$type.split(':').pop();
    return bpmnNames[type]||type;
  }
  return (cell.edge?lines:shapes)[cell.notationType]?.label||'Элемент';
}
function diagramItems(){
  if(modeler)return modeler.get('elementRegistry').filter(el=>el.type!=='label'&&el.parent && el.businessObject && !el.hidden);
  if(diagram)return diagram.graph.getChildCells(diagram.graph.getDefaultParent());
  return [];
}
function refreshFinder(){
  const query=$('findElement').value.trim().toLocaleLowerCase();
  const items=diagramItems().map(cell=>{
    const title=(cell.businessObject?.name||cell.businessObject?.text||cell.value||'').split('\n')[0];
    const type=typeName(cell);
    return {cell,caption:title?title+' · '+type:type,search:[title,type,cell.id].join(' ').toLocaleLowerCase()};
  }).filter(item=>item.search.includes(query));
  $('elementList').replaceChildren(new Option(items.length?'Выбрать элемент ('+items.length+')':'Совпадений нет',''),
    ...items.map(item=>new Option(item.caption,item.cell.id)));
}
function revealElement(id,record=true){
  const cell=diagramItems().find(item=>item.id===id);
  if(!cell)return;
  if(record)viewNav.remember();
  if(modeler){modeler.get('canvas').scrollToElement(cell);modeler.get('selection').select(cell)}
  else{diagram.graph.setSelectionCell(cell);diagram.graph.scrollCellToVisible(cell)}
}
function describeSelection(cell){
  $('selectionType').textContent=cell?typeName(cell)+' · '+cell.id:'Выберите фигуру или связь на холсте.';
  relatedItems(cell);refreshGeometryTools();
  $('labelTitle').textContent=cell?.edge||cell?.waypoints?'Подпись связи':cell?.notationType==='table'?'Таблица и поля':cell?.notationType==='class'?'Класс, атрибуты и операции':'Название элемента';
  const group=$('bpmnFields');group.replaceChildren();
  const bo=cell?.businessObject;
  if(!modeler||!bo)return;
  const type=bo.$type.split(':').pop();
  if(Object.hasOwn(taskNames,type)){
    const label=document.createElement('label'),select=document.createElement('select');
    select.setAttribute('aria-label','Вид задачи');
    for(const [key,name] of Object.entries(taskNames))select.add(new Option(name,key));
    select.value=type;
    select.onchange=()=>{
      const next=modeler.get('bpmnReplace').replaceElement(cell,{type:'bpmn:'+select.value});
      modeler.get('selection').select(next);
    };
    label.append('Вид задачи',select);group.append(label);
  }
  const label=document.createElement('label'),notes=document.createElement('textarea');
  notes.rows=2;notes.setAttribute('aria-label','Описание BPMN');notes.value=bo.documentation?.[0]?.text||'';
  notes.onchange=()=>{
    const docs=(bo.documentation||[]).slice(1);
    if(notes.value.trim()){
      const entry=modeler.get('moddle').create('bpmn:Documentation',{text:notes.value});
      entry.$parent=bo;docs.unshift(entry);
    }
    modeler.get('modeling').updateProperties(cell,{documentation:docs});
  };
  label.append('Описание BPMN',notes);group.append(label);
}
function refreshZoom(){
  const zoom=modeler?.get('canvas').zoom()??diagram?.graph.view.scale??1;
  $('zoomLevel').value=Math.round(zoom*100)+'%';
}
function tableFields(cell){
  const rows=cell.value.split('\n').slice(1);
  $('columnRow').replaceChildren(new Option('Новое поле',''),...rows.map((r,i)=>new Option(r||'Пустая строка',i)));
  $('columnRow').onchange=()=>{
    const index=$('columnRow').value,existing=index!=='';
    const raw=existing?rows[Number(index)]:'';
    const field=parseTableField(raw);
    $('columnKey').value=field.key;
    $('columnName').value=field.name;
    $('columnType').value=field.type;
    $('columnType').dataset.manual='';
    $('columnAdd').textContent=existing?'Применить изменения':'Добавить поле';
    $('columnRemove').hidden=!existing;
  };
  $('columnRow').onchange();
}
function editTable(remove=false){
  const cell=diagram?.graph.getSelectionCell();
  if(cell?.notationType!=='table')return;
  const rows=cell.value.split('\n'), index=$('columnRow').value;
  if(remove && index==='')return;
  if(remove)rows.splice(Number(index)+1,1);
  else{
    const name=$('columnName').value.trim(),type=$('columnType').value.trim(),key=$('columnKey').value;
    if(!name||!type){status('Укажите имя и тип поля');return}
    const line=(key?key+' ':'')+name+': '+type;
    if(index==='')rows.push(line);else rows[Number(index)+1]=line;
  }
  writeTable(cell,rows);
}
function writeTable(cell,rows,constraints=cell.constraints){
  const m=diagram.graph.getModel();m.beginUpdate();
  try{
    if(constraints!==cell.constraints){
      m.execute({previous:constraints,execute(){
        const old=cell.constraints;
        cell.constraints=this.previous;
        this.previous=old;
      }});
    }
    m.setValue(cell,rows.join('\n'));
    const box=cell.geometry.clone();box.height=Math.max(box.height,24+rows.length*20);m.setGeometry(cell,box);
  }finally{m.endUpdate()}
  selection(cell);
}
async function importWorkspace(data){
  if(!Array.isArray(data.documents)||!data.documents.length)throw Error('Комплект не содержит диаграмм');
  if(data.format==='MWB-PROJECT/2'&&!Array.isArray(data.requirements))throw Error('Нет реестра требований комплекта');
  const imported=[],documentMap=new Map();
  for(const item of data.documents){
    if(typeof item?.name!=='string')throw Error('Нет названия диаграммы');
    if(item.kind==='bpmn'){
      if(typeof item.data!=='string')throw Error('Нет BPMN XML');
      const parser=new BpmnJS();
      try{await parser.importXML(item.data)}finally{parser.destroy()}
    }else{
      if(!Object.hasOwn(catalog,item.kind))throw Error('Неизвестная нотация');
      checkGraph(item.kind,item.data);
    }
    const copy=doc(item.kind,item.name,item.data);
    if(item.id!==undefined||data.format==='MWB-PROJECT/2'){
      if(typeof item.id!=='string'||!item.id.trim()||documentMap.has(item.id))throw Error('Некорректный ID диаграммы комплекта');
      documentMap.set(item.id,copy.id);
    }
    imported.push(copy);
  }
  const incoming=receiveRequirements(data.requirements===undefined?[]:data.requirements,documentMap,requirements,freshId);
  const active=Number.isInteger(data.active)&&imported[data.active]?data.active:0;
  await mount(imported[active]);
  for(const item of imported)if(item!==current)documents.push(item);
  requirements.push(...incoming);options();persist();
}
function setupWorkspace(){
  $('searchProject').onclick=openProjectSearch;
  $('closeSearch').onclick=()=>$('searchDialog').close();
  document.addEventListener('keydown',event=>{
    if((event.ctrlKey||event.metaKey)&&event.code==='KeyK'&&!document.querySelector('dialog[open]')){
      event.preventDefault();
      openProjectSearch();
    }
  });

  $('archive').onclick=()=>enqueue(async()=>{
    await flush();
    download('Model-Workbench.mwb-project.json',JSON.stringify({format:'MWB-PROJECT/2',active:documents.indexOf(current),
      documents,requirements},null,2),'application/json');
  });
  $('findElement').oninput=refreshFinder;
  $('elementList').onchange=e=>revealElement(e.target.value);
  for(const id of ['grid','showDots','guides','gridStep']){
    $(id).onchange=()=>{
      if(!diagram)return;
      snapPrefs[id]=id==='gridStep'?Number($(id).value):$(id).checked;
      try{localStorage.setItem(snapKey,JSON.stringify(snapPrefs))}catch{}
      configurePaper(diagram.graph);
    };
  }
  $('align').onclick=()=>modifySelection(false);
  $('matchSize').onclick=()=>modifySelection(true);
  $('columnAdd').onclick=()=>editTable();
  $('columnRemove').onclick=()=>editTable(true);
  for(const [id,panel,other] of [['showLibrary','library-open','inspector-open'],['showInspector','inspector-open','library-open']]){
    $(id).onclick=()=>{document.body.classList.remove(other);document.body.classList.toggle(panel)};
  }
  $('canvas').addEventListener('pointerdown',()=>document.body.classList.remove('inspector-open','library-open'));
  document.addEventListener('keydown',e=>{
    if(document.querySelector('dialog[open]'))return;
    if((e.ctrlKey||e.metaKey)&&e.code==='KeyS'){e.preventDefault();$('save').click()}
    if(e.key==='Escape')document.body.classList.remove('inspector-open','library-open');
  });
}

function refreshGeometryTools(){
  const area=$('layoutTools');
  area.hidden=!diagram;
  if(!diagram)return;
  const {reference,others,locked}=geometrySelection();
  $('align').disabled=$('matchSize').disabled=!others.length||locked>1;
  $('matchHint').textContent=locked>1?'Оставьте в выделении одну закреплённую фигуру.':
    reference?'Образец · '+String(reference.value||reference.id).split('\n')[0]:'Сначала выберите образец.';
}
function geometrySelection(){
  const nodes=diagram.graph.getSelectionCells().filter(c=>c.vertex);
  const fixed=nodes.filter(pinned);
  const reference=fixed[0]||nodes[0];
  return {reference,others:nodes.filter(c=>c!==reference&&!pinned(c)),locked:fixed.length};
}
function modifySelection(resize){
  const {reference,others,locked}=geometrySelection();
  if(!others.length||locked>1)return;
  const graph=diagram.graph,ref=reference.geometry;
  if(!resize&&!locked){
    graph.alignCells($('alignment').value,[reference,...others]);
    return;
  }
  const mode=$('matchAxis').value,align=$('alignment').value;
  const vertical=['top','middle','bottom'].includes(align);
  const axis=vertical?'y':'x',dim=vertical?'height':'width';
  const factor={top:0,left:0,middle:.5,center:.5,right:1,bottom:1}[align];
  editDesign(()=>{
    for(const c of others){
      const g=c.geometry.clone();
      if(resize){
        if(mode!=='height')g.width=ref.width;
        if(mode!=='width')g.height=ref.height;
      }else g[axis]=ref[axis]+factor*(ref[dim]-g[dim]);
      graph.model.setGeometry(c,g);
    }
  });
  displayDesign(designSelection()[0]);
}
const snapKey='mwb.snap.v1';
const snapPrefs={grid:true,showDots:true,guides:true,gridStep:10};
try{
  const saved=JSON.parse(localStorage.getItem(snapKey));
  for(const id of ['grid','showDots','guides'])if(typeof saved?.[id]==='boolean')snapPrefs[id]=saved[id];
  if([5,10,20,40].includes(saved?.gridStep))snapPrefs.gridStep=saved.gridStep;
}catch{}
function paintPaper(graph){
  const {scale,translate}=graph.view;
  const canvas=graph.container;
  let step=graph.gridSize*scale;
  if(!canvas||!Number.isFinite(step)||step<=0)return;
  // At low zoom, draw only major grid points.
  while(step<4)step*=2;
  canvas.style.setProperty('--pitch',step+'px');
  canvas.style.setProperty('--origin',(translate.x*scale-step/2)+'px '+(translate.y*scale-step/2)+'px');
  canvas.style.setProperty('--dots',snapPrefs.showDots?'radial-gradient(#cbd9d5 .8px,transparent 1px)':'none');
}
function configurePaper(graph){
  graph.gridSize=snapPrefs.gridStep;
  graph.setGridEnabled(snapPrefs.grid);
  graph.graphHandler.guidesEnabled=snapPrefs.guides;
  paintPaper(graph);
}
function installSnapping(graph){
  for(const id of ['grid','guides','showDots'])$(id).checked=snapPrefs[id];
  $('gridStep').value=snapPrefs.gridStep;
  graph.container.classList.add('graphPaper');
  configurePaper(graph);
  for(const event of [mxEvent.SCALE,mxEvent.TRANSLATE,mxEvent.SCALE_AND_TRANSLATE])
    graph.view.addListener(event,()=>paintPaper(graph));
  // Snap the destination, including when a previous manual move started off-grid.
  const snapDelta=graph.snapDelta;
  graph.snapDelta=function(delta,bounds,ignoreGrid,skipX,skipY){
    if(ignoreGrid||!this.gridEnabled)return snapDelta.call(this,delta,bounds,ignoreGrid,skipX,skipY);
    const {scale,translate}=this.view;
    for(const axis of ['x','y']){
      if((axis==='x'?skipX:skipY)||Math.abs(delta[axis])<.5)continue;
      const target=(bounds[axis]+delta[axis])/scale-translate[axis];
      delta[axis]=(this.snap(target)+translate[axis])*scale-bounds[axis];
    }
    return delta;
  };
  const handler=graph.graphHandler;
  const use=handler.useGuidesForEvent;
  handler.useGuidesForEvent=function(me){
    if(me.getEvent().altKey||!use.call(this,me))return false;
    this.guide.getGuideTolerance=()=>6/graph.view.scale;
    this.guide.getGuideColor=()=>'#007f75';
    return true;
  };
}
function relatedItems(cell){
  const area=$('neighbors');area.replaceChildren();area.hidden=true;
  if(!cell)return;
  let peers;
  if(modeler){
    if(cell.waypoints)peers=[['Начало',cell.source],['Конец',cell.target]];
    else peers=[...(cell.incoming||[]).map(e=>['Вход',e.source]),...(cell.outgoing||[]).map(e=>['Выход',e.target])];
  }else if(diagram){
    if(cell.edge)peers=[['Начало',cell.source],['Конец',cell.target]];
    else peers=diagram.graph.getConnections(cell).map(e=>e.source===cell?['Выход',e.target]:['Вход',e.source]);
  }
  if(!peers?.length)return;
  area.hidden=false;
  const header=document.createElement('h2');header.textContent='Связанные элементы';area.append(header);
  for(const [role,peer] of peers){
    if(!peer)continue;
    const b=document.createElement('button');
    b.textContent=role+' → '+(peer.businessObject?.name||peer.value||typeName(peer)).split('\n')[0];
    b.title=peer.id;b.onclick=()=>revealElement(peer.id);area.append(b);
  }
}

function projectSearchIndex(){
  const results=[],references=new Map();
  function add(kind,docs,label,context,go,extra=[],keys=[]){
    const search=[label,context,...extra].join(' ').toLocaleLowerCase();
    results.push({kind,docs,label,context,go,search,keys});
  }
  for(const d of documents){
    add('sheet',[d.id],d.name,modeName(d.kind),()=>{
      document.body.classList.remove('library-open','inspector-open');
      if(d!==current||pathIds.length)enqueue(()=>mount(d));
    });
  }
  for(const rule of requirements){
    for(const link of rule.links){
      const key=traceKey(link);
      if(!references.has(key))references.set(key,[]);
      references.get(key).push(rule.code);
    }
    add('rule',rule.links.map(l=>l.docId),rule.code+' · '+rule.title,
      'Требование · '+rule.state,()=>openRegistry(rule.id),[rule.acceptance]);
  }
  for(const d of documents){
    const entries=[],names=new Map();
    visitTraceElements(d,(link,label,type,ends)=>{
      entries.push({link,label,type,ends});
      names.set(traceKey(link),label);
    });
    for(const {link,label,type,ends} of entries){
      const refs=references.get(traceKey(link))||[];
      const endpoints=ends?.map(elementId=>names.get(traceKey({...link,elementId}))||elementId||'…');
      const context=[d.name,type,endpoints?.join(' → '),...refs].filter(Boolean).join(' · ');
      add(ends?'edge':'node',[d.id],label,context,()=>jumpTrace(link),[link.elementId,...(ends||[])]);
    }
    if(!isPhysical(d.kind))continue;
    for(const table of d.data.nodes){
      const [name,...lines]=table.label.split('\n');
      for(const [index,line] of lines.entries()){
        if(!line.trim())continue;
        const field=parseTableField(line);
        const link={docId:d.id,path:[],elementId:table.id};
        const context=[d.name,field.key,field.type].filter(Boolean).join(' · ');
        add('field',[d.id],name+'.'+field.name,context,()=>jumpTrace(link,index),[],field.key.split(', '));
      }
    }
  }
  return results;
}

function markSearchText(element,text,words){
  const lower=text.toLocaleLowerCase();
  let start=0;
  while(start<text.length){
    let pos=-1,length=0;
    for(const word of words){
      const at=lower.indexOf(word,start);
      if(at>=0&&(pos<0||at<pos||at===pos&&word.length>length)){pos=at;length=word.length}
    }
    if(pos<0)break;
    element.append(text.slice(start,pos),traceElement('mark',text.slice(pos,pos+length)));
    start=pos+length;
  }
  element.append(text.slice(start));
}

function openProjectSearch(){
  enqueue(async()=>{
    await flush();
    const results=projectSearchIndex();
    const input=$('projectQuery'),list=$('projectResults'),scope=$('queryDoc'),type=$('queryType');
    scope.replaceChildren(new Option('Весь проект',''),...documents.map(d=>
      new Option((d===current?'Текущая · ':'')+d.name,d.id)));
    let limit;
    function render(){
      const query=input.value.toLocaleLowerCase().trim();
      const words=[...new Set(query.split(/\s+/).filter(Boolean))];
      const found=results.filter(item=>(!scope.value||item.docs.includes(scope.value))&&
        (!type.value||item.kind===type.value||item.keys.includes(type.value))&&
        words.every(word=>item.search.includes(word)));
      if(query){
        const rank=item=>{
          const name=item.label.toLocaleLowerCase();
          return name===query?0:name.startsWith(query)?1:name.includes(query)?2:3;
        };
        found.sort((a,b)=>rank(a)-rank(b));
      }
      $('projectCount').textContent=found.length?'Найдено · '+found.length:'Совпадений нет. Измените запрос или сбросьте фильтры.';
      list.replaceChildren();
      for(const item of found.slice(0,limit)){
        const button=traceButton('',()=>{
          $('searchDialog').close();
          item.go();
        });
        markSearchText(button,item.label,words);
        const small=traceElement('small','');
        markSearchText(small,item.context,words);
        button.append(small);
        list.append(button);
      }
      if(found.length>limit)list.append(traceButton('Показать ещё',()=>{
        const next=limit;limit+=40;render();list.children[next]?.focus();
      }));
    }
    function refresh(){limit=40;render();list.scrollTop=0}
    function reset(){scope.value=type.value=input.value='';refresh();input.focus()}
    input.oninput=scope.onchange=type.onchange=refresh;
    $('queryClear').onclick=reset;
    input.onkeydown=event=>{
      if(event.isComposing)return;
      if(event.key==='Enter')list.firstElementChild?.click();
      if(event.key==='ArrowDown'){event.preventDefault();list.firstElementChild?.focus()}
    };
    list.onkeydown=event=>{
      if(event.key==='ArrowDown'||event.key==='ArrowUp'){
        event.preventDefault();
        if(event.key==='ArrowDown')event.target.nextElementSibling?.focus();
        else (event.target.previousElementSibling||input).focus();
      }
    };
    $('searchDialog').showModal();
    reset();
  });
}
