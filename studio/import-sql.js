'use strict';

// Parse the structural DDL subset locally. Only validated model data reaches the graph.
function importDDL(source,database){
  const tokens=[];
  const lexer=/\s+|--[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[(?:[^\]]|\]\])*\]|[\p{L}\p{N}_$]+|[(),;]|./gu;
  let line=1;
  for(const [text] of source.matchAll(lexer)){
    if(!/^\s|^--|^\/\*/.test(text))tokens.push({text,line});
    line+=text.split('\n').length-1;
  }
  let pos=0;
  const tables=new Map(),foreign=[];
  const peek=()=>tokens[pos]?.text||'';
  function fail(message){
    throw Error('Строка '+(tokens[pos]?.line||line)+' — '+message);
  }
  function take(word){
    if(peek().toUpperCase()!==word)return false;
    pos++;
    return true;
  }
  function expect(word){
    if(!take(word))fail('ожидается «'+word+'», получено «'+peek()+'».');
  }
  function identifier(){
    const token=peek();
    let name=token;
    if(/^["`\[]/.test(token)&&token.length>=2){
      const quote=token.at(-1);
      name=token.slice(1,-1).replaceAll(quote+quote,quote);
    }else{
      if(!/^[\p{L}_][\p{L}\p{N}_$]*$/u.test(token))fail('ожидается имя таблицы или поля.');
      if(dialectOf(database)==='pg')name=name.toLowerCase();
      if(['oracle','db2','snowflake','h2','hana','firebird'].includes(dialectOf(database)))name=name.toUpperCase();
    }
    if(!name||name!==name.trim()||/[\r\n:\0]/.test(name)||/^(PK|FK|PK, FK)\s/.test(name))fail('имя не представимо в модели.');
    pos++;
    return name;
  }
  function columns(){
    expect('(');
    const names=[identifier()];
    while(take(','))names.push(identifier());
    expect(')');
    if(new Set(names).size!==names.length)fail('поле в ключе указано дважды.');
    return names;
  }
  function primary(table,names){
    if(table.pk.length)fail('повторный PRIMARY KEY в '+table.name);
    table.pk=names;
  }
  function reference(table,names){
    const target=identifier();
    foreign.push({table,names,target,keys:peek()==='('?columns():null});
  }
  function definition(table,alter){
    if(take('CONSTRAINT'))identifier();
    if(take('PRIMARY')){
      expect('KEY');
      primary(table,columns());
    }else if(take('UNIQUE')){
      table.unique.push(columns());
    }else if(take('FOREIGN')){
      expect('KEY');
      const names=columns();
      expect('REFERENCES');
      reference(table,names);
    }else{
      if(alter)fail('после ADD ожидается ограничение ключа.');
      const name=identifier();
      if(table.fields.has(name))fail('поле '+name+' уже есть в '+table.name);
      const start=pos;
      while(peek()&&![';',',',')','PRIMARY','UNIQUE','REFERENCES','NOT','NULL','CONSTRAINT'].includes(peek().toUpperCase())){
        if(take('(')){
          while(peek()&&peek()!==')'&&peek()!==';')pos++;
          expect(')');
        }else pos++;
      }
      const raw=tokens.slice(start,pos).map(t=>t.text).join(' ').replace(/\s*([(),])\s*/g,'$1');
      const type=physicalType(raw,database);
      if(!type)fail('поле '+table.name+'.'+name+' — проверьте тип или дополнительные параметры «'+raw+'».');
      table.fields.set(name,type);
      while(peek()!==','&&peek()!==')'){
        if(take('CONSTRAINT'))identifier();
        if(take('PRIMARY')){expect('KEY');primary(table,[name])}
        else if(take('NOT')){expect('NULL');table.required.add(name)}
        else if(take('UNIQUE'))table.unique.push([name]);
        else if(take('REFERENCES'))reference(table,[name]);
        else if(!take('NULL'))fail('неподдерживаемая часть определения «'+peek()+'».');
      }
    }
  }
  while(peek()){
    if(take(';'))continue;
    if(take('CREATE')){
      expect('TABLE');
      if(take('IF')){expect('NOT');expect('EXISTS')}
      const name=identifier();
      if(tables.has(name))fail('повторяется таблица '+name);
      const table={name,id:freshId(),fields:new Map(),pk:[],unique:[],required:new Set(),fk:new Set()};
      tables.set(name,table);
      expect('(');
      do{definition(table,false)}while(take(','));
      expect(')');
    }else if(take('ALTER')){
      expect('TABLE');
      const name=identifier();
      const table=tables.get(name);
      if(!table)fail('сначала создайте таблицу '+name);
      expect('ADD');
      definition(table,true);
    }else if(!take('BEGIN')&&!take('COMMIT')){
      fail('поддерживаются CREATE TABLE и ALTER TABLE … ADD. Получено «'+peek()+'».');
    }
    if(peek())expect(';');
  }
  if(!tables.size)throw Error('Добавьте хотя бы одну таблицу CREATE TABLE.');
  const edges=[];
  for(const table of tables.values()){
    const keys=[...table.pk,...table.unique.flat()];
    if(!table.fields.size||keys.some(name=>!table.fields.has(name)))throw Error('Проверьте поля и ключи таблицы '+table.name);
    table.pk.forEach(name=>table.required.add(name));
  }
  for(const {table,names,target,keys} of foreign){
    const parent=tables.get(target);
    if(!parent)throw Error('Не найдена родительская таблица '+target);
    const referenced=keys||parent.pk;
    if(referenced.length!==names.length||parent.pk.length!==names.length||
       parent.pk.some(key=>!referenced.includes(key)))throw Error('Связь '+table.name+' → '+target+' должна ссылаться на полный первичный ключ.');
    const mapping=parent.pk.map(key=>{
      const name=names[referenced.indexOf(key)];
      if(table.fields.get(name)!==parent.fields.get(key))throw Error('Проверьте поле '+table.name+'.'+name+' и тип '+target+'.'+key);
      table.fk.add(name);
      return name;
    });
    const unique=[table.pk,...table.unique].some(key=>key.length===names.length&&key.every(k=>names.includes(k)));
    const required=names.every(name=>table.required.has(name));
    edges.push({id:freshId(),from:parent.id,to:table.id,type:unique?'oneOne':'oneZeroMany',
      label:names.join(', '),mapping,meta:{sourceRange:required?'one':'zeroOne',targetRange:unique?'zeroOne':'zeroMany'}});
  }
  const nodes=[];
  const width=Math.ceil(Math.sqrt(tables.size));
  let y=40,rowHeight=0;
  for(const table of tables.values()){
    const fields=[...table.pk,...[...table.fields.keys()].filter(name=>!table.pk.includes(name))];
    const label=[table.name,...fields.map(name=>{
      const key=[table.pk.includes(name)?'PK':'',table.fk.has(name)?'FK':''].filter(Boolean).join(', ');
      return (key?key+' ':'')+name+': '+table.fields.get(name);
    })].join('\n');
    const column=nodes.length%width;
    if(!column&&nodes.length){y+=rowHeight+100;rowHeight=0}
    const h=50+fields.length*22;
    rowHeight=Math.max(rowHeight,h);
    nodes.push({id:table.id,type:'table',label,x:40+column*420,y,w:300,h,
      constraints:{required:[...table.required].filter(name=>!table.pk.includes(name)),unique:table.unique}});
  }
  return {database,nodes,edges};
}

function showImportSql(text='',name='Импорт SQL'){
  $('importDatabase').value=databaseProfiles[$('database').value].family?'pg':$('database').value;
  $('importName').value=name;
  $('importSource').value=text;
  $('importDialog').showModal();
  validateImport();
  $('importSource').focus();
}

function validateImport(){
  const source=$('importSource').value;
  const summary=$('importSummary');
  const create=$('importCreate');
  create.disabled=true;
  summary.classList.remove('trace-broken');
  if(!source.trim()){
    summary.textContent='Вставьте SQL или откройте файл .sql.';
    return;
  }
  try{
    const data=importDDL(source,$('importDatabase').value);
    checkGraph('crow',data);
    const model=prepareSql(data);
    if(model.errors.length)throw Error(model.errors.join(' '));
    const count=data.nodes.reduce((total,node)=>total+node.label.split('\n').length-1,0);
    summary.textContent='Таблиц '+data.nodes.length+' · Полей '+count+' · Связей '+data.edges.length;
    create.disabled=false;
    create.onclick=()=>{
      create.disabled=true;
      const title=$('importName').value.trim()||'Импорт SQL';
      enqueue(async()=>{
        try{
          await mount(doc('crow',title,data));
          $('importDialog').close();
          document.body.classList.remove('library-open');
        }finally{create.disabled=false}
      });
    };
  }catch(error){
    summary.classList.add('trace-broken');
    summary.textContent=error.message;
  }
}

function setupSqlImport(){
  fillDatabaseSelect($('importDatabase'));
  $('openImport').onclick=()=>showImportSql();
  $('importClose').onclick=()=>$('importDialog').close();
  $('importSource').oninput=validateImport;
  $('importDatabase').onchange=validateImport;
  $('importBrowse').onclick=()=>$('sqlFile').click();
  $('sqlFile').onchange=async event=>{
    const file=event.target.files[0];
    event.target.value='';
    if(!file)return;
    try{
      const text=await file.text();
      if(!$('importDialog').open)return;
      $('importName').value=file.name.replace(/\.sql$/i,'');
      $('importSource').value=text;
      validateImport();
    }catch{
      $('importSummary').textContent='Не удалось прочитать файл.';
    }
  };
}
