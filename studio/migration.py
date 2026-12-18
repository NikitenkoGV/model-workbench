"""Read schema metadata, plan additive changes and recheck before applying."""
from contextlib import closing, suppress
from pathlib import Path
import re
from deploy import sql_connection

from relational import DIALECTS, ReviewError, connector, empty, server_schema


def quote(name, engine='pg'):
    if not name or any(ord(char)<32 for char in name):
        raise ReviewError('Пустое имя или недопустимый символ.')
    left,right = {'mysql':(chr(96),chr(96)),'mssql':('[',']')}.get(engine,('"','"'))
    return left + name.replace(right,right*2) + right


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
    if driver=='mysql':
        typ = re.sub(r'^(bigint|smallint|int)\(\d+\)',r'\1',typ)
        return {'integer':'int','boolean':'tinyint(1)'}.get(typ,typ)
    if driver=='mssql':
        return typ.replace('numeric(', 'decimal(').replace('integer','int')
    if driver=='oracle':
        return {'timestamp(6)':'timestamp'}.get(typ,re.sub(r'^number\((\d+),0\)$',r'number(\1)',typ))
    if driver=='db2':
        return {'int':'integer','character':'char'}.get(typ,typ)
    if driver=='snowflake':
        return {'integer':'number(38,0)','bigint':'number(38,0)','number(10)':'number(10,0)',
                'number(19)':'number(19,0)','string':'varchar'}.get(typ,typ)
    return typ


TYPE = re.compile(r'(?:int|integer|smallint|tinyint|bigint|real|double(?: precision)?|float|boolean|bit|date|datetime2?|timestamp(?: with time zone)?|timestamptz|timestamp_ntz|seconddate|time|text|uuid|uniqueidentifier|jsonb?|bytea|blob|n?clob|super|variant|array|object|string|binary|(?:char|varchar2?|nvarchar|varbinary|raw|numeric|decimal|number)(?:\((?:max|\d+(?:,\d+)?)\))?)')


def definition(col,driver):
    name, typ, required = col
    if not TYPE.fullmatch(typ):
        raise ReviewError('Проверьте тип поля '+name)
    suffix = ' NOT NULL' if required else ' NULL' if driver in ('mssql','mysql') else ''
    return quote(name,driver)+' '+typ+suffix


def add_column(driver,table,col):
    field = definition(col,driver)
    if driver in ('oracle','hana'):
        return 'ALTER TABLE '+table+' ADD ('+field+')'
    keyword = ' ADD ' if driver in ('mssql','firebird','ingres') else ' ADD COLUMN '
    return 'ALTER TABLE '+table+keyword+field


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


def compare(driver, desired, actual, schema=None):
    def ident(name):
        return quote(name,driver)

    def names(fields):
        return '('+', '.join(map(ident,fields))+')'

    def table_name(name):
        return (ident(schema)+'.' if schema else '')+ident(name)

    statements, later, notes = [], [], []
    def lookup(options, name):
        if driver=='pg' or name in options:
            return name
        matches = [n for n in options if n.casefold()==name.casefold()]
        if len(matches)>1:
            raise ReviewError('Неоднозначный регистр имени '+name)
        return matches[0] if matches else name

    model = {t['name']:t for t in desired}
    if not model or len(model)!=len(desired):
        raise ReviewError('Проверьте имена таблиц.')
    if driver!='pg' and len({n.casefold() for n in model})!=len(model):
        raise ReviewError('Таблицы различаются только регистром.')
    extra = set(actual)
    for name, table in model.items():
        key = lookup(actual,name)
        extra.discard(key)
        prefix = name+' · '
        pk, uniques, refs = table['primary'],table['unique'],table['foreign']
        if key not in actual:
            parts = [definition((f,t,required or (driver in ('db2','mssql') and f in pk)),driver)
                     for f,t,required in table['columns']]
            if pk:
                parts.append('PRIMARY KEY '+names(pk))
            parts.extend('UNIQUE '+names(fields) for fields in uniques)
            for local,parent,remote in refs:
                target = lookup(actual,parent)
                if target in actual and actual[target]:
                    remote = [lookup(actual[target]['columns'],f) for f in remote]
                if target in actual and (not actual[target] or actual[target]['primary']!=remote):
                    raise ReviewError('Сначала проверьте первичный ключ '+parent+' для связи с '+name+'.')
                fk = 'FOREIGN KEY '+names(local)+' REFERENCES '+table_name(target)+' '+names(remote)
                if driver not in ('sqlite','duckdb'):
                    later.append('ALTER TABLE '+table_name(name)+' ADD '+fk)
                else:
                    parts.append(fk)
            statements.append('CREATE TABLE '+table_name(name)+' (\n  '+',\n  '.join(parts)+'\n)')
            continue
        if key!=name and driver not in ('sqlite','duckdb','mssql'):
            notes.append(prefix+'в каталоге имя записано как '+key+'. Проверьте регистр.')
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
                    statements.append(add_column(driver,table_name(key),col))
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
    driver = DIALECTS.get(plan['key'])
    if not driver or connector(driver)!=plan['driver']:
        raise ReviewError('Проверьте соответствие профиля и драйвера.')
    qualifier = None
    writing = expected is not None
    if driver in ('sqlite','duckdb') and not Path(dsn).expanduser().is_file():
        raise ReviewError('Файл БД отсутствует. Для первой установки используйте «Проверить подключение».')
    with closing(sql_connection(connector(driver),dsn,writing)) as db:
        try:
            if driver=='sqlite':
                db.execute('BEGIN IMMEDIATE' if writing else 'BEGIN')
                label = str(Path(dsn).expanduser().resolve())
                actual = sqlite_schema(db)
            elif driver in ('pg','duckdb'):
                if driver=='pg':
                    db.execute("SET LOCAL lock_timeout='5s'")
                else:
                    db.execute('BEGIN')
                database,schema = db.execute('SELECT current_database(),current_schema()').fetchone()
                if not schema:
                    raise ReviewError('Нет текущей схемы.')
                label = str(database)+'.'+schema
                actual = catalog_schema(db,driver)
            else:
                label,qualifier,actual = server_schema(db,driver)
            commands,notes = compare(driver,plan['schema'],actual,qualifier)
            snapshot = (label,actual,commands,notes)
            if writing:
                if expected!=snapshot or not commands:
                    raise ReviewError('Схема изменилась. Сравните её заново.')
                completed = 0
                try:
                    if driver in ('sqlite','duckdb','pg'):
                        for statement in commands:
                            db.execute(statement)
                    else:
                        with closing(db.cursor()) as cursor:
                            for statement in commands:
                                cursor.execute(statement)
                                completed += 1
                    db.commit()
                except Exception as exc:
                    if driver not in ('sqlite','duckdb','pg'):
                        raise ReviewError(f'Выполнено команд до ошибки: {completed} из {len(commands)}. '
                                          'Возможна частичная фиксация. Сравните схему заново.') from exc
                    raise
            else:
                db.rollback()
            return snapshot
        except Exception:
            with suppress(Exception):
                db.rollback()
            raise
