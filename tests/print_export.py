"""Check printed output in offline Chromium."""
import fitz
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
    def pdf():
        page.wait_for_function("!$('imageSave').disabled",timeout=3000)
        data=page.pdf(prefer_css_page_size=True,print_background=True)
        return fitz.open(stream=data,filetype='pdf')
    click('#imageOpen')
    page.select_option('#imageFormat','PDF')
    doc=pdf()
    assert len(doc)==1 and abs(doc[0].rect.width-842)<2
    assert 'Покупатель' in doc[0].get_text() and '1 / 1' in doc[0].get_text()
    assert len(doc[0].get_drawings())>10
    assert 'Экспорт и печать' not in doc[0].get_text()
    ev('window.print=()=>window.printCalled=true')
    click('#imageSave')
    assert ev('window.printCalled')
    click('#imageClose')
    page.wait_for_function("!$('printSheets')&&!$('printStyle')")
    ev("mount(doc('crow','Заказы',orderSchema('crow','pg')))")
    before=ev('diagram.snapshot()')
    click('#imageOpen')
    page.select_option('#paperScale','150')
    doc=pdf()
    assert len(doc)==page.locator('#paperPreview .diagramPage').count()==4
    for i,p in enumerate(doc):
        assert f'{i+1} / 4' in p.get_text()
        assert p.get_drawings()
    assert 'customers' in doc[0].get_text() and 'stock_balance' in doc[3].get_text()
    click('#imageClose')
    ev("()=>{const g=diagram.graph;g.setSelectionCells(['customers','orders'].map(id=>g.model.getCell(id)))}")
    click('#imageOpen')
    page.select_option('#paperSize','A3')
    page.select_option('#paperDirection','tall')
    page.select_option('#paperScale','fit')
    page.uncheck('#paperHeader')
    doc=pdf()
    assert len(doc)==1
    assert abs(doc[0].rect.width-842)<2 and abs(doc[0].rect.height-1191)<2
    text=doc[0].get_text()
    assert 'customers' in text and 'orders' in text and 'payments' not in text
    assert 'Заказы' not in text and '1 / 1' not in text
    page.select_option('#imageFormat','SVG')
    page.wait_for_function("!$('printSheets')&&!$('printStyle')")
    assert before==ev('diagram.snapshot()')
    click('#imageClose')
    ev("()=>{const g=diagram.graph;g.clearSelection();placeNode(g.model.getCell('payments'),18000,18000)}")
    page.set_viewport_size({'width':390,'height':844})
    click('#imageOpen')
    page.select_option('#imageFormat','PDF')
    page.select_option('#paperScale','200')
    page.wait_for_function("$('imageInfo').textContent.includes('36')")
    assert page.is_disabled('#imageSave')
    page.select_option('#paperScale','fit')
    page.wait_for_function("!$('imageSave').disabled")
    assert ev("$('imageDialog').scrollWidth<=$('imageDialog').clientWidth")
    assert not errors,errors
    print('Offline print, BPMN, Crow, A4 tiles, A3 fragment, headers, limits and cleanup passed')
