'use strict';
function traceElement(tag,text,css){
  const element=document.createElement(tag);element.textContent=text;
  if(css)element.className=css;return element;
}
function traceButton(text,action){
  const b=traceElement('button',text);b.type='button';b.onclick=action;return b;
}
function activeTraceLink(cell){
  if(cell?.labelTarget)cell=cell.labelTarget;
  return cell?.id && (!modeler||cell.parent)?{docId:current.id,path:[...pathIds],elementId:cell.id}:null;
}
function selectedTraceCell(){return modeler?.get('selection').get()[0]||diagram?.graph.getSelectionCell()}
function refreshTrace(){renderTraceInspector(selectedTraceCell());if($('registryDialog').open)renderRegistry()}
function renderTraceInspector(cell){
  const link=activeTraceLink(cell);$('traceInspector').hidden=!link;
  if(!link)return;
  const key=traceKey(link),has=r=>r.links.some(l=>traceKey(l)===key);
  const related=requirements.filter(has),available=requirements.filter(r=>!has(r));
  $('attached').replaceChildren(...related.map(r=>traceButton(r.code+' · '+r.title,()=>openRegistry(r.id))));
  if(!related.length)$('attached').textContent='Пока нет привязанных требований.';
  $('reqChoice').replaceChildren(...(available.length?available.map(r=>new Option(r.code+' · '+r.title,r.id)):[new Option('Нет доступных требований','')]));
  $('reqChoice').disabled=$('attachReq').disabled=!available.length;
  $('attachReq').onclick=()=>{
    const r=available.find(r=>r.id===$('reqChoice').value);
    if(r&&!has(r)){r.links.push(link);persist();refreshTrace()}
  };
  $('newLinked').onclick=()=>editRequirement(null,link);
}
function visitTraceElements(d,visitElement){
  function add(path,elementId,label,type,ends){
    visitElement({docId:d.id,path,elementId},label,type,ends);
  }
  if(d.kind==='bpmn'){
    const xml=new DOMParser().parseFromString(d.data,'application/xml');
    const ns='http://www.omg.org/spec/BPMN/20100524/DI';
    const connections=new Set(Array.from(xml.getElementsByTagNameNS(ns,'BPMNEdge'),n=>n.getAttribute('bpmnElement')));
    const visible=new Set(['BPMNShape','BPMNEdge'].flatMap(t=>Array.from(xml.getElementsByTagNameNS(ns,t),n=>n.getAttribute('bpmnElement'))));
    for(const n of xml.getElementsByTagNameNS('http://www.omg.org/spec/BPMN/20100524/MODEL','*')){
      const id=n.getAttribute('id');
      if(visible.has(id)){
        const type=n.localName[0].toUpperCase()+n.localName.slice(1);
        const ends=connections.has(id)?['sourceRef','targetRef'].map(key=>
          n.getAttribute(key)||n.getElementsByTagNameNS(n.namespaceURI,key)[0]?.textContent?.trim()):null;
        add([],id,n.getAttribute('name')||n.getElementsByTagNameNS(n.namespaceURI,'text')[0]?.textContent||bpmnNames[type]||type,bpmnNames[type]||type,ends);
      }
    }
  }else{
    const visit=(sheet,path,prefix)=>{
      for(const n of sheet.nodes){
        add(path,n.id,prefix+(n.code?n.code+' · ':'')+(n.label.split('\n')[0]||shapes[n.type].label),shapes[n.type].label);
        if(n.child)visit(n.child,[...path,n.id],prefix+n.code+' / ');
      }
      for(const e of sheet.edges)add(path,e.id,prefix+(e.label||lines[e.type].label),lines[e.type].label,[e.from,e.to]);
    };
    visit(d.data,[],'');
  }
}

function traceIndex(){
  const index=new Map(),used=new Set(requirements.flatMap(r=>r.links.map(l=>l.docId)));
  for(const d of documents){
    if(used.has(d.id))visitTraceElements(d,(link,label)=>index.set(traceKey(link),label));
  }
  return index;
}
function jumpTrace(link,fieldIndex){
  enqueue(async()=>{
    const d=documents.find(d=>d.id===link.docId);
    if(d!==current||JSON.stringify(pathIds)!==JSON.stringify(link.path))await mount(d,link.path);
    if(!diagramItems().some(c=>c.id===link.elementId)){status('Элемент недоступен на холсте');return}
    $('registryDialog').close();document.body.classList.remove('inspector-open','library-open');
    revealElement(link.elementId);
    if(fieldIndex!==undefined){
      $('fields').open=true;
      $('columnRow').value=String(fieldIndex);
      $('columnRow').onchange();
      document.body.classList.add('inspector-open');
      $('columnName').focus();
      $('columnName').scrollIntoView({block:'center'});
    }
  });
}
function editRequirement(r,link){
  let seq=1;while(requirements.some(r=>r.code.toUpperCase()==='REQ-'+String(seq).padStart(3,'0')))seq++;
  $('reqHeading').textContent=r?'Изменить требование':'Новое требование';
  $('reqCode').value=r?.code||'REQ-'+String(seq).padStart(3,'0');
  $('reqTitle').value=r?.title||'';$('reqAcceptance').value=r?.acceptance||'';$('reqState').value=r?.state||traceStates[0];
  const code=$('reqCode'),title=$('reqTitle');
  for(const input of [code,title]){input.setCustomValidity('');input.oninput=()=>input.setCustomValidity('')}
  $('reqForm').onsubmit=e=>{
    e.preventDefault();
    if(!code.value.trim()||requirements.some(o=>o!==r&&o.code.toLowerCase()===code.value.trim().toLowerCase())){
      code.setCustomValidity('Введите уникальный код');code.reportValidity();return;
    }
    if(!title.value.trim()){title.setCustomValidity('Введите формулировку');title.reportValidity();return}
    const record=r||{id:freshId(),links:link?[link]:[]};
    Object.assign(record,{code:code.value.trim(),title:title.value.trim(),acceptance:$('reqAcceptance').value.trim(),state:$('reqState').value});
    if(!r)requirements.push(record);
    $('reqDialog').close();persist();refreshTrace();
  };
  $('reqDialog').showModal();title.focus();
}
function setRegistryView(view){
  const coverage=view==='traceCoverage';
  $('registryDialog').classList.toggle('matrix-view',view!=='traceCards');
  for(const button of ['traceCards','traceMatrix','traceCoverage']){
    $(button).setAttribute('aria-pressed',String(button===view));
  }
  $('coverageFilter').hidden=!coverage;
  $('reqFilter').hidden=coverage;
  $('matrixExport').hidden=view==='traceCards';
  $('matrixExport').onclick=null;
}

function renderCoverage(){
  const linked=new Map();
  for(const record of requirements){
    for(const link of record.links){
      const key=traceKey(link);
      if(!linked.has(key))linked.set(key,[]);
      linked.get(key).push(record);
    }
  }
  const query=$('reqSearch').value.trim().toLocaleLowerCase();
  const filter=$('coverageFilter').value;
  const selected=$('reqDocument').value;
  const list=$('reqList');
  list.replaceChildren();
  const csv=[['Диаграмма','Нотация','Элемент','Тип','ID элемента','Лист (ID)','Требования']];
  let total=0,covered=0;
  for(const doc of documents){
    if(selected&&doc.id!==selected)continue;
    const group=traceElement('section','','coverage-group');
    const heading=traceElement('h3',doc.name+' · '+modeName(doc.kind));
    group.append(heading);
    visitTraceElements(doc,(link,label,type)=>{
      const records=linked.get(traceKey(link))||[];
      const fields=[doc.name,label,type,link.elementId,...records.flatMap(r=>[r.code,r.title,r.state,r.acceptance])];
      if(query&&!fields.some(value=>value.toLocaleLowerCase().includes(query)))return;
      total++;
      if(records.length)covered++;
      if(filter==='missing'&&records.length||filter==='linked'&&!records.length)return;
      const row=traceElement('div','','coverage-row');
      const info=traceElement('div','');
      info.append(traceButton(label,()=>jumpTrace(link)),traceElement('small',type+' · '+link.elementId));
      const actions=traceElement('div','','trace-controls');
      for(const record of records){
        const button=traceButton(record.code,()=>{
          resetRegistryFilters();
          renderRegistry(record.id);
        });
        button.title=record.title;
        actions.append(button);
      }
      if(!records.length)actions.append(traceElement('span','Без требований','trace-note'));
      actions.append(traceButton('Создать и привязать',()=>editRequirement(null,link)));
      row.append(info,actions);
      group.append(row);
      csv.push([doc.name,modeName(doc.kind),label,type,link.elementId,link.path.join('/'),records.map(r=>r.code).join(', ')]);
    });
    if(group.childElementCount>1)list.append(group);
  }
  const shown=csv.length-1;
  $('traceSummary').textContent='С требованиями '+covered+' из '+total+' · Без требований '+(total-covered)+' · Показано '+shown;
  if(!shown)list.append(traceElement('p','По выбранным условиям элементов нет.'));
  $('traceExport').disabled=!requirements.length;
  $('matrixExport').disabled=!shown;
  $('matrixExport').onclick=()=>download('Покрытие элементов.csv',traceCsv(csv),'text/csv;charset=utf-8');
}

function editMatrixLinks(record,doc){
  const dialog=$('linkDialog');
  const search=$('linkSearch');
  const list=$('linkOptions');
  const original=record.links.filter(link=>link.docId===doc.id);
  const selected=new Map(original.map(link=>[traceKey(link),link]));
  const options=new Map();
  visitTraceElements(doc,(link,label,type)=>{
    options.set(traceKey(link),{link,label,type});
  });
  for(const [key,link] of selected){
    if(!options.has(key))options.set(key,{link,label:'Элемент удалён',missing:true});
  }
  $('linkHeading').textContent=record.code+' · '+doc.name;
  $('linkRule').textContent=record.title;
  search.value='';
  function updateCount(){
    $('linkCount').textContent='Выбрано '+selected.size+' из '+options.size;
  }
  function showOptions(){
    const query=search.value.trim().toLocaleLowerCase();
    list.replaceChildren();
    for(const [key,{link,label,type,missing}] of options){
      const detail=[type,...link.path,link.elementId].filter(Boolean).join(' · ');
      if(![label,detail].some(text=>text.toLocaleLowerCase().includes(query)))continue;
      const row=traceElement('label','',missing?'trace-broken':'');
      const check=document.createElement('input');
      check.type='checkbox';
      check.checked=selected.has(key);
      check.onchange=()=>{
        if(check.checked)selected.set(key,link);
        else selected.delete(key);
        updateCount();
      };
      const caption=traceElement('span',label);
      caption.append(traceElement('small',detail));
      row.append(check,caption);
      list.append(row);
    }
    if(!list.childElementCount)list.append(traceElement('p',options.size?'Совпадений нет':'На диаграмме пока нет элементов.'));
  }
  search.oninput=showOptions;
  $('saveLinks').onclick=()=>{
    const scroll=$('reqList').querySelector('.matrix-scroll');
    const left=scroll.scrollLeft,top=scroll.scrollTop;
    const retained=record.links.filter(link=>link.docId!==doc.id||selected.has(traceKey(link)));
    for(const link of original)selected.delete(traceKey(link));
    record.links=retained.concat([...selected.values()]);
    dialog.close();
    persist();
    refreshTrace();
    const next=$('reqList').querySelector('.matrix-scroll');
    if(next)next.scrollTo(left,top);
  };
  showOptions();
  updateCount();
  dialog.showModal();
  search.focus();
}

function renderTraceMatrix(records,index){
  const selected=$('reqDocument').value;
  const columns=documents.filter(doc=>!selected||doc.id===selected);
  const table=traceElement('table','','trace-matrix');
  table.setAttribute('aria-label','Связи требований с диаграммами');
  const header=table.createTHead().insertRow();
  const names=columns.map(doc=>doc.name+' · '+modeName(doc.kind));
  for(const name of ['Требование',...names]){
    const cell=traceElement('th',name);
    cell.scope='col';
    header.append(cell);
  }
  const body=table.createTBody();
  const csv=[['Код','Требование','Статус',...names]];
  for(const record of records){
    const row=body.insertRow();
    const heading=traceElement('th','');
    heading.scope='row';
    const open=traceButton(record.code,()=>{
      setRegistryView('traceCards');
      renderRegistry(record.id);
    });
    heading.append(open,traceElement('span',record.state,'trace-badge'),traceElement('div',record.title));
    row.append(heading);
    const values=[record.code,record.title,record.state];
    const byDocument=new Map();
    for(const link of record.links){
      if(!byDocument.has(link.docId))byDocument.set(link.docId,[]);
      byDocument.get(link.docId).push(link);
    }
    for(const doc of columns){
      const cell=row.insertCell();
      const labels=[];
      for(const link of byDocument.get(doc.id)||[]){
        const name=index.get(traceKey(link));
        const label=name??'Элемент удалён · '+link.elementId;
        labels.push(label);
        if(name===undefined){
          cell.append(traceElement('span',label,'trace-broken'));
        }else{
          const button=traceButton(label,()=>jumpTrace(link));
          button.title=link.elementId;
          cell.append(button);
        }
      }
      const edit=traceButton(labels.length?'Изменить связи':'+ Привязать',()=>editMatrixLinks(record,doc));
      edit.className='matrix-edit';
      edit.setAttribute('aria-label','Связи '+record.code+' · '+doc.name);
      cell.append(edit);
      values.push(labels.join('\n'));
    }
    csv.push(values);
  }
  const scroll=traceElement('div','','matrix-scroll');
  scroll.tabIndex=0;
  scroll.append(table);
  $('reqList').append(scroll);
  $('matrixExport').onclick=()=>download('Связи по диаграммам.csv',traceCsv(csv),'text/csv;charset=utf-8');
}

function renderRegistry(focusId){
  if(!$('coverageFilter').hidden)return renderCoverage();
  const index=traceIndex(),docs=new Map(documents.map(d=>[d.id,d.name]));
  const q=$('reqSearch').value.toLocaleLowerCase().trim(),filter=$('reqFilter').value;
  const documentId=$('reqDocument').value;
  const matches=value=>value?.toLocaleLowerCase().includes(q);
  const visible=[];
  let broken=0,empty=0;
  const list=$('reqList');
  list.replaceChildren();
  for(const r of requirements){
    const scopedLinks=documentId?r.links.filter(link=>link.docId===documentId):r.links;
    const missing=scopedLinks.filter(link=>!index.has(traceKey(link))).length;
    if(filter==='gap'){
      if(scopedLinks.length>missing)continue;
    }else if(filter==='empty'){
      if(scopedLinks.length)continue;
    }else if(documentId&&!scopedLinks.length)continue;
    if(filter==='broken'&&!missing)continue;
    if(q&&![r.code,r.title,r.acceptance,r.state].some(matches)&&!scopedLinks.some(link=>
      [docs.get(link.docId),link.elementId,index.get(traceKey(link))].some(matches)))continue;
    visible.push(r);
    broken+=missing;
    if(!scopedLinks.length)empty++;
  }
  $('traceSummary').textContent='Показано '+visible.length+' из '+requirements.length+' · Без связей '+empty+' · Потеряно связей '+broken;
  $('traceExport').disabled=!requirements.length;
  $('matrixExport').disabled=!visible.length;
  if(!visible.length){
    list.append(traceElement('p',requirements.length?'По вашему фильтру требований нет.':'Создайте первое требование или откройте пример с процессом заказа и таблицей остатков.'));
    return;
  }
  if($('registryDialog').classList.contains('matrix-view'))return renderTraceMatrix(visible,index);
  for(const r of visible){
    const card=traceElement('article','','trace-card'),head=traceElement('div','','trace-card-head');
    head.append(traceElement('span',r.code,'trace-code'),traceElement('span',r.state,'trace-badge'));
    card.append(head,traceElement('h3',r.title));
    if(r.acceptance)card.append(traceElement('p','Критерий приёмки · '+r.acceptance,'trace-note'));
    if(!r.links.length)card.append(traceElement('p','Пока нет связей с диаграммами.','trace-note'));
    for(const l of r.links){
      const label=index.get(traceKey(l)),row=traceElement('div','','trace-link'),where=docs.get(l.docId)+' → ';
      row.append(label!==undefined?traceButton(where+label,()=>jumpTrace(l)):traceElement('span',where+'Элемент удалён · '+l.elementId,'trace-broken'));
      const detach=traceButton('Отвязать',()=>{r.links=r.links.filter(item=>item!==l);persist();refreshTrace()});
      detach.setAttribute('aria-label','Отвязать '+(label??l.elementId));row.append(detach);card.append(row);
    }
    const actions=traceElement('div','','trace-controls');
    actions.append(traceButton('Изменить',()=>editRequirement(r)),traceButton('Удалить требование',()=>{
      if(!confirm('Удалить '+r.code+' и все его привязки? Элементы схем останутся.'))return;
      requirements=requirements.filter(o=>o!==r);persist();refreshTrace();
    }));
    card.append(actions);list.append(card);
    if(r.id===focusId){card.tabIndex=-1;requestAnimationFrame(()=>card.focus())}
  }
}
function resetRegistryFilters(){
  setRegistryView('traceCards');
  $('reqSearch').value='';
  $('reqFilter').value='';
  $('coverageFilter').value='';
  $('reqDocument').replaceChildren(new Option('Все диаграммы',''),
    ...documents.map(doc=>new Option(doc.name,doc.id)));
}
function openRegistry(focusId){
  enqueue(async()=>{
    await flush();resetRegistryFilters();
    $('registryDialog').showModal();renderRegistry(focusId);
  });
}
function traceExample(){
  return {active:0,documents:[
    {id:'process',name:'Пример · Проверка остатка',kind:'bpmn',data:orderProcess()},
    {id:'db',name:'Пример · Остатки товаров',kind:'crow',data:{nodes:[
      {id:'sku',type:'table',label:'products\nPK product_id: bigint\nname: text',x:40,y:70,w:210,h:108},
      {id:'stock',type:'table',label:'stock_balance\nPK, FK product_id: bigint\nPK warehouse_id: bigint\navailable_qty: integer',x:380,y:70,w:265,h:130}],
      edges:[{id:'records',type:'oneZeroMany',label:'учитывается',from:'sku',to:'stock'}]}}],
    requirements:[{id:'rule',code:'STK-01',title:'Проверять доступный остаток перед сборкой заказа',state:'Согласовано',
      acceptance:'Если запаса не хватает, процесс переходит к отказу и заказ не попадает на сборку.',
      links:[{docId:'process',path:[],elementId:'Check'},{docId:'db',path:[],elementId:'stock'}]}]};
}
function setupTrace(){
  $('reqState').replaceChildren(...traceStates.map(v=>new Option(v,v)));
  $('registry').onclick=()=>openRegistry();$('closeRegistry').onclick=()=>$('registryDialog').close();
  $('newReq').onclick=()=>editRequirement(null);$('cancelReq').onclick=()=>$('reqDialog').close();
  $('linkDialog').onclose=()=>{
    $('linkOptions').replaceChildren();
    $('linkSearch').oninput=null;
    $('saveLinks').onclick=null;
  };
  $('cancelLinks').onclick=()=>$('linkDialog').close();
  for(const view of ['traceCards','traceMatrix','traceCoverage']){
    $(view).onclick=()=>{setRegistryView(view);renderRegistry()};
  }
  $('coverageFilter').onchange=()=>renderRegistry();
  $('reqSearch').oninput=()=>renderRegistry();$('reqDocument').onchange=$('reqFilter').onchange=()=>renderRegistry();
  $('traceDemo').onclick=()=>enqueue(async()=>{
    await importWorkspace(traceExample());resetRegistryFilters();renderRegistry(requirements.at(-1).id);
  });
  $('traceExport').onclick=()=>{
    const idx=traceIndex(),docs=new Map(documents.map(d=>[d.id,d]));
    const rows=[['Код','Требование','Статус','Критерий приёмки','Диаграмма','Нотация','Элемент','ID элемента','Лист (ID)','Связь']];
    for(const r of requirements)for(const l of r.links.length?r.links:[null]){
      const d=l&&docs.get(l.docId),name=l&&idx.get(traceKey(l));
      rows.push([r.code,r.title,r.state,r.acceptance,d?.name,d&&modeName(d.kind),name,l?.elementId,l?.path.join('/'),!l?'Без связей':name==null?'Элемент удалён':'Есть']);
    }
    download('Матрица требований.csv',traceCsv(rows),'text/csv;charset=utf-8');
  };
}
