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
function revealElement(id){
  const cell=diagramItems().find(item=>item.id===id);
  if(!cell)return;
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
  $('grid').onchange=e=>diagram.graph.setGridEnabled(e.target.checked);
  $('align').onclick=()=>{
    const g=diagram.graph;g.alignCells($('alignment').value,g.getSelectionCells().filter(c=>c.vertex&&!pinned(c)));
  };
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
  const count=diagram.graph.getSelectionCells().filter(c=>c.vertex).length;
  $('align').disabled=count<2;$('grid').checked=diagram.graph.isGridEnabled();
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

function openProjectSearch(){
  enqueue(async()=>{
    await flush();
    const results=[];
    function add(label,context,keywords,go){
      results.push({label,context,search:[label,context,...keywords].join(' ').toLocaleLowerCase(),go});
    }
    for(const d of documents){
      add(d.name,modeName(d.kind),[],()=>{
        document.body.classList.remove('library-open','inspector-open');
        if(d!==current||pathIds.length)enqueue(()=>mount(d));
      });
    }
    for(const rule of requirements){
      add(rule.code+' · '+rule.title,'Требование · '+rule.state,[rule.acceptance],()=>openRegistry(rule.id));
    }
    for(const d of documents){
      visitTraceElements(d,(link,label,type)=>{
        add(label,d.name+' · '+type,[link.elementId],()=>jumpTrace(link));
      });
      if(isPhysical(d.kind)){
        for(const table of d.data.nodes){
          const [name,...lines]=table.label.split('\n');
          for(const [index,line] of lines.entries()){
            if(!line.trim())continue;
            const field=parseTableField(line);
            const link={docId:d.id,path:[],elementId:table.id};
            add(name+'.'+field.name,d.name+' · '+field.type,[field.key],()=>jumpTrace(link,index));
          }
        }
      }
    }
    const input=$('projectQuery'),list=$('projectResults');
    input.value='';
    let limit=40;
    function render(){
      const words=input.value.toLocaleLowerCase().trim().split(/\s+/);
      const found=results.filter(item=>words.every(word=>item.search.includes(word)));
      $('projectCount').textContent='Найдено '+found.length;
      list.replaceChildren();
      for(const item of found.slice(0,limit)){
        const button=traceButton(item.label,()=>{
          $('searchDialog').close();
          item.go();
        });
        button.append(traceElement('small',item.context));
        list.append(button);
      }
      if(found.length>limit)list.append(traceButton('Показать ещё',()=>{limit+=40;render()}));
    }
    input.oninput=()=>{limit=40;render()};
    input.onkeydown=event=>{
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
    render();
    $('searchDialog').showModal();
    input.focus();
  });
}
