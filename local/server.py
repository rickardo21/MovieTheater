#!/usr/bin/env python3
"""
MovieTheater: server locale per iPhone (iSH). Solo libreria standard di Python.

Fa tre cose, come il server Node:
  - /api/tmdb/...   catalogo, ricerca e dettagli da TMDB
  - /api/vixsrc/... indirizzo della playlist del film o dell'episodio
  - tutto il resto  i file della PWA, nella cartella "public"
"""
import json
import mimetypes
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))


def load_env_file(path):
    """Legge KEY=valore da un file .env, senza sovrascrivere le variabili già impostate."""
    try:
        with open(path, encoding="utf-8") as f:
            for raw in f:
                line = raw.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, value = line.split("=", 1)
                value = value.strip().strip('"').strip("'")
                os.environ.setdefault(key.strip(), value)
    except FileNotFoundError:
        pass


load_env_file(os.path.join(HERE, ".env"))

HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "4000"))
PUBLIC_DIR = os.environ.get("PUBLIC_DIR", os.path.join(HERE, "public"))
TMDB_BASE = os.environ.get("TMDB_BASE", "https://api.themoviedb.org/3").rstrip("/")
VIXSRC_BASE = os.environ.get("VIXSRC_BASE", "https://vixsrc.to").rstrip("/")
TMDB_LANGUAGE = os.environ.get("TMDB_LANGUAGE", "it-IT")
TIMEOUT = 20
CACHE_TTL = 300  # 5 minuti, come il server Node

# ---------------------------------------------------------------- cache

_cache = {}
_cache_lock = threading.Lock()


def cached(key, producer):
    now = time.time()
    with _cache_lock:
        hit = _cache.get(key)
        if hit and hit[0] > now:
            return hit[1]
    value = producer()
    with _cache_lock:
        _cache[key] = (now + CACHE_TTL, value)
    return value


# ---------------------------------------------------------------- rete

class UpstreamError(Exception):
    pass


def http_get(url, headers=None):
    req = urllib.request.Request(url, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as res:
            return res.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        raise UpstreamError("HTTP %d" % e.code)
    except urllib.error.URLError as e:
        raise UpstreamError("Rete non raggiungibile: %s" % e.reason)


# ---------------------------------------------------------------- TMDB

LIST_ROUTES = {
    "movies/popular": "/movie/popular",
    "movies/top-rated": "/movie/top_rated",
    "movies/now-playing": "/movie/now_playing",
    "movies/upcoming": "/movie/upcoming",
    "movies/trending": "/trending/movie/week",
    "tv/popular": "/tv/popular",
    "tv/top-rated": "/tv/top_rated",
    "tv/airing-today": "/tv/airing_today",
    "tv/on-the-air": "/tv/on_the_air",
    "tv/trending": "/trending/tv/week",
}
SEARCH_ROUTES = {"movies/search": "/search/movie", "tv/search": "/search/tv"}
DETAIL_SUFFIX = {
    "credits": "/credits",
    "images": "/images",
    "videos": "/videos",
    "recommendations": "/recommendations",
    "similar": "/similar",
    "watch-providers": "/watch/providers",
}
# Immagini, video e provider non vanno filtrati per lingua
NO_LANGUAGE = ("/images", "/videos", "/watch/providers")

DETAIL_RE = re.compile(r"^(movies|tv)/(\d+)(?:/(credits|images|videos|recommendations|similar|watch-providers))?$")
SEASON_RE = re.compile(r"^tv/(\d+)/seasons/(\d+)$")


def tmdb_fetch(path, params):
    token = os.environ.get("TMDB_API_TOKEN")
    if not token:
        raise UpstreamError("Variabile TMDB_API_TOKEN mancante")
    query = dict(params)
    if TMDB_LANGUAGE and not path.endswith(NO_LANGUAGE):
        query["language"] = TMDB_LANGUAGE
    url = TMDB_BASE + path + "?" + urllib.parse.urlencode(query)

    def produce():
        body = http_get(url, {"Authorization": "Bearer " + token, "Accept": "application/json"})
        return json.loads(body)

    return cached(url, produce)


class NotFound(Exception):
    pass


def handle_tmdb(sub, qs):
    page = qs.get("page", [None])[0]
    paged = {"page": page} if page else {}

    if sub in LIST_ROUTES:
        # Le classifiche di tendenza usano sempre la pagina 1, come il server Node
        if sub.endswith("trending"):
            return tmdb_fetch(LIST_ROUTES[sub], {"page": "1"})
        return tmdb_fetch(LIST_ROUTES[sub], paged)

    if sub in SEARCH_ROUTES:
        q = qs.get("q", [""])[0]
        if not q:
            raise ValueError("Missing query parameter 'q'")
        return tmdb_fetch(SEARCH_ROUTES[sub], dict(paged, query=q))

    m = SEASON_RE.match(sub)
    if m:
        return tmdb_fetch("/tv/%s/season/%s" % (m.group(1), m.group(2)), {})

    m = DETAIL_RE.match(sub)
    if m:
        kind = "/movie" if m.group(1) == "movies" else "/tv"
        suffix = DETAIL_SUFFIX.get(m.group(3) or "", "")
        extra = paged if m.group(3) in ("recommendations", "similar") else {}
        return tmdb_fetch("%s/%s%s" % (kind, m.group(2), suffix), extra)

    raise NotFound()


# ---------------------------------------------------------------- vixsrc

UA_SHORT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
UA_CHROME = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36"
)


def headers_json():
    return {"Accept": "application/json", "Referer": VIXSRC_BASE + "/", "User-Agent": UA_SHORT}


def headers_html():
    return {"Accept": "text/html,application/xhtml+xml", "Referer": VIXSRC_BASE + "/", "User-Agent": UA_SHORT}


def headers_playlist(embed_url):
    return {
        "accept": "*/*",
        "accept-language": "en-US,en;q=0.9,it-IT;q=0.8,it;q=0.7",
        "priority": "u=1, i",
        "sec-ch-ua": '"Chromium";v="152", "Not?A_Brand";v="24", "Google Chrome";v="152"',
        "sec-ch-ua-mobile": "?0",
        "sec-ch-ua-platform": '"Windows"',
        "sec-fetch-dest": "empty",
        "sec-fetch-mode": "cors",
        "sec-fetch-site": "same-origin",
        "sec-fetch-storage-access": "active",
        "user-agent": UA_CHROME,
        "referer": embed_url,
    }


def upstream_step(label, url, headers):
    """Come nel server Node: l'errore dice quale passaggio è fallito."""
    try:
        return http_get(url, headers)
    except UpstreamError as e:
        text = str(e)
        if text.startswith("HTTP "):
            raise UpstreamError("%s %s" % (text, label))
        raise


def get_content_src(kind, id_, season=None, episode=None):
    if kind == "movie":
        url = "%s/api/movie/%s" % (VIXSRC_BASE, id_)
    else:
        url = "%s/api/tv/%s/%s/%s" % (VIXSRC_BASE, id_, season, episode)
    body = upstream_step("getting content src", url, headers_json())
    data = json.loads(body)
    if not data.get("src"):
        raise UpstreamError("Nessun campo 'src' nella risposta API")
    return data["src"]


MASTER_RE_SINGLE = re.compile(r"window\.masterPlaylist\s*=\s*\{[^}]*params:\s*\{[^}]*\}[^}]*url:\s*'([^']+)")
MASTER_RE_DOUBLE = re.compile(r'window\.masterPlaylist\s*=\s*\{[^}]*params:\s*\{[^}]*\}[^}]*url:\s*"([^"]+)"')
TOKEN_RE = re.compile(r"'token'\s*:\s*'([^']+)'")
EXPIRES_RE = re.compile(r"'expires'\s*:\s*'([^']+)'")


def extract_master_info(html):
    m = MASTER_RE_SINGLE.search(html) or MASTER_RE_DOUBLE.search(html)
    if not m:
        return None
    token = TOKEN_RE.search(html)
    expires = EXPIRES_RE.search(html)
    return {
        "base_url": m.group(1),
        "token": token.group(1) if token else None,
        "expires": expires.group(1) if expires else None,
    }


def build_master_url(info):
    parts = urllib.parse.urlsplit(info["base_url"])
    query = dict(urllib.parse.parse_qsl(parts.query, keep_blank_values=True))
    if info["token"]:
        query["token"] = info["token"]
    if info["expires"]:
        query["expires"] = info["expires"]
    query["h"] = "1"
    query["lang"] = "it"
    return urllib.parse.urlunsplit(parts._replace(query=urllib.parse.urlencode(query)))


MEDIA_RE = re.compile(
    r'#EXT-X-MEDIA:TYPE=(?P<type>[^,]+),.*?NAME="(?P<name>[^"]+)".*?LANGUAGE="(?P<lang>[^"]+)".*?URI="(?P<uri>[^"]+)"'
)
ATTR_RE = re.compile(r'([A-Z0-9-]+)=("([^"]+)"|([^,]+))')


def absolute(uri, base):
    return uri if uri.startswith("http") else urllib.parse.urljoin(base, uri)


def parse_master_playlist(text, master_url):
    base = master_url[: master_url.rfind("/") + 1]
    audios, subtitles, qualities = [], [], []

    for m in MEDIA_RE.finditer(text):
        track = {"name": m.group("name"), "language": m.group("lang"), "url": absolute(m.group("uri"), base)}
        if m.group("type") == "AUDIO":
            audios.append(track)
        elif m.group("type") == "SUBTITLES":
            subtitles.append(track)

    lines = re.split(r"\r?\n", text)
    i = 0
    while i < len(lines):
        line = lines[i].strip()
        if line.startswith("#EXT-X-STREAM-INF:"):
            nxt = lines[i + 1].strip() if i + 1 < len(lines) else ""
            if nxt and not nxt.startswith("#"):
                attrs = {}
                for a in ATTR_RE.finditer(line):
                    attrs[a.group(1)] = a.group(3) if a.group(3) is not None else a.group(4)
                qualities.append(
                    {
                        "resolution": attrs.get("RESOLUTION", ""),
                        "bandwidth": attrs.get("BANDWIDTH", ""),
                        "url": absolute(nxt, base),
                    }
                )
                i += 2
                continue
        i += 1

    return {"video_qualities": qualities, "audios": audios, "subtitles": subtitles}


def resolution_height(res):
    try:
        return int(res.split("x")[1])
    except (IndexError, ValueError):
        return 0


def choose_best_quality(qualities, target=1080):
    if not qualities:
        return None
    within = [q for q in qualities if resolution_height(q["resolution"]) <= target]
    if within:
        return max(within, key=lambda q: resolution_height(q["resolution"]))
    return max(qualities, key=lambda q: resolution_height(q["resolution"]))


def master_playlist_for(kind, id_, season=None, episode=None):
    src = get_content_src(kind, id_, season, episode)
    embed_url = urllib.parse.urljoin(VIXSRC_BASE + "/", src)
    html = upstream_step("getting embed HTML", embed_url, headers_html())
    info = extract_master_info(html)
    if not info:
        raise UpstreamError("Nessuna window.masterPlaylist trovata")
    master_url = build_master_url(info)
    # L'elenco delle qualità è facoltativo: l'app riproduce direttamente masterUrl.
    # Se la sorgente rifiuta questa lettura, si restituisce comunque l'indirizzo e si segnala il motivo.
    playlist_error = None
    try:
        text = upstream_step("getting master playlist", master_url, headers_playlist(embed_url))
        parsed = parse_master_playlist(text, master_url)
    except UpstreamError as e:
        playlist_error = str(e)
        parsed = {"video_qualities": [], "audios": [], "subtitles": []}
    result = {
        "embedUrl": embed_url,
        "masterUrl": master_url,
        "parsed": parsed,
        "best1080": choose_best_quality(parsed["video_qualities"], 1080),
    }
    if playlist_error:
        result["playlistError"] = playlist_error
        sys.stderr.write("Playlist non letta dal server (%s): la proverà il lettore\n" % playlist_error)
    return result


MOVIE_RE = re.compile(r"^movie/(\d+)$")
TV_RE = re.compile(r"^tv/(\d+)/(\d+)/(\d+)$")


def handle_vixsrc(sub):
    m = MOVIE_RE.match(sub)
    if m:
        return master_playlist_for("movie", int(m.group(1)))
    m = TV_RE.match(sub)
    if m:
        return master_playlist_for("tv", int(m.group(1)), int(m.group(2)), int(m.group(3)))
    raise NotFound()


# ---------------------------------------------------------------- HTTP

mimetypes.add_type("application/manifest+json", ".webmanifest")


class Handler(BaseHTTPRequestHandler):
    server_version = "MovieTheaterLocal/1.0"

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.command, self.path))

    def send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def serve_file(self, path):
        with open(path, "rb") as f:
            body = f.read()
        ctype = mimetypes.guess_type(path)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/manifest+json"):
            ctype += "; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        # I file con hash nel nome non cambiano mai; l'HTML va sempre riletto
        immutable = "/assets/" in path.replace(os.sep, "/")
        self.send_header("Cache-Control", "public, max-age=31536000, immutable" if immutable else "no-cache")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        parsed = urllib.parse.urlsplit(self.path)
        path = urllib.parse.unquote(parsed.path)
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/health":
            return self.send_json(200, {"status": "ok"})

        if path.startswith("/api/"):
            return self.handle_api(path, qs)

        self.handle_static(path)

    def handle_api(self, path, qs):
        try:
            if path.startswith("/api/tmdb/"):
                data = handle_tmdb(path[len("/api/tmdb/"):].strip("/"), qs)
            elif path.startswith("/api/vixsrc/"):
                data = handle_vixsrc(path[len("/api/vixsrc/"):].strip("/"))
            else:
                raise NotFound()
            self.send_json(200, data)
        except NotFound:
            self.send_json(404, {"error": "Not found"})
        except ValueError as e:
            self.send_json(400, {"error": str(e)})
        except (UpstreamError, json.JSONDecodeError) as e:
            self.send_json(500, {"error": str(e)})
        except Exception as e:  # noqa: BLE001 - l'app deve ricevere un messaggio, non una connessione chiusa
            sys.stderr.write("Errore non gestito: %r\n" % (e,))
            self.send_json(500, {"error": "Unknown error"})

    def handle_static(self, path):
        root = os.path.realpath(PUBLIC_DIR)
        rel = path.lstrip("/") or "index.html"
        target = os.path.realpath(os.path.join(root, rel))
        # Niente uscite dalla cartella pubblica
        if target != root and not target.startswith(root + os.sep):
            return self.send_json(404, {"error": "Not found"})
        if os.path.isfile(target):
            return self.serve_file(target)
        # Percorsi dell'app (es. /detail/movie/1/): si serve sempre index.html
        index = os.path.join(root, "index.html")
        if "." not in os.path.basename(path) and os.path.isfile(index):
            return self.serve_file(index)
        self.send_json(404, {"error": "Not found"})


def main():
    if not os.environ.get("TMDB_API_TOKEN"):
        sys.stderr.write("ATTENZIONE: manca TMDB_API_TOKEN (mettilo nel file .env accanto a server.py)\n")
    if not os.path.isfile(os.path.join(PUBLIC_DIR, "index.html")):
        sys.stderr.write("ATTENZIONE: non trovo %s/index.html, la pagina dell'app non si aprirà\n" % PUBLIC_DIR)
    httpd = ThreadingHTTPServer((HOST, PORT), Handler)
    httpd.daemon_threads = True
    print("MovieTheater in ascolto su http://%s:%d" % ("localhost" if HOST == "127.0.0.1" else HOST, PORT))
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
