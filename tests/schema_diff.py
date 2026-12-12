"""Exercise migrations through the real loopback editor and database files."""
import os
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'dist'))
from migration import migrate, ReviewError, compare


def exercise(pw, folder, driver, connect):
    file=folder/('catalog.'+driver)
    with connect(str(file)) as db:
        db.execute('CREATE TABLE customers (customer_id integer PRIMARY KEY, legacy text)')
        db.execute("INSERT INTO customers VALUES(7,'keep')")
    server=subprocess.Popen([sys.executable,'start.py','--profile',driver,'--no-browser','--port','0'],
        cwd=root/'dist',env=dict(os.environ,MWB_DSN=str(file)),stdout=subprocess.PIPE,text=True)
    try:
        server.stdout.readline()
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        page=browser.new_page(viewport={'width':1360,'height':900})
        page.set_default_timeout(6000)
        page.goto(server.stdout.readline().strip())
        page.wait_for_function('!!modeler')
        page.evaluate("""async key=>{
          const data=importDDL('CREATE TABLE customers (customer_id integer PRIMARY KEY, name '+(key==='sqlite'?'text':'varchar')+', age integer NOT NULL); CREATE TABLE orders (id integer PRIMARY KEY, customer_id integer, FOREIGN KEY (customer_id) REFERENCES customers(customer_id));',key);
          await mount(doc('crow','Customers',data));
        }""",driver)
        page.click('#sqlOpen')
        def compare():
            page.click('#dbCompare')
            page.wait_for_function("!document.querySelector('#dbCompare').disabled")
            assert page.is_visible('#dbDiff'),page.inner_text('#dbStatus')
        compare()
        sql=page.input_value('#diffSql')
        assert 'CREATE TABLE "orders"' in sql and 'ADD COLUMN "name"' in sql,sql
        assert 'age' not in sql and 'legacy' not in sql
        assert 'age' in page.inner_text('#diffNotes') and 'legacy' in page.inner_text('#diffNotes')
        assert page.is_disabled('#dbApply')
        with page.expect_download() as downloaded:
            page.click('#diffDownload')
        assert downloaded.value.path().read_text()==sql
        with connect(str(file)) as db:
            db.execute('ALTER TABLE customers ADD COLUMN external_change integer')
        page.check('#dbConfirm')
        page.click('#dbApply')
        page.wait_for_function("document.querySelector('#dbStatus').textContent.includes('изменилась')")
        compare()
        assert 'external_change' in page.inner_text('#diffNotes')
        page.check('#dbConfirm')
        page.click('#dbApply')
        page.wait_for_function("!document.querySelector('#dbCompare').disabled")
        assert 'Миграция выполнена' in page.inner_text('#dbStatus'),page.inner_text('#dbStatus')
        compare()
        assert page.is_hidden('#dbApply') and page.is_hidden('#diffDownload')
        with connect(str(file)) as db:
            assert db.execute('SELECT customer_id,legacy,name FROM customers').fetchall()==[(7,'keep',None)]
            assert db.execute('SELECT COUNT(*) FROM orders').fetchone()==(0,)
        browser.close()
        print(driver,'preview, drift rejection, additive migration, retained row and idempotence passed')
    finally:
        server.terminate()
        server.wait()


def check_review(folder):
    file=folder/'review.db'
    with sqlite3.connect(file) as db:
        db.execute('CREATE TABLE contact (id INTEGER PRIMARY KEY, amount TEXT, email TEXT UNIQUE)')
    table=dict(name='contact',columns=[['id','integer',False],['amount','integer',False],
               ['email','text',True],['memo','text',False]],primary=['id'],unique=[],foreign=[])
    plan=dict(driver='sqlite',key='sqlite',schema=[table])
    snapshot=migrate(plan,str(file))
    assert snapshot[2]==['ALTER TABLE "contact" ADD COLUMN "memo" text']
    assert len(snapshot[3])==3,snapshot
    table['columns'].append(['bad','integer NOT NULL',False])
    try:
        migrate(plan,str(file))
        raise AssertionError('unrecognized type')
    except ReviewError:
        pass
    table['columns'].pop()
    plan['schema'].append(dict(name='broken',columns=[['id','integer',False]],primary=['missing'],unique=[],foreign=[]))
    try:
        migrate(plan,str(file),migrate(plan,str(file)))
        raise AssertionError('expected failed second command')
    except sqlite3.OperationalError:
        pass
    with sqlite3.connect(file) as db:
        assert 'memo' not in [r[1] for r in db.execute('pragma table_info(contact)')]
    plan['schema'][1].update(primary=['id'],foreign=[[['id'],'contact',['id']]])
    sql,_=compare('pg',plan['schema'],{})
    assert sql[-1].startswith('ALTER TABLE "broken" ADD FOREIGN KEY')


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
        check_review(Path(tmp))
        exercise(pw,Path(tmp),'sqlite',sqlite3.connect)
        try:
            import duckdb
        except ModuleNotFoundError:
            print('DuckDB not installed')
        else:
            exercise(pw,Path(tmp),'duckdb',duckdb.connect)
