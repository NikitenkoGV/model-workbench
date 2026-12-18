'use strict';
// The driver and connection secret are chosen locally, never read from a project.
const connectors={
  pg:['psycopg[binary]','PostgreSQL URI или строка libpq с именем БД'],
  mysql:['mysql-connector-python','JSON с host, user, password, database и настройками TLS'],
  sqlite:['','Файл SQLite, например C:/Data/orders.db'],
  duckdb:['duckdb','Путь к файлу DuckDB'],
  odbc:['pyodbc','Строка ODBC, например DSN=Orders. Нужен системный драйвер СУБД.'],
  oracle:['oracledb','JSON с user, password и dsn'],
  mongo:['pymongo','MongoDB URI с именем базы'],
  redis:['redis','URI redis:// или rediss://'],
  clickhouse:['clickhouse-connect','JSON с host, username, password, database, secure'],
  bigquery:['google-cloud-bigquery','project.dataset и локальная авторизация Google'],
  dynamo:['boto3','Регион AWS и локальная авторизация AWS'],
  neo4j:['neo4j','JSON с uri, user, password и database'],
  search:['','HTTPS URL кластера. Токен через MWB_AUTH, например ApiKey …'],
  http:['','HTTPS URL сервиса. Заголовок Authorization через MWB_AUTH'],
  cql:['cassandra-driver','JSON с contact_points, keyspace, user, password и при необходимости ca'],
  keyspaces:['boto3','JSON с region и keyspace, локальная авторизация AWS'],
  spanner:['google-cloud-spanner','project/instance/database и локальная авторизация Google'],
  ydb:['ydb','JSON с endpoint и database, авторизация YDB через окружение'],
  firestore:['google-cloud-firestore','ID проекта и локальная авторизация Google'],
  memcached:['pymemcache','host:port в доверенной сети'],
  cosmos:['azure-cosmos','JSON с url, key и database'],
  arangodb:['python-arango','JSON с hosts, database, username и password'],
  couchbase:['couchbase','JSON с uri, user, password, bucket и scope'],
  couchdb:['','HTTPS URL сервера, Basic-авторизация через MWB_AUTH'],
  tarantool:['tarantool','JSON с host, port, user и password'],
  aerospike:['aerospike','JSON с host, port и при необходимости user, password'],
  bigtable:['google-cloud-bigtable','project/instance и локальная авторизация Google'],
  hbase:['happybase','JSON с host и port сервера Thrift в доверенной сети'],
  qdrant:['qdrant-client','JSON с url и при необходимости api_key'],
  pinecone:['pinecone','JSON с api_key, cloud и region'],
  milvus:['pymilvus','JSON с uri, token и db_name'],
  weaviate:['weaviate-client>=4.16','JSON с url и api_key для Weaviate Cloud'],
  custom:['','HTTPS URL для проверки доступности. Заголовок Authorization через MWB_AUTH']
};
const driverAliases={
  documentdb:'mongo',valkey:'redis',scylla:'cql',cassandra:'cql',elasticsearch:'search',opensearch:'search',
  greenplum:'pg',arenadata:'pg',questdb:'pg',doris:'mysql',starrocks:'mysql'
};
// Read-only service probes for stores without a supported creation operation.
const probePaths={
  etcd:'/health',neptune:'/status',solr:'/solr/admin/info/system',
  influxdb:'/health',prometheus:'/-/ready'
};
function connectionPlan(key,commands,mode='ddl'){
  const dialect=dialectOf(key);
  const driver=driverAliases[key]||(Object.hasOwn(probePaths,key)?'http':Object.hasOwn(connectors,dialect)?dialect:'odbc');
  const [packageName,hint]=connectors[driver];
  return {key,driver,packageName,hint,mode,commands,path:probePaths[key]||''};
}
function storagePlan(data,dimension=768){
  const key=data.database,profile=databaseProfiles[key];
  const types=databaseTypes(key==='custom'&&current.data.database==='custom'?activeProfile():profile);
  const names=new Set();
  const objects=data.nodes.map(node=>{
    const [title,...lines]=node.label.split('\n'),name=title.trim();
    const fields=lines.filter(line=>line.trim()).map(parseTableField);
    if(!name||names.has(name)||!fields.length)throw Error('Проверьте имена и поля объектов.');
    names.add(name);
    const used=new Set();
    for(const f of fields){
      if(!f.name||used.has(f.name)||!types.includes(f.type))throw Error(name+' — проверьте имя и тип поля «'+f.name+'».');
      used.add(f.name);
    }
    return {name,fields};
  });
  if(!objects.length)throw Error('Добавьте объект на схему.');
  const make=(mode,fn)=>connectionPlan(key,objects.map(fn),mode);
  if(['mongo','documentdb'].includes(key))return make('collections',({name,fields})=>{
    if(key==='documentdb')return {create:name};
    return {create:name,validator:{$jsonSchema:{bsonType:'object',properties:Object.fromEntries(fields.map(f=>[f.name,{bsonType:f.type}]))}}};
  });
  if(['elasticsearch','opensearch'].includes(key))return make('indices',({name,fields})=>{
    if(!/^[a-z0-9][a-z0-9_-]*$/.test(name))throw Error('Для индекса используйте строчные латинские буквы и цифры.');
    if(fields.some(f=>f.type.includes('vector')))throw Error('Векторный индекс требует явной размерности. Используйте словарь JSON.');
    return {index:name,mappings:{properties:Object.fromEntries(fields.map(f=>[f.name,{type:f.type}]))}};
  });
  if(key==='dynamo')return make('tables',({name,fields:[f]})=>{
    if(!['S','N','B'].includes(f.type))throw Error('Для ключа раздела нужно первое поле типа S, N или B.');
    return {TableName:name,KeySchema:[{AttributeName:f.name,KeyType:'HASH'}],AttributeDefinitions:[{AttributeName:f.name,AttributeType:f.type}],BillingMode:'PAY_PER_REQUEST'};
  });
  if(key==='keyspaces')return make('tables',({name,fields})=>({
    tableName:name,schemaDefinition:{allColumns:fields.map(f=>({name:f.name,type:f.type})),partitionKeys:[{name:fields[0].name}]}
  }));
  if(profile.family==='vector'){
    if(!Number.isInteger(dimension)||dimension<1||dimension>65536)throw Error('Размерность должна быть целым числом от 1 до 65536.');
    const vectors=objects.filter(o=>o.fields.some(f=>/vector/i.test(f.type)));
    if(!vectors.length)return connectionPlan(key,objects,'inspect');
    return connectionPlan(key,vectors.map(o=>{
      const fields=o.fields.filter(f=>/vector/i.test(f.type));
      if(fields.length!==1)throw Error('Поддерживается одно векторное поле на коллекцию.');
      if(key==='pinecone'&&!/^[a-z0-9][a-z0-9-]*$/.test(o.name))throw Error('Для Pinecone используйте строчные латинские буквы, цифры и дефис.');
      const name=key==='weaviate'?o.name[0].toUpperCase()+o.name.slice(1):o.name;
      return key==='weaviate'?{name,selfProvided:true}:{name,dimension,metric:'cosine',...(key==='milvus'?{vectorField:fields[0].name}:{})};
    }),'vectors');
  }
  if(['couchdb','arangodb','couchbase','cosmos','bigtable','hbase'].includes(key))return make('containers',o=>{
    if(key==='couchdb'&&!/^[a-z][a-z0-9_-]*$/.test(o.name))throw Error('Для CouchDB используйте строчные латинские буквы и цифры.');
    if(key==='cosmos')return {name:o.name,partitionKey:'/'+o.fields[0].name};
    if(['bigtable','hbase'].includes(key))return {name:o.name,columnFamily:'data'};
    return {name:o.name};
  });
  const cql=['cassandra','scylla'].includes(key);
  if(!cql&&key!=='neo4j'&&profile.family!=='analytics'&& !['questdb','spanner','ydb'].includes(key))
    return connectionPlan(key,objects,'inspect');
  return make('ddl',({name,fields})=>{
    const quote=s=>{
      if(!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(s))throw Error('Проверьте имя «'+s+'». Используйте буквы, цифры и подчёркивания.');
      const q=['greenplum','arenadata','vertica','teradata','questdb'].includes(key)||cql?'"':'`';
      return q+s+q;
    };
    const first=quote(fields[0].name);
    if(key==='neo4j')return 'CREATE INDEX FOR (n:'+quote(name)+') ON (n.'+first+')';
    const columns=fields.map((f,i)=>'  '+quote(f.name)+' '+f.type+
      (i===0&&cql?' PRIMARY KEY':i===0&&key==='spanner'?' NOT NULL':''));
    if(key==='ydb')columns.push('  PRIMARY KEY ('+first+')');
    const suffix=key==='clickhouse'?' ENGINE = MergeTree ORDER BY tuple()':
      key==='spanner'?' PRIMARY KEY ('+first+')':['doris','starrocks'].includes(key)?' DISTRIBUTED BY HASH('+first+') BUCKETS 8':'';
    return 'CREATE TABLE '+quote(name)+' (\n'+columns.join(',\n')+'\n)'+suffix;
  });
}
function planText(plan){
  return plan.mode==='ddl'?plan.commands.join(';\n\n')+';\n':JSON.stringify(plan.commands,null,2);
}

const bridgeToken=(()=>{
  if(location.hostname!=='127.0.0.1'||location.protocol!=='http:')return '';
  if(location.hash.startsWith('#connect=')){
    sessionStorage.setItem('mwb-token',location.hash.slice(9));
    history.replaceState(null,'',location.pathname);
  }
  return sessionStorage.getItem('mwb-token');
})();
async function sendPlan(path,body){
  const res=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Workbench':bridgeToken},body:JSON.stringify(body)});
  if(!res.ok)throw Error('Перейдите по ссылке из окна start.py и повторите проверку.');
  const result=await res.json();
  if(result.error)throw Error(result.error);
  return result;
}
function pythonCode(plan){
  const payload=JSON.stringify(JSON.stringify(plan,null,2));
  return '# '+plan.key+' · '+(plan.packageName?'py -m pip install "'+plan.packageName+'"':'Python 3.10+')+'\n'+deploySource+
    "\nPLAN = json.loads("+payload+")\nif __name__ == '__main__':\n    try:\n        main(PLAN)\n    except Exception as exc:\n        sys.exit(failure(exc))\n";

}
let deployRevision=0;
function setupDeployment(plan){
  const rev=++deployRevision;
  const panel=$('dbPanel'),test=$('dbTest'),apply=$('dbApply'),confirm=$('dbConfirm'),status=$('dbStatus');
  panel.hidden=!plan;
  if(!plan)return;
  const readOnly=plan.mode==='inspect';
  const compare=$('dbCompare'),diff=$('dbDiff');
  compare.hidden=!plan.schema;
  const dialect=dialectOf(plan.key);
  const wrapped=['pg','duckdb','sqlite'].includes(dialect);
  compare.disabled=!bridgeToken;
  diff.hidden=true;
  let ticket,migrating=false;
  const http=['http','custom'].includes(plan.driver);
  $('dbHeading').textContent=http?'Проверить HTTP-сервис':readOnly?'Проверить подключение':'Подключение и создание объектов';
  let hint=plan.hint;
  if(plan.schema){
    if(dialect==='mssql')hint='ODBC Driver for SQL Server · строка подключения DSN=Orders. Сравнение в схеме пользователя по умолчанию.';
    if(dialect==='db2')hint='IBM Db2 LUW · драйвер IBM CLI/ODBC. Пример подключения DSN=Orders. Сравнение в текущей схеме.';
    hint+=' Для существующей базы нажмите «Сравнить с базой». Верхний скрипт создаёт полную схему, ниже появится отдельный план миграции.';
    if(!wrapped)hint+=' Сервер может фиксировать DDL по частям. Сделайте резервную копию и проверьте текущую схему.';
    if(plan.driver==='odbc'&&!['db2','mssql'].includes(dialect))hint+=' Для сравнения нужен драйвер с поддержкой метаданных таблиц и ключей.';
    if(['redshift','snowflake'].includes(dialect))hint+=' Проверяйте целостность ключей при загрузке данных.';
  }else if(readOnly){
    if(http)hint+=' · GET '+(plan.path||'/')+'. Проверяется только HTTP-ответ.';
    hint+=' Модель служит описанием данных. Запись отключена.';
  }else hint+=' Только создание. При совпадении имён возможна ошибка. Некоторые СУБД применяют команды частично.';
  $('dbHint').textContent=hint+(readOnly?'':' Облачные ресурсы могут быть платными.');
  $('dbInstructions').textContent=(plan.packageName?'py -m pip install "'+plan.packageName+'"\n':'')+'py start.py --profile '+plan.key;
  $('dbPython').onclick=()=>download('deploy_'+plan.key+'.py',pythonCode(plan),'text/plain;charset=utf-8');
  $('dbConfirmRow').hidden=apply.hidden=true;
  confirm.checked=false;
  test.disabled=!bridgeToken;
  apply.disabled=true;
  status.textContent=bridgeToken?'Проверьте соединение перед запуском.':'Для запуска из редактора откройте его через start.py. Можно скачать скрипт отдельно.';
  confirm.onchange=()=>apply.disabled=!confirm.checked||!ticket;
  test.onclick=()=>inspect(false);
  compare.onclick=()=>inspect(true);
  async function inspect(migration){
    migrating=migration;
    diff.hidden=true;
    compare.disabled=true;
    ticket=null;
    confirm.checked=false;
    $('dbConfirmRow').hidden=apply.hidden=apply.disabled=test.disabled=true;
    status.textContent=migration?'Сравниваем структуру…':'Проверка…';
    try{
      const answer=await sendPlan(migration?'compare':'check',{plan});
      if(rev!==deployRevision)return;
      ticket=answer.ticket;
      status.textContent=(http?'HTTP-сервис ответил · ':'Подключение проверено · ')+answer.label;
      if(migration){
        diff.hidden=false;
        const {commands,notes}=answer;
        $('diffTitle').textContent=commands.length?'Команд для добавления · '+commands.length:
          notes.length?'Нет автоматических изменений':'По проверенным параметрам различий нет';
        $('diffSql').hidden=$('diffDownload').hidden=!commands.length;
        const body=commands.join(';\n\n')+';\n';
        const script=commands.length?(wrapped?'BEGIN;\n\n'+body+'\nCOMMIT;\n':body):'';
        $('diffSql').value=script;
        $('diffDownload').onclick=()=>download(current.name+'.migration.sql',script,'application/sql');
        $('diffReview').hidden=!notes.length;
        $('diffReview').open=true;
        $('diffCount').textContent='На ручную проверку · '+notes.length;
        $('diffNotes').replaceChildren(...notes.map(n=>traceElement('li',n)));
        status.textContent='Сравнение · '+answer.label+' · таблиц в базе '+answer.tables;
      }
      $('dbConfirmRow').hidden=apply.hidden=readOnly||!ticket;
      apply.textContent=migration?'Применить миграцию':'Выполнить команды';
      $('dbConsent').textContent=(migration?'Применить добавления в ':'Создать объекты в ')+answer.label+' · команд '+(answer.commands||plan.commands).length;
    }catch(error){if(rev===deployRevision)status.textContent=error.message}
    finally{if(rev===deployRevision)test.disabled=compare.disabled=false}
  };
  apply.onclick=async()=>{
    if(!ticket||!confirm.checked)return;
    const token=ticket;
    ticket=null;
    compare.disabled=test.disabled=apply.disabled=true;
    $('dbConfirmRow').hidden=true;
    status.textContent='Выполнение…';
    try{
      const answer=await sendPlan('apply',{ticket:token});
      if(rev===deployRevision){
        diff.hidden=true;
        status.textContent=migrating?'Миграция выполнена · '+answer.count+'. Можно повторить сравнение.':'Команды отправлены · '+answer.count+'. Проверьте объекты в базе.';
      }
    }catch(error){
      if(rev===deployRevision){
        diff.hidden=true;
        status.textContent=error.message+' Перед повтором проверьте состояние базы.';
      }
    }
    finally{if(rev===deployRevision){test.disabled=compare.disabled=false;apply.hidden=true}}
  };
}
