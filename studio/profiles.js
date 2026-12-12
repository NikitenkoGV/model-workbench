'use strict';

const databaseProfiles={
  pg:{name:'PostgreSQL',id:'bigint',count:'integer',price:'numeric(12,2)',nameType:'varchar(255)',time:'timestamp',flag:'boolean',extra:['smallint','text','date','uuid','jsonb','bytea']},
  mysql:{name:'MySQL',id:'bigint',count:'int',price:'decimal(12,2)',nameType:'varchar(255)',time:'datetime',flag:'boolean',extra:['smallint','text','date','timestamp','json','blob']},
  mssql:{name:'SQL Server',id:'bigint',count:'int',price:'decimal(12,2)',nameType:'nvarchar(255)',time:'datetime2',flag:'bit',extra:['smallint','nvarchar(max)','date','uniqueidentifier','varbinary(max)']},
  oracle:{name:'Oracle',id:'number(19)',count:'number(10)',price:'number(12,2)',nameType:'varchar2(255)',time:'timestamp',flag:'number(1)',extra:['date','clob','blob','raw(16)']},
  db2:{name:'IBM Db2',id:'bigint',count:'integer',price:'decimal(12,2)',nameType:'varchar(255)',time:'timestamp',flag:'smallint',extra:['date','time','clob','blob']},
  ingres:{name:'Ingres',id:'integer',count:'integer',price:'decimal(12,2)',nameType:'varchar(255)',time:'date',flag:'smallint',extra:['float','char(1)','varchar(50)']}
};
const entityPresets={
  entity:['Обычная таблица','PK id','name','created_at','updated_at'],
  customers:['Покупатели','PK customer_id','name','email','phone','created_at'],
  products:['Товары','PK product_id','sku','name','price','is_active'],
  orders:['Заказы','PK order_id','FK customer_id','status','total_amount','created_at'],
  order_lines:['Позиции заказа','PK, FK order_id','PK line_no','FK product_id','quantity','unit_price'],
  stock_balance:['Остатки','PK, FK product_id','available_qty','updated_at'],
  payments:['Платежи','PK payment_id','FK order_id','amount','status','paid_at'],
  employees:['Сотрудники','PK employee_id','name','email','position','is_active'],
  requests:['Заявки','PK request_id','subject','status','created_at','updated_at']
};
function isPhysical(kind){
  return kind==='crow'||kind==='idef1x';
}
function databaseTypes(profile){
  return [...new Set([profile.id,profile.count,profile.price,profile.nameType,profile.time,profile.flag,...profile.extra])];
}
function inferType(name,profile){
  const field=name.toLowerCase().trim();
  if(/(^|_)(id|ид)$/.test(field))return profile.id;
  if(/(_at|_time|_timestamp)$/.test(field))return profile.time;
  if(/(^|_)(date|дата)$/.test(field))return 'date';
  if(/^(is_|has_|can_)|^(active|enabled)$/.test(field))return profile.flag;
  if(/(^|_)(quantity|count|qty|line_no|количество)$/.test(field))return profile.count;
  if(/(^|_)(price|cost|amount|total|balance|цена|сумма)$/.test(field))return profile.price;
  return profile.nameType;
}
function entityLabel(preset,profile,title=preset){
  const attributes=entityPresets[preset].slice(1).map(attribute=>{
    const name=attribute.split(' ').at(-1);
    return attribute+': '+inferType(name,profile);
  });
  return [title,...attributes].join('\n');
}
function newTableLabel(){
  const profile=databaseProfiles[current.data.database];
  const preset=$('entityPreset').value;
  const titles=new Set(diagram.snapshot().nodes.map(node=>node.label.split('\n')[0]));
  let title=preset;
  for(let n=2;titles.has(title);n++)title=preset+'_'+n;
  return entityLabel(preset,profile,title);
}
function showDatabaseChoice(){
  $('databaseChoice').hidden=!isPhysical($('notation').value);
}
function displayProfile(kind,key){
  const physical=isPhysical(kind);
  $('tableTools').hidden=!physical;
  showDatabaseChoice();
  if(!physical)return;
  const profile=databaseProfiles[key];
  $('database').value=key;
  $('profileName').textContent=profile.name;
  $('sqlTypes').replaceChildren(...databaseTypes(profile).map(type=>new Option(type,type)));
}
function setupProfiles(){
  $('editAttributes').onclick=openAttributes;
  $('cancelAttributes').onclick=()=>$('attributeDialog').close();
  for(const [key,profile] of Object.entries(databaseProfiles)){
    $('database').add(new Option(profile.name,key));
    $('projectDatabase').add(new Option(profile.name,key));
  }
  for(const [key,[title]] of Object.entries(entityPresets))$('entityPreset').add(new Option(title,key));
  $('notation').onchange=showDatabaseChoice;
  $('columnName').oninput=()=>{
    if($('columnRow').value!==''||$('columnType').dataset.manual)return;
    const name=$('columnName').value;
    $('columnType').value=name?inferType(name,databaseProfiles[current.data.database]):'';
  };
  $('columnType').oninput=()=>$('columnType').dataset.manual=$('columnType').value?'yes':'';
  $('inferType').onclick=()=>{
    $('columnType').dataset.manual='';
    $('columnType').value=inferType($('columnName').value,databaseProfiles[current.data.database]);
  };
}

function openAttributes(){
  const graph=diagram.graph;
  const cell=graph.getSelectionCell();
  if(cell?.notationType!=='table')return;
  const database=current.data.database;
  const profile=databaseProfiles[database];
  const [title,...lines]=cell.value.split('\n');
  const body=$('attributeRows');
  const error=$('attributeError');
  error.textContent='';
  $('attributeTitle').textContent='Атрибуты · '+profile.name;
  $('entityName').value=title;
  body.replaceChildren();
  const rules=$('importedRules');
  rules.replaceChildren();
  const retained=[];
  function addRule(kind,names){
    const row=traceElement('label',kind+' ('+names.join(', ')+')');
    const check=document.createElement('input');
    check.type='checkbox';
    check.checked=true;
    row.prepend(check);
    rules.append(row);
    retained.push({kind,names,check});
  }
  for(const name of cell.constraints?.required||[])addRule('NOT NULL',[name]);
  for(const names of cell.constraints?.unique||[])addRule('UNIQUE',names);
  if(retained.length)rules.prepend(traceElement('strong','Ограничения из SQL'));

  function appendField(field){
    const row=body.insertRow();
    row.dataset.original=field.name;
    const key=$('columnKey').cloneNode(true);
    key.removeAttribute('id');
    key.setAttribute('aria-label','Ключ');
    key.value=field.key;
    const name=traceElement('input','');
    name.setAttribute('aria-label','Имя атрибута');
    name.value=field.name;
    const type=traceElement('input','');
    type.setAttribute('list','sqlTypes');
    type.setAttribute('aria-label','Тип атрибута');
    type.value=field.type||inferType(name.value,profile);
    let manual=!!field.type;
    name.oninput=()=>{if(!manual)type.value=inferType(name.value,profile)};
    type.oninput=()=>{manual=!!type.value};
    const auto=traceButton('Авто',()=>{
      manual=false;
      type.value=inferType(name.value,profile);
    });
    const remove=traceButton('×',()=>row.remove());
    remove.setAttribute('aria-label','Убрать поле');
    row.insertCell().append(key);
    row.insertCell().append(name);
    row.insertCell().append(type);
    row.insertCell().append(auto);
    row.insertCell().append(remove);
    return name;
  }
  for(const line of lines.filter(line=>line.trim()))appendField(parseTableField(line));
  $('addAttribute').onclick=()=>appendField({name:'',key:'',type:''}).focus();
  $('addParentKeys').onclick=()=>{
    error.textContent='';
    const existing=new Map([...body.rows].map(row=>[row.querySelector('input').value.trim(),row]));
    let added=0;
    const conflicts=[];
    for(const edge of graph.getEdges(cell)){
      if(edge.source===edge.target)continue;
      const parent=edge.source===cell?edge.target:edge.source;
      const identifying=edge.notationType==='identify';
      if(current.kind==='idef1x'){
        if(edge.target!==cell)continue;
      }else{
        const {sourceRange,targetRange}=semanticValues(current.kind,edge);
        const parentRange=edge.source===cell?targetRange:sourceRange;
        if(!['one','zeroOne'].includes(parentRange))continue;
      }
      const [table,...fields]=parent.value.split('\n');
      for(const field of fields.map(parseTableField).filter(f=>f.key.includes('PK'))){
        const name=field.name==='id'?table+'_id':field.name;
        if(existing.has(name)){
          const row=existing.get(name);
          if(!row.querySelector('select').value.includes('FK')||row.cells[2].firstChild.value!==field.type)conflicts.push(name);
          continue;
        }
        const input=appendField({name,key:identifying?'PK, FK':'FK',type:field.type});
        existing.set(name,input.closest('tr'));
        added++;
      }
    }
    error.textContent='Добавлено полей FK — '+added+(conflicts.length?'. Проверьте совпадения имён — '+conflicts.join(', '):'');
  };
  $('applyAttributes').onclick=()=>{
    const name=$('entityName').value.trim();
    const used=new Set();
    if(!name||graph.getChildVertices(graph.getDefaultParent()).some(other=>other!==cell&&other.value.split('\n')[0].trim()===name)){
      error.textContent='Укажите уникальное имя таблицы.';
      return;
    }
    const result=[name];
    for(const row of body.rows){
      const key=row.querySelector('select').value;
      const [attribute,type]=[...row.querySelectorAll('input')].map(input=>input.value.trim());
      if(!attribute||attribute.includes(':')||used.has(attribute)||!type){
        error.textContent='Укажите уникальные имена полей без двоеточий и заполните типы.';
        return;
      }
      used.add(attribute);
      result.push((key?key+' ':'')+attribute+': '+type);
    }
    if(!used.size){error.textContent='Добавьте хотя бы одно поле.';return}
    const renamed=new Map([...body.rows].map(row=>[row.dataset.original,row.querySelector('input').value.trim()]));
    const constraints={required:[],unique:[]};
    for(const {kind,names,check} of retained){
      if(!check.checked)continue;
      const updated=names.map(field=>renamed.get(field)||field);
      if(updated.some(field=>!used.has(field))){
        error.textContent='Снимите отметку с ограничения для удалённого поля или восстановите его.';
        return;
      }
      if(kind==='UNIQUE')constraints.unique.push(updated);
      else constraints.required.push(updated[0]);
    }
    writeTable(cell,result,retained.length?constraints:undefined);
    $('attributeDialog').close();
  };
  $('attributeDialog').showModal();
}
