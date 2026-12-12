"""Generate SQL through the offline editor and check validation before download."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    page = browser.new_page(offline=True, viewport={'width': 1440, 'height': 900})
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto((root/'dist/index.html').as_uri())
    page.wait_for_function('!!modeler')
    assert page.is_hidden('#sqlOpen')
    page.select_option('#notation', 'crow')
    page.click('#example')
    page.click('#sqlOpen')
    page.wait_for_selector('#sqlPreview')
    sql = page.input_value('#sqlPreview')
    assert 'PRIMARY KEY ("order_id", "line_no")' in sql
    assert 'FOREIGN KEY ("order_id") REFERENCES "orders" ("order_id")' in sql
    with page.expect_download() as downloaded:
        page.click('#sqlSave')
    assert downloaded.value.path().read_text()==sql
    assert downloaded.value.suggested_filename.endswith('.sql')
    page.click('#sqlClose')
    page.evaluate("revealElement(diagram.snapshot().nodes[1].id)")

    def change(label):
        page.fill('#label',label)
        page.locator('#label').press('Tab')
        page.click('#sqlOpen')
        page.wait_for_selector('#sqlDialog[open]')

    change('Строки "заказа"\nPK id: int\nFK parent_id: bigint')
    assert page.is_disabled('#sqlSave')
    page.select_option('#sqlOptions select','parent_id')
    assert 'CREATE TABLE "Строки ""заказа"""' in page.input_value('#sqlPreview')
    assert '"parent_id" bigint NOT NULL' in page.input_value('#sqlPreview')
    page.click('#sqlClose')
    change('orders\nPK id: int\nid: text; DROP TABLE orders')
    assert page.is_disabled('#sqlSave')
    assert 'Повторяется таблица' in page.inner_text('#sqlErrors')
    assert 'повторяется поле' in page.inner_text('#sqlErrors')
    assert 'поддерживаемый тип' in page.inner_text('#sqlErrors')
    assert not errors,errors
    print('Offline PostgreSQL export, composite PK, FK mapping, identifiers and validation passed.')
