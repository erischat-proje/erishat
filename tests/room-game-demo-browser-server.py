"""Local browser fixture. No production authentication or database."""

import json
import sys

from pathlib import Path
from http.server import (
    ThreadingHTTPServer,
    SimpleHTTPRequestHandler
)
from urllib.parse import urlsplit

ROOT=Path(__file__).resolve().parents[1]

sys.path.insert(0,str(ROOT/"backend"))

from app.room_game_demo_store import DemoStore

store=DemoStore()
BASE="/v1/admin/game-demo"


class Handler(SimpleHTTPRequestHandler):

    def __init__(self,*args,**kwargs):
        super().__init__(
            *args,directory=str(ROOT/"frontend"),
            **kwargs
        )

    def end_headers(self):
        self.send_header(
            "Content-Security-Policy",
            "frame-ancestors 'self'; object-src 'none'; base-uri 'self'"
        )
        self.send_header(
            "X-Frame-Options","SAMEORIGIN"
        )
        self.send_header(
            "X-Content-Type-Options","nosniff"
        )
        super().end_headers()

    def respond(self,status,value):
        data=json.dumps(value).encode()

        self.send_response(status)
        self.send_header(
            "Content-Type","application/json"
        )
        self.send_header("Cache-Control","no-store")
        self.send_header("Content-Length",str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def api(self):
        if self.headers.get("Authorization")!="Bearer fixture-da":
            return self.respond(403,{
                "detail":"game_demo_forbidden"
            })

        path=urlsplit(self.path).path
        parts=path[len(BASE):].strip("/").split("/")

        body=json.loads(
            self.rfile.read(
                int(self.headers.get("Content-Length",0))
            ) or b"{}"
        )

        try:
            if parts==["sessions"] and self.command=="POST":
                value=store.create("fixture",**body)

            elif parts[0]=="sessions" and len(parts)>=2:
                did=parts[1]

                if self.command=="DELETE" and len(parts)==2:
                    value=store.close("fixture",did)

                elif self.command=="GET" and len(parts)==2:
                    value=store.snapshot("fixture",did)

                elif self.command=="POST" and len(parts)==3:

                    if parts[2]=="action":
                        value=store.action(
                            "fixture",did,**body
                        )

                    elif parts[2]=="bots":
                        value=store.bots(
                            "fixture",did,**body
                        )

                    else:
                        raise KeyError(path)
                else:
                    raise KeyError(path)
            else:
                raise KeyError(path)

            self.respond(200,value)

        except KeyError:
            self.respond(404,{"detail":"Not found"})

        except ValueError as exc:
            self.respond(400,{"detail":str(exc)})

    def do_GET(self):
        if self.path.startswith(BASE+"/"):
            return self.api()

        if self.path=="/":
            data=b"""<!doctype html>
<html><head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<script src="/game-demo-bridge.js"></script>
</head><body style="margin:0">
<div id="demo" style="width:100vw;height:100dvh"></div>
</body></html>"""

            self.send_response(200)
            self.send_header(
                "Content-Type","text/html"
            )
            self.end_headers()
            self.wfile.write(data)
            return

        super().do_GET()

    def do_POST(self):
        self.api()

    def do_DELETE(self):
        self.api()

    def log_message(self,*args):
        pass


server=ThreadingHTTPServer(
    ("127.0.0.1",0),Handler
)

print(server.server_port,flush=True)
server.serve_forever()
