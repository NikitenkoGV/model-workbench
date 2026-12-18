"""Current-schema adapters for the relational catalog."""
from contextlib import closing


class ReviewError(Exception):
    pass


def empty():
    return dict(columns={}, primary=[], unique=[], foreign=[])


FAMILIES = {
    'pg':'pg pgpro aurorapg rdspg azurepg cloudpg alloydb yandexpg neon supabase timescale yugabyte cockroach edb',
    'mysql':'mysql mariadb percona tidb auroramysql rdsmysql cloudmysql azuremysql yandexmysql oceanbase',
    'mssql':'mssql azuresql azuremi rdssql cloudsqlserver',
    'oracle':'oracle rdsoracle oracleautonomous',
    'db2':'db2 rdsdb2',
}
ODBC = ('ingres','firebird','hana','snowflake','redshift','h2')
DIALECTS = {key:family for family,keys in FAMILIES.items() for key in keys.split()}
DIALECTS.update({key:key for key in (*ODBC,'sqlite','duckdb')})


def connector(dialect):
    return 'odbc' if dialect in (*ODBC,'mssql','db2') else dialect


# Context, relation kinds, columns, and one row per ordered key component.
MYSQL = (
    "SELECT DATABASE(), DATABASE()",
    """SELECT TABLE_NAME, CASE WHEN TABLE_TYPE='BASE TABLE' THEN 1 ELSE 0 END
       FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE()""",
    """SELECT TABLE_NAME,COLUMN_NAME,COLUMN_TYPE,CHARACTER_MAXIMUM_LENGTH,NUMERIC_PRECISION,
       NUMERIC_SCALE,IS_NULLABLE,GENERATION_EXPRESSION FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME,ORDINAL_POSITION""",
    """SELECT k.TABLE_NAME,c.CONSTRAINT_TYPE,k.CONSTRAINT_NAME,k.ORDINAL_POSITION,k.COLUMN_NAME,
       k.REFERENCED_TABLE_SCHEMA,k.REFERENCED_TABLE_NAME,k.REFERENCED_COLUMN_NAME
       FROM information_schema.KEY_COLUMN_USAGE k JOIN information_schema.TABLE_CONSTRAINTS c
       ON c.CONSTRAINT_SCHEMA=k.CONSTRAINT_SCHEMA AND c.TABLE_NAME=k.TABLE_NAME
       AND c.CONSTRAINT_NAME=k.CONSTRAINT_NAME WHERE k.TABLE_SCHEMA=DATABASE()
       AND c.CONSTRAINT_TYPE IN ('PRIMARY KEY','FOREIGN KEY','UNIQUE')"""
)
MSSQL = (
    "SELECT DB_NAME(), SCHEMA_NAME()",
    """SELECT name,CASE WHEN type='U' THEN 1 ELSE 0 END FROM sys.objects
       WHERE schema_id=SCHEMA_ID() AND type IN ('U','V','SN','ET')""",
    """SELECT o.name,c.name,TYPE_NAME(c.user_type_id),
       CASE WHEN TYPE_NAME(c.user_type_id) IN ('nvarchar','nchar') AND c.max_length>0
       THEN c.max_length/2 ELSE c.max_length END,c.precision,c.scale,
       CASE WHEN c.is_nullable=1 THEN 'YES' ELSE 'NO' END,c.is_computed
       FROM sys.columns c JOIN sys.objects o ON c.object_id=o.object_id
       WHERE o.schema_id=SCHEMA_ID() AND o.type='U' ORDER BY o.name,c.column_id""",
    """SELECT t.name,CASE WHEN i.is_primary_key=1 THEN 'P' ELSE 'U' END,i.name,
       k.key_ordinal,COL_NAME(t.object_id,k.column_id),NULL,NULL,NULL
       FROM sys.tables t JOIN sys.indexes i ON t.object_id=i.object_id
       JOIN sys.index_columns k ON k.object_id=t.object_id AND k.index_id=i.index_id
       WHERE t.schema_id=SCHEMA_ID() AND i.is_unique=1 AND i.has_filter=0
       AND i.is_disabled=0 AND k.key_ordinal>0
       UNION ALL
       SELECT t.name,'R',f.name,k.constraint_column_id,COL_NAME(t.object_id,k.parent_column_id),
       OBJECT_SCHEMA_NAME(k.referenced_object_id),OBJECT_NAME(k.referenced_object_id),
       COL_NAME(k.referenced_object_id,k.referenced_column_id)
       FROM sys.tables t JOIN sys.foreign_keys f ON t.object_id=f.parent_object_id
       JOIN sys.foreign_key_columns k ON f.object_id=k.constraint_object_id
       WHERE t.schema_id=SCHEMA_ID()"""
)
ORACLE = (
    "SELECT SYS_CONTEXT('USERENV','DB_NAME'),SYS_CONTEXT('USERENV','CURRENT_SCHEMA') FROM dual",
    """SELECT object_name,CASE WHEN object_type='TABLE' THEN 1 ELSE 0 END FROM all_objects
       WHERE owner=SYS_CONTEXT('USERENV','CURRENT_SCHEMA') AND object_type IN ('TABLE','VIEW','SYNONYM','MATERIALIZED VIEW')""",
    """SELECT table_name,column_name,data_type,CASE WHEN data_type='RAW' THEN data_length ELSE char_length END,
       data_precision,data_scale,nullable,virtual_column FROM all_tab_cols
       WHERE owner=SYS_CONTEXT('USERENV','CURRENT_SCHEMA') AND hidden_column='NO'
       ORDER BY table_name,column_id""",
    """SELECT k.table_name,k.constraint_type,k.constraint_name,c.position,c.column_name,
       r.owner,r.table_name,r.column_name
       FROM all_constraints k JOIN all_cons_columns c ON k.owner=c.owner AND k.constraint_name=c.constraint_name
       LEFT JOIN all_cons_columns r ON r.owner=k.r_owner AND r.constraint_name=k.r_constraint_name AND r.position=c.position
       WHERE k.owner=SYS_CONTEXT('USERENV','CURRENT_SCHEMA') AND k.constraint_type IN ('P','U','R')"""
)
DB2 = (
    "VALUES (CURRENT SERVER, CURRENT SCHEMA)",
    """SELECT TABNAME,CASE WHEN TYPE='T' THEN 1 ELSE 0 END FROM SYSCAT.TABLES WHERE TABSCHEMA=CURRENT SCHEMA""",
    """SELECT TABNAME,COLNAME,TYPENAME,LENGTH,LENGTH,SCALE,NULLS,GENERATED
       FROM SYSCAT.COLUMNS WHERE TABSCHEMA=CURRENT SCHEMA ORDER BY TABNAME,COLNO""",
    """SELECT k.TABNAME,k.TYPE,k.CONSTNAME,c.COLSEQ,c.COLNAME,
       r.REFTABSCHEMA,r.REFTABNAME,p.COLNAME
       FROM SYSCAT.TABCONST k JOIN SYSCAT.KEYCOLUSE c ON k.TABSCHEMA=c.TABSCHEMA
       AND k.TABNAME=c.TABNAME AND k.CONSTNAME=c.CONSTNAME
       LEFT JOIN SYSCAT.REFERENCES r ON r.TABSCHEMA=k.TABSCHEMA AND r.TABNAME=k.TABNAME AND r.CONSTNAME=k.CONSTNAME
       LEFT JOIN SYSCAT.KEYCOLUSE p ON p.TABSCHEMA=r.REFTABSCHEMA AND p.TABNAME=r.REFTABNAME
       AND p.CONSTNAME=r.REFKEYNAME AND p.COLSEQ=c.COLSEQ
       WHERE k.TABSCHEMA=CURRENT SCHEMA AND k.TYPE IN ('P','U','F')"""
)
NATIVE = dict(mysql=MYSQL,mssql=MSSQL,oracle=ORACLE,db2=DB2)


def physical_type(engine, typ, size, precision, scale):
    typ = typ.strip().lower()
    if engine=='mysql':
        return typ
    if typ in ('varchar','char','varchar2','nvarchar2','nvarchar','nchar','varbinary','raw') and size:
        return typ+'('+('max' if size==-1 else str(size))+')'
    if typ in ('decimal','numeric','number') and precision:
        return f'{typ}({precision},{scale or 0})'
    if engine=='mssql' and typ in ('datetime2','time') and scale not in (7,None):
        return f'{typ}({scale})'
    return typ


def assemble_keys(objects, schema, rows):
    groups = {}
    for table, kind, key, seq, field, owner, parent, target in rows:
        if not objects.get(table):
            continue
        kind = kind.strip()
        if kind in ('R','F','FOREIGN KEY'):
            if not parent or not target:
                raise ReviewError('Недоступны столбцы внешнего ключа '+table+'. Проверьте права на каталог.')
            if owner and owner!=schema:
                parent = owner+'.'+parent
        groups.setdefault((table,kind,key,parent),[]).append((int(seq),field,target))
    for (table,kind,_,parent),parts in sorted(groups.items(),key=lambda item:str(item[0])):
        parts.sort()
        if [p[0] for p in parts]!=list(range(1,len(parts)+1)):
            raise ReviewError('Не удалось определить порядок полей ключа '+table+'.')
        fields = [p[1] for p in parts]
        item = objects[table]
        if kind in ('P','PRIMARY KEY'):
            item['primary'] = fields
        elif kind in ('U','UNIQUE'):
            item['unique'].append(fields)
        else:
            item['foreign'].append([fields,parent,[p[2] for p in parts]])


def query(cursor, sql):
    cursor.execute(sql)
    return cursor.fetchall()


def native_schema(cursor, engine):
    context,tables,columns,keys = NATIVE[engine]
    database,schema = query(cursor,context)[0]
    if not schema:
        raise ReviewError('Не выбрана схема базы данных.')
    schema = schema.strip()
    result = {}
    for name,base in query(cursor,tables):
        if not base:
            result[name] = None
        else:
            result.setdefault(name,empty())
    for name,field,typ,size,prec,scale,nullable,generated in query(cursor,columns):
        if result.get(name):
            computed = str(generated or '').strip().upper() not in ('','0','NO','FALSE','N')
            result[name]['columns'][field] = (physical_type(engine,typ,size,prec,scale),nullable in ('NO','N'),computed)
    assemble_keys(result,schema,query(cursor,keys))
    return database.strip(),schema,result


ODBC_CONTEXT = {
    'ingres':"SELECT dbmsinfo('database'), dbmsinfo('username')",
    'firebird':"SELECT RDB$GET_CONTEXT('SYSTEM','DB_NAME'), NULL FROM RDB$DATABASE",
    'hana':"SELECT CURRENT_USER, CURRENT_SCHEMA FROM DUMMY",
    'snowflake':"SELECT CURRENT_DATABASE(), CURRENT_SCHEMA()",
    'redshift':"SELECT current_database(), current_schema()",
    'h2':"SELECT CURRENT_CATALOG, CURRENT_SCHEMA"
}


def odbc_schema(cursor, engine):
    database,schema = query(cursor,ODBC_CONTEXT[engine])[0]
    schema = schema.strip() if schema else None
    if not schema and engine!='firebird':
        raise ReviewError('Выберите текущую схему в настройках ODBC.')
    result,keys = {},[]
    objects = cursor.tables(schema=schema).fetchall()
    for catalog,owner,table,kind,*_ in objects:
        if (owner and owner.strip()!=schema) or kind not in ('TABLE','BASE TABLE','VIEW'):
            continue
        if catalog and engine=='snowflake' and catalog!=database:
            continue
        if kind=='VIEW':
            result[table] = None
            continue
        obj = result[table] = empty()
        params = dict(table=table,schema=owner,catalog=catalog)
        for row in cursor.columns(**params).fetchall():
            if row[2]!=table or row[1]!=owner:
                continue
            typ = physical_type(engine,row[5],row[6],row[6],row[8])
            obj['columns'][row[3]] = (typ,row[10]==0,False)
        pk = sorted(cursor.primaryKeys(**params).fetchall(),key=lambda r:r[4])
        obj['primary'] = [row[3] for row in pk]
        unique = {}
        for row in cursor.statistics(**params,unique=True).fetchall():
            if not row[3] and row[8] and row[12] is None:
                unique.setdefault(row[5],[]).append((row[7],row[8]))
        for index in sorted(unique):
            fields = [field for _,field in sorted(unique[index])]
            if fields!=obj['primary']:
                obj['unique'].append(fields)
        for row in cursor.foreignKeys(foreignTable=table,foreignSchema=owner,foreignCatalog=catalog).fetchall():
            keys.append((table,'F',row[11],row[8],row[7],row[1],row[2],row[3]))
    assemble_keys(result,schema,keys)
    return database.strip(),schema,result


def server_schema(db,engine):
    with closing(db.cursor()) as cursor:
        try:
            database,schema,objects = (native_schema if engine in NATIVE else odbc_schema)(cursor,engine)
        except ReviewError:
            raise
        except Exception as exc:
            raise ReviewError('Не удалось прочитать системный каталог '+engine+' ('+type(exc).__name__+
                              '). Проверьте права на метаданные и поддержку драйвера.') from exc
    if any(item is not None and not item['columns'] for item in objects.values()):
        raise ReviewError('Доступна только часть метаданных таблиц. Проверьте права на чтение каталога.')
    label = database if not schema or database==schema else database+'.'+schema
    return label,schema,objects
