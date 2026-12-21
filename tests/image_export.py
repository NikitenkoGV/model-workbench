"""Offline SVG and PNG fragment export."""
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as ET
from PIL import Image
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
    def export(fmt):
        page.select_option('#imageFormat',fmt)
        page.wait_for_function("!$('imageSave').disabled",timeout=3500)
        with page.expect_download() as save:
            click('#imageSave')
        with TemporaryDirectory() as d:
            path=Path(d)/('diagram.'+fmt.lower())
            save.value.save_as(path)
            if fmt=='SVG':
                return ET.parse(path).getroot()
            with Image.open(path) as im:
                return im.convert('RGBA')
    def check_png(svg):
        page.select_option('#imageFormat','PNG')
        page.select_option('#imageScale','2')
        png=export('PNG')
        assert png.size==tuple(2*int(svg.get(k)) for k in ('width','height'))
        assert png.getpixel((0,0))[3]==0
        assert png.getbbox() and len(png.getcolors(100000))>10
        page.select_option('#imageBg','white')
        page.select_option('#imageScale','1')
        white=export('PNG')
        assert white.getpixel((0,0))==(255,255,255,255)
        assert white.size[0]*2==png.size[0]
    ev("""()=>{const r=modeler.get('elementRegistry');
       modeler.get('selection').select([r.get('Decision'),r.get('Refuse')]);
       modeler.get('canvas').zoom(1.7)}""")
    click('#imageOpen')
    page.select_option('#imageBg','none')
    svg=export('SVG')
    ids={n.get('data-element-id') for n in svg.iter() if n.get('data-element-id')}
    assert {'Decision','Refuse','F3','F3_label'}<=ids and 'Check' not in ids,ids
    assert 'Нет' in ''.join(svg.itertext())
    check_png(svg)
    page.uncheck('#imageLinks')
    assert 'Нет' not in ''.join(export('SVG').itertext())
    click('#imageClose')
    ev("mount(doc('crow','Отчёт',orderSchema('crow','pg')))")
    ev("""()=>{const g=diagram.graph;
      g.model.setValue(diagramItems().find(isLink),'Связь');
      g.setSelectionCells(['customers','orders'].map(id=>g.model.getCell(id)));
      g.zoomTo(1.5)}""")
    before=ev('diagram.snapshot()')
    click('#imageOpen')
    page.select_option('#imageBg','none')
    svg=export('SVG')
    text=''.join(svg.itertext())
    assert 'customers' in text and 'orders' in text and 'Связь' in text and 'payments' not in text,text
    check_png(svg)
    page.uncheck('#imageLinks')
    assert 'Связь' not in ''.join(export('SVG').itertext())
    page.select_option('#imageScope','all')
    assert 'payments' in ''.join(export('SVG').itertext())
    click('#imageClose')
    assert before==ev('diagram.snapshot()')
    ev("diagram.graph.clearSelection()")
    page.set_viewport_size({'width':390,'height':844})
    click('#imageOpen')
    assert ev("$('imageScope').options[1].disabled")
    assert ev("$('imageDialog').scrollWidth<=$('imageDialog').clientWidth")
    page.select_option('#imageFormat','PNG')
    page.select_option('#imageScale','4')
    large=export('PNG')
    assert large.width>3000
    click('#imageClose')
    ev("()=>{const c=diagramItems().find(c=>c.vertex);placeNode(c,6000,300)}")
    click('#imageOpen')
    page.wait_for_function("$('imageInfo').textContent.includes('уменьшите')")
    assert page.is_disabled('#imageSave')
    assert export('SVG').tag.endswith('svg')
    assert not errors,errors
    print('BPMN and Crow fragments, links, labels, transparent and white PNG, SVG and full sheet passed')
