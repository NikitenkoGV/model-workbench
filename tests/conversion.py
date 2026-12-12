"""Verify all conversion routes offline and follow requirement links across copies."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    page = browser.new_page(offline=True, viewport={'width': 1440, 'height': 900})
    page.set_default_timeout(6000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto((root/'dist/index.html').as_uri())
    page.wait_for_function('!!modeler')
    page.click('#templates')
    page.click('#createProject')
    page.wait_for_function('documents.length===16')
    page.click('#convertOpen')
    assert page.input_value('#conversionTarget')=='flowchart'
    page.fill('#conversionName','Проверка заказа')
    page.click('#convertCreate')
    page.wait_for_function("current.kind==='flowchart' && documents.length===17")
    assert page.evaluate("current.name==='Проверка заказа' && current.data.nodes.length===7 && current.data.edges.length===6")
    assert page.evaluate("requirements.find(r=>r.code==='ORD-02').links.some(l=>l.docId===current.id && l.elementId==='Check')")
    page.click('#convertOpen')
    page.select_option('#conversionTarget','bpmn')
    page.wait_for_selector('#conversionPreview .djs-element')
    page.click('#convertCreate')
    page.wait_for_function("documents.length===18 && !!modeler")
    page.reload()
    page.wait_for_function("!!modeler && diagramItems().length===13")
    assert page.evaluate("requirements.every(r=>r.links.every(l=>traceIndex().has(traceKey(l))))")
    page.select_option('#documents',page.evaluate("documents.find(d=>d.kind==='crow').id"))
    page.wait_for_function("current.kind==='crow'")
    page.click('#convertOpen')
    original=page.evaluate("current.data.edges.map(e=>e.meta)")
    page.uncheck('#conversionLinks')
    page.click('#convertCreate')
    page.wait_for_function("current.kind==='idef1x'")
    assert page.evaluate("current.data.edges.filter(e=>e.type==='identify').length===2")
    assert page.evaluate("requirements.every(r=>r.links.every(l=>l.docId!==current.id))")
    page.click('#convertOpen')
    page.click('#convertCreate')
    page.wait_for_function("current.kind==='crow'")
    assert page.evaluate("current.data.edges.map(e=>e.meta)")==original
    page.click('#sqlOpen')
    page.wait_for_selector('#sqlPreview')
    assert page.input_value('#sqlPreview').count('FOREIGN KEY')==5
    page.click('#sqlClose')
    routes=page.evaluate("""async()=>{
      const project=analystProject('pg');
      project.documents.push({kind:'storage',name:'MongoDB',data:storeExample('mongo')});
      const routes=[];
      for(const fixture of project.documents){
        const source=doc(fixture.kind,fixture.name,fixture.data);
        await mount(source);
        const before=JSON.stringify(source.data);
        for(const target of conversionTargets(source.kind)){
          const converted=convertDiagram(target,target==='storage'?'mongo':'pg');
          if(!converted.nodes||!converted.edges)throw Error(source.kind+' → '+target);
          if(JSON.stringify(source.data)!==before)throw Error('Source changed');
          const copy=doc(target,'Converted',converted.result);
          await mount(copy);
          if(diagramItems().length!==converted.nodes+converted.edges)throw Error('Lost elements '+source.kind+' → '+target);
          if(target!=='bpmn')checkGraph(target,copy.data);
          await mount(source);
          routes.push(source.kind+' → '+target);
        }
      }
      return routes;
    }""")
    assert len(routes)==49,len(routes)
    page.click('#convertOpen')
    page.click('#convertClose')
    assert not errors,errors
    print(len(routes),'routes, preview, copy, reload, trace links, opt-out and SQL passed.')
