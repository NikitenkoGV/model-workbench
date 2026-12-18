"""Start Model Workbench on loopback. Run py start.py --help for options."""
import argparse
import getpass
import json
import os
import secrets
import sys
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock
from pathlib import Path
from urllib.parse import urlsplit
from deploy import run, failure
from migration import migrate, ReviewError
from relational import DIALECTS

ROOT = Path(__file__).resolve().parent
LOCK = Lock()
TOKEN = secrets.token_urlsafe(32)


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def end_headers(self):
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Content-Type-Options','nosniff')
        super().end_headers()

    def do_GET(self):
        import mimetypes
        name = urlsplit(self.path).path.lstrip('/') or 'index.html'
        path = (ROOT/name).resolve()
        if (self.headers.get('Host')!=host or not path.is_relative_to(ROOT) or not path.is_file()
                or path.suffix not in ('.js','.css','.html','.svg','.png','.woff','.woff2','.ttf','.gif','.eot')):
            return self.send_error(404)
        self.send_response(200)
        self.send_header('Content-Type','text/javascript' if path.suffix=='.js' else mimetypes.guess_type(name)[0] or 'application/octet-stream')
        self.end_headers()
        self.wfile.write(path.read_bytes())

    def do_POST(self):
        if (self.headers.get('Host')!=host or self.headers.get('Origin')!='http://'+host
                or self.headers.get('X-Workbench')!=TOKEN or self.path not in ('/check','/compare','/apply')):
            return self.send_error(403)
        try:
            size = int(self.headers.get('Content-Length',0))
            if not 0<size<=4_000_000:
                return self.send_error(413)
            request = json.loads(self.rfile.read(size))
            answer = self.process(request)
        except ReviewError as exc:
            answer = {'error':str(exc)}
        except Exception as exc:
            answer = {'error':failure(exc)}
        self.send_response(200)
        self.send_header('Content-Type','application/json')
        self.end_headers()
        self.wfile.write(json.dumps(answer).encode())

    def process(self,request):
        global pending
        with LOCK:
            if self.path in ('/check','/compare'):
                pending = None
                plan = request['plan']
                if plan['key']!=args.profile:
                    answer = {'error':'Модуль запущен для '+args.profile+'. Перезапустите его с нужным профилем.'}
                else:
                    ticket = secrets.token_urlsafe(20)
                    if self.path=='/compare':
                        snapshot = migrate(plan,dsn)
                        label,objects,commands,notes = snapshot
                        answer = dict(label=label,commands=commands,notes=notes,ticket=ticket if commands else None,
                                      tables=sum(obj is not None for obj in objects.values()))
                    else:
                        snapshot = None
                        answer = dict(label=run(plan,dsn),ticket=ticket)
                    if answer['ticket']:
                        pending = (ticket,time.monotonic()+120,plan,snapshot)
            else:
                saved,pending = pending,None
                if not saved or saved[0]!=request['ticket'] or saved[1]<time.monotonic():
                    answer = {'error':'Повторите проверку подключения.'}
                elif saved[3] is not None:
                    migrate(saved[2],dsn,saved[3])
                    answer = {'count':len(saved[3][2])}
                else:
                    run(saved[2],dsn,True)
                    answer = {'count':len(saved[2]['commands'])}
        return answer


if __name__=='__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--profile',default='sqlite')
    parser.add_argument('--port',type=int,default=8791)
    parser.add_argument('--no-browser',action='store_true')
    args = parser.parse_args()
    dsn = os.getenv('MWB_DSN')
    if not dsn:
        if args.profile in ('sqlite','duckdb'):
            dsn = str(Path.cwd()/('workbench.'+args.profile))
        elif DIALECTS.get(args.profile)=='oracle':
            service = input('Сервис Oracle (host:port/service_name) ').strip()
            user = input('Пользователь ').strip()
            dsn = json.dumps(dict(dsn=service,user=user,password=getpass.getpass('Пароль: ')))
        elif DIALECTS.get(args.profile) in ('pg','mysql') or args.profile=='clickhouse':
            profile = DIALECTS.get(args.profile,args.profile)
            server_name = input('Сервер [localhost] ').strip() or 'localhost'
            remote = server_name not in ('localhost','127.0.0.1','::1')
            default = {'pg':5432,'mysql':3306,'clickhouse':8443 if remote else 8123}[profile]
            port = int(input(f'Порт [{default}] ') or default)
            database = input('Имя базы ').strip()
            user = input('Пользователь ').strip()
            password = getpass.getpass('Пароль: ')
            if not database or not user:
                sys.exit('Укажите базу и пользователя')
            if profile=='pg':
                from psycopg.conninfo import make_conninfo
                dsn = make_conninfo(host=server_name,port=port,dbname=database,user=user,
                                    password=password,sslmode='verify-full' if remote else 'prefer')
            else:
                opts = dict(host=server_name,port=port,database=database,password=password)
                if profile=='clickhouse':
                    opts.update(username=user,secure=remote)
                else:
                    opts.update(user=user)
                dsn = json.dumps(opts)
        else:
            dsn = getpass.getpass('MWB_DSN ('+args.profile+', скрытый ввод): ')
    if not dsn:
        sys.exit('Не задано подключение')
    pending = None
    with ThreadingHTTPServer(('127.0.0.1',args.port),Handler) as server:
        host = '127.0.0.1:'+str(server.server_port)
        url = 'http://'+host+'/#connect='+TOKEN
        print('Model Workbench ·',args.profile,'· Ctrl+C для остановки. Не передавайте ссылку другим.')
        print(url,flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
