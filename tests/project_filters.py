"""Filtered project search across requirements, edges and table fields."""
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
    ev=page.evaluate
    ev("importWorkspace(analystProject('pg'))")
    results=page.locator('#projectResults button')
    def search(kind,query,scope=None):
        if not page.is_visible('#searchDialog'):
            page.keyboard.press('Control+k')
        page.select_option('#queryType',kind)
        if scope:
            page.select_option('#queryDoc',ev('k=>documents.filter(d=>d.kind===k).at(-1).id',scope))
        page.fill('#projectQuery',query)
    search('edge','наличии проверить','bpmn')
    assert results.count()==1,results.all_text_contents()
    assert 'Проверить наличие → Есть в наличии?' in results.first.inner_text()
    assert page.locator('#projectResults mark').count()>=2
    page.press('#projectQuery','Enter')
    page.wait_for_function("selectedTraceCell()?.id==='F2'")
    search('edge','orders customers','crow')
    assert results.count()==1,results.all_text_contents()
    results.first.click()
    page.wait_for_function("current.kind==='crow'&&selectedTraceCell()?.source?.id==='customers'")
    search('PK','order_lines.order_id','crow')
    assert results.count()==1
    page.select_option('#queryType','FK')
    assert results.count()==1
    results.first.click()
    page.wait_for_function("document.getElementById('columnName').value==='order_id'")
    assert page.input_value('#columnKey')=='PK, FK'
    search('rule','ORD-02','idef1x')
    assert not results.count()
    search('node','ord-02','idef0')
    assert results.count()==1,results.all_text_contents()
    results.first.click()
    page.wait_for_function("current.kind==='idef0'&&pathIds[0]==='handle'&&selectedTraceCell()?.id==='check'")
    search('rule','ord-02','idef0')
    assert results.count()==1
    page.click('#queryClear')
    assert results.count()==41
    results.last.click()
    assert results.count()>41
    page.set_viewport_size({'width':390,'height':844})
    assert ev("$('searchDialog').scrollWidth<=$('searchDialog').clientWidth")
    page.fill('#projectQuery','<img src=x>')
    assert results.count()==0
    assert not errors,errors
    print('BPMN and Crow endpoints, PK/FK, IDEF0, traceability, pagination and narrow viewport passed')
