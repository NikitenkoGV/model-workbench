const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const model = vm.runInNewContext(fs.readFileSync(__dirname + '/model.js', 'utf8') + '\n;({example,validate,processReachability})');
test('project round trip preserves links after renaming an entity', () => {
  const project = model.example();
  project.nodes.find(n => n.id === 'orders').name = 'Заказы';
  const restored = model.validate(JSON.parse(JSON.stringify(project)));
  assert.ok(restored.nodes.find(n => n.id === 'order').links.includes('orders'));
});
test('import rejects a dangling traceability link', () => {
  const project = model.example();
  project.nodes = project.nodes.filter(n => n.id !== 'items');
  assert.throws(() => model.validate(project));
});
test('a process connector cannot point into the data diagram', () => {
  const project = model.example();
  project.edges.push({from:'cart', to:'orders', label:''});
  assert.throws(() => model.validate(project));
});
test('version 1 imports preserve rules and entity attributes', () => {
  const legacy=model.example();
  legacy.version=1;
  delete legacy.requirements;
  legacy.nodes.find(n=>n.id==='order').detail='Есть хотя бы одна позиция';
  const restored=model.validate(legacy);
  assert.equal(restored.version,2);
  assert.equal(restored.requirements[0].text,'Есть хотя бы одна позиция');
  assert.equal(restored.requirements[0].steps[0],'order');
  assert.equal(restored.nodes.find(n=>n.id==='items').detail,legacy.nodes.find(n=>n.id==='items').detail);
  assert.equal(model.validate(restored).requirements.length,1);
});
test('requirements cannot reference missing steps', () => {
  const p=model.example();
  p.requirements[0].steps.push('missing');
  assert.throws(()=>model.validate(p));
});
test('reachability follows branches, terminates on cycles and excludes entities', () => {
  const p=model.example();
  p.edges.push({from:'edit',to:'cart',label:''});
  let result=model.processReachability(p);
  assert.equal(result.total,4);
  assert.equal(result.unreachable.length,0);
  p.edges=p.edges.filter(e=>e.from!=='start');
  result=model.processReachability(p);
  assert.deepEqual(Array.from(result.unreachable,n=>n.id),['cart','order','edit']);
});
test('each source event starts a traversal; an incoming edge disqualifies it', () => {
  const p=model.example();
  p.nodes.push({...p.nodes[0],id:'second'});
  assert.equal(model.processReachability(p).starts.length,2);
  p.edges.push({from:'order',to:'start'},{from:'order',to:'second'});
  assert.equal(model.processReachability(p).starts.length,0);
});
