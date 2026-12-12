"""Read schema metadata, plan additive changes and recheck before applying."""
from contextlib import closing
from pathlib import Path
import re
from deploy import sql_connection

ENGINES = ('sqlite', 'duckdb', 'pg')


class ReviewError(Exception):
    pass


def quote(name):
    if not name or '\0' in name:
        raise ReviewError('Пустое имя или недопустимый символ.')
    return '"' + name.replace('"', '""') + '"'


def empty():
    return dict(columns={}, primary=[], unique=[], foreign=[])


def sqlite_schema(db):
    result = {}
    for table, kind in db.execute("SELECT name,type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite!_%' ESCAPE '!' ORDER BY name"):
        if kind == 'view':
            result[table] = None
            continue
        item = result[table] = empty()
        pk = {}
        for _, name, typ, required, _, pos, hidden in db.execute('SELECT * FROM pragma_table_xinfo(?)',(table,)):
            item['columns'][name] = (typ, bool(required or pos), bool(hidden))
            if pos:
                pk[pos] = name
        item['primary'] = [pk[i] for i in sorted(pk)]
        for _, index, unique, origin, partial in db.execute('SELECT * FROM pragma_index_list(?)',(table,)):
            if unique and origin!='pk' and not partial:
                item['unique'].append([r[2] for r in db.execute('SELECT * FROM pragma_index_info(?)',(index,))])
        refs = {}
        for number, _, parent, local, remote, *_ in db.execute('SELECT * FROM pragma_foreign_key_list(?) ORDER BY id,seq',(table,)):
            ref = refs.setdefault(number,[[],parent,[]])
            ref[0].append(local)
            ref[2].append(remote)
        item['foreign'] = list(refs.values())
    return result


PG_COLUMNS = """
SELECT c.relname,a.attname,pg_catalog.format_type(a.atttypid,a.atttypmod),
       a.attnotnull,a.attgenerated <> ''
FROM pg_catalog.pg_class c JOIN pg_catalog.pg_attribute a ON c.oid=a.attrelid
WHERE c.relnamespace=current_schema()::regnamespace AND a.attnum>0 AND NOT a.attisdropped
ORDER BY c.relname,a.attnum
"""
PG_KEYS = """
SELECT c.relname,k.contype::text,
 ARRAY(SELECT a.attname FROM unnest(k.conkey) WITH ORDINALITY t(n,i)
       JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid AND a.attnum=t.n ORDER BY t.i),
 CASE WHEN p.relnamespace=c.relnamespace THEN p.relname::text ELSE k.confrelid::regclass::text END,
 ARRAY(SELECT a.attname FROM unnest(k.confkey) WITH ORDINALITY t(n,i)
       JOIN pg_catalog.pg_attribute a ON a.attrelid=p.oid AND a.attnum=t.n ORDER BY t.i)
FROM pg_catalog.pg_constraint k JOIN pg_catalog.pg_class c ON c.oid=k.conrelid
LEFT JOIN pg_catalog.pg_class p ON p.oid=k.confrelid
WHERE c.relnamespace=current_schema()::regnamespace AND k.contype IN ('p','u','f')
ORDER BY c.relname,k.oid
"""


def catalog_schema(db, driver):
    if driver=='pg':
        tables = "SELECT relname,relkind='r' FROM pg_catalog.pg_class WHERE relnamespace=current_schema()::regnamespace ORDER BY relname"
        columns, keys = PG_COLUMNS, PG_KEYS
    else:
        tables = "SELECT table_name,table_type='BASE TABLE' FROM information_schema.tables WHERE table_catalog=current_database() AND table_schema=current_schema() ORDER BY table_name"
        columns = """SELECT table_name,column_name,data_type,is_nullable='NO',false
                     FROM information_schema.columns WHERE table_catalog=current_database()
                     AND table_schema=current_schema() ORDER BY table_name,ordinal_position"""
        keys = """SELECT table_name,constraint_type,constraint_column_names,referenced_table,referenced_column_names
                  FROM duckdb_constraints() WHERE database_name=current_database() AND schema_name=current_schema()
                  ORDER BY table_name,constraint_index"""
    result = {name:empty() if base else None for name,base in db.execute(tables).fetchall()}
    for table, name, typ, required, generated in db.execute(columns).fetchall():
        if result.get(table):
            result[table]['columns'][name] = (typ,required,generated)
    for table, kind, fields, parent, remote in db.execute(keys).fetchall():
        item = result.get(table)
        if not item:
            continue
        if kind in ('PRIMARY KEY','p'):
            item['primary'] = fields
        if kind in ('UNIQUE','u'):
            item['unique'].append(fields)
        if kind in ('FOREIGN KEY','f'):
            item['foreign'].append([fields,parent,remote])
    return result


def normalized(typ, driver):
    typ = typ.lower().replace(', ', ',')
    if driver == 'pg':
        typ = typ.replace('character varying','varchar').replace('character(', 'char(').replace('decimal','numeric')
        return {'timestamp without time zone':'timestamp','time without time zone':'time',
                'timestamptz':'timestamp with time zone'}.get(typ,typ)
    if driver == 'duckdb':
        return {'int':'integer','text':'varchar','float':'float','double precision':'double'}.get(typ,typ)
    return typ


def names(fields):
    return '(' + ', '.join(map(quote,fields)) + ')'


def definition(col):
    name, typ, required = col
    if not re.fullmatch(r'(?:int|integer|smallint|bigint|real|double(?: precision)?|float|boolean|date|timestamp(?: with time zone)?|timestamptz|time|text|uuid|jsonb?|bytea|blob|(?:char|varchar|numeric|decimal)(?:\(\d+(?:,\d+)?\))?)',typ):
        raise ReviewError('Проверьте тип поля '+name)
    return quote(name)+' '+typ+(' NOT NULL' if required else '')


def describe(kind, keys):
    if not keys:
        return 'нет'
    def group(fields):
        return '('+', '.join(field or '?' for field in fields)+')'
    if kind=='primary':
        return group(keys)
    if kind=='unique':
        return ', '.join(group(fields) for fields in keys)
    return ', '.join(group(fields)+' → '+parent+group(target) for fields,parent,target in keys)


def compare(driver, desired, actual):
    statements, later, notes = [], [], []
    def lookup(options, name):
        if driver=='pg' or name in options:
            return name
        return next((n for n in options if n.lower()==name.lower()),name)

    model = {t['name']:t for t in desired}
    if not model or len(model)!=len(desired):
        raise ReviewError('Проверьте имена таблиц.')
    extra = set(actual)
    for name, table in model.items():
        key = lookup(actual,name)
        extra.discard(key)
        prefix = name+' · '
        pk, uniques, refs = table['primary'],table['unique'],table['foreign']
        if key not in actual:
            parts = [definition(c) for c in table['columns']]
            if pk:
                parts.append('PRIMARY KEY '+names(pk))
            parts.extend('UNIQUE '+names(fields) for fields in uniques)
            for local,parent,remote in refs:
                target = lookup(actual,parent)
                if target in actual and (not actual[target] or actual[target]['primary']!=remote):
                    raise ReviewError('Сначала проверьте первичный ключ '+parent+' для связи с '+name+'.')
                fk = 'FOREIGN KEY '+names(local)+' REFERENCES '+quote(parent)+' '+names(remote)
                if driver=='pg':
                    later.append('ALTER TABLE '+quote(name)+' ADD '+fk)
                else:
                    parts.append(fk)
            statements.append('CREATE TABLE '+quote(name)+' (\n  '+',\n  '.join(parts)+'\n)')
            continue
        existing = actual[key]
        if not existing:
            notes.append(prefix+'имя занято другим объектом')
            continue
        for kind, label in [('primary','PK'),('unique','UNIQUE'),('foreign','FK')]:
            left, right = table[kind],existing[kind]
            if (left!=right if kind=='primary' else sorted(left,key=str)!=sorted(right,key=str)):
                notes.append(prefix+label+' в БД '+describe(kind,right)+', в модели '+describe(kind,left))
        protected = set(pk)
        for group in uniques:
            protected.update(group)
        for local,_,_ in refs:
            protected.update(local)
        columns = existing['columns']
        unused = set(columns)
        for col in table['columns']:
            field,typ,required = col
            old = lookup(columns,field)
            unused.discard(old)
            label = name+'.'+field+' · '
            if old not in columns:
                if required or field in protected:
                    notes.append(label+'новое обязательное или ключевое поле требует ручной миграции')
                else:
                    statements.append('ALTER TABLE '+quote(name)+' ADD COLUMN '+definition(col))
                continue
            before,mandatory,generated = columns[old]
            if normalized(typ,driver)!=normalized(before,driver):
                notes.append(label+'тип в БД '+before+', в модели '+typ)
            if mandatory!=bool(required or field in pk):
                notes.append(label+('обязательно только в БД' if mandatory else 'обязательно только в модели'))
            if generated:
                notes.append(label+'вычисляемое поле')
        notes.extend(name+'.'+f+' · только в БД' for f in sorted(unused))
    notes.extend(n+' · таблица только в БД' for n in sorted(extra) if actual[n])
    return statements+later, notes


def migrate(plan, dsn, expected=None):
    driver = plan['key']
    if driver not in ENGINES or driver!=plan['driver']:
        raise ReviewError('Сравнение доступно для SQLite, DuckDB и PostgreSQL.')
    writing = expected is not None
    if driver!='pg' and not Path(dsn).expanduser().is_file():
        raise ReviewError('Файл БД отсутствует. Для первой установки используйте «Проверить подключение».')
    with closing(sql_connection(driver,dsn,writing)) as db:
        try:
            if driver=='sqlite':
                db.execute('BEGIN IMMEDIATE' if writing else 'BEGIN')
                label = str(Path(dsn).expanduser().resolve())
                actual = sqlite_schema(db)
            else:
                if driver=='pg':
                    db.execute("SET LOCAL lock_timeout='5s'")
                else:
                    db.execute('BEGIN')
                database,schema = db.execute('SELECT current_database(),current_schema()').fetchone()
                if not schema:
                    raise ReviewError('Нет текущей схемы.')
                label = str(database)+'.'+schema
                actual = catalog_schema(db,driver)
            commands,notes = compare(driver,plan['schema'],actual)
            snapshot = (label,actual,commands,notes)
            if writing:
                if expected!=snapshot or not commands:
                    raise ReviewError('Схема изменилась. Сравните её заново.')
                for statement in commands:
                    db.execute(statement)
                db.commit()
            else:
                db.rollback()
            return snapshot
        except Exception:
            db.rollback()
            raise
