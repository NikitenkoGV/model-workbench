"""Offline placement of connector labels."""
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
    def act(name):
        click(f'[data-caption="{name}"]')
    def coords(id):
        return ev("""id=>{const c=diagramItems().find(c=>c.id===id);
           const l=captionInfo(c);return l&&[l.x,l.y]}""",id)
    def reload():
        ev('flush()')
        page.reload()
        page.wait_for_function('!!modeler||!!diagram')
    ev("revealElement('F3')")
    click('#captionTools summary')
    original=coords('F3')
    path="modeler.get('elementRegistry').get('F3').waypoints"
    route=ev(path)
    page.fill('#captionX','17')
    page.fill('#captionY','-21')
    act('shift')
    moved=coords('F3')
    assert moved==[original[0]+17,original[1]-21]
    assert ev(path)==route
    click('#undo')
    assert coords('F3')==original
    click('#redo')
    reload()
    assert coords('F3')==moved
    ev("revealElement('F3')")
    click('#captionTools summary')
    act('0.5')
    center=coords('F3')
    assert abs(center[0]-500)<=1 and abs(center[1]-228)<=1
    act('auto')
    assert abs(coords('F3')[1]-228)>8 and ev(path)==route
    ev("mount(doc('crow','Labels',orderSchema('crow','pg')))")
    ev("""()=>{const edges=diagramItems().filter(isLink);
        diagram.graph.model.setValue(edges[0],'Заказ');
        diagram.graph.model.setValue(edges[1],'Оплата');
        diagram.graph.view.scaleAndTranslate(1.5,10,20);
        diagram.graph.setSelectionCells(edges.slice(0,2))}""")
    ids=ev("designSelection().map(c=>c.id)")
    def positions():
        return list(map(coords,ids))
    before=positions()
    page.fill('#captionX','12')
    page.fill('#captionY','-18')
    act('shift')
    for (x,y),(a,b) in zip(positions(),before):
        assert abs(x-a-12)<1 and abs(y-b+18)<1
    click('#undo')
    assert positions()==before
    ev(f'revealElement("{ids[0]}")')
    click('#bendAdd')
    route=ev('diagram.snapshot().edges[0].points')
    act('0.2')
    start=coords(ids[0])
    act('0.8')
    assert coords(ids[0])[0]>start[0]+20
    act('auto')
    edge=ev('diagram.snapshot().edges[0]')
    assert edge['points']==route and edge['caption']
    assert ev("diagram.exportSVG().includes('Заказ')")
    reload()
    assert ev('diagram.snapshot().edges[0]')==edge
    ev(f'revealElement("{ids[0]}")')
    click('#routeReset')
    assert ev('diagram.snapshot().edges[0].caption')==edge['caption']
    click('#captionTools summary')
    act('0.5')
    assert not ev('diagram.snapshot().edges[0].caption')
    ev("revealElement(diagramItems().filter(isLink)[2].id)")
    page.fill('#label','Новая подпись')
    page.press('#label','Tab')
    assert page.is_visible('#captionActions')
    act('auto')
    assert ev('diagram.snapshot().edges[2].caption')
    assert not errors,errors
    print('BPMN and Crow captions, group offset, zoom, auto, routes, undo, SVG and reload passed')
