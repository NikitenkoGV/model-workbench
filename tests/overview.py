"""Offline overview navigation."""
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
    def settle():
        ev('()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
    def target(id):
        settle()
        return ev("""id=>{
            const b=bounds(diagramItems().find(c=>c.id===id)),{ox,oy,scale}=mapTransform;
            const x=b.x+b.width/2,y=b.y+b.height/2;
            const p=new DOMPoint(ox+x*scale,oy+y*scale).matrixTransform($('mapView').getScreenCTM());
            return [x,y,p.x,p.y]
        }""",id)
    def jump(id):
        x,y,a,b=target(id)
        page.mouse.click(a,b)
        settle()
        v=ev('visibleArea()')

        assert abs(v['x']+v['width']/2-x)<8 and abs(v['y']+v['height']/2-y)<8
    click('#mapToggle')
    ev("modeler.get('canvas').zoom(2)")
    route=ev("modeler.get('elementRegistry').get('F5').waypoints")
    jump('Pack')
    assert ev("modeler.get('elementRegistry').get('F5').waypoints")==route
    jump('Start')
    ev("mount(doc('crow','Overview',orderSchema('crow','pg')))")
    ev("diagram.graph.zoomTo(2)")
    snapshot=ev('diagram.snapshot()')
    jump('stock_balance')
    jump('customers')
    jump('orders')

    ev("diagram.graph.setSelectionCell(diagram.graph.model.getCell('orders'))")
    settle()
    assert ev("!!$('mapObjects').querySelector('[fill=\"#ffcd8d\"]')")
    _,_,a,b=target('orders')
    before=ev('visibleArea()')
    page.mouse.move(a,b)
    page.mouse.down()
    page.mouse.move(a+18,b+25,steps=6)
    page.mouse.up()
    settle()
    after=ev('visibleArea()')
    assert after['x']>before['x']+80 and after['y']>before['y']+100
    page.focus('#mapView')
    page.keyboard.press('ArrowDown')
    settle()
    assert ev('visibleArea().y')>after['y']+60
    assert ev('diagram.snapshot()')==snapshot
    page.keyboard.press('Home')
    settle()
    assert ev('diagram.graph.view.scale')<1.3
    assert ev("!diagram.exportSVG().includes('mapFrame')")
    ev('flush()')
    page.reload()
    page.wait_for_function('!!diagram')
    assert page.is_visible('#mapView')
    page.set_viewport_size({'width':390,'height':844})
    settle()
    r=page.locator('#overview').bounding_box()
    assert r['x']>=0 and r['x']+r['width']<=390
    click('#mapClose')
    assert not page.is_visible('#mapView')
    page.reload()
    page.wait_for_function('!!diagram')
    assert not page.is_visible('#mapView')
    assert not errors,errors
    print('Overview navigation, pan, keyboard, selection, zoom, reload and mobile layout passed')
