"""Link appearance, SVG output and notation defaults in offline Chromium."""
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
    def style():
        ev("""()=>{const c=$('linkColor');c.value='#cc2255';c.dispatchEvent(new Event('change'))}""")
        page.select_option('#linkWidth','3')
        page.select_option('#linkDash','mixed')
    def reload():
        ev('flush()')
        page.reload()
        page.wait_for_function('!!modeler||!!diagram')
    expected=dict(lineWidth=3,linePattern='mixed',lineColor='#cc2255')
    ev("revealElement('F2')")
    style()
    assert ev("linkStyle(designSelection()[0])")==expected
    reload()
    svg=ev("async()=> (await modeler.saveSVG()).svg")
    assert 'stroke-dasharray: 6, 3, 1, 3' in svg and 'rgb(204, 34, 85)' in svg and 'stroke-width: 3;' in svg
    ev("revealElement('F2')")
    click('#linkReset')
    assert 'stroke-dasharray: 6, 3, 1, 3' not in ev("async()=> (await modeler.saveSVG()).svg")
    click('#undo')
    assert ev("linkStyle(modeler.get('elementRegistry').get('F2'))")==expected
    ev("mount(doc('crow','Links',orderSchema('crow','pg')))")
    page.wait_for_function('!!diagram')
    edges='diagramItems().filter(isLink)'
    ev(f'revealElement({edges}[0].id)')
    click('#bendAdd')
    before=ev('diagram.snapshot().edges')
    style()
    click('#linkPeers')
    assert ev(f"{edges}.map(c=>readDesign(c)?.lineWidth)")==[3,3,None,3,None]
    click('#undo')
    assert ev(f"{edges}.map(c=>readDesign(c)?.lineWidth)")==[3,None,None,None,None]
    ev(f'revealElement({edges}[0].id)')
    click('#copyStyle')
    ev(f'revealElement({edges}[1].id)')
    click('#pasteStyle')
    assert ev(f'linkStyle({edges}[1])')==expected
    assert not ev(f'readDesign({edges}[1]).mode')
    ev(f'diagram.graph.setSelectionCells({edges}.slice(0,2))')
    page.select_option('#linkWidth','4')
    assert ev(f"{edges}.map(c=>readDesign(c)?.lineWidth)")==[4,4,None,None,None]
    click('#undo')
    reload()
    after=ev('diagram.snapshot().edges')
    for edge in before+after:
        edge.pop('design',None)
    assert before==after
    svg=ev('diagram.exportSVG()')
    assert '#cc2255' in svg.lower() and 'stroke-dasharray=' in svg and 'stroke-width="3"' in svg
    ev(f'revealElement({edges}[0].id)')
    click('#linkReset')
    assert ev(f'readDesign({edges}[0]).mode')=='manual'
    assert ev('diagram.snapshot().edges[0].points')==before[0]['points']
    assert not ev("validDesign({design:{linePattern:'bad'}})")
    ev("mount(doc('idef1x','Keys',orderSchema('idef1x','pg')))")
    ev(f'revealElement({edges}[0].id)')
    dashed=f"Number(diagram.graph.getCellStyle({edges}[0]).dashed)"
    assert ev(dashed)==1
    page.select_option('#linkDash','solid')
    assert ev(dashed)==0
    click('#linkReset')
    assert ev(dashed)==1
    assert not errors,errors
    print('BPMN, Crow, IDEF1X styles, copy, group, undo, SVG, reload and routes passed')
