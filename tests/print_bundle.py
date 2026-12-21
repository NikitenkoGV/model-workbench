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
    ev("""async()=>{
      const project=analystProject('pg')
      project.documents=project.documents.filter(d=>['crow','idef0'].includes(d.kind))
      project.requirements=[]
      await importWorkspace(project)
      revealElement('customers')
      diagram.graph.zoomTo(1.35)
    }""")
    state="[current.id,session,diagram.snapshot(),visibleArea(),designSelection().map(c=>c.id),$('navBack').title]"
    before=ev(state)
    click('#imageOpen')
    page.select_option('#imageScope','bundle')
    assert page.locator('#bundleList input').count()==4
    click('#bundleNone')
    assert page.is_disabled('#imageSave')
    click('#bundleAll')
    doc=pdf()
    assert len(doc)==4
    assert 'Покупатель' in doc[0].get_text()
    assert 'customers' in doc[1].get_text()
    assert 'Проверить остаток' in doc[3].get_text()
    page.locator('#bundleList>div').nth(1).locator('button').first.click()
    page.locator('#bundleList input').nth(2).uncheck()
    doc=pdf()
    assert len(doc)==3
    assert 'customers' in doc[0].get_text() and 'Покупатель' in doc[1].get_text()
    for i,p in enumerate(doc):
        assert f'{i+1} / 3' in p.get_text()
    page.select_option('#paperScale','150')
    doc=pdf()
    assert len(doc)>3 and len(doc)==page.locator('#paperPreview .diagramPage').count()
    for i,p in enumerate(doc):
        assert f'{i+1} / {len(doc)}' in p.get_text()
    click('#imageClose')
    assert before==ev(state)
    ev("importWorkspace(analystProject('pg'))")
    click('#imageOpen')
    page.select_option('#paperScale','fit')
    page.select_option('#imageScope','bundle')
    click('#bundleAll')
    page.wait_for_function("!$('imageSave').disabled",timeout=12000)
    full=pdf()
    assert len(full)==20,len(full)
    assert all(p.get_drawings() for p in full)
    page.select_option('#imageFormat','SVG')
    page.wait_for_function("!$('printSheets')&&!$('printStyle')")
    assert page.input_value('#imageScope')=='all'
    assert not errors,errors
    print('Mixed BPMN, Crow and nested IDEF0 book, order, tiling and active view passed')
