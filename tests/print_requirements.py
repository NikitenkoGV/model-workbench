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
      await importWorkspace(analystProject('pg'));
      const r=requirements[1];
      r.links.push({docId:current.id,path:[],elementId:'deleted'});
      requirements.push({id:'extra',code:'TASK-5',state:'Черновик',title:'Без связей',acceptance:'',links:[]});
    }""")
    click('#imageOpen')
    page.select_option('#imageScope','bundle')
    click('#bundleNone')
    page.locator('#bundleList input').nth(2).check()
    page.locator('#bundleList input').nth(5).check()
    page.check('#bookCover')
    page.check('#bookContents')
    page.select_option('#bookRules','selected')
    doc=pdf()
    def destinations(p):
        return {a['page']+1 for a in p.get_links()}
    assert len(doc)==5 and destinations(doc[1])=={3,4,5}
    assert destinations(doc[4])=={3,4}
    text=doc[4].get_text()
    assert 'ORD-02 · На согласовании' in text and 'При заказе 4 единиц' in text
    assert 'ORD-03' not in text and 'TASK-5' not in text
    assert 'Недоступных элементов · 1' in text and 'Связей за пределами комплекта' in text
    assert 'Стр. 3 · ERD' in text and 'Стр. 4 · IDEF0' in text
    page.select_option('#bookRules','all')
    doc=pdf()
    text=''.join(p.get_text() for p in doc)
    assert 'ORD-03' in text and 'TASK-5' in text
    assert 'Нет привязанных элементов' in text and 'Критерии приёмки · Не указаны' in text
    page.locator('#bundleList>div').nth(5).locator('button').first.click()
    page.locator('#bundleList>div').nth(4).locator('button').first.click()
    page.locator('#bundleList>div').nth(3).locator('button').first.click()
    page.select_option('#paperScale','150')
    doc=pdf()
    starts=sorted(destinations(doc[1]))
    assert len(starts)==3 and starts[0]==3
    assert starts[2]>starts[1]+1
    text=''.join(doc[i].get_text() for i in range(starts[2]-1,len(doc)))
    assert 'Стр. 3–' in text and f'Стр. {starts[1]}–{starts[2]-1} · ERD' in text
    click('#imageClose')
    ev("requirements[0].acceptance=Array.from({length:1100},(_,i)=>'word'+i).join(' ')")
    click('#imageOpen')
    page.select_option('#paperDirection','wide')
    page.select_option('#paperScale','fit')
    page.select_option('#imageScope','bundle')
    assert page.input_value('#bookRules')==''
    page.select_option('#bookRules','all')
    doc=pdf()
    text=' '.join(p.get_text() for p in doc)
    assert len(doc)>3 and 'продолжение' in text
    import re
    assert re.findall(r'word(\d+)',text)==list(map(str,range(1100)))
    page.select_option('#bookRules','')
    assert len(pdf())==1
    click('#imageClose')
    ev("requirements=[]")
    click('#imageOpen')
    page.select_option('#imageScope','bundle')
    page.select_option('#bookRules','all')
    page.wait_for_function("$('imageInfo').textContent.includes('нет требований')")
    assert page.is_disabled('#imageSave')
    page.select_option('#bookRules','')
    assert len(pdf())==1
    assert not errors,errors
    print('Requirement filters, stale targets, nested links, tiled ranges and long criteria passed')
