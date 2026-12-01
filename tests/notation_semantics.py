"""Verify the stored model, rendered shapes and IDEF0 hierarchy in Chromium."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    page = browser.new_page(viewport={'width': 1500, 'height': 950})
    page.set_default_timeout(4000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto((Path(__file__).resolve().parents[1] / 'dist/index.html').as_uri())

    def example(kind):
        page.select_option('#notation', kind)
        page.click('#example')
        page.wait_for_function('k=>current?.kind===k && !!diagram', arg=kind)

    def select(type_name):
        page.evaluate('t=>{const g=diagram.graph;g.setSelectionCell(g.getChildCells(g.getDefaultParent()).find(c=>c.notationType===t))}', type_name)

    def copy_and_check():
        previous = page.input_value('#documents')
        page.click('#copy')
        page.wait_for_function('id=>current.id!==id', arg=previous)

    example('chen')
    select('relation')
    page.get_by_label('Отношение', exact=True).select_option('identifying')
    page.get_by_label('Кратность · Заказ').select_option('many')
    page.get_by_label('Участие · Заказ').select_option('total')
    select('entity')
    page.get_by_label('Сущность', exact=True).select_option('weak')
    copy_and_check()
    select('relation')
    assert page.get_by_label('Отношение', exact=True).input_value() == 'identifying'
    assert page.get_by_label('Участие · Заказ').input_value() == 'total'
    assert page.evaluate("diagram.graph.view.getState(diagram.graph.getSelectionCell()).style.shape") == 'doubleDiamond'
    assert page.evaluate("diagram.exportSVG().includes('Содержит')")
    example('crow')
    select('oneMany')
    for start in ['zeroOne', 'one', 'many', 'zeroMany']:
        for end in ['one', 'many', 'zeroMany', 'zeroOne']:
            page.get_by_label('Начало связи').select_option(start)
            page.get_by_label('Конец связи').select_option(end)
            assert page.evaluate("()=>{const g=diagram.graph,s=g.view.getState(g.getSelectionCell()).style;return [s.startArrow,s.endArrow]}") == [start, end]
    copy_and_check()
    select('oneMany')
    assert page.get_by_label('Конец связи').input_value() == 'zeroOne'
    example('idef0')
    select('input')
    page.get_by_label('Место на стороне блока').select_option('p35')
    assert page.evaluate("diagram.graph.getCellStyle(diagram.graph.getSelectionCell()).entryY") == 0.35
    select('function')
    page.get_by_role('button',name='Декомпозиция A0 →').click()
    page.wait_for_function("pathIds.length===1 && !!diagram")
    page.get_by_role('button',name='Функция',exact=True).click()
    page.locator('#label').fill('Проверить комплектность')
    page.locator('#label').press('Tab')
    assert page.get_by_role('button',name='Декомпозиция A1 →').is_visible()
    page.click('#up')
    page.wait_for_function('!pathIds.length')
    copy_and_check()
    select('function')
    page.get_by_role('button',name='Декомпозиция A0 →').click()
    page.wait_for_function('pathIds.length===1')
    assert page.evaluate("diagram.snapshot().nodes.some(n=>n.code==='A1' && n.label==='Проверить комплектность')")
    assert not errors, errors
    print('Chen participation and identification, 16 cardinality pairs, ICOM attachments and hierarchy passed.')
