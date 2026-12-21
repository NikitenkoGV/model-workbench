"""History and local bookmarks across diagram engines."""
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
    def nav(id):
        click('#'+id)
        ev('queue')
    def coords():
        return ev("""()=>{const v=visibleArea();return [v.x+v.width/2,v.y+v.height/2,modeler?.get('canvas').zoom()||diagram.graph.view.scale]}""")
    def check(view):
        actual=coords()
        assert all(abs(a-b)<tol for a,b,tol in zip(view,actual,[2,2,.002])),(actual,view)
    def selection():
        return ev('designSelection().map(c=>c.id)')
    assert page.is_disabled('#navBack')
    ev("importWorkspace(analystProject('pg'))")
    ev("revealElement('Check')")
    ev("modeler.get('canvas').zoom(1.7)")
    ev("modeler.get('canvas').scroll({dx:-70,dy:33})")
    start=coords()
    ev("jumpTrace({docId:documents.find(d=>d.kind==='crow').id,path:[],elementId:'order_lines'},0)")
    ev('queue')
    assert page.input_value('#columnName')=='order_id'
    ev("diagram.graph.zoomTo(1.8)")
    table=coords()
    nav('navBack')
    assert selection()==['Check'],selection()
    check(start)
    nav('navNext')
    check(table)
    assert page.input_value('#columnName')=='order_id'
    nav('navMarks')
    assert page.input_value('#markName')=='order_lines.order_id'
    page.fill('#markName','Позиции заказа')
    click('#markForm button')
    click('#markClose')
    ev("diagram.graph.setSelectionCells(diagramItems().filter(c=>c.vertex).slice(0,2))")
    group=selection()
    ev("revealElement('payments')")
    nav('navBack')
    assert selection()==group
    ev("jumpTrace({docId:documents.find(d=>d.kind==='idef0').id,path:['handle'],elementId:'check'})")
    ev('queue')
    assert page.is_disabled('#navNext')
    assert ev('pathIds')==['handle']
    page.keyboard.press('Alt+BracketLeft')
    ev('queue')
    assert selection()==group
    page.keyboard.press('Alt+BracketRight')
    ev('queue')
    assert selection()==['check'] and ev('pathIds')==['handle']
    page.reload()
    page.wait_for_function('!!diagram')
    assert page.is_disabled('#navBack')
    nav('navMarks')
    click('#markList button:first-child')
    ev('queue')
    assert selection()==['order_lines']
    assert page.input_value('#columnName')=='order_id'
    check(table)
    nav('navMarks')
    click('#markList button:last-child')
    assert page.locator('#markList button').count()==0
    assert not errors,errors
    print('History, zoom, selection, nested sheets, branching and saved field bookmarks passed')
