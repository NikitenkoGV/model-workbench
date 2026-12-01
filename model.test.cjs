const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const model = vm.runInNewContext(fs.readFileSync(__dirname + '/model.js', 'utf8') + '\n;({example,validate})');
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
