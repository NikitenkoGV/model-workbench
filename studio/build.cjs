const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..'),dist=path.join(root,'dist');
function copy(from,to) {
  const target=path.join(dist,to);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.cpSync(path.join(root,from),target,{recursive:true});
}
for(const name of ['index.html','studio.css','graph.js','design.js','overview.js','image-export.js','navigation.js','semantics.js','catalog.js','app.js','workspace.js','convert.js','connect.js','start.py','deploy.py','migration.py','relational.py','sql.js','import-sql.js','profiles.js','databases.js','templates.js','trace-model.js','trace-ui.js','bpmn-example.js'])copy('studio/'+name,name);
fs.writeFileSync(path.join(dist,'runtime.js'),'const deploySource='+JSON.stringify(fs.readFileSync(path.join(root,'studio/deploy.py'),'utf8'))+';');
copy('index.html','workbench.html');
copy('node_modules/bpmn-js/dist/bpmn-modeler.production.min.js','vendor/bpmn/bpmn-modeler.production.min.js');
copy('node_modules/bpmn-js/dist/assets','vendor/bpmn/assets');
copy('node_modules/bpmn-js/LICENSE','vendor/bpmn/LICENSE');
copy('node_modules/mxgraph/javascript/mxClient.min.js','vendor/mx/mxClient.min.js');
for(const folder of ['css','images'])copy('node_modules/mxgraph/javascript/src/'+folder,'vendor/mx/'+folder);
copy('node_modules/mxgraph/LICENSE','vendor/mx/LICENSE');
console.log('Готово: dist/index.html');
