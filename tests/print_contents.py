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
    click('#bundleAll')
    page.check('#bookCover')
    page.check('#bookContents')
    page.fill('#bookTitle','Обработка заказов')
    page.fill('#bookAuthor','Аналитики')
    page.fill('#bookVersion','2.3')
    page.fill('#bookDate','2026-12-21')
    doc=pdf()
    def destinations(page):
        return sorted({link['page']+1 for link in page.get_links()})
    assert len(doc)==6
    assert all(t in doc[0].get_text() for t in ['Обработка заказов','Аналитики','2.3','21.12.2026','Страниц · 6'])
    assert 'Оглавление' in doc[1].get_text() and destinations(doc[1])==[3,4,5,6]
    assert 'Покупатель' in doc[2].get_text()
    page.locator('#bundleList>div').nth(1).locator('button').first.click()
    page.locator('#bundleList input').nth(2).uncheck()
    page.select_option('#paperScale','150')
    tiled=pdf()
    starts=destinations(tiled[1])
    assert len(starts)==3 and starts[0]==3 and starts[1]>4
    assert '3–'+str(starts[1]-1) in tiled[1].get_text()
    assert 'customers' in tiled[2].get_text()
    assert 'Проверить' in ''.join(tiled[i].get_text() for i in range(starts[1]-1,starts[2]-1))
    page.uncheck('#bookCover')
    assert destinations(pdf()[0])[0]==2
    click('#imageClose')
    assert before==ev(state)
    ev("importWorkspace(analystProject('pg'))")
    click('#imageOpen')
    page.select_option('#paperScale','fit')
    page.select_option('#paperDirection','wide')
    page.select_option('#imageScope','bundle')
    assert not page.is_checked('#bookCover') and not page.input_value('#bookAuthor')
    click('#bundleAll')
    page.check('#bookContents')
    page.check('#bookCover')
    page.fill('#bookTitle','Ш'*96)
    page.fill('#bookAuthor','Ш'*70)
    page.fill('#bookVersion','Ш'*24)
    full=pdf()
    assert len(full)==23 and 'Страниц · 23' in full[0].get_text()
    assert destinations(full[1])+destinations(full[2])==list(range(4,24))
    assert ev("""()=>{const p=document.querySelector('#paperPreview .bookCover');
       return p.scrollHeight<=p.clientHeight+1 && p.scrollWidth<=p.clientWidth+1}""")
    page.locator('#paperPreview .bookEntry').first.click()
    assert ev("$('paperPreview').scrollTop")>0
    assert not errors,errors
    print('Cover metadata, internal PDF links, page ranges, reordering and multi-page contents passed')
