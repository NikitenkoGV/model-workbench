"""Fixture-based metadata checks plus all browser-generated SQL plans."""
import os
import sys
from pathlib import Path
from unittest.mock import patch, MagicMock
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'dist'))
from migration import migrate, compare, ReviewError
from relational import DIALECTS, NATIVE, ODBC, connector, physical_type, server_schema


def adapters():
    for engine in ODBC:
        db=MagicMock()
        cur=db.cursor.return_value
        schema=None if engine=='firebird' else 'app'
        cur.fetchall.return_value=[('Shop',schema)]
        cur.tables.return_value.fetchall.return_value=[(None,schema,'orders','TABLE',None)]
        cur.columns.return_value.fetchall.return_value=[(None,schema,'orders','a',4,'INTEGER',10,None,0,10,0)]
        cur.primaryKeys.return_value.fetchall.return_value=[(None,schema,'orders','a',1,'pk')]
        cur.statistics.return_value.fetchall.return_value=[(None,schema,'orders',0,None,'idx',1,1,'a',None,None,None,None)]
        cur.foreignKeys.return_value.fetchall.return_value=[]
        _,_,data=server_schema(db,engine)
        assert data['orders']['primary']==['a'] and not data['orders']['unique']
        cur.foreignKeys.side_effect=RuntimeError()
        try:
            server_schema(db,engine)
            raise AssertionError('driver error ignored')
        except ReviewError:
            pass
    assert physical_type('mssql','nvarchar',-1,None,None)=='nvarchar(max)'
    assert physical_type('oracle','NUMBER',22,12,2)=='number(12,2)'
    assert physical_type('db2','DECIMAL',12,12,2)=='decimal(12,2)'
    for engine,expected in {
        'mssql':'ALTER TABLE [app].[orders] ADD [memo] varchar(50) NULL',
        'mysql':'ALTER TABLE `app`.`orders` ADD COLUMN `memo` varchar(50) NULL',
        'oracle':'ALTER TABLE "app"."orders" ADD ("memo" varchar2(50))',
        'db2':'ALTER TABLE "app"."orders" ADD COLUMN "memo" varchar(50)'
    }.items():
        fixture=MagicMock()
        cur=fixture.cursor.return_value
        cols=[(n,col,'int',4,10,0,'NO',0) for n,fields in
              [('orders',['a','b']),('lines',['x','y'])] for col in fields]
        rows=[
            [('Shop','app')],
            [('orders',1),('lines',1),('report',0)],
            cols,
            [('orders','P','pk',2,'b',None,None,None),('orders','P','pk',1,'a',None,None,None),
             ('lines','F','fk',2,'y','app','orders','b'),('lines','F','fk',1,'x','app','orders','a'),
             ('lines','U','uk',1,'x',None,None,None)]
        ]
        def execute(sql):
            if sql in NATIVE[engine]:
                cur.fetchall.return_value=rows[NATIVE[engine].index(sql)]
            elif fail:
                raise RuntimeError()
            else:
                sent.append(sql)
        fail=False
        sent=[]
        cur.execute.side_effect=execute
        _,_,data=server_schema(fixture,engine)
        assert data['orders']['primary']==['a','b']
        assert data['lines']['foreign']==[[['x','y'],'orders',['a','b']]]
        assert data['lines']['unique']==[['x']]
        typ='varchar2(50)' if engine=='oracle' else 'varchar(50)'
        model=[dict(name='orders',primary=['a','b'],foreign=[],unique=[],
               columns=[['a','int',True],['b','int',True],['memo',typ,False]])]
        plan=dict(key=engine,driver=connector(engine),schema=model)
        with patch('migration.sql_connection',return_value=fixture):
            snapshot=migrate(plan,'fixture')
            assert snapshot[2]==[expected],snapshot
            assert not sent
            cols.append(('orders','other','int',4,10,0,'YES',0))
            try:
                migrate(plan,'fixture',snapshot)
                raise AssertionError('drift accepted')
            except ReviewError as exc:
                assert 'изменилась' in str(exc)
            cols.pop()
            fail=True
            try:
                migrate(plan,'fixture',snapshot)
                raise AssertionError('ignored driver failure')
            except ReviewError as exc:
                assert 'фиксация' in str(exc)
            assert not fixture.commit.called
            fail=False
            migrate(plan,'fixture',snapshot)
            assert fixture.commit.called and sent==[expected]


def profiles():
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        page=browser.new_page(offline=True)
        page.goto((root/'dist/index.html').as_uri())
        page.wait_for_function('!!modeler')
        plans=page.evaluate("""async()=>{
          const plans=[];
          const setup=setupDeployment;
          setupDeployment=p=>{setup(p);if(p)plans.push(p)};
          for(const [key,profile] of Object.entries(databaseProfiles)){
            if(profile.family)continue;
            await mount(doc('crow',key,orderSchema('crow',key)));
            openSql();
            if($('dbCompare').hidden||$('sqlSave').disabled)throw Error(key+' '+$('sqlErrors').textContent);
            $('sqlDialog').close();
          }
          return plans;
        }""")
        assert {p['key'] for p in plans}==set(DIALECTS)
        for plan in plans:
            key=plan['key']
            engine=DIALECTS[key]
            assert plan['driver']==connector(engine),key
            commands,notes=compare(engine,plan['schema'],{})
            assert not notes and sum(c.startswith('CREATE TABLE') for c in commands)==6,key
            assert sum(c.count('FOREIGN KEY') for c in commands)==5,key
            assert commands==plan['commands'],key
        browser.close()
        print(len(plans),'profiles, native metadata fixtures, ODBC, DDL, drift and failed apply passed')


if __name__=='__main__':
    adapters()
    profiles()
