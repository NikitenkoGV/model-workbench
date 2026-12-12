"""Offline catalog checks, type persistence, executable SQLite and DDL round trips."""
from pathlib import Path
import json
import os
import sqlite3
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
    page.click('#databaseCatalog')
    total=page.locator('#databaseResults button').count()
    page.fill('#databaseSearch','MongoDB')
    page.locator('#databaseResults button').click()
    page.click('#sqlOpen')
    page.wait_for_selector('#sqlPreview')
    validators=json.loads(page.input_value('#sqlPreview'))
    assert validators[1]['validator']['$jsonSchema']['properties']['items']['bsonType']=='array'
    page.click('#sqlClose')
    page.click('#databaseCatalog')
    page.fill('#databaseSearch','Своя СУБД')
    page.locator('#databaseResults button').click()
    page.fill('#customFields [name=name]','Local Test')
    page.fill('#customFields [name=id]','TestID')
    page.click('#customForm button[type=submit]')
    page.locator('#shapes button').first.click()
    assert 'customer_id: TestID' in page.input_value('#label')
    page.click('#copy')
    page.wait_for_function('documents.length===4')
    page.reload()
    page.wait_for_function("current?.data.customProfile?.name==='Local Test'")
    with page.expect_download() as downloaded:
        page.click('#dictionary')
    assert json.loads(downloaded.value.path().read_text())['engine']=='Local Test'
    # Exercise each profile through the editor, including SQL preview and re-import.
    result=page.evaluate("""async()=>{
      const results={};
      for(const [key,profile] of Object.entries(databaseProfiles)){
        const kind=profile.family?'storage':'crow';
        const data=profile.family?storeExample(key):orderSchema('crow',key);
        checkGraph(kind,data);
        await mount(doc(kind,profile.name,data));
        if(current.data.database!==key||!diagramItems().length)throw Error(key);
        if(profile.family){
          if(['clickhouse','bigquery'].includes(key))results[key]=storageExport();
          else results[key]='model';
          continue;
        }
        openSql();
        const sql=$('sqlPreview').value;
        if(!sql)throw Error(key+' '+$('sqlErrors').textContent);
        $('sqlDialog').close();
        const restored=importDDL(sql,key);
        if(restored.nodes.length!==6||restored.edges.length!==5)throw Error(key);
        results[key]=sql;
      }
      return results;
    }""")
    assert len(result)==total
    assert 'MergeTree' in result['clickhouse'] and 'INT64' in result['bigquery']
    assert 'ALTER TABLE' not in result['duckdb']
    with sqlite3.connect(':memory:') as db:
        db.execute('PRAGMA foreign_keys=ON')
        db.executescript(result['sqlite'])
        assert len(db.execute('PRAGMA foreign_key_list(order_lines)').fetchall())==2
        try:
            db.execute('insert into orders (order_id,customer_id) values(1,99)')
        except sqlite3.IntegrityError:
            pass
        else:
            raise AssertionError('missing foreign key')
    assert not errors,errors
    print('Catalog entries checked:',total,'· SQL round trips:',sum('CREATE TABLE "' in sql or 'CREATE TABLE [' in sql or 'ALTER TABLE' in sql for sql in result.values()))
