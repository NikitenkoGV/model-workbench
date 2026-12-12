"""Offline checks for DB profiles, staged attribute editing and linked templates."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    page = browser.new_page(offline=True, viewport={'width': 1440, 'height': 900})
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto((root/'dist/index.html').as_uri())
    page.wait_for_function('!!modeler')
    page.click('#templates')
    page.select_option('#templateKind','crow')
    page.click('#createProject')
    page.wait_for_function('documents.length===16')
    assert page.evaluate('requirements.length')==4
    assert page.evaluate('requirements.every(r=>r.links.every(l=>traceIndex().has(traceKey(l))))')
    ids=page.evaluate('documents.slice(1).map(d=>d.id)')
    for doc_id in ids:
        page.select_option('#documents',doc_id)
        page.wait_for_function('id=>current.id===id && (modeler||diagram) && diagramItems().length>0',arg=doc_id)
        if page.evaluate('!!diagram'):
            assert page.evaluate('diagram.snapshot().edges.length>0')
            assert page.evaluate('modelIssues(current.kind,diagramItems().filter(c=>c.vertex),diagramItems().filter(c=>c.edge)).length')==0
    page.select_option('#documents',page.evaluate("documents.find(d=>d.kind==='crow').id"))
    page.wait_for_function("current.kind==='crow'")
    page.select_option('#elementList','orders')
    page.click('#editAttributes')
    page.locator('#attributeRows tr').nth(1).locator('button').last.click()
    page.click('#addParentKeys')
    assert '1' in page.inner_text('#attributeError')
    page.click('#addAttribute')
    row=page.locator('#attributeRows tr').last
    row.locator('input').first.fill('is_paid')
    assert row.locator('input').last.input_value()=='boolean'
    row.locator('input').last.fill('text')
    row.locator('input').first.fill('is_active')
    assert row.locator('input').last.input_value()=='text'
    row.get_by_text('Авто').click()
    page.click('#applyAttributes')
    assert 'is_active: boolean' in page.input_value('#label')
    assert 'FK customer_id: bigint' in page.input_value('#label')
    page.click('#undo')
    assert 'is_active' not in page.input_value('#label')
    for key,field in [('pg','numeric(12,2)'),('mysql','decimal(12,2)'),('oracle','number(12,2)'),
                      ('db2','decimal(12,2)'),('ingres','decimal(12,2)'),('mssql','decimal(12,2)')]:
        page.click('#templates')
        page.select_option('#projectDatabase',key)
        page.select_option('#templateKind','crow')
        before=page.evaluate('documents.length')
        page.click('#createTemplate')
        page.wait_for_function('n=>documents.length>n',arg=before)
        page.click('#sqlOpen')
        page.wait_for_selector('#sqlDialog[open]')
        assert page.is_enabled('#sqlSave'),page.inner_text('#sqlErrors')
        sql=page.input_value('#sqlPreview')
        assert sql.count('CREATE TABLE')==6 and sql.count('FOREIGN KEY')==5 and field in sql
        page.click('#sqlClose')
    page.reload()
    page.wait_for_function("current?.data.database==='mssql' && !!diagram")
    page.select_option('#entityPreset','products')
    page.locator('#shapes button').first.click()
    assert 'is_active: bit' in page.input_value('#label')
    assert 'name: nvarchar(255)' in page.input_value('#label')
    assert not errors,errors
    print('15 linked diagrams, 6 database profiles, DDL, FK inheritance, type overrides, undo and reload passed.')
