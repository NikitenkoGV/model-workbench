"""Model Workbench: Python 3.10+. Credentials stay on this machine."""
import json
import os
import re
import sqlite3
import sys
from contextlib import closing, suppress
from pathlib import Path


def validate(plan):
    commands = plan['commands']
    if not commands or not isinstance(commands, list):
        raise ValueError('empty plan')
    if plan['mode'] == 'ddl':
        for sql in commands:
            # One generated DDL operation at a time. Never split arbitrary SQL.
            if not re.fullmatch(r'[\w\s.,:=()"\[\]`]+', sql) or not re.match(
                r'CREATE TABLE |ALTER TABLE [^\s]+ ADD (FOREIGN KEY|UNIQUE) |CREATE INDEX FOR ', sql
            ):
                raise ValueError('unsupported identifier')
    elif plan['mode'] == 'collections':
        for command in commands:
            if list(command)[0] != 'create' or set(command) - {'create', 'validator'}:
                raise ValueError('expected collection')


def sql_connection(driver, dsn, apply):
    if driver in ('sqlite', 'duckdb'):
        file = Path(dsn).expanduser().resolve()
        if not apply and not file.exists():
            if not file.parent.is_dir() or not os.access(file.parent, os.W_OK):
                raise PermissionError()
            dsn = ':memory:'
        else:
            dsn = str(file)
        if driver == 'sqlite':
            db = sqlite3.connect(file.as_uri()+'?mode=ro', uri=True) if not apply and file.exists() else sqlite3.connect(dsn)
            db.execute('PRAGMA foreign_keys=ON')
            return db
        import duckdb
        return duckdb.connect(dsn, read_only=not apply and file.exists())
    if driver == 'pg':
        import psycopg
        return psycopg.connect(dsn, connect_timeout=10)
    if driver == 'mysql':
        import mysql.connector
        options = json.loads(dsn)
        if not options.get('database'):
            raise ValueError()
        options.setdefault('connection_timeout', 10)
        if options.get('host') not in ('localhost','127.0.0.1','::1'):
            options.update(ssl_verify_identity=True, ssl_verify_cert=True, ssl_disabled=False)
        return mysql.connector.connect(**options)
    if driver == 'oracle':
        import oracledb
        return oracledb.connect(**json.loads(dsn))
    if driver == 'odbc':
        import pyodbc
        return pyodbc.connect(dsn, timeout=10)
    raise ValueError()


def run(plan, dsn, apply=False):
    validate(plan)
    driver, commands = plan['driver'], plan['commands']
    if apply and plan['mode'] == 'inspect':
        raise ValueError()
    steps = commands if apply else []
    if driver in ('sqlite','duckdb','pg','mysql','odbc','oracle'):
        with closing(sql_connection(driver, dsn, apply)) as db:
            cursor = db if driver=='duckdb' else db.cursor()
            try:
                if driver in ('sqlite','duckdb'):
                    cursor.execute('SELECT name FROM sqlite_master').fetchall()
                    if not apply:
                        return str(Path(dsn).resolve()) + (' · новый файл' if not Path(dsn).exists() else '')
                    cursor.execute('BEGIN')
                elif driver in ('pg','mysql'):
                    query = 'SELECT current_database()' if driver == 'pg' else 'SELECT DATABASE()'
                    if plan['key']=='questdb':
                        query = 'SELECT 1'
                    cursor.execute(query)
                    label = cursor.fetchone()[0]
                    if not apply:
                        return str(label)
                for statement in steps:
                    cursor.execute(statement)
                if apply:
                    db.commit()
            except Exception:
                with suppress(Exception):
                    db.rollback()
                raise
            finally:
                if cursor is not db:
                    cursor.close()
    elif driver == 'mongo':
        from pymongo import MongoClient
        with MongoClient(dsn, serverSelectionTimeoutMS=10000) as client:
            db = client.get_default_database()
            db.command('ping')
            for command in steps:
                db.command(command)
            return db.name
    elif driver == 'redis':
        import redis
        with redis.Redis.from_url(dsn, socket_timeout=10) as client:
            client.ping()
    elif driver == 'clickhouse':
        import clickhouse_connect
        with closing(clickhouse_connect.get_client(**json.loads(dsn))) as client:
            label = client.command('SELECT currentDatabase()')
            for sql in steps:
                client.command(sql)
            return str(label)
    elif driver == 'neo4j':
        from neo4j import GraphDatabase
        conf = json.loads(dsn)
        with GraphDatabase.driver(conf['uri'], auth=(conf['user'],conf['password'])) as client:
            with client.session(database=conf['database']) as session:
                session.run('RETURN 1').consume()
                for sql in steps:
                    session.run(sql).consume()
            return conf['database']
    elif driver == 'bigquery':
        from google.cloud import bigquery
        with bigquery.Client(project=dsn.split('.')[0]) as client:
            client.get_dataset(dsn)
            for sql in steps:
                client.query(sql,job_config=bigquery.QueryJobConfig(default_dataset=dsn)).result()
            return dsn
    elif driver == 'firestore':
        from google.cloud import firestore
        next(firestore.Client(project=dsn).collections(page_size=1),None)
    elif driver == 'spanner':
        from google.cloud import spanner
        project, instance, name = dsn.split('/')
        db = spanner.Client(project=project).instance(instance).database(name)
        db.reload()
        if steps:
            db.update_ddl(steps).result()
        return name
    elif driver == 'ydb':
        import ydb
        with ydb.Driver(**json.loads(dsn),credentials=ydb.credentials_from_env_variables()) as client:
            client.wait(timeout=10,fail_fast=True)
            with ydb.SessionPool(client) as pool:
                for sql in steps:
                    pool.retry_operation_sync(lambda session: session.execute_scheme(sql))
    elif driver == 'dynamo':
        import boto3
        client = boto3.client('dynamodb',region_name=dsn)
        client.list_tables(Limit=1)
        for command in steps:
            client.create_table(**command)
        return dsn
    elif driver == 'keyspaces':
        import boto3
        conf = json.loads(dsn)
        client = boto3.client('keyspaces', region_name=conf['region'])
        client.get_keyspace(keyspaceName=conf['keyspace'])
        for command in steps:
            client.create_table(keyspaceName=conf['keyspace'],**command)
        return conf['keyspace']
    elif driver == 'cql':
        import ssl
        from cassandra.cluster import Cluster
        from cassandra.auth import PlainTextAuthProvider
        opts = json.loads(dsn)
        keyspace = opts.pop('keyspace')
        if 'user' in opts:
            opts['auth_provider'] = PlainTextAuthProvider(opts.pop('user'),opts.pop('password'))
        if 'ca' in opts:
            opts['ssl_context'] = ssl.create_default_context(cafile=opts.pop('ca'))
        with Cluster(**opts) as client:
            session = client.connect(keyspace)
            for sql in steps:
                session.execute(sql)
        return keyspace
    elif driver == 'memcached':
        from pymemcache.client.base import Client
        host,port = dsn.rsplit(':',1)
        with closing(Client((host,int(port)),timeout=10,connect_timeout=10)) as client:
            client.version()
    elif driver == 'cosmos':
        from azure.cosmos import CosmosClient, PartitionKey
        conf = json.loads(dsn)
        with CosmosClient(conf['url'],credential=conf['key']) as client:
            db = client.get_database_client(conf['database'])
            db.read()
            for item in steps:
                db.create_container(id=item['name'],partition_key=PartitionKey(path=item['partitionKey']))
        return conf['database']
    elif driver == 'arangodb':
        from arango import ArangoClient
        conf = json.loads(dsn)
        db = ArangoClient(hosts=conf['hosts']).db(conf['database'],username=conf['username'],password=conf['password'])
        db.version()
        for item in steps:
            db.create_collection(item['name'])
        return conf['database']
    elif driver == 'couchbase':
        from couchbase.auth import PasswordAuthenticator
        from couchbase.cluster import Cluster
        from couchbase.options import ClusterOptions
        conf = json.loads(dsn)
        auth = PasswordAuthenticator(conf['user'],conf['password'])
        with closing(Cluster.connect(conf['uri'],ClusterOptions(auth))) as cluster:
            manager = cluster.bucket(conf['bucket']).collections()
            manager.get_all_scopes()
            for item in steps:
                manager.create_collection(conf['scope'],item['name'])
        return conf['bucket']
    elif driver == 'hbase':
        import happybase
        with closing(happybase.Connection(**json.loads(dsn))) as client:
            client.tables()
            for item in steps:
                client.create_table(item['name'],{item['columnFamily']:dict()})
    elif driver == 'bigtable':
        from google.cloud import bigtable
        project,instance = dsn.split('/')
        db = bigtable.Client(project=project,admin=True).instance(instance)
        db.list_tables()
        for item in steps:
            db.table(item['name']).create(column_families={item['columnFamily']:None})
        return instance
    elif driver == 'tarantool':
        import tarantool
        with closing(tarantool.connect(**json.loads(dsn))) as client:
            client.ping()
    elif driver == 'aerospike':
        import aerospike
        opts = json.loads(dsn)
        client = aerospike.client({'hosts':[(opts['host'],int(opts['port']))]})
        client.connect(opts['user'],opts['password']) if 'user' in opts else client.connect()
        client.close()
    elif driver == 'qdrant':
        from qdrant_client import QdrantClient, models
        with closing(QdrantClient(**json.loads(dsn))) as client:
            client.get_collections()
            for item in steps:
                client.create_collection(collection_name=item['name'],vectors_config=models.VectorParams(
                    size=item['dimension'],distance=models.Distance.COSINE))
    elif driver == 'milvus':
        from pymilvus import MilvusClient
        with closing(MilvusClient(**json.loads(dsn))) as client:
            existing = client.list_collections()
            for item in steps:
                if item['name'] in existing:
                    raise FileExistsError()
                client.create_collection(collection_name=item['name'],dimension=item['dimension'],
                                         vector_field_name=item['vectorField'],metric_type='COSINE')
    elif driver == 'pinecone':
        from pinecone import Pinecone, ServerlessSpec
        conf = json.loads(dsn)
        client = Pinecone(api_key=conf['api_key'])
        client.list_indexes()
        for item in steps:
            client.create_index(name=item['name'],dimension=item['dimension'],metric='cosine',
                                spec=ServerlessSpec(cloud=conf['cloud'],region=conf['region']))
        return conf['region']
    elif driver == 'weaviate':
        import weaviate
        from weaviate.classes.init import Auth
        from weaviate.classes.config import Configure
        conf = json.loads(dsn)
        with weaviate.connect_to_weaviate_cloud(cluster_url=conf['url'],auth_credentials=Auth.api_key(conf['api_key'])) as client:
            client.collections.list_all(simple=True)
            for item in steps:
                client.collections.create(item['name'],vector_config=Configure.Vectors.self_provided())
    elif driver in ('http','search','custom','couchdb'):
        from urllib.request import build_opener, HTTPRedirectHandler, Request
        from urllib.parse import urlsplit
        class NoRedirect(HTTPRedirectHandler):
            def redirect_request(self,*args):
                return None
        url = urlsplit(dsn)
        if url.scheme!='https' and not (url.scheme=='http' and url.hostname in ('localhost','127.0.0.1','::1')):
            raise ValueError()
        headers = {'Content-Type':'application/json'}
        if os.getenv('MWB_AUTH'):
            headers['Authorization'] = os.environ['MWB_AUTH']
        def request(path, data=None):
            req = Request(dsn.rstrip('/')+path, data, headers, method='PUT' if data is not None else 'GET')
            with build_opener(NoRedirect).open(req, timeout=10) as response:
                response.read(1024)
        request(plan['path'] or '/')
        for command in steps:
            if driver=='couchdb' and re.fullmatch('[a-z][a-z0-9_-]*',command['name']):
                request('/'+command['name'],b'')
                continue
            if driver!='search' or not re.fullmatch('[a-z0-9][a-z0-9_-]*',command['index']):
                raise ValueError()
            request('/'+command['index'],json.dumps({'mappings':command['mappings']}).encode())
        return url.hostname
    else:
        raise ValueError()
    return plan['key']


def failure(exc):
    if isinstance(exc, ModuleNotFoundError):
        return 'Установите драйвер. Не найден модуль '+str(exc.name)
    if isinstance(exc, sqlite3.Error):
        return 'SQLite · '+str(exc)
    if isinstance(exc,(ValueError, KeyError)):
        return 'Проверьте параметры подключения и имена объектов. Для запуска используйте буквы, цифры и подчёркивания.'
    return type(exc).__name__+' · Проверьте драйвер, адрес, доступ, TLS и наличие объектов.'


def main(plan):
    from getpass import getpass
    print(plan['key'], plan['hint'])
    print(json.dumps(plan['commands'],ensure_ascii=False,indent=2))
    dsn = os.getenv('MWB_DSN') or getpass('MWB_DSN: ')
    if not dsn:
        raise ValueError()
    print('Проверено ·',run(plan,dsn))
    if plan['mode']!='inspect' and '--apply' in sys.argv:
        print('Возможны расходы и частичное применение. Проверьте целевую базу.')
        if input('Для создания введите '+plan['key']+': ') == plan['key']:
            run(plan,dsn,True)
            print('Команды отправлены ·',len(plan['commands']))
