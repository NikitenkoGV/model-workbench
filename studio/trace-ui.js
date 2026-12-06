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
// Index each referenced document once per rendering. The diagram is authoritative for names.
function traceIndex(){
  const index=new Map(),used=new Set(requirements.flatMap(r=>r.links.map(l=>l.docId)));
  for(const d of documents){
    if(!used.has(d.id))continue;
    const add=(path,id,label)=>index.set(traceKey({docId:d.id,path,elementId:id}),label);
    if(d.kind==='bpmn'){
      const xml=new DOMParser().parseFromString(d.data,'application/xml');
      const ns='http://www.omg.org/spec/BPMN/20100524/DI';
      const visible=new Set(['BPMNShape','BPMNEdge'].flatMap(t=>Array.from(xml.getElementsByTagNameNS(ns,t),n=>n.getAttribute('bpmnElement'))));
      for(const n of xml.getElementsByTagNameNS('http://www.omg.org/spec/BPMN/20100524/MODEL','*')){
        const id=n.getAttribute('id');
        if(visible.has(id)){
          const type=n.localName[0].toUpperCase()+n.localName.slice(1);
          add([],id,n.getAttribute('name')||n.getElementsByTagNameNS(n.namespaceURI,'text')[0]?.textContent||bpmnNames[type]||type);
        }
      }
    }else{
      const visit=(sheet,path,prefix)=>{
        for(const n of sheet.nodes){
          add(path,n.id,prefix+(n.code?n.code+' · ':'')+(n.label.split('\n')[0]||shapes[n.type].label));
          if(n.child)visit(n.child,[...path,n.id],prefix+n.code+' / ');
        }
        for(const e of sheet.edges)add(path,e.id,prefix+(e.label||lines[e.type].label));
      };
      visit(d.data,[],'');
    }
  }
  return index;
}
function jumpTrace(link){
  enqueue(async()=>{
    const d=documents.find(d=>d.id===link.docId);
    if(d!==current||JSON.stringify(pathIds)!==JSON.stringify(link.path))await mount(d,link.path);
    if(!diagramItems().some(c=>c.id===link.elementId)){status('Элемент недоступен на холсте');return}
    $('registryDialog').close();document.body.classList.remove('inspector-open','library-open');
    revealElement(link.elementId);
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
function renderRegistry(focusId){
  const index=traceIndex(),docs=new Map(documents.map(d=>[d.id,d.name]));
  const q=$('reqSearch').value.toLocaleLowerCase().trim(),filter=$('reqFilter').value;
  let shown=0,broken=0,empty=0;const list=$('reqList');list.replaceChildren();
  for(const r of requirements){
    const missing=r.links.filter(l=>!index.has(traceKey(l))).length;broken+=missing;if(!r.links.length)empty++;
    if((filter==='empty'&&r.links.length)||(filter==='broken'&&!missing)||![r.code,r.title,r.acceptance,r.state].some(v=>v.toLocaleLowerCase().includes(q)))continue;
    shown++;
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
  $('traceSummary').textContent='Показано '+shown+' из '+requirements.length+' · Без связей '+empty+' · Потеряно связей '+broken;
  $('traceExport').disabled=!requirements.length;
  if(!shown)list.append(traceElement('p',requirements.length?'По вашему фильтру требований нет.':'Создайте первое требование или откройте пример с процессом заказа и таблицей остатков.'));
}
function openRegistry(focusId){
  enqueue(async()=>{
    await flush();$('reqSearch').value='';$('reqFilter').value='';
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
  $('reqSearch').oninput=()=>renderRegistry();$('reqFilter').onchange=()=>renderRegistry();
  $('traceDemo').onclick=()=>enqueue(async()=>{
    await importWorkspace(traceExample());$('reqSearch').value='';$('reqFilter').value='';renderRegistry(requirements.at(-1).id);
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
