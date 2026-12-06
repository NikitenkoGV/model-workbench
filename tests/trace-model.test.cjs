const test=require('node:test');
const assert=require('node:assert/strict');
const {receiveRequirements,traceKey,traceCsv}=require('../studio/trace-model.js');
const link={docId:'before',path:['A'],elementId:'same-id'};
const fixture={id:'r',code:'T-01',title:'Правило',acceptance:'',state:'Черновик',links:[link]};
const read=(rows,existing=[])=>receiveRequirements(rows,new Map([['before','copy']]),existing,()=> 'new-id');
test('imported addresses point to independent document copies and keep the IDEF sheet',()=>{
  const [r]=read([fixture],[fixture]);assert.equal(r.code,'T-01-2');assert.equal(r.id,'new-id');
  assert.deepEqual(r.links,[{docId:'copy',path:['A'],elementId:'same-id'}]);assert.equal(link.docId,'before');
  assert.notEqual(traceKey(link),traceKey({...link,path:[]}));
});
test('invalid document, requirement, duplicate link or path is rejected before use',()=>{
  for(const rows of [[fixture,fixture],[{...fixture,state:'?'}],[{...fixture,links:[link,link]}],
    [{...fixture,links:[{...link,path:0}]}],[{...fixture,links:[{...link,docId:'missing'}]}],null])assert.throws(()=>read(rows));
});
test('CSV preserves Cyrillic, newlines and quotes and writes formula-like labels as text',()=>{
  assert.equal(traceCsv([['=123','Магазин; "Север"','две\nстроки']]),'\uFEFF"\'=123";"Магазин; ""Север""";"две\nстроки"\r\n');
});
