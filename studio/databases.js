'use strict';

// Service variants share the portable DDL subset of their selected engine.
function addSqlFamily(dialect,variants){
  for(const [key,name] of Object.entries(variants)){
    databaseProfiles[key]={...databaseProfiles[dialect],name,dialect};
  }
}
addSqlFamily('pg',{
  pgpro:'Postgres Pro',aurorapg:'Amazon Aurora PostgreSQL',rdspg:'Amazon RDS for PostgreSQL',
  azurepg:'Azure Database for PostgreSQL',cloudpg:'Cloud SQL for PostgreSQL',
  alloydb:'Google AlloyDB',yandexpg:'Yandex Managed PostgreSQL',neon:'Neon',
  supabase:'Supabase PostgreSQL',timescale:'TimescaleDB',yugabyte:'YugabyteDB · YSQL',
  cockroach:'CockroachDB',edb:'EDB Postgres Advanced Server'
});
addSqlFamily('mysql',{
  mariadb:'MariaDB',percona:'Percona Server for MySQL',tidb:'TiDB',
  auroramysql:'Amazon Aurora MySQL',rdsmysql:'Amazon RDS for MySQL',
  cloudmysql:'Cloud SQL for MySQL',azuremysql:'Azure Database for MySQL',
  yandexmysql:'Yandex Managed MySQL',oceanbase:'OceanBase · MySQL'
});
addSqlFamily('mssql',{
  azuresql:'Azure SQL Database',azuremi:'Azure SQL Managed Instance',
  rdssql:'Amazon RDS for SQL Server',cloudsqlserver:'Cloud SQL for SQL Server'
});
addSqlFamily('oracle',{rdsoracle:'Amazon RDS for Oracle',oracleautonomous:'Oracle Autonomous Database'});
addSqlFamily('db2',{rdsdb2:'Amazon RDS for Db2'});

const informational='Ключи описывают логические связи. Проверяйте целостность данных при загрузке.';
Object.assign(databaseProfiles,{
  sqlite:{name:'SQLite',id:'integer',count:'integer',price:'numeric',nameType:'text',time:'text',flag:'integer',
    extra:['real','blob','date','datetime','boolean','int','bigint'],inline:true,
    note:'Даты хранятся как текст. Включите PRAGMA foreign_keys = ON для соединения.'},
  duckdb:{name:'DuckDB',id:'bigint',count:'integer',price:'decimal(12,2)',nameType:'varchar',time:'timestamp',flag:'boolean',
    extra:['int','smallint','date','time','uuid','json','blob','double','float'],inline:true},
  h2:{name:'H2',id:'bigint',count:'integer',price:'decimal(12,2)',nameType:'varchar(255)',time:'timestamp',flag:'boolean',
    extra:['int','date','time','uuid','blob','clob','smallint']},
  firebird:{name:'Firebird 3+',id:'bigint',count:'integer',price:'decimal(12,2)',nameType:'varchar(255)',time:'timestamp',flag:'boolean',
    extra:['smallint','date','time','blob','float']},
  hana:{name:'SAP HANA',id:'bigint',count:'integer',price:'decimal(12,2)',nameType:'nvarchar(255)',time:'timestamp',flag:'boolean',
    extra:['tinyint','smallint','date','time','seconddate','nclob','blob','double']},
  redshift:{name:'Amazon Redshift',id:'bigint',count:'integer',price:'decimal(12,2)',nameType:'varchar(255)',time:'timestamp',flag:'boolean',
    extra:['smallint','date','time','super','real','double precision'],note:informational},
  snowflake:{name:'Snowflake',id:'number(19)',count:'number(10)',price:'number(12,2)',nameType:'varchar(255)',time:'timestamp_ntz',flag:'boolean',
    extra:['bigint','integer','string','date','time','timestamp','variant','object','array','binary'],note:informational}
});

function dialectOf(key){
  return databaseProfiles[key].dialect||key;
}

// These are conceptual models. The field types describe the selected store;
// edges are logical references or access paths, never relational constraints.
const storageFamilies={
  distributed:{group:'Распределённые SQL',unit:'Таблица',example:['customers','customer_id name email','orders','order_id customer_id total_amount created_at','по customer_id']},
  document:{group:'Документы',unit:'Коллекция',types:['string','number','number','string','timestamp','boolean','object','array'],
    example:['customers','customer_id name email','orders','order_id customer_id items total_amount created_at','заказы клиента']},
  kv:{group:'Ключи и значения',unit:'Набор ключей',types:['string','integer','decimal','string','timestamp','boolean','hash','list','set'],
    example:['session','session_id customer_id expires_at','cart','customer_id items updated_at','корзина клиента']},
  wide:{group:'Семейства столбцов',unit:'Таблица запросов',types:['uuid','int','decimal','text','timestamp','boolean','bigint','date','blob'],
    example:['orders_by_customer','customer_id created_at order_id total_amount','items_by_order','order_id product_id quantity','по order_id']},
  graph:{group:'Графы',unit:'Тип узла',types:['string','integer','float','string','datetime','boolean','list'],
    example:['Customer','customer_id name','Order','order_id total_amount created_at','PLACED']},
  search:{group:'Поисковые индексы',unit:'Индекс',types:['keyword','integer','double','text','date','boolean','long','object','nested','dense_vector'],
    example:['products','product_id name description price','reviews','review_id product_id rating comment','по product_id']},
  analytics:{group:'Аналитика',unit:'Таблица',types:['bigint','integer','decimal(12,2)','varchar','timestamp','boolean','date','double'],
    example:['dim_products','product_id name category','fact_sales','order_id product_id quantity total_amount created_at','по product_id']},
  time:{group:'Временные ряды',unit:'Ряд',types:['string','integer','float','string','timestamp','boolean'],
    example:['devices','device_id location','measurements','device_id recorded_at temperature','по device_id']},
  vector:{group:'Векторный поиск',unit:'Коллекция',types:['string','integer','float','string','timestamp','boolean','vector'],
    example:['documents','document_id title','chunks','document_id chunk_id content embedding','фрагменты документа']}
};
function addStore(key,name,family,types){
  const base=storageFamilies[family];
  const [id,count,price,nameType,time,flag,...extra]=types||base.types;
  databaseProfiles[key]={...base,name,family,id,count,price,nameType,time,flag,extra};
}
const bson=['ObjectId','int','decimal','string','date','bool','object','array','long','binData'];
addStore('mongo','MongoDB','document',bson);
addStore('documentdb','Amazon DocumentDB','document',bson);
addStore('couchbase','Couchbase','document');
addStore('couchdb','Apache CouchDB','document');
addStore('cosmos','Azure Cosmos DB · NoSQL','document');
addStore('firestore','Cloud Firestore','document',['string','integer','double','string','timestamp','boolean','map','array','reference','bytes']);
addStore('dynamo','Amazon DynamoDB','document',['S','N','N','S','S','BOOL','M','L','B','SS','NS']);
addStore('redis','Redis','kv',['string','integer','float','string','timestamp','boolean','hash','list','set','zset','stream']);
addStore('valkey','Valkey','kv');
addStore('tarantool','Tarantool','kv',['unsigned','integer','decimal','string','datetime','boolean','array','map','uuid']);
addStore('aerospike','Aerospike','kv');
addStore('memcached','Memcached','kv',['string','string','string','string','string','string','bytes']);
addStore('etcd','etcd','kv',['bytes','bytes','bytes','bytes','bytes','bytes']);
addStore('cassandra','Apache Cassandra','wide');
addStore('scylla','ScyllaDB','wide');
addStore('keyspaces','Amazon Keyspaces','wide');
addStore('hbase','Apache HBase','wide',['bytes','bytes','bytes','bytes','bytes','bytes']);
addStore('bigtable','Google Cloud Bigtable','wide',['bytes','bytes','bytes','bytes','bytes','bytes']);
addStore('neo4j','Neo4j','graph');
addStore('neptune','Amazon Neptune','graph');
addStore('arangodb','ArangoDB','graph');
addStore('elasticsearch','Elasticsearch','search');
addStore('opensearch','OpenSearch','search',['keyword','integer','double','text','date','boolean','long','object','nested','knn_vector']);
addStore('solr','Apache Solr','search',['string','pint','pdouble','text_general','pdate','boolean','plong']);
addStore('clickhouse','ClickHouse','analytics',['UInt64','UInt32','Decimal(12,2)','String','DateTime','Bool','Date','UUID','Float64','Int64']);
addStore('bigquery','Google BigQuery','analytics',['INT64','INT64','NUMERIC','STRING','TIMESTAMP','BOOL','DATE','FLOAT64','JSON','BYTES']);
addStore('databricks','Databricks SQL','analytics',['bigint','int','decimal(12,2)','string','timestamp','boolean','date','double','binary']);
addStore('hive','Apache Hive','analytics',['bigint','int','decimal(12,2)','string','timestamp','boolean','date','double','binary']);
addStore('greenplum','Greenplum','analytics');
addStore('arenadata','Arenadata DB','analytics');
addStore('vertica','Vertica','analytics');
addStore('teradata','Teradata','analytics',['bigint','integer','decimal(12,2)','varchar(255)','timestamp','byteint','date','float']);
addStore('doris','Apache Doris','analytics',['bigint','int','decimal(12,2)','string','datetime','boolean','date','double']);
addStore('starrocks','StarRocks','analytics',['bigint','int','decimal(12,2)','string','datetime','boolean','date','double']);
addStore('influxdb','InfluxDB','time');
addStore('questdb','QuestDB','time',['symbol','int','double','string','timestamp','boolean','long','date']);
addStore('prometheus','Prometheus','time',['label','float64','float64','label','timestamp','label','histogram']);
addStore('qdrant','Qdrant','vector',['uuid','integer','float','keyword','datetime','bool','text','vector']);
addStore('milvus','Milvus','vector',['Int64','Int32','Double','VarChar','Int64','Bool','FloatVector','JSON']);
addStore('pinecone','Pinecone','vector',['string','number','number','string','string','boolean','vector']);
addStore('weaviate','Weaviate','vector',['uuid','int','number','text','date','boolean','vector']);
addStore('ydb','YDB','distributed',['Uint64','Int32','Decimal(12,2)','Utf8','Timestamp','Bool','Date','String','Json']);
addStore('spanner','Google Cloud Spanner','distributed',['INT64','INT64','NUMERIC','STRING(MAX)','TIMESTAMP','BOOL','DATE','BYTES(MAX)']);

function profileGroup(profile){
  if(profile.group)return profile.group;
  if(profile.dialect)return databaseProfiles[profile.dialect].name+' · совместимые профили';
  return 'SQL';
}
function fillDatabaseSelect(select,storage=false){
  const groups=new Map();
  for(const [key,profile] of Object.entries(databaseProfiles)){
    if(Boolean(profile.family)!==storage)continue;
    const label=profileGroup(profile);
    if(!groups.has(label)){
      const group=document.createElement('optgroup');
      group.label=label;
      groups.set(label,group);
    }
    groups.get(label).append(new Option(profile.name,key));
  }
  select.replaceChildren(...groups.values());
}

function storeLabel(profile,slot,title){
  const index=Number(slot)*2;
  const attributes=profile.example[index+1].split(' ');
  return [title,...attributes.map(name=>name+': '+inferType(name,profile))].join('\n');
}
function storeExample(database){
  const profile=databaseProfiles[database];
  const [first,,second,,label]=profile.example;
  const sheet=templateSheet('storage',[
    ['first','table',storeLabel(profile,0,first),50,85,{},275,165],
    ['second','table',storeLabel(profile,1,second),500,85,{},275,165]
  ],[['first','second','assoc',label]]);
  return {...sheet,database};
}
function openDatabaseCatalog(){
  $('databaseSearch').value='';
  $('databaseGroup').value='';
  renderDatabases();
  $('databaseDialog').showModal();
  $('databaseSearch').focus();
}
function renderDatabases(){
  const group=$('databaseGroup').value;
  const query=$('databaseSearch').value.trim().toLocaleLowerCase();
  const list=$('databaseResults');
  list.replaceChildren();
  for(const [key,profile] of Object.entries(databaseProfiles)){
    const category=profileGroup(profile);
    const types=databaseTypes(profile).join(', ');
    if(group&&category!==group)continue;
    if(![profile.name,category,types,key].join(' ').toLocaleLowerCase().includes(query))continue;
    const button=traceButton('',()=>{
      $('notation').value=profile.family?'storage':'crow';
      showDatabaseChoice();
      $('database').value=key;
      $('databaseDialog').close();
      create(key!=='custom');
      if(key==='custom')enqueue(configureCustom);
    });
    const info=profile.family&&key!=='custom'?storagePlan(storeExample(key)):connectionPlan(key,[],key==='custom'?'inspect':'ddl');
    const capability=info.mode==='inspect'?(['http','custom'].includes(info.driver)?'Проверка HTTP':'Подключение без записи'):
      info.mode==='ddl'?(info.driver==='neo4j'?'Cypher':info.driver==='cql'?'CQL':'SQL')+' · создание':'Создание через API';
    button.append(traceElement('strong',profile.name),traceElement('span',category+' · '+capability),traceElement('small',types));
    list.append(button);
  }
  $('databaseCount').textContent='Найдено профилей — '+list.childElementCount;
}
function setupDatabaseCatalog(){
  $('configureCustom').onclick=configureCustom;
  $('cancelCustom').onclick=()=>$('customDialog').close();
  $('databaseCatalog').onclick=openDatabaseCatalog;
  $('closeDatabases').onclick=()=>$('databaseDialog').close();
  for(const label of new Set(Object.values(databaseProfiles).map(profileGroup))){
    $('databaseGroup').add(new Option(label,label));
  }
  $('databaseSearch').oninput=renderDatabases;
  $('databaseGroup').onchange=renderDatabases;
  $('dictionary').onclick=()=>enqueue(async()=>{
    await flush();
    const {nodes,edges}=current.data;
    const profile=activeProfile();
    const objects=nodes.map(node=>{
      const [name,...rows]=node.label.split('\n');
      return {id:node.id,name,fields:rows.filter(row=>row.trim()).map(parseTableField),constraints:node.constraints};
    });
    const links=edges.map(({from,to,label,type,meta,mapping})=>({from,to,label,type,meta,mapping}));
    const dictionary={name:current.name,engine:profile.name,model:modeName(current.kind),objects,links};
    download(current.name+'.dictionary.json',JSON.stringify(dictionary,null,2),'application/json');
  });
}

addStore('custom','Своя СУБД','document');
const typeRoles={id:'Идентификатор',count:'Целое число',price:'Сумма',nameType:'Строка',time:'Дата и время',flag:'Логический тип'};
function activeProfile(){
  return current.data.database==='custom'?{...databaseProfiles.custom,...current.data.customProfile}:databaseProfiles[current.data.database||'pg'];
}
function validCustomProfile(profile){
  const keys=['name',...Object.keys(typeRoles)];
  return profile&&Object.keys(profile).every(key=>keys.includes(key))&&keys.every(key=>typeof profile[key]==='string'&&
    profile[key].trim()&&!/[\r\n]/.test(profile[key])&&profile[key].length<=100);
}
function configureCustom(){
  const profile=activeProfile();
  const inputs=$('customFields');
  inputs.replaceChildren();
  for(const [key,title] of Object.entries({name:'Название СУБД',...typeRoles})){
    const label=traceElement('label',title);
    const input=document.createElement('input');
    input.name=key;
    input.value=profile[key];
    input.required=true;
    input.maxLength=100;
    label.append(input);
    inputs.append(label);
  }
  $('customForm').onsubmit=event=>{
    event.preventDefault();
    const values=Object.fromEntries(new FormData(event.target));
    for(const key of Object.keys(values))values[key]=values[key].trim();
    if(!validCustomProfile(values)){
      $('customError').textContent='Заполните все поля.';
      return;
    }
    current.data.customProfile=values;
    displayProfile('storage','custom');
    persist();
    $('customDialog').close();
  };
  $('customError').textContent='';
  $('customDialog').showModal();
}

function storageExport(){
  return planText(storagePlan(current.data));
}
function showStorageExport(){
  const key=current.data.database;
  const name=activeProfile().name;
  $('sqlTitle').textContent=name;
  $('sqlPreview').setAttribute('aria-label','Схема '+name);
  $('sqlOptions').replaceChildren();
  $('sqlErrors').replaceChildren();
  $('dialectNote').hidden=true;
  const dimension=document.createElement('input');
  dimension.type='number';
  dimension.value='768';
  if(activeProfile().family==='vector'&&key!=='weaviate'){
    const label=traceElement('label','Размерность вектора · проверьте по модели эмбеддингов');
    label.append(dimension);
    $('sqlOptions').append(label);
    dimension.oninput=preview;
  }
  function preview(){
    $('sqlHelp').textContent='Связи остаются в модели. ';
    $('sqlErrors').replaceChildren();
    setupDeployment(null);
    try{
      const plan=storagePlan(current.data,dimension.valueAsNumber);
      const sql=plan.mode==='ddl';
      const ext=key==='neo4j'?'cypher':plan.driver==='cql'?'cql':sql?'sql':'json';
      if(['keyspaces','dynamo','spanner','ydb','scylla','cassandra'].includes(key))$('sqlHelp').textContent+='Первое поле используется как ключ. Проверьте порядок полей.';
      else if(plan.mode==='vectors')$('sqlHelp').textContent+='Создаются только объекты с векторным полем. Метаданные остаются в словаре. '+(key==='weaviate'?'Векторы передаются приложением.':'Проверьте размерность и метрику cosine.');
      else if(plan.mode==='containers')$('sqlHelp').textContent+='Создаются пустые объекты без данных и ограничений на поля. '+(key==='cosmos'?'Первое поле задаёт путь ключа раздела.':key==='couchdb'?'Каждый объект станет отдельной базой.':'');
      else if(key==='neo4j')$('sqlHelp').textContent+='Индекс по первому свойству каждого типа узла. Данные не создаются.';
      else if(plan.mode==='inspect')$('sqlHelp').textContent+='Доступен контракт полей JSON без создания схемы.';
      else if(key==='documentdb')$('sqlHelp').textContent+='Создаются пустые коллекции без валидаторов.';
      else if(key==='mongo')$('sqlHelp').textContent+='Валидаторы проверяют типы присутствующих полей.';
      $('sqlSave').textContent='Скачать '+ext.toUpperCase();
      $('sqlPreview').value=planText(plan);
      $('sqlPreview').hidden=false;
      $('sqlSave').disabled=false;
      $('sqlSave').onclick=()=>download(current.name+'.'+ext,$('sqlPreview').value,'text/plain');
      setupDeployment(plan);
    }catch(error){
      $('sqlErrors').append(traceElement('li',error.message));
      $('sqlPreview').hidden=true;
      $('sqlSave').disabled=true;
    }
  }
  preview();
  $('sqlDialog').showModal();
}
