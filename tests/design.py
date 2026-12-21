"""Offline geometry, typography, pinning and undo tests."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    page=browser.new_page(viewport={'width':1450,'height':920},offline=True)
    page.set_default_timeout(6000)
    errors=[]
    page.on('pageerror',lambda e: (errors.append(str(e)),print('ERROR',e)))
    page.goto((root/'dist/index.html').as_uri())
    page.wait_for_function('!!modeler')
    ev=page.evaluate
    click=page.click
    ev("revealElement('Check')")
    page.select_option('#fontFamily','Georgia')
    click('#fontBold')
    click('#pin')
    click('#copyStyle')
    ev("revealElement('Refuse')")
    click('#pasteStyle')
    assert ev("readDesign(designSelection()[0]).family==='Georgia'&&!pinned(designSelection()[0])")
    ev("revealElement('F2')")
    click('#bendAdd')
    assert ev("modeler.get('elementRegistry').get('F2').waypoints.length")>2
    ev('flush()')
    page.reload()
    page.wait_for_function('!!modeler')
    assert ev("async()=> (await modeler.saveSVG()).svg.includes('Georgia')")
    assert ev("pinned(modeler.get('elementRegistry').get('Check'))")
    geo="diagramItems().map(c=>[c.id,c.x,c.y,c.waypoints?.length])"
    before=ev(geo)
    click('#layoutOpen')
    click('#layoutApply')
    after=ev(geo)
    assert before!=after
    assert next(r for r in after if r[0]=='Check')==next(r for r in before if r[0]=='Check')
    click('#undo')
    assert before==ev(geo)
    ev("mount(doc('crow','Drag',orderSchema('crow','pg')))")
    page.wait_for_function('!!diagram')
    ev("revealElement('customers')")
    page.select_option('#fontFamily','Verdana')
    page.fill('#fontSize','20')
    page.press('#fontSize','Tab')
    click('#fontItalic')
    ev("diagram.recolor('#facbca')")
    click('#pin')
    assert ev("!diagram.graph.isCellMovable(designSelection()[0])")
    click('#copyStyle')
    ev("revealElement('orders')")
    click('#pasteStyle')
    assert ev("diagram.graph.getCellStyle(designSelection()[0]).fillColor==='#facbca'")
    assert ev("readDesign(designSelection()[0]).size===20&&!pinned(designSelection()[0])")
    click('#undo')
    assert not ev("readDesign(designSelection()[0])")
    ev("revealElement(diagramItems().find(c=>c.edge).id)")
    click('#bendAdd')
    old=ev('diagram.snapshot().edges[0].points')
    x,y=ev('''()=>{
      const b=diagram.graph.selectionCellsHandler.getHandler(designSelection()[0]).bends[1].node.getBoundingClientRect();
      return [b.x+b.width/2,b.y+b.height/2]
    }''')
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(x+18,y+66,steps=10)
    page.mouse.up()
    assert old!=ev('diagram.snapshot().edges[0].points')
    page.select_option('#lineStart','bottom')
    saved=ev('diagram.snapshot()')
    assert saved['edges'][0]['design']['start']=='bottom'
    assert 'Verdana' in ev('diagram.exportSVG()')
    ev('flush()')
    page.reload()
    page.wait_for_function('!!diagram')
    assert saved==ev('diagram.snapshot()')
    click('#layoutOpen')
    page.select_option('#layoutMode','tb')
    click('#layoutApply')
    assert not ev('diagram.snapshot().edges[0].points')
    assert ev('diagram.snapshot().nodes[0]')==saved['nodes'][0]
    click('#undo')
    assert saved==ev('diagram.snapshot()')
    ev("""()=>{
      const ns=diagramItems().filter(c=>c.vertex).slice(0,3);
      placeNode(ns[1],420,50);placeNode(ns[2],1000,50);
      diagram.graph.setSelectionCells(ns);
    }""")
    click('#spreadX')
    assert ev("""()=>{
      const [a,b,c]=diagram.snapshot().nodes;
      return Math.abs((b.x-a.x-a.w)-(c.x-b.x-b.w))<=1
    }""")
    click('#undo')
    assert ev('diagram.snapshot().nodes[1].x')==420
    ev('''async()=>{
      for(const fixture of analystProject('pg').documents){
        if(fixture.kind==='bpmn')continue;
        await mount(doc(fixture.kind,fixture.name,fixture.data));
        for(const mode of ['lr','tb','grid','routes']){
          arrange(mode,70);
          checkGraph(current.kind,diagram.snapshot());
          diagram.exportSVG();
          diagram.history.undo();
        }
      }
    }''')
    assert not errors,errors
    print('Design, pinning, copy/paste, mouse drag, reload, distribution, SVG and layout undo passed')
