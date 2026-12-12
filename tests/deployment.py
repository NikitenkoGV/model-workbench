"""Generate all profile plans and apply a diagram to a real SQLite database."""
import importlib.util
import os
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'dist'))
import deploy

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    path=Path(tmp)/'target.db'
    env=dict(os.environ,MWB_DSN=str(path))
    server=subprocess.Popen([sys.executable,'start.py','--no-browser','--port','0'],
        cwd=root/'dist',env=env,stdout=subprocess.PIPE,text=True)
    try:
        server.stdout.readline()
        url=server.stdout.readline().strip()
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        page=browser.new_page(viewport={'width':1360,'height':900})
        page.set_default_timeout(6000)
        errors=[]
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.goto(url)
        page.wait_for_function('!!modeler')
        assert page.request.post(page.url+'check',data={}).status==403
        plans=page.evaluate("""()=>{
          return Object.entries(databaseProfiles).map(([key,p])=>{
            if(p.family)return storagePlan(storeExample(key));
            const input=orderSchema('crow',key);for(const e of input.edges)e.meta??={sourceRange:'one',targetRange:'zeroMany'};const model=prepareSql(input);
            for(const r of model.relations){
              const c=r.selected=r.choices[0];
              c.columns=c.fields.map((fields,i)=>fields.find(f=>f.name===(c.mapping?.[i]||c.parent.pk[i].name)));
            }
            const result=generateSql(model);
            if(result.errors.length)throw Error(key+result.errors);
            return connectionPlan(key,result.commands);
          })
        }""")
        assert len(plans)==86
        for plan in plans:
            deploy.validate(plan)
        print(len(plans),'profiles,',sum(p['mode']!='inspect' for p in plans),'creation plans')
        if importlib.util.find_spec('duckdb'):
            import duckdb
            duck=next(plan for plan in plans if plan['key']=='duckdb')
            duckfile=str(Path(tmp)/'target.duckdb')
            deploy.run(duck,duckfile)
            deploy.run(duck,duckfile,True)
            with duckdb.connect(duckfile) as conn:
                assert len(conn.execute('SHOW TABLES').fetchall())==6
        page.select_option('#notation','crow')
        page.select_option('#database','sqlite')
        page.evaluate("mount(doc('crow','Orders',orderSchema('crow','sqlite')) )")
        page.click('#sqlOpen')
        assert page.is_hidden('#dbApply')
        with page.expect_download() as downloaded:
            page.click('#dbPython')
        script=downloaded.value.path()
        assert str(path) not in script.read_text()
        subprocess.run([sys.executable,script],env=env,check=True,stdout=subprocess.PIPE)
        assert not path.exists()
        page.click('#dbTest')
        page.wait_for_selector('#dbConfirm')
        assert not path.exists()
        assert page.is_disabled('#dbApply')
        page.check('#dbConfirm')
        page.click('#dbApply')
        page.wait_for_function("document.querySelector('#dbStatus').textContent.includes('отправлены')")
        with sqlite3.connect(path) as db:
            assert len(db.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall())==6
            assert len(db.execute('PRAGMA foreign_key_list(order_lines)').fetchall())==2
        fail={'driver':'sqlite','key':'sqlite','mode':'ddl','commands':['CREATE TABLE test (id integer)','CREATE TABLE orders (id integer)']}
        try:
            deploy.run(fail,str(path),True)
            raise AssertionError()
        except sqlite3.OperationalError:
            pass
        with sqlite3.connect(path) as db:
            assert not db.execute("SELECT name FROM sqlite_master WHERE name='test'").fetchall()
        page.click('#sqlClose')
        page.select_option('#notation','idef1x')
        page.select_option('#database','sqlite')
        page.click('#example')
        page.click('#sqlOpen')
        page.wait_for_selector('#sqlPreview')
        assert 'CREATE TABLE' in page.input_value('#sqlPreview')
        page.click('#sqlClose')
        page.evaluate("mount(doc('storage','Qdrant',storeExample('qdrant')))")
        page.click('#sqlOpen')
        page.fill('#sqlOptions input','1536')
        assert '1536' in page.input_value('#sqlPreview')
        page.fill('#sqlOptions input','0')
        assert page.is_hidden('#dbPanel') and page.is_disabled('#sqlSave')
        page.fill('#sqlOptions input','512')
        page.click('#dbTest')
        page.wait_for_function("document.querySelector('#dbStatus').textContent.includes('Перезапустите')")
        assert page.is_hidden('#dbApply')
        page.click('#sqlClose')
        page.evaluate("mount(doc('storage','Redis',storeExample('redis')))")
        page.click('#sqlOpen')
        assert 'Запись отключена' in page.inner_text('#dbHint')
        assert not errors,errors
        print('Local API, standalone script, confirmation, SQLite FK, rollback and IDEF1X passed')
    finally:
        server.terminate()
        server.wait()
