#!/usr/bin/env python3
"""Exercise the exact rate-limit map in a disposable loopback Nginx instance."""
from collections import Counter
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import http.client
import json
import socket
import subprocess
import tempfile
import threading
import time

class Upstream(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path=='/is-birligi/odeme/sonuc':
            self.send_response(200);self.end_headers();self.wfile.write(json.dumps(dict(self.headers)).encode())
        else:self.send_response(204);self.end_headers()
    def do_GET(self):
        if self.path == '/in-flight':
            self.server.arrived.set()
            self.server.finish.wait(10)
        self.send_response(getattr(self.server, 'status', 204))
        self.end_headers()
    def log_message(self,*args):pass

def main():
    upstream=ThreadingHTTPServer(('127.0.0.1',0),Upstream)
    threading.Thread(target=upstream.serve_forever,daemon=True).start()
    with socket.socket() as reservation:
        reservation.bind(('127.0.0.1',0));port=reservation.getsockname()[1]
    with tempfile.TemporaryDirectory(prefix='arena-nginx-check-',dir='/dev/shm') as directory:
        root=Path(directory);root.chmod(0o755)
        policy=(Path(__file__).with_name('auth-limits-nginx.conf')).read_text()
        callback=(Path(__file__).with_name('iyzico-callback-nginx.conf')).read_text()
        config=root/'nginx.conf'
        config.write_text(f'''pid {root}/pid;
error_log {root}/error.log;
events {{ worker_connections 64; }}
http {{
 access_log off;
 upstream arena_active {{ server 127.0.0.1:{upstream.server_port}; }}
 {policy}
 server {{ listen 127.0.0.1:{port};
 {callback}
 set_real_ip_from 127.0.0.2;
 real_ip_header CF-Connecting-IP;
 location / {{ limit_req zone=arena_auth burst=10 nodelay; limit_req_status 429;
 proxy_pass http://arena_active; }}
 }}
}}''')
        subprocess.run(['nginx','-t','-c',str(config)],check=True,capture_output=True)
        subprocess.run(['nginx','-c',str(config)],check=True)
        try:
            def request(path='/admin/dogrula',method='POST',source='127.0.0.1',ip='198.51.100.1'):
                connection=http.client.HTTPConnection('127.0.0.1',port,timeout=5,source_address=(source,0))
                connection.request(method,path,headers={'CF-Connecting-IP':ip,'X-Real-IP':ip,'X-Forwarded-For':ip})
                response=connection.getresponse();status=response.status;response.read();connection.close();return status
            for _ in range(20):assert request(method='GET')==204
            untrusted=[request(ip='198.51.100.'+str(i+1)) for i in range(16)]
            assert untrusted.count(429)>=5 and untrusted.count(204)==11,Counter(untrusted)
            # Only the configured trusted proxy may select distinct client keys.
            assert all(request(source='127.0.0.2',ip='203.0.113.'+str(i+1))==204 for i in range(16))
            trusted=[request(source='127.0.0.2',ip='192.0.2.10') for _ in range(16)]
            assert trusted.count(429)>=5,Counter(trusted)
            connection=http.client.HTTPConnection('127.0.0.1',port,timeout=5)
            connection.request('POST','/is-birligi/odeme/sonuc',body='token=synthetic',headers={'Origin':'https://cpp.iyzipay.com','Sec-Fetch-Site':'cross-site','Content-Type':'application/x-www-form-urlencoded'})
            response=connection.getresponse();assert response.status==200;received=json.loads(response.read());connection.close()
            assert received['Origin']=='https://arenaturka.com' and received['Sec-Fetch-Site']=='same-origin'
            assert request('/is-birligi/odeme/sonuc',method='GET')==403
            # Keep one old request open across a real reload. Each probe opens a fresh socket.
            standby=ThreadingHTTPServer(('127.0.0.1',0),Upstream)
            standby.status=200
            threading.Thread(target=standby.serve_forever,daemon=True).start()
            upstream.arrived=threading.Event()
            upstream.finish=threading.Event()
            replies=[]
            pending=threading.Thread(target=lambda: replies.append(request('/in-flight','GET')))
            original=config.read_text()
            def switch(text, expected):
                config.write_text(text)
                subprocess.run(['nginx','-t','-c',str(config)],check=True,capture_output=True)
                subprocess.run(['nginx','-c',str(config),'-s','reload'],check=True)
                for _ in range(80):
                    code=request('/robots.txt','GET')
                    assert code in (200,204),code
                    if code==expected:return
                    time.sleep(.025)
                raise RuntimeError('Nginx failed to change upstream')
            try:
                pending.start()
                assert upstream.arrived.wait(2)
                switch(original.replace('server 127.0.0.1:'+str(upstream.server_port)+';', 'server 127.0.0.1:'+str(standby.server_port)+';'),200)
                upstream.finish.set()
                pending.join(5)
                assert replies==[204],replies
                switch(original,204)
                print('PASS Nginx cutover, in-flight request drain and rollback')
            finally:
                upstream.finish.set()
                standby.shutdown()
                standby.server_close()
            print('PASS exact iyzico callback proxy metadata normalization and POST-only guard')
            print('PASS Nginx 30/min burst 10, 429, GET exemption, trusted proxy clients and untrusted spoof resistance')
        finally:
            subprocess.run(['nginx','-c',str(config),'-s','quit'],check=True)
            for _ in range(40):
                if not (root/'pid').exists():break
                time.sleep(.05)
    upstream.shutdown()

if __name__=='__main__':main()
