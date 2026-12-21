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
    ev("mount(doc('crow','Snap',orderSchema('crow','pg')))")
    page.wait_for_function('!!diagram')
    click('#layoutTools summary')
    page.select_option('#gridStep','20')
    ev("""()=>{
        const g=diagram.graph;
        g.view.scaleAndTranslate(1,0,0);
        const [a,b]=diagramItems().filter(c=>c.vertex);
        placeNode(a,25,43);placeNode(b,340,153);
        const geo=b.geometry.clone();geo.width=190;geo.height=128;
        g.model.setGeometry(b,geo);
    }""")
    def drag(alt):
        x,y=ev("""()=>{
          const g=diagram.graph,s=g.view.getState(g.model.getCell('orders'));
          const r=g.container.getBoundingClientRect();
          return [r.left+s.x+44,r.top+s.y+22]
        }""")
        page.mouse.move(x,y)
        page.mouse.down()
        if alt:page.keyboard.down('Alt')
        page.mouse.move(x+13,y-108,steps=12)
        visible=ev("diagram.graph.graphHandler.guide?.guideY?.node?.style.visibility==='visible'")
        page.mouse.up()
        if alt:page.keyboard.up('Alt')
        return visible,ev('diagram.snapshot().nodes[1].y')
    assert drag(False)==(True,43)
    click('#undo')
    assert drag(True)==(False,45)
    click('#undo')
    page.uncheck('#guides')
    assert drag(False)==(False,40)
    click('#undo')
    page.uncheck('#showDots')
    assert ev("getComputedStyle($('canvas')).backgroundImage")== 'none'
    ev("revealElement('customers')")
    click('#pin')
    ev("()=>{const g=diagram.graph;g.setSelectionCells(['orders','customers'].map(id=>g.model.getCell(id)))}")
    page.select_option('#alignment','top')
    click('#align')
    assert ev('diagram.snapshot().nodes[1].y')==43
    page.select_option('#matchAxis','both')
    click('#matchSize')
    assert ev('diagram.snapshot().nodes.slice(0,2).every(n=>n.w===275&&n.h===165)')
    click('#undo')
    assert ev('diagram.snapshot().nodes[1].w')==190
    ev('flush()')
    page.reload()
    page.wait_for_function('!!diagram')
    assert ev("!diagram.graph.graphHandler.guidesEnabled&&diagram.graph.gridSize===20")
    click('#layoutTools summary')
    page.check('#showDots')
    ev('diagram.graph.view.scaleAndTranslate(1.5,10,20)')
    assert ev("getComputedStyle($('canvas')).backgroundSize")=='30px 30px'
    assert ev("getComputedStyle($('canvas')).backgroundPosition")=='0px 15px'
    assert not errors,errors
    print('Guides, grid, Alt override, pinned reference, equal size, undo, persistence and zoom passed')
