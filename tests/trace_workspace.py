"""Offline cross-document acceptance scenario, including copies, lost targets and nested IDEF0."""
import csv
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as tmp, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    page = browser.new_page(offline=True, viewport={'width': 1440, 'height': 900})
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto((root/'dist/index.html').as_uri())
    page.wait_for_function("!!modeler")
    click=lambda id: page.locator('#'+id).click()
    def registry():
        click('registry')
        page.locator('#registryDialog[open]').wait_for()
    def choose(text):
        page.locator('.trace-link button').filter(has_text=text).first.click()
        page.locator('#registryDialog').wait_for(state='hidden')
    def export(id,filename):
        with page.expect_download() as downloaded:
            click(id)
        path=Path(tmp)/filename
        downloaded.value.save_as(path)
        return path
    registry()
    click('traceDemo')
    click('traceCoverage')
    page.select_option('#reqDocument',label='Пример · Остатки товаров')
    assert page.locator('.coverage-row').count()==3
    assert 'С требованиями 1 из 3' in page.inner_text('#traceSummary')
    page.select_option('#coverageFilter','missing')
    assert page.locator('.coverage-row').count()==2
    page.fill('#reqSearch','products')
    with export('matrixExport','coverage.csv').open(encoding='utf-8-sig',newline='') as f:
        rows=list(csv.reader(f,delimiter=';'))
    assert len(rows)==2 and rows[1][2]=='products' and rows[1][-1]==''
    page.locator('.coverage-row .trace-controls button').click()
    page.fill('#reqTitle','Хранить карточку товара')
    page.locator('#reqForm [type=submit]').click()
    assert page.locator('.coverage-row').count()==0
    page.select_option('#coverageFilter','linked')
    page.locator('.coverage-row .trace-controls button').first.click()
    page.once('dialog',lambda dialog:dialog.accept())
    page.locator('.trace-card').last.get_by_text('Удалить требование').click()
    assert page.locator('.trace-card').count()==1
    click('traceMatrix')
    edit=page.locator('.matrix-edit')
    edit.first.click()
    assert page.locator('#linkOptions input:checked').count()==0
    page.locator('#linkOptions input').first.check()
    click('cancelLinks')
    assert edit.first.inner_text()=='+ Привязать'
    edit.last.click()
    page.fill('#linkSearch','products')
    page.locator('#linkOptions input').check()
    page.fill('#linkSearch','records')
    page.locator('#linkOptions input').check()
    click('saveLinks')
    assert page.locator('.trace-matrix td button:not(.matrix-edit)').count()==4
    edit.last.click()
    assert page.locator('#linkOptions input:checked').count()==3
    for term in ['products','records']:
        page.fill('#linkSearch',term)
        page.locator('#linkOptions input').uncheck()
    click('saveLinks')
    click('traceCards')
    page.select_option('#reqDocument',label='Пример · Остатки товаров')
    page.fill('#reqSearch','STOCK_BALANCE')
    assert page.locator('.trace-card').count()==1
    assert page.locator('.trace-link').count()==2
    page.fill('#reqSearch','Проверить наличие')
    assert page.locator('.trace-card').count()==0
    page.select_option('#reqDocument',label='Пример · Проверка остатка')
    assert page.locator('.trace-card').count()==1
    page.fill('#reqSearch','Check')
    click('traceMatrix')
    assert page.locator('.trace-matrix thead th').count()==2
    assert page.locator('.trace-matrix td button:not(.matrix-edit)').inner_text()=='Проверить наличие'
    with export('matrixExport','filtered.csv').open(encoding='utf-8-sig',newline='') as f:
        filtered=list(csv.reader(f,delimiter=';'))
    assert len(filtered)==2 and len(filtered[0])==4 and filtered[1][-1]=='Проверить наличие'
    page.locator('.trace-matrix tbody th button').click()
    assert page.input_value('#reqSearch')=='Check'
    click('traceMatrix')
    page.locator('.trace-matrix td button:not(.matrix-edit)').click()
    page.locator('#registryDialog').wait_for(state='hidden')
    assert page.input_value('#label')=='Проверить наличие'
    page.get_by_label('Вид задачи').select_option('ServiceTask')
    page.fill('#label','Проверить доступное количество')
    page.locator('#label').press('Tab')
    assert page.locator('#attached button').count()==1
    registry()
    assert page.get_by_role('button',name='Пример · Проверка остатка → Проверить доступное количество',exact=True).is_visible()
    choose('stock_balance')
    assert 'stock_balance' in page.input_value('#label')
    click('delete')
    registry()
    page.select_option('#reqFilter','broken')
    assert page.locator('.trace-broken').count()==1
    click('traceMatrix')
    assert 'stock' in page.inner_text('.trace-matrix .trace-broken')
    page.select_option('#reqFilter','gap')
    assert page.locator('.trace-matrix').count()==0
    page.select_option('#reqDocument',label='Пример · Остатки товаров')
    assert page.locator('.trace-matrix tbody tr').count()==1
    edit.first.click()
    page.locator('#linkOptions .trace-broken input').uncheck()
    page.locator('#linkOptions input').first.check()
    page.keyboard.press('Escape')
    assert page.locator('.trace-matrix .trace-broken').count()==1
    click('closeRegistry')
    click('undo')
    registry()
    assert page.locator('.trace-broken').count()==0
    choose('stock_balance')
    click('newLinked')
    page.fill('#reqTitle','Хранить остаток по складу')
    page.fill('#reqAcceptance','Выгрузить остатки по складу')
    page.select_option('#reqState','На согласовании')
    page.locator('#reqForm [type=submit]').click()
    assert page.locator('#attached button').count()==2
    registry()
    page.fill('#reqSearch','по складу')
    assert page.locator('.trace-card').count()==1
    page.get_by_role('button',name='Изменить',exact=True).click()
    page.fill('#reqCode','W-1')
    page.locator('#reqForm [type=submit]').click()
    click('closeRegistry')
    page.select_option('#notation','idef0')
    click('example')
    page.wait_for_function("current.kind==='idef0'")
    page.evaluate("revealElement(diagram.snapshot().nodes.find(n=>n.code==='A0').id)")
    page.get_by_role('button',name='Декомпозиция A0 →').click()
    page.wait_for_function('pathIds.length===1')
    page.get_by_role('button',name='Функция',exact=True).click()
    page.locator('#reqChoice').select_option(label='W-1 · Хранить остаток по складу')
    click('attachReq')
    click('up')
    registry()
    click('traceMatrix')
    page.locator('.trace-matrix td button:not(.matrix-edit)').filter(has_text='A1').first.click()
    page.locator('#registryDialog').wait_for(state='hidden')
    assert page.evaluate('pathIds.length')==1
    assert 'W-1' in page.inner_text('#attached')
    registry()
    with export('traceExport','matrix.csv').open(encoding='utf-8-sig', newline='') as f:
        matrix=list(csv.reader(f,delimiter=';'))
    assert len(matrix)==5 and all(row[-1]=='Есть' for row in matrix[1:])
    click('closeRegistry')
    path=export('archive','project.json')
    bundle=json.loads(path.read_text())
    assert len(bundle['requirements'])==2
    page.locator('#file').set_input_files(path)
    page.wait_for_function('requirements.length===4')
    assert page.evaluate("requirements.slice(2).every(r=>r.links.every(l=>documents.slice(4).some(d=>d.id===l.docId)))")
    page.reload()
    page.wait_for_function('requirements.length===4 && !!diagram')
    damaged={**bundle,'requirements':[{**bundle['requirements'][0],'links':[{'docId':'absent','elementId':'1','path':[]}]}]}
    path.write_text(json.dumps(damaged));page.locator('#file').set_input_files(path)
    page.wait_for_function("document.querySelector('#status').textContent.includes('Ошибка')")
    assert page.evaluate('[documents.length,requirements.length]')==[8,4]
    # Original bundles from before the traceability release had no IDs or requirements.
    old={'format':'MWB-PROJECT/1','active':0,'documents':[{k:v for k,v in bundle['documents'][0].items() if k!='id'}]}
    path.write_text(json.dumps(old));page.locator('#file').set_input_files(path)
    page.wait_for_function('documents.length===9 && !!modeler')
    page.set_viewport_size({'width':390,'height':844});click('showLibrary');registry()
    click('traceMatrix')
    assert page.evaluate("document.querySelector('#registryDialog').getBoundingClientRect().right<=innerWidth")
    assert page.evaluate("()=>{const el=document.querySelector('.matrix-scroll');return el.scrollWidth>el.clientWidth && el.clientWidth<=innerWidth}")
    edit.first.click()
    assert page.evaluate("document.querySelector('#linkDialog').getBoundingClientRect().right<=innerWidth")
    click('cancelLinks')
    click('closeRegistry');page.set_viewport_size({'width':1440,'height':900})
    kinds=page.locator('#notation option').evaluate_all("opts=>opts.map(o=>o.value)")
    for kind in kinds:
        page.select_option('#notation',kind);click('example')
        page.wait_for_function("k=>current.kind===k && (k==='bpmn'?!!modeler:!!diagram)",arg=kind)
        edge=page.evaluate("diagramItems().find(c=>c.edge||c.waypoints).id")
        page.select_option('#elementList',edge);click('attachReq')
        page.locator('#attached button').first.click()
        page.locator('#registryDialog[open]').wait_for()
        assert page.evaluate("()=>{const l=requirements[0].links.at(-1); return l.elementId===selectedTraceCell().id && traceIndex().has(traceKey(l))}")
        card=page.locator('.trace-card').first
        card.locator('.trace-link').last.locator('button').first.click()
        page.locator('#registryDialog').wait_for(state='hidden')
        assert page.evaluate('selectedTraceCell().id')==edge
    assert not errors,errors
    print('Offline BPMN ↔ ERD navigation, rename, delete/undo, IDEF0 sheets, CSV, import isolation, old bundles, mobile and linking an edge in all 16 palettes passed.')
