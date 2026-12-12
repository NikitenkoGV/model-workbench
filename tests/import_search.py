"""SQL import round trips and cross-document navigation without a network."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    page=browser.new_page(offline=True,viewport={'width':1440,'height':900})
    page.set_default_timeout(5000)
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.goto((root/'dist/index.html').as_uri())
    page.wait_for_function('!!modeler')
    page.click('#openImport')
    page.fill('#importSource','CREATE TABLE test (x int); DROP TABLE test;')
    assert page.is_disabled('#importCreate')
    assert page.evaluate('documents.length')==1
    page.fill('#importSource','''-- Two fields in a reference with different names
        CREATE TABLE parent (a bigint, b int, PRIMARY KEY (a,b));
        CREATE TABLE child (id bigint PRIMARY KEY, label text NOT NULL UNIQUE,
          x int NOT NULL, y bigint NOT NULL, price numeric(12, 2),
          CONSTRAINT ref FOREIGN KEY (x,y) REFERENCES parent(b,a));''')
    assert page.is_enabled('#importCreate'),page.inner_text('#importSummary')
    page.click('#importCreate')
    page.wait_for_function("current.kind==='crow'")
    page.reload()
    page.wait_for_function("!!diagram")
    page.click('#sqlOpen')
    sql=page.input_value('#sqlPreview')
    assert 'FOREIGN KEY ("y", "x") REFERENCES "parent" ("a", "b")' in sql,sql
    assert '"label" text NOT NULL' in sql and 'UNIQUE ("label")' in sql
    page.click('#sqlClose')
    page.select_option('#documents',page.evaluate('documents[0].id'))
    page.wait_for_function('!!modeler')
    page.keyboard.press('Control+k')
    page.fill('#projectQuery','child.price')
    page.locator('#projectQuery').press('Enter')
    page.wait_for_function("document.getElementById('label').value.startsWith('child')")
    assert page.input_value('#columnName')=='price'
    page.click('#editAttributes')
    assert page.locator('#importedRules input:checked').count()==4
    page.click('#cancelAttributes')
    for key in ['pg','mysql','mssql','db2','oracle','ingres']:
        page.click('#templates')
        page.select_option('#projectDatabase',key)
        page.select_option('#templateKind','crow')
        page.click('#createTemplate')
        page.click('#sqlOpen')
        page.wait_for_selector('#sqlPreview')
        sql=page.input_value('#sqlPreview')
        page.click('#sqlClose')
        page.locator('#file').set_input_files({'name':'test.sql','mimeType':'text/plain','buffer':sql.encode()})
        page.wait_for_selector('#importDialog[open]')
        assert page.is_enabled('#importCreate'),page.inner_text('#importSummary')
        page.click('#importCreate')
        page.wait_for_selector('#importDialog',state='hidden')
        page.click('#sqlOpen')
        page.wait_for_selector('#sqlPreview')
        assert page.input_value('#sqlPreview')==sql,key
        page.click('#sqlClose')
    page.click('#searchProject')
    page.fill('#projectQuery','ORD-02')
    page.locator('#projectResults button').first.click()
    page.wait_for_selector('#registryDialog[open]')
    assert not errors,errors
    print('SQL import and export in six profiles, composite FK, rejected statements, reload and search passed.')
