'use strict';

function parseTableField(line){
  const match=/^(?:(PK, FK|PK|FK)\s+)?([^:]*?)(?:\s*:\s*(.*))?$/.exec(line.trim());
  return {key:match?.[1]||'',name:match?.[2].trim()||'',type:match?.[3]?.trim()||''};
}

function postgresType(raw){
  const type=raw.toLowerCase().replace(/\s+/g,' ');
  if(type==='int')return 'integer';
  if(/^(bigint|integer|smallint|numeric|decimal|real|double precision|varchar|text|boolean|date|timestamp|timestamp with time zone|timestamptz|time|uuid|jsonb?|bytea)$/.test(type))return type;
  const length=/^(?:varchar|char)\(([1-9]\d{0,7})\)$/.exec(type);
  if(length&&Number(length[1])<=10485760)return type;
  const number=/^(numeric|decimal)\(([1-9]\d{0,3})(?:,\s*(\d{1,4}))?\)$/.exec(type);
  if(number&&Number(number[2])<=1000&&Number(number[3]||0)<=Number(number[2]))return type.replace(/,\s*/,',');
  return null;
}

function physicalType(raw,database){
  database=dialectOf(database);
  if(database==='pg')return postgresType(raw);
  const type=raw.trim().toLowerCase().replace(/,\s*/g,',');
  if(databaseTypes(databaseProfiles[database]).includes(type))return type;
  const length=/^(varchar2?|nvarchar|char)\(([1-9]\d{0,3})\)$/.exec(type);
  if(length){
    const allowed=database==='oracle'?['varchar2','char']:['mssql','hana'].includes(database)?['nvarchar','varchar','char']:['varchar','char'];
    const limit=length[1]==='char'?254:database==='ingres'?255:4000;
    if(allowed.includes(length[1])&&Number(length[2])<=limit)return type;
  }
  const decimal=/^(decimal|number)\(([1-9]\d?)(?:,(\d{1,2}))?\)$/.exec(type);
  if(decimal&&decimal[1]===(['oracle','snowflake'].includes(database)?'number':'decimal')&&Number(decimal[2])<=31&&Number(decimal[3]||0)<=Number(decimal[2]))return type;
  return null;
}

function prepareSql(data){
  const database=data.database||'pg';
  const errors=[];
  const names=new Set();
  const tables=new Map();
  const relations=[];
  function validName(name){
    return name&&!name.includes('\0')&&new TextEncoder().encode(name).length<=63;
  }
  for(const node of data.nodes){
    const [title,...lines]=node.label.split('\n');
    const name=title.trim();
    if(!validName(name))errors.push('Укажите имя таблицы до 63 байт. ID '+node.id);
    if(names.has(name))errors.push('Повторяется таблица «'+name+'».');
    names.add(name);
    const columns=lines.filter(line=>line.trim()).map(parseTableField);
    const seen=new Set();
    for(const field of columns){
      if(!validName(field.name))errors.push(name+' — укажите имя поля до 63 байт.');
      if(seen.has(field.name))errors.push(name+' — повторяется поле «'+field.name+'».');
      seen.add(field.name);
      field.type=physicalType(field.type,database);
      if(!field.type)errors.push(name+'.'+field.name+' — укажите поддерживаемый тип из списка '+databaseProfiles[database].name+'.');
    }
    const pk=columns.filter(field=>field.key.includes('PK'));
    const fk=columns.filter(field=>field.key.includes('FK'));
    if(!columns.length)errors.push(name+' — добавьте поля.');
    const unique=node.constraints?.unique||[];
    const required=node.constraints?.required||[];
    for(const field of [...required,...unique.flat()]){
      if(!seen.has(field))errors.push(name+' — в ограничении осталось удалённое поле '+field+'. Проверьте атрибуты.');
    }
    tables.set(node.id,{name,columns,pk,fk,unique,required});
  }
  if(!tables.size)errors.push('Добавьте таблицу на диаграмму.');
  for(const edge of data.edges){
    const from=tables.get(edge.from),to=tables.get(edge.to);
    const {sourceRange,targetRange}=edge.meta;
    const single=range=>range==='one'||range==='zeroOne';
    const choices=[];
    function candidate(parent,child,range){
      if(!single(range)||!parent.pk.length)return;
      const fields=parent.pk.map(key=>child.fk.filter(field=>field.type===key.type));
      if(fields.every(options=>options.length))choices.push({parent,child,fields,required:range==='one',mapping:parent===from?edge.mapping:null});
    }
    candidate(from,to,sourceRange);
    if(from!==to||!choices.length)candidate(to,from,targetRange);
    const name=from.name+' ↔ '+to.name+(edge.label?' · '+edge.label:'');
    if(!single(sourceRange)&&!single(targetRange)){
      errors.push(name+' — для связи многие ко многим добавьте промежуточную таблицу.');
    }else if(!choices.length){
      errors.push(name+' — проверьте PK родителя и отметки FK у полей того же типа в дочерней таблице.');
    }else{
      relations.push({name,choices,unique:single(sourceRange)&&single(targetRange)});
    }
  }
  return {tables,relations,errors,database};
}

function generateSql(model){
  const errors=[...model.errors];
  const required=new Set(),used=new Set();
  const dialect=dialectOf(model.database);
  const inline=databaseProfiles[model.database].inline;
  const constraints=[];
  const schema=new Map();
  const embedded=new Map();
  const parents=new Map();
  for(const table of model.tables.values()){
    schema.set(table,{name:table.name,primary:table.pk.map(f=>f.name),unique:[...table.unique],foreign:[]});
    embedded.set(table,[]);
    parents.set(table,new Set());
  }
  const references=new Set();
  function quote(name){
    if(dialect==='mysql')return '`'+name.replaceAll('`','``')+'`';
    if(dialect==='mssql')return '['+name.replaceAll(']',']]')+']';
    return '"'+name.replaceAll('"','""')+'"';
  }
  const names=fields=>fields.map(field=>quote(field.name)).join(', ');
  for(const relation of model.relations){
    const choice=relation.selected;
    if(!choice||choice.columns.some(field=>!field)){
      errors.push(relation.name+' — выберите поля внешнего ключа.');
      continue;
    }
    const {parent,child,columns}=choice;
    if(new Set(columns).size!==columns.length){
      errors.push(relation.name+' — выберите разные поля для частей ключа.');
      continue;
    }
    for(const field of columns){
      used.add(field);
      if(choice.required)required.add(field);
    }
    const reference=JSON.stringify([child.name,parent.name,columns.map(field=>field.name)]);
    if(references.has(reference)){
      errors.push(relation.name+' — это сопоставление уже используется другой связью.');
      continue;
    }
    references.add(reference);
    function addConstraint(definition){
      if(inline)embedded.get(child).push(definition);
      else constraints.push('ALTER TABLE '+quote(child.name)+' ADD '+definition+';');
    }
    if(inline&&child!==parent)parents.get(child).add(parent);
    const isPrimary=columns.length===child.pk.length&&columns.every(field=>child.pk.includes(field));
    const alreadyUnique=child.unique.some(key=>key.length===columns.length&&columns.every(field=>key.includes(field.name)));
    if(relation.unique&&!isPrimary&&!alreadyUnique){
      addConstraint('UNIQUE ('+names(columns)+')');
      schema.get(child).unique.push(columns.map(f=>f.name));
    }
    schema.get(child).foreign.push([columns.map(f=>f.name),parent.name,parent.pk.map(f=>f.name)]);
    addConstraint('FOREIGN KEY ('+names(columns)+') REFERENCES '+quote(parent.name)+' ('+names(parent.pk)+')');
  }
  const statements=[];
  const ordered=[];
  if(dialect==='duckdb'){
    while(parents.size){
      const ready=[...parents].filter(([,dependencies])=>!dependencies.size);
      if(!ready.length){
        errors.push('DuckDB — циклические внешние ключи между таблицами. Проверьте связи.');
        break;
      }
      for(const [table] of ready){
        ordered.push(table);
        parents.delete(table);
        for(const dependencies of parents.values())dependencies.delete(table);
      }
    }
  }else ordered.push(...model.tables.values());
  for(const table of ordered){
    for(const field of table.fk){
      if(!used.has(field))errors.push(table.name+'.'+field.name+' — поле FK не сопоставлено со связью.');
    }
    const metadata=schema.get(table);
    metadata.columns=table.columns.map(f=>[f.name,f.type,required.has(f)||table.required.includes(f.name)||
      (['db2','mssql'].includes(dialect)&&table.pk.includes(f))]);
    const definitions=metadata.columns.map(([name,type,mandatory])=>quote(name)+' '+type+
      (mandatory?' NOT NULL':['mysql','mssql'].includes(dialect)?' NULL':''));
    if(table.pk.length)definitions.push('PRIMARY KEY ('+names(table.pk)+')');
    for(const key of table.unique)definitions.push('UNIQUE ('+key.map(quote).join(', ')+')');
    definitions.push(...embedded.get(table));
    statements.push('CREATE TABLE '+quote(table.name)+' (\n  '+definitions.join(',\n  ')+'\n);');
  }
  const script=[...statements,...constraints];
  if(dialect==='pg'){
    script.unshift('BEGIN;');
    script.push('COMMIT;');
  }
  const sql=errors.length?'':script.join('\n\n')+'\n';
  return {errors,sql,schema:ordered.map(t=>schema.get(t)),commands:[...statements,...constraints].map(s=>s.slice(0,-1))};
}

function openSql(){
  $('sqlHelp').textContent='Проверьте соответствие полей PK и FK. Выбор действует до закрытия окна.';
  $('sqlSave').textContent='Скачать SQL';
  const input=current.kind==='idef1x'?convertDiagram('crow',current.data.database||'pg').result:current.data;
  if(current.kind==='idef1x')$('sqlHelp').textContent+=' Кратности восстановлены по сохранённой модели или ключам.';
  const model=prepareSql(input);
  const name=databaseProfiles[model.database].name;
  const profile=databaseProfiles[model.database];
  const note=profile.note||(profile.dialect?'Базовый синтаксис '+databaseProfiles[profile.dialect].name+'.':'');
  $('dialectNote').hidden=!note;
  $('dialectNote').textContent=note;
  $('sqlTitle').textContent='Схема '+name;
  $('sqlPreview').setAttribute('aria-label','Скрипт '+name);
  const options=$('sqlOptions');
  options.replaceChildren();
  function preview(){
    const {errors,sql,commands,schema}=generateSql(model);
    setupDeployment(sql?{...connectionPlan(model.database,commands),schema}:null);
    $('sqlErrors').replaceChildren(...errors.map(message=>traceElement('li',message)));
    $('sqlPreview').value=sql;
    $('sqlPreview').hidden=!sql;
    $('sqlSave').disabled=!sql;
  }
  for(const relation of model.relations){
    const group=traceElement('fieldset','');
    group.append(traceElement('legend',relation.name));
    const mappings=traceElement('div','');
    function selectParent(choice){
      relation.selected=choice;
      mappings.replaceChildren();
      if(choice){
        choice.columns=[];
        choice.parent.pk.forEach((key,i)=>{
          const label=traceElement('label',choice.parent.name+'.'+key.name+' ← '+choice.child.name);
          const select=traceElement('select','');
          select.add(new Option('Выберите поле FK',''));
          const fields=choice.fields[i];
          for(const field of fields)select.add(new Option(field.name,field.name));
          const suggested=choice.mapping?.[i]??key.name;
          select.value=fields.some(field=>field.name===suggested)?suggested:'';
          choice.columns[i]=fields.find(field=>field.name===select.value);
          select.onchange=()=>{
            choice.columns[i]=fields.find(field=>field.name===select.value);
            preview();
          };
          label.append(select);
          mappings.append(label);
        });
      }
    }
    if(relation.choices.length>1){
      const direction=traceElement('select','');
      direction.setAttribute('aria-label','Родительская таблица для '+relation.name);
      direction.add(new Option('Выберите родительскую таблицу',''));
      relation.choices.forEach((choice,i)=>direction.add(new Option(choice.parent.name,String(i))));
      direction.onchange=()=>{
        selectParent(relation.choices[direction.value]);
        preview();
      };
      group.append(direction);
      const mapped=relation.choices.findIndex(choice=>choice.mapping);
      if(mapped>=0){
        direction.value=String(mapped);
        selectParent(relation.choices[mapped]);
      }
    }else selectParent(relation.choices[0]);
    group.append(mappings);
    options.append(group);
  }
  preview();
  $('sqlSave').onclick=()=>download(current.name+'.sql',$('sqlPreview').value,'application/sql;charset=utf-8');
  $('sqlDialog').showModal();
}
