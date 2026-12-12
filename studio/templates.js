'use strict';

// Stable local IDs let requirements point into a fresh copy of the project.
function templateSheet(kind,items,connections){
  const nodes=items.map(([id,type,label,x,y,meta,w,h])=>({
    id,type,label,x,y,meta,w:w??shapes[type].width,h:h??shapes[type].height
  }));
  const edges=connections.map(([from,to,type,label='',meta,points],level)=>({
    id:'link_'+level,from,to,type:type||catalog[kind].edges[0],label,meta,level,points
  }));
  return {nodes,edges};
}

function orderSchema(kind,database){
  const tables=[['customers',30,50],['orders',390,50],['payments',750,50],
    ['order_lines',390,340],['products',750,340],['stock_balance',750,610]];
  const nodes=tables.map(([name,x,y])=>{
    const label=entityLabel(name,databaseProfiles[database]);
    const dependent=['order_lines','stock_balance'].includes(name);
    const meta=kind==='idef1x'?{identity:dependent?'dependent':'independent'}:undefined;
    return [name,'table',label,x,y,meta,275,165];
  });
  const links=[
    ['customers','orders','oneZeroMany'],['orders','payments','oneZeroMany'],
    ['orders','order_lines','oneMany'],['products','order_lines','oneZeroMany'],
    ['products','stock_balance','oneOne']
  ];
  if(kind==='idef1x'){
    for(const link of links){
      const identifying=link[1]==='stock_balance'||link[0]==='orders'&&link[1]==='order_lines';
      link[2]=identifying?'identify':'nonIdentify';
    }
  }
  return {...templateSheet(kind,nodes,links),database};
}

function orderFunctions(){
  const context=templateSheet('idef0',[
    ['handle','function','Обработать заказ',320,160],['order','interface','',30,188],
    ['rule','interface','',360,15],['staff','interface','',360,390],
    ['result','interface','',730,188]
  ],[
    ['order','handle','input','Состав заказа'],['rule','handle','control','Правила резерва'],
    ['staff','handle','mechanism','Склад и ИС'],['handle','result','output','Результат обработки']
  ]);
  const child=templateSheet('idef0',[
    ['check','function','Проверить остаток',200,140],['fulfil','function','Собрать или отклонить',550,290],
    ['order','interface','',0,168],['rule','interface','',240,15],['rules','interface','',590,15],
    ['system','interface','',240,480],['staff','interface','',590,480],['result','interface','',940,318]
  ],[
    ['order','check','input','Состав заказа'],['rule','check','control','Правила резерва'],
    ['rules','fulfil','control','Правила резерва'],['system','check','mechanism','ИС'],
    ['staff','fulfil','mechanism','Склад'],['check','fulfil','input','Решение по резерву'],
    ['fulfil','result','output','Результат обработки']
  ]);
  child.nodes[0].code='A1';
  child.nodes[1].code='A2';
  Object.assign(context.nodes[0],{code:'A0',child});
  return context;
}

function analystProject(database){
  const documents=[];
  function add(kind,title,data){
    documents.push({id:kind,kind,name:modeName(kind)+' · '+title,data});
  }
  add('bpmn','Обработка заказа',orderProcess());
  add('crow','Заказы и остатки',orderSchema('crow',database));
  add('idef1x','Ключи и зависимости',orderSchema('idef1x',database));
  add('idef0','Контекст и декомпозиция',orderFunctions());
  function sheet(kind,title,nodes,links){
    add(kind,title,templateSheet(kind,nodes,links));
  }
  sheet('usecase','Участники заказа',[
    ['buyer','actor','Покупатель',50,55],['submit','use','Оформить заказ',260,55],
    ['track','use','Узнать статус',25,245],['check','use','Проверить остаток',580,55],
    ['pack','use','Подтвердить сборку',580,245],['worker','actor','Кладовщик',890,245]
  ],[['buyer','submit','assoc'],['buyer','track','assoc'],['submit','check','include','«include»'],['worker','pack','assoc']]);
  sheet('activity','Проверка и сборка',[
    ['start','initial','',25,150],['check','action','Сверить остатки',130,130],
    ['choice','choice','Хватает?',390,120],['reserve','action','Зарезервировать',655,130],
    ['pack','action','Собрать заказ',890,130],['reject','action','Сообщить об отказе',363,345],
    ['ok','final','',1110,145],['no','final','',915,360]
  ],[['start','check'],['check','choice'],['choice','reserve','flow','[да]'],['choice','reject','flow','[нет]'],
    ['reserve','pack'],['pack','ok'],['reject','no']]);
  sheet('sequence','Успешное резервирование',[
    ['client','life','Клиент',30,35],['api','life','API заказов',325,35],
    ['stock','life','Сервис остатков',635,35],['db','life','Хранилище',950,35]
  ],[['client','api','call','POST /orders'],['api','stock','call','reserve(items)'],
    ['stock','db','call','Списать доступный остаток'],['db','stock','reply','Обновлено строк'],
    ['stock','api','reply','Резерв подтверждён'],['api','db','call','Сохранить заказ и позиции'],
    ['db','api','reply','order_id'],['api','client','reply','201 Created · order_id']]);
  sheet('state','Жизненный цикл заказа',[
    ['start','initial','',30,164],['new','state','Получен',140,145],['reserved','state','В резерве',490,145],
    ['packed','state','Собран',865,145],['reject','state','Отклонён',140,365],
    ['ok','final','',1110,160],['no','final','',575,380]
  ],[['start','new'],['new','reserved','flow','[остатка хватает]'],['new','reject','flow','[дефицит]'],
    ['reserved','packed','flow','сборка завершена'],['packed','ok'],['reject','no','flow','клиент уведомлён']]);
  sheet('class','Объекты и операции',[
    ['buyer','class','Покупатель\n− id: Long\n− email: String\n+ оформитьЗаказ()',30,60,{},215,125],
    ['order','class','Заказ\n− id: Long\n− статус: Статус\n+ рассчитатьСумму()\n+ отклонить()',390,60,{},230,140],
    ['line','class','Позиция заказа\n− количество: Integer\n− цена: Decimal\n+ стоимость(): Decimal',780,60,{},230,140],
    ['product','class','Товар\n− артикул: String\n− имя: String\n+ доступен(): Boolean',780,345,{},230,130],
    ['stock','class','Остаток\n− доступно: Integer\n+ резервировать(qty)',390,345,{},230,130]
  ],[['buyer','order','assoc','1   0..*'],['order','line','compose','1   1..*'],
    ['line','product','assoc','0..*   1'],['product','stock','compose','1   1']]);
  sheet('deployment','Узлы интернет-магазина',[
    ['client','node','Устройство клиента',35,50],['web','component','Веб-клиент',35,245],
    ['host','node','Сервер приложений',385,50],['api','component','API заказов',385,245],
    ['database','node','Сервер БД',755,50],['store','component',databaseProfiles[database].name,755,245]
  ],[['client','web','assoc','размещает'],['host','api','assoc','размещает'],['database','store','assoc','размещает'],
    ['web','api','assoc','HTTPS · JSON'],['api','store','assoc','SQL · TLS']]);
  sheet('chen','Заказ и его позиции',[
    ['order','entity','Заказ',55,195],['contains','relation','Содержит',330,185,{relationKind:'identifying'}],
    ['line','entity','Позиция',590,195,{entityKind:'weak'}],['productRel','relation','Относится к',870,185],
    ['product','entity','Товар',1120,195],['orderId','attribute','Номер заказа',55,25,{attributeKind:'key'}],
    ['date','attribute','Дата заказа',55,385],['number','attribute','Номер строки',590,25],
    ['qty','attribute','Количество',590,385],['sku','attribute','Код товара',1120,25,{attributeKind:'key'}],
    ['name','attribute','Название',1120,385]
  ],[['order','contains','assoc','',{cardinality:'one'}],['contains','line','assoc','',{cardinality:'many',participation:'total'}],
    ['line','productRel','assoc','',{cardinality:'many',participation:'total'}],['productRel','product','assoc','',{cardinality:'one'}],
    ['order','orderId'],['order','date'],['line','number'],['line','qty'],['product','sku'],['product','name']]);
  sheet('flowchart','Проверка количества',[
    ['start','terminal','Начало',30,115],['read','io','Ввести количество',285,115],
    ['valid','choice','Целое > 0?',555,105],['check','choice','Есть запас?',820,105],
    ['save','step','Создать резерв',1060,115],['bad','io','Ошибка ввода',530,335],
    ['missing','io','Нет запаса',790,335],['end','terminal','Конец',1060,335]
  ],[['start','read'],['read','valid'],['valid','check','flow','Да'],['valid','bad','flow','Нет'],
    ['bad','read','flow','Повторить'],['check','save','flow','Да'],['check','missing','flow','Нет'],['missing','end'],['save','end']]);
  sheet('epc','Результат проверки',[
    ['start','event','Заказ получен',30,140],['check','action','Проверить остаток',295,140],
    ['role','role','Отдел продаж',295,20],['xor','operator','XOR',545,150,{operator:'xor'}],
    ['ok','event','Товар доступен',760,140],['no','event','Товара не хватает',492,335],
    ['pack','action','Собрать заказ',990,140],['notify','action','Сообщить об отказе',760,335],
    ['done','event','Заказ собран',1230,140],['rejected','event','Клиент уведомлён',990,335]
  ],[['start','check'],['role','check','assoc'],['check','xor'],['xor','ok'],['xor','no'],
    ['ok','pack'],['pack','done'],['no','notify'],['notify','rejected']]);
  sheet('dfd','Потоки заказа',[
    ['buyer','external','Покупатель',30,155],['register','process','1.0\nПринять заказ',335,35],
    ['check','process','2.0\nПроверить запас',690,35],['stock','store','D1  Остатки',1010,45],
    ['reserve','process','3.0\nСоздать резерв',1017,305],['orders','store','D2  Заказы',690,315],['respond','process','4.0\nСообщить статус',335,305]
  ],[['buyer','register','flow','Состав заказа'],['register','check','flow','Товар и количество'],
    ['stock','check','flow','Доступный остаток'],['check','orders','flow','Решение и заказ'],
    ['check','reserve','flow','Данные резерва',undefined,[{x:920,y:192},{x:920,y:344}]],['reserve','stock','flow','Новый остаток'],
    ['orders','respond','flow','Статус заказа'],['respond','buyer','flow','Подтверждение или отказ']]);
  sheet('archimate','Сервисы магазина',[
    ['role','role','Кладовщик',35,50],['business','business','Сборка заказа',345,50],
    ['app','app','Сервис заказов',345,240],['stock','app','Сервис остатков',680,240],
    ['order','object','Заказ',35,240],['balance','object','Остаток',980,240],
    ['host','tech','Сервер приложений',345,435],['database','tech','Сервер данных',680,435]
  ],[['role','business','assoc','участвует'],['app','business','serve'],['stock','app','serve'],
    ['app','order','access'],['stock','balance','access'],['host','app','serve'],['database','stock','serve']]);
  const requirements=[];
  function rule(code,title,acceptance,targets){
    const links=targets.map(target=>{
      const [docId,...parts]=target.split('/');
      const elementId=parts.pop();
      return {docId,path:parts,elementId};
    });
    requirements.push({id:code,code,title,acceptance,state:'На согласовании',links});
  }
  rule('ORD-01','Сохранить состав заказа','После успешной регистрации доступны номер заказа, товар, количество и цена каждой позиции.',
    ['bpmn/Start','usecase/submit','class/line','chen/line','crow/order_lines','idef1x/order_lines','dfd/register','deployment/api']);
  rule('ORD-02','Проверить доступное количество до сборки','При заказе 4 единиц и остатке 3 система отклоняет заказ. Остаток сохраняется.',
    ['bpmn/Check','activity/check','idef0/handle/check','sequence/stock','flowchart/check','crow/stock_balance','epc/check','archimate/stock','dfd/check']);
  rule('ORD-03','Сообщить покупателю об отказе','При дефиците покупатель видит отказ, заказ не передаётся на сборку.',
    ['bpmn/Refuse','state/reject','epc/notify','dfd/respond','activity/reject']);
  rule('ORD-04','Зафиксировать завершение сборки','После подтверждения кладовщиком статус заказа меняется на «Собран».',
    ['bpmn/Pack','state/packed','usecase/pack','idef0/handle/fulfil','archimate/business','activity/pack','crow/orders']);
  return {format:'MWB-PROJECT/2',active:0,documents,requirements};
}

function setupTemplates(){
  $('templates').onclick=()=>{
    $('projectDatabase').value=databaseProfiles[$('database').value].family?'pg':$('database').value;
    $('templateKind').value=$('notation').value==='storage'?'bpmn':$('notation').value;
    $('templateDialog').showModal();
  };
  $('closeTemplates').onclick=()=>$('templateDialog').close();
  function createTemplate(all){
    const bundle=analystProject($('projectDatabase').value);
    const kind=$('templateKind').value;
    if(!all){
      bundle.documents=bundle.documents.filter(d=>d.kind===kind);
      for(const rule of bundle.requirements)rule.links=rule.links.filter(link=>link.docId===kind);
      bundle.requirements=bundle.requirements.filter(rule=>rule.links.length);
    }
    bundle.active=bundle.documents.findIndex(d=>d.kind===kind);
    $('templateDialog').close();
    enqueue(async()=>{
      await importWorkspace(bundle);
      document.body.classList.remove('library-open');
      status('Добавлено диаграмм '+bundle.documents.length+' · Требований '+bundle.requirements.length);
    });
  }
  $('createProject').onclick=()=>createTemplate(true);
  $('createTemplate').onclick=()=>createTemplate(false);
  for(const item of analystProject('pg').documents){
    $('templateKind').add(new Option(item.name,item.kind));
  }
}
