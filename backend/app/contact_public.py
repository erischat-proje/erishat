"""Fixed public contact routes for existing Android clients."""

from fastapi import APIRouter
from fastapi.responses import HTMLResponse, RedirectResponse

router = APIRouter(
    prefix="/contact",
    tags=["public-contact"]
)

HEADERS = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer"
}


@router.get("/website", include_in_schema=False)
def website():
    return RedirectResponse(
        url="https://www.lidyachat.com/",
        status_code=302,
        headers=HEADERS
    )


@router.get("/call", include_in_schema=False)
def call():
    return HTMLResponse(
        content="""<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8">
<meta name="viewport"
 content="width=device-width, initial-scale=1">
<title>LidyaChat - Çağrı Merkezi</title>
<style>
* {box-sizing:border-box}
body {
 margin:0;
 min-height:100vh;
 display:grid;
 place-items:center;
 padding:24px;
 font-family:system-ui,sans-serif;
 background:#f7efdf;
 color:#382414;
}
main {
 width:100%;
 max-width:420px;
 padding:30px 20px;
 border:1px solid #bd9651;
 border-radius:24px;
 text-align:center;
 background:#fffaf0;
}
h1 {color:#aa813b;font-family:Georgia,serif}
a {
 display:block;
 margin:20px 0;
 padding:18px;
 border:1px solid #bd9651;
 border-radius:14px;
 background:#ecd3a0;
 color:#382414;
 text-decoration:none;
 font-size:18px;
 font-weight:700;
}
p {font-size:14px;line-height:1.6}
@media(prefers-color-scheme:dark) {
 body {background:#061d18;color:#fff3d3}
 main {background:#103326}
 a {background:#173f30;color:#fff3d3}
}
</style>
</head>
<body>
<main>
<h1>LidyaChat</h1>
<h2>Çağrı Merkezi</h2>
<p>Telefon arama ekranını açmak için
aşağıdaki düğmeye dokun.</p>
<a href="tel:08502418453">Ara · 0850 241 84 53</a>
<p>WhatsApp iletişim</p>
<a href="https://wa.me/908502418453">WhatsApp</a>
</main>
</body>
</html>""",
        headers={
            **HEADERS,
            "Content-Security-Policy":
                "default-src 'none'; "
                "style-src 'unsafe-inline'; "
                "frame-ancestors 'none'; "
                "base-uri 'none'; form-action 'none'"
        }
    )
