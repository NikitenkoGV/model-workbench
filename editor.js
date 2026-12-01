'use strict';
const $=id=>document.getElementById(id);
const board=$('board'), panel=$('panel'), key='model-workbench-v1';
let project=example(), dataView=false, selected='order', source=null;
let overview=null, ruleId=null, onlyUnlinked=false;
const findNode=id=>project.nodes.find(n=>n.id===id);
const visible=n=>(n.type==='entity')===dataView;
const status=message=>{$('status').textContent=message};
let startupMessage='Выберите элемент, чтобы открыть его свойства.';
let scale=1;
try {
  const saved=localStorage.getItem(key);
  if(saved) project=validate(JSON.parse(saved));
} catch {startupMessage='Не удалось прочитать сохранённый проект. Открыт пример.'}
const past=[], future=[];
let snapshot=JSON.stringify(project);
let editingField=null;
function historyButtons() {
  $('undo').disabled=!past.length;
  $('redo').disabled=!future.length;
}
function persist() {
  try {localStorage.setItem(key,snapshot);status('Сохранено в этом браузере');}
  catch {status('Локальное сохранение недоступно. Используйте экспорт JSON.');}
}
function save(field=null) {
  const next=JSON.stringify(project);
  if(next===snapshot)return;
  if(!field || editingField!==field) {
    past.push(snapshot);
    if(past.length>80)past.shift();
  }
  editingField=field;
  snapshot=next;future.length=0;
  historyButtons();persist();
}
document.addEventListener('focusout',()=>{editingField=null});
function restore(from,to) {
  if(!from.length)return;
  to.push(snapshot);
  snapshot=from.pop();
  project=JSON.parse(snapshot);
  editingField=null;source=null;
  render();persist();historyButtons();
}
$('undo').onclick=()=>restore(past,future);
$('redo').onclick=()=>restore(future,past);
document.addEventListener('keydown',e=>{
  if(e.key==='Escape' && source){source=null;render();status('Соединение отменено');return}
  if(!(e.ctrlKey||e.metaKey) || e.altKey || e.target.matches('input,textarea,select'))return;
  if(e.code==='KeyZ'){e.preventDefault();(e.shiftKey?$('redo'):$('undo')).click()}
  else if(e.code==='KeyY'){e.preventDefault();$('redo').click()}
});
function zoom(value) {
  scale=Math.min(2,Math.max(0.1,value));
  board.style.zoom=String(scale);
  $('actual').textContent=Math.round(scale*100)+'%';
  $('larger').disabled=scale>=2;$('smaller').disabled=scale<=0.1;
}
$('smaller').onclick=()=>zoom(scale/1.25);
$('larger').onclick=()=>zoom(scale*1.25);
$('actual').onclick=()=>zoom(1);
$('fit').onclick=()=>{
  const viewport=board.parentElement;
  zoom(Math.min(1,viewport.clientWidth/board.offsetWidth,viewport.clientHeight/board.offsetHeight));
  viewport.scrollTo(0,0);
};
$('projectName').oninput=e=>{project.name=e.target.value;save(e.target)};
function element(tag,text='') {
  const item=document.createElement(tag);item.textContent=text;return item;
}
function button(title,action) {
  const b=element('button',title);b.onclick=action;return b;
}
function go(id) {
  overview=null;const n=findNode(id);dataView=n.type==='entity';selected=id;source=null;render();
  views.get(id)?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function field(title,value,multiline,onEdit) {
  const label=element('label',title), input=element(multiline?'textarea':'input');
  input.value=value;input.oninput=()=>{onEdit(input.value);save(input);draw()};
  label.append(input);panel.append(label);
}
function inspector() {
  const n=findNode(selected);
  panel.replaceChildren(element('h2','Свойства'));
  if(!n){panel.append('Выберите элемент на схеме.');return}
  field('Название',n.name,false,v=>n.name=v);
  if(dataView) field('Атрибуты',n.detail,true,v=>n.detail=v);
  else {
    panel.append(element('h3','Требования шага'));
    for(const rule of project.requirements.filter(r=>r.steps.includes(n.id)))
      panel.append(button(rule.text || 'Без текста',()=>openRule(rule.id)));
    panel.append(button('+ Требование к шагу',()=>addRule([n.id])));
  }
  panel.append(element('h3',dataView?'Шаги процесса':'Связанные сущности'));
  const related=project.nodes.filter(other=>dataView?other.links.includes(n.id):other.type==='entity');
  for(const other of related) {
    const row=element('div');row.className='row';
    if(!dataView){
      const label=element('label'), box=element('input');box.type='checkbox';box.checked=n.links.includes(other.id);
      box.onchange=()=>{n.links=n.links.filter(id=>id!==other.id);if(box.checked)n.links.push(other.id);save();inspector()};
      label.append(box,other.name);row.append(label);
    } else row.append(other.name);
    if(dataView||n.links.includes(other.id)) row.append(button('Перейти →',()=>go(other.id)));
    panel.append(row);
  }
  for(const edge of project.edges.filter(e=>e.from===n.id)) {
    const dest=findNode(edge.to);
    field('Связь → '+dest.name,edge.label,false,v=>edge.label=v);
    panel.append(button('Убрать связь',()=>{project.edges=project.edges.filter(e=>e!==edge);save();render()}));
  }
  panel.append(element('hr'),button('Удалить элемент',()=>{
    if(!confirm('Удалить элемент и его связи?'))return;
    project.nodes=project.nodes.filter(other=>other!==n);
    project.nodes.forEach(other=>other.links=other.links.filter(id=>id!==n.id));
    project.requirements.forEach(rule=>rule.steps=rule.steps.filter(id=>id!==n.id));
    project.edges=project.edges.filter(e=>e.from!==n.id && e.to!==n.id);
    selected=source=null;save();render();
  }));
}
const views=new Map();
function svg(tag,attrs) {
  const s=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [k,v] of Object.entries(attrs)) s.setAttribute(k,v);
  return s;
}
function wires() {
  const layer=$('lines').querySelector('g');layer.replaceChildren();
  for(const e of project.edges) {
    const a=views.get(e.from), b=views.get(e.to);
    if(!a||!b)continue;
    const ax=a.offsetLeft+a.offsetWidth/2, ay=a.offsetTop+a.offsetHeight/2;
    const bx=b.offsetLeft+b.offsetWidth/2, by=b.offsetTop+b.offsetHeight/2;
    const dx=bx-ax,dy=by-ay;
    if(!dx&&!dy)continue;
    const inset=el=>{
      const x=Math.abs(dx)*2/el.offsetWidth, y=Math.abs(dy)*2/el.offsetHeight;
      if(el.classList.contains('gateway'))return 1/(x+y);
      if(el.classList.contains('event'))return 1/Math.hypot(x,y);
      return 1/Math.max(x,y);
    };
    const i=inset(a),j=inset(b);
    layer.append(svg('line',{x1:ax+dx*i,y1:ay+dy*i,x2:bx-dx*j,y2:by-dy*j,stroke:'#627c86','stroke-width':2,'marker-end':'url(#arrow)'}));
    const t=svg('text',{x:(ax+bx)/2+5,y:(ay+by)/2-8,fill:'#425963','font-size':13});t.textContent=e.label;layer.append(t);
  }
}
function select(n) {
  if(source && source!==n.id) {
    const duplicate=project.edges.some(e=>e.from===source && e.to===n.id);
    if(!duplicate){project.edges.push({from:source,to:n.id,label:''});save()}
    status(duplicate?'Такая связь уже существует':'Связь добавлена');
    source=null;
  }
  selected=n.id;render();
}
function draw() {
  for(const el of views.values())el.remove();
  views.clear();
  let width=290,height=160;
  for(const n of project.nodes.filter(visible)){
    const el=element('button',n.name || types[n.type]);el.className='node '+n.type+(n.id===selected?' selected':'');
    if(n.type==='entity')el.append(element('small',n.detail));
    el.style.left=n.x+'px';el.style.top=n.y+'px';board.append(el);views.set(n.id,el);
    width=Math.max(width,n.x+el.offsetWidth+48);height=Math.max(height,n.y+el.offsetHeight+48);
    el.onclick=()=>select(n);
    el.onpointerdown=down=>{
      if(down.button!==0||source)return;
      const x=n.x,y=n.y;let moved=false;el.setPointerCapture(down.pointerId);
      el.onpointermove=move=>{
        const dx=(move.clientX-down.clientX)/scale,dy=(move.clientY-down.clientY)/scale;
        if(!moved && Math.abs(dx)+Math.abs(dy)<4)return;
        moved=true;n.x=Math.max(0,x+dx);n.y=Math.max(0,y+dy);
        el.style.left=n.x+'px';el.style.top=n.y+'px';wires();
      };
      el.onpointercancel=()=>{n.x=x;n.y=y;draw()};
      el.onpointerup=()=>{el.onpointermove=null;if(moved){selected=n.id;save();render()}};
    };
  }
  $('empty').hidden=views.size>0;
  board.style.width=width+'px';board.style.height=height+'px';
  $('lines').setAttribute('width',width);$('lines').setAttribute('height',height);wires();
}
function render() {
  $('projectName').value=project.name ?? 'Без названия';
  $('zoomTools').hidden=Boolean(overview);
  $('connect').setAttribute('aria-pressed',String(Boolean(source)));
  if(!project.nodes.some(n=>visible(n)&&n.id===selected))selected=project.nodes.find(visible)?.id??null;
  $('process').classList.toggle('active',!overview && !dataView);
  $('data').classList.toggle('active',!overview && dataView);
  $('rules').classList.toggle('active',overview==='rules');
  $('trace').classList.toggle('active',overview==='trace');
  $('check').classList.toggle('active',overview==='check');
  const reportOpen = overview==='trace' || overview==='check';
  document.querySelector('main').classList.toggle('tracing',reportOpen);
  $('add').hidden=reportOpen;
  board.hidden=Boolean(overview);
  $('register').hidden=!overview;
  $('kind').hidden=$('connect').hidden=Boolean(overview);
  $('add').textContent=overview==='rules'?'+ Требование':'+ Добавить';
  if(overview==='check'){showProcessCheck();return}
  if(overview==='trace'){showTrace();return}
  if(overview==='rules'){showRequirements();return}
  const old=$('kind').value;$('kind').replaceChildren();
  for(const [value,name] of Object.entries(types).filter(([v])=>(v==='entity')===dataView))$('kind').add(new Option(name,value));
  if([...$('kind').options].some(o=>o.value===old))$('kind').value=old;
  $('connect').disabled=!selected;$('connect').textContent=source?'Отмена связи':'Соединить';
  draw();inspector();
}
function showProcessCheck() {
  const section = $('register');
  const {starts, total, unreachable} = processReachability(project);
  section.replaceChildren(element('h2','Проверка связности процесса'));
  if (!total) {
    section.append(element('p','Процесс пуст. Добавьте стартовое событие на вкладке «Процесс».'));
    return;
  }
  if (!starts.length) {
    section.append(element('p','Не найдено стартовое событие. Добавьте событие без входящих стрелок и соедините его с первым шагом.'));
    return;
  }
  section.append(element('p','Стартовые события без входящих стрелок: ' + starts.map(node=>node.name).join(', ')));
  section.append(element('p','Достижимо элементов: ' + (total-unreachable.length) + ' из ' + total));
  if (!unreachable.length) {
    section.append(element('p','К каждому элементу процесса ведёт путь от старта.'));
    return;
  }
  section.append(element('h3','Недостижимые элементы'));
  for (const node of unreachable) {
    section.append(button(node.name || types[node.type],()=>go(node.id)));
  }
}
$('check').onclick=()=>{overview='check';source=null;render()};
function showTrace() {
  const section=$('register');
  const filter=document.createElement('label');
  const checkbox=document.createElement('input');
  checkbox.type='checkbox';
  checkbox.checked=onlyUnlinked;
  checkbox.onchange=()=>{onlyUnlinked=checkbox.checked;showTrace()};
  filter.append(checkbox,' Только требования без шага');
  const rules=project.requirements.filter(rule=>!onlyUnlinked || !rule.steps.length);
  section.replaceChildren(element('h2','Матрица трассировки'),filter);
  if(!rules.length){
    section.append(element('p',project.requirements.length?'Все требования связаны с шагами.':'В проекте пока нет требований.'));
    return;
  }
  const table=element('table');
  const header=table.createTHead().insertRow();
  for(const name of ['Требование','Шаг процесса','Затронутые сущности']){
    const th=element('th',name);th.scope='col';header.append(th);
  }
  for(const rule of rules){
    const group=table.createTBody();
    const first=group.insertRow();
    const cell=first.insertCell();
    cell.rowSpan=Math.max(1,rule.steps.length);
    cell.append(button(rule.text || 'Без текста',()=>openRule(rule.id)));
    if(!rule.steps.length){
      first.insertCell().textContent='Шаг не привязан';
      first.insertCell().textContent='—';
      continue;
    }
    rule.steps.forEach((id,index)=>{
      const row=index===0?first:group.insertRow();
      const step=findNode(id);
      row.insertCell().append(button(step.name,()=>go(id)));
      const entities=row.insertCell();
      for(const entityId of step.links){
        entities.append(button(findNode(entityId).name,()=>go(entityId)));
      }
      if(!step.links.length)entities.textContent='Нет связанных сущностей';
    });
  }
  section.append(table);
}
$('trace').onclick=()=>{overview='trace';source=null;render()};
function openRule(id) {
  overview="rules";ruleId=id;source=null;render();
}
function addRule(steps) {
  const rule={id:crypto.randomUUID(),text:'Новое требование',steps};
  project.requirements.push(rule);save();openRule(rule.id);
  const input=panel.querySelector('textarea');input.focus();input.select();
}
function showRequirements() {
  const list=$('register');
  list.replaceChildren(element('h2','Реестр требований'));
  const current=project.requirements.find(r=>r.id===ruleId) || project.requirements[0];
  let selectedButton;
  for(const rule of project.requirements) {
    const item=button(rule.text || 'Без текста',()=>openRule(rule.id));
    if(rule===current){item.className='active';selectedButton=item}
    list.append(item);
  }
  panel.replaceChildren(element('h2','Требование'));
  if(!current){list.append('Добавьте первое требование к проекту.');return}
  ruleId=current.id;
  const label=element('label','Формулировка'), input=element('textarea');
  input.value=current.text;
  input.oninput=()=>{current.text=input.value;selectedButton.textContent=input.value || 'Без текста';save(input)};
  label.append(input);panel.append(label,element('h3','Шаги процесса'));
  const affected=new Set();
  for(const step of project.nodes.filter(n=>n.type!=='entity')) {
    const row=element('div'), label=element('label'), box=element('input');
    row.className='row';box.type='checkbox';box.checked=current.steps.includes(step.id);
    box.onchange=()=>{
      current.steps=current.steps.filter(id=>id!==step.id);
      if(box.checked)current.steps.push(step.id);
      save();showRequirements();
    };
    label.append(box,step.name);row.append(label);
    if(box.checked){
      row.append(button('Перейти →',()=>go(step.id)));
      step.links.forEach(id=>affected.add(id));
    }
    panel.append(row);
  }
  panel.append(element('h3','Затронутые данные'));
  if(!affected.size)panel.append('У выбранных шагов нет связанных сущностей.');
  for(const id of affected) panel.append(button(findNode(id).name,()=>go(id)));
  panel.append(element('hr'),button('Удалить требование',()=>{
    if(!confirm('Удалить требование и его связи с шагами?'))return;
    project.requirements=project.requirements.filter(r=>r!==current);save();render();
  }));
}
$('rules').onclick=()=>openRule(ruleId);
function switchView(data){onlyUnlinked=false;overview=null;dataView=data;selected=source=null;render()}
$('process').onclick=()=>switchView(false);$('data').onclick=()=>switchView(true);
$('connect').onclick=()=>{source=source?null:selected;render();status(source?'Выберите конечный элемент':'Создание связи отменено')};
$('add').onclick=()=>{
  if(overview==='rules'){addRule([]);return}
  const type=$('kind').value, id=crypto.randomUUID();
  let slot=0,x,y;
  do {
    x=40+(slot%3)*200;y=44+Math.floor(slot/3)*150;
    slot++;
  } while([...views.values()].some(el=>x<el.offsetLeft+el.offsetWidth+12 && x+168>el.offsetLeft &&
                                     y<el.offsetTop+el.offsetHeight+12 && y+110>el.offsetTop));
  project.nodes.push(node(id,type,types[type],x,y));
  save();go(id);
};
$('fresh').onclick=()=>{if(confirm('Начать пустой проект? Для сохранения текущего отдельно используйте экспорт.')){
  ruleId=null;project={version:2,name:'Новый проект',requirements:[],nodes:[],edges:[]};zoom(1);switchView(false);save();
}};
$('download').onclick=()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(project,null,2)],{type:'application/json'}));
  const a=element('a');a.href=url;a.download=(project.name?.trim() || 'model-workbench')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
$('open').onclick=()=>$('file').click();
$('file').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  try {
    const loaded=validate(JSON.parse(await file.text()));
    if(confirm('Заменить текущий проект содержимым файла?')){project=loaded;ruleId=null;zoom(1);switchView(false);save()}
  } catch {status('Файл не является корректным проектом поддерживаемой версии.')}
  e.target.value='';
};
render();historyButtons();zoom(1);status(startupMessage);
