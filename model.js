const types = {event:'Событие', task:'Задача', gateway:'Развилка', entity:'Сущность'};
function node(id,type,name,x,y,detail='',links=[]) {
  return {id,type,name,x,y,detail,links};
}
function example() {
  return {version:2,name:'Оформление заказа',requirements:[{id:"rule-order",text:"Заказ содержит хотя бы одну позицию.",steps:["order"]}],nodes:[
    node('start','event','Старт',60,110),
    node('cart','gateway','Есть товары?',220,110),
    node('order','task','Создать заказ',445,110,'',['orders','items']),
    node('edit','task','Дополнить корзину',220,300),
    node('orders','entity','Заказ',90,110,'PK order_id\ncreated_at'),
    node('items','entity','Позиция заказа',380,110,'PK order_id, line_number\nFK order_id → Заказ\nquantity')
  ],edges:[
    {from:'start',to:'cart',label:''},{from:'cart',to:'order',label:'Да'},
    {from:'cart',to:'edit',label:'Нет'},{from:'orders',to:'items',label:'1 : N'}
  ]};
}
function validate(p) {
  if (![1,2].includes(p?.version) || !Array.isArray(p.nodes) || !Array.isArray(p.edges)) throw Error('Формат проекта');
  if (p.name !== undefined && typeof p.name !== 'string') throw Error('Название проекта');
  const ids=new Map();
  for(const n of p.nodes) {
    if(!n || typeof n.id!=='string' || ids.has(n.id) || !Object.hasOwn(types,n.type) ||
       typeof n.name!=='string' || typeof n.detail!=='string' || !Array.isArray(n.links) ||
       !Number.isFinite(n.x) || !Number.isFinite(n.y) || n.x<0 || n.y<0) throw Error('Некорректный элемент');
    ids.set(n.id,n);
  }
  for(const n of p.nodes) {
    if(n.links.some(id=>n.type==='entity' || ids.get(id)?.type!=='entity')) throw Error('Некорректная ссылка');
  }
  for(const e of p.edges) {
    if(!e || !ids.has(e.from) || !ids.has(e.to) || e.from===e.to || typeof e.label!=='string' ||
      (ids.get(e.from).type==='entity')!==(ids.get(e.to).type==='entity')) throw Error('Некорректная связь');
  }
  if (p.version === 1) {
    const requirements = p.nodes.filter(n => n.type !== 'entity' && n.detail.trim())
      .map(n => ({id:'rule-' + n.id, text:n.detail, steps:[n.id]}));
    return {...p, version:2, requirements, nodes:p.nodes.map(n => n.type === 'entity' ? n : {...n,detail:''})};
  }
  if (!Array.isArray(p.requirements)) throw Error('Нет реестра требований');
  const ruleIds = new Set();
  for (const rule of p.requirements) {
    if (!rule || typeof rule.id !== 'string' || ruleIds.has(rule.id) ||
        typeof rule.text !== 'string' || !Array.isArray(rule.steps) ||
        new Set(rule.steps).size !== rule.steps.length ||
        rule.steps.some(id => !ids.has(id) || ids.get(id).type === 'entity')) throw Error('Некорректное требование');
    ruleIds.add(rule.id);
  }
  return p;
}

function processReachability(project) {
  const steps = project.nodes.filter(node => node.type !== 'entity');
  const outgoing = new Map(steps.map(step => [step.id, []]));
  const incoming = new Set();
  for (const edge of project.edges) {
    if (outgoing.has(edge.from) && outgoing.has(edge.to)) {
      outgoing.get(edge.from).push(edge.to);
      incoming.add(edge.to);
    }
  }
  const starts = steps.filter(step => step.type === 'event' && !incoming.has(step.id));
  const pending = starts.map(step => step.id);
  const reached = new Set(pending);
  while (pending.length) {
    for (const next of outgoing.get(pending.pop())) {
      if (!reached.has(next)) {
        reached.add(next);
        pending.push(next);
      }
    }
  }
  return {starts, total:steps.length, unreachable:steps.filter(step => !reached.has(step.id))};
}
