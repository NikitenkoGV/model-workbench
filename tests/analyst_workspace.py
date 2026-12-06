"""Offline regression for navigation, task properties, ERD fields and project import."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with TemporaryDirectory() as tmp, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    page = browser.new_page(viewport={'width': 1440, 'height': 900}, offline=True)
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto((root/'dist/index.html').as_uri())
    page.wait_for_function("current?.kind==='bpmn' && !!modeler")
    page.fill('#findElement','Проверить наличие')
    page.select_option('#elementList','Check')
    page.get_by_label('Вид задачи').select_option('ServiceTask')
    notes=page.get_by_label('Описание BPMN')
    notes.fill('Проверка остатка через API склада')
    notes.press('Tab')
    assert 'API склада' in page.evaluate("modeler.saveXML().then(r=>r.xml)")
    assert page.get_by_label('Вид задачи').input_value()=='ServiceTask'
    page.locator('#neighbors button').first.click()
    assert page.locator('#label').input_value()!='Проверить наличие'
    page.select_option('#notation','crow')
    page.click('#example')
    page.fill('#findElement','orders')
    page.locator('#elementList').select_option(index=1)
    page.locator('#fields summary').click()
    page.select_option('#columnRow','0')
    page.fill('#columnName','new_id')
    page.fill('#columnType','uuid')
    page.click('#columnAdd')
    assert 'PK new_id: uuid' in page.input_value('#label')
    page.select_option('#columnRow','0')
    page.click('#columnRemove')
    assert 'new_id' not in page.input_value('#label')
    page.click('#undo')
    assert 'new_id' in page.input_value('#label')
    page.evaluate("()=>{const g=diagram.graph;g.setSelectionCells(g.getChildVertices(g.getDefaultParent()))}")
    page.locator('#layoutTools summary').click()
    page.select_option('#alignment','left')
    page.click('#align')
    assert page.evaluate('new Set(diagram.snapshot().nodes.map(n=>n.x)).size')==1
    page.click('#undo')
    with page.expect_download() as downloaded:
        page.click('#archive')
    archive=Path(tmp)/'project.json'
    downloaded.value.save_as(archive)
    content=json.loads(archive.read_text())
    assert len(content['documents'])==2 and content['active']==1
    page.locator('#file').set_input_files(archive)
    page.wait_for_function("documents.length===4 && current.kind==='crow'")
    assert page.evaluate("current.data.nodes.some(n=>n.label.includes('new_id'))")
    damaged={**content,'documents':[content['documents'][0],{'name':'bad','kind':'unknown','data':{}}]}
    archive.write_text(json.dumps(damaged))
    page.locator('#file').set_input_files(archive)
    page.wait_for_function("document.querySelector('#status').textContent.includes('Ошибка')")
    assert page.evaluate('documents.length')==4
    page.reload()
    page.wait_for_function('documents.length===4 && !!diagram')
    page.set_viewport_size({'width':390,'height':844})
    page.click('#showLibrary')
    assert page.locator('#notation').is_visible()
    page.click('#showInspector')
    assert page.locator('#findElement').is_visible()
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert not errors,errors
    print('Offline navigation, BPMN, ERD, alignment, project round-trip and mobile panes passed.')
