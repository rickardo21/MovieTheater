#!/usr/bin/env node
// MovieTheater: server locale in Node, senza dipendenze (solo moduli inclusi in Node).
// Stesse rotte e stessi header del server Node del progetto:
//   /api/tmdb/...   catalogo, ricerca e dettagli da TMDB
//   /api/vixsrc/... indirizzo della playlist del film o dell'episodio
//   tutto il resto  i file della PWA, nella cartella "public"
"use strict";

const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const { URL, URLSearchParams } = require("url");

const HERE = __dirname;

function loadEnvFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return;
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.indexOf("=") < 0) continue;
    const i = line.indexOf("=");
    const key = line.slice(0, i).trim();
    const value = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadEnvFile(path.join(HERE, ".env"));

const HOST = process.env.HOST || "127.0.0.1";
const PORT = parseInt(process.env.PORT || "4000", 10);
const PUBLIC_DIR = process.env.PUBLIC_DIR || path.join(HERE, "public");
const TMDB_BASE = (process.env.TMDB_BASE || "https://api.themoviedb.org/3").replace(/\/+$/, "");
const VIXSRC_BASE = (process.env.VIXSRC_BASE || "https://vixsrc.to").replace(/\/+$/, "");
const TMDB_LANGUAGE = process.env.TMDB_LANGUAGE || "it-IT";
const TIMEOUT_MS = 20000;
const CACHE_TTL_MS = 5 * 60 * 1000;

// ---------------------------------------------------------------- cache

const cache = new Map();
async function cached(key, producer) {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  const value = await producer();
  cache.set(key, { expires: Date.now() + CACHE_TTL_MS, value });
  return value;
}

// ---------------------------------------------------------------- rete

class UpstreamError extends Error {}
class NotFound extends Error {}
class BadRequest extends Error {}

function httpGet(url, headers) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("https:") ? https : http;
    const req = lib.get(url, { headers: headers || {} }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new UpstreamError("HTTP " + res.statusCode));
        } else {
          resolve(Buffer.concat(chunks).toString("utf8"));
        }
      });
    });
    req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error("timeout")));
    req.on("error", (e) => reject(new UpstreamError("Rete non raggiungibile: " + e.message)));
  });
}

// ---------------------------------------------------------------- TMDB

const LIST_ROUTES = {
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
};
const SEARCH_ROUTES = { "movies/search": "/search/movie", "tv/search": "/search/tv" };
const DETAIL_SUFFIX = {
  credits: "/credits",
  images: "/images",
  videos: "/videos",
  recommendations: "/recommendations",
  similar: "/similar",
  "watch-providers": "/watch/providers",
};
const NO_LANGUAGE = ["/images", "/videos", "/watch/providers"];
const DETAIL_RE = /^(movies|tv)\/(\d+)(?:\/(credits|images|videos|recommendations|similar|watch-providers))?$/;
const SEASON_RE = /^tv\/(\d+)\/seasons\/(\d+)$/;

function tmdbFetch(p, params) {
  const token = process.env.TMDB_API_TOKEN;
  if (!token) throw new UpstreamError("Variabile TMDB_API_TOKEN mancante");
  const query = Object.assign({}, params);
  if (TMDB_LANGUAGE && !NO_LANGUAGE.some((s) => p.endsWith(s))) query.language = TMDB_LANGUAGE;
  const url = TMDB_BASE + p + "?" + new URLSearchParams(query).toString();
  return cached(url, async () =>
    JSON.parse(await httpGet(url, { Authorization: "Bearer " + token, Accept: "application/json" }))
  );
}

function handleTmdb(sub, qs) {
  const page = qs.get("page");
  const paged = page ? { page } : {};

  if (LIST_ROUTES[sub]) {
    if (sub.endsWith("trending")) return tmdbFetch(LIST_ROUTES[sub], { page: "1" });
    return tmdbFetch(LIST_ROUTES[sub], paged);
  }
  if (SEARCH_ROUTES[sub]) {
    const q = qs.get("q");
    if (!q) throw new BadRequest("Missing query parameter 'q'");
    return tmdbFetch(SEARCH_ROUTES[sub], Object.assign({}, paged, { query: q }));
  }
  let m = SEASON_RE.exec(sub);
  if (m) return tmdbFetch("/tv/" + m[1] + "/season/" + m[2], {});
  m = DETAIL_RE.exec(sub);
  if (m) {
    const kind = m[1] === "movies" ? "/movie" : "/tv";
    const suffix = DETAIL_SUFFIX[m[3] || ""] || "";
    const extra = m[3] === "recommendations" || m[3] === "similar" ? paged : {};
    return tmdbFetch(kind + "/" + m[2] + suffix, extra);
  }
  throw new NotFound();
}

// ---------------------------------------------------------------- vixsrc
// Header identici a server/src/services/vixsrc.ts

const UA_SHORT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";
const UA_CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36";

const headersJson = () => ({ Accept: "application/json", Referer: VIXSRC_BASE + "/", "User-Agent": UA_SHORT });
const headersHtml = () => ({ Accept: "text/html,application/xhtml+xml", Referer: VIXSRC_BASE + "/", "User-Agent": UA_SHORT });
const headersPlaylist = (embedUrl) => ({
  accept: "*/*",
  "accept-language": "en-US,en;q=0.9,it-IT;q=0.8,it;q=0.7",
  priority: "u=1, i",
  "sec-ch-ua": '"Chromium";v="152", "Not?A_Brand";v="24", "Google Chrome";v="152"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "sec-fetch-dest": "empty",
  "sec-fetch-mode": "cors",
  "sec-fetch-site": "same-origin",
  "sec-fetch-storage-access": "active",
  "user-agent": UA_CHROME,
  referer: embedUrl,
});

async function upstreamStep(label, url, headers) {
  try {
    return await httpGet(url, headers);
  } catch (e) {
    if (e instanceof UpstreamError && e.message.startsWith("HTTP ")) {
      throw new UpstreamError(e.message + " " + label);
    }
    throw e;
  }
}

async function getContentSrc(kind, id, season, episode) {
  const url =
    kind === "movie"
      ? VIXSRC_BASE + "/api/movie/" + id
      : VIXSRC_BASE + "/api/tv/" + id + "/" + season + "/" + episode;
  const data = JSON.parse(await upstreamStep("getting content src", url, headersJson()));
  if (!data.src) throw new UpstreamError("Nessun campo 'src' nella risposta API");
  return data.src;
}

function extractMasterInfo(html) {
  const single = /window\.masterPlaylist\s*=\s*\{[^}]*params:\s*\{[^}]*\}[^}]*url:\s*'([^']+)/.exec(html);
  const double = /window\.masterPlaylist\s*=\s*\{[^}]*params:\s*\{[^}]*\}[^}]*url:\s*"([^"]+)"/.exec(html);
  const m = single || double;
  if (!m) return null;
  const token = /'token'\s*:\s*'([^']+)'/.exec(html);
  const expires = /'expires'\s*:\s*'([^']+)'/.exec(html);
  return { baseUrl: m[1], token: token && token[1], expires: expires && expires[1] };
}

function buildMasterUrl(info) {
  const url = new URL(info.baseUrl);
  if (info.token) url.searchParams.set("token", info.token);
  if (info.expires) url.searchParams.set("expires", info.expires);
  url.searchParams.set("h", "1");
  url.searchParams.set("lang", "it");
  return url.toString();
}

const absolute = (uri, base) => (uri.startsWith("http") ? uri : new URL(uri, base).toString());

function parseMasterPlaylist(text, masterUrl) {
  const base = masterUrl.slice(0, masterUrl.lastIndexOf("/") + 1);
  const audios = [];
  const subtitles = [];
  const qualities = [];

  const mediaRe = /#EXT-X-MEDIA:TYPE=([^,]+),.*?NAME="([^"]+)".*?LANGUAGE="([^"]+)".*?URI="([^"]+)"/g;
  let m;
  while ((m = mediaRe.exec(text))) {
    const track = { name: m[2], language: m[3], url: absolute(m[4], base) };
    if (m[1] === "AUDIO") audios.push(track);
    else if (m[1] === "SUBTITLES") subtitles.push(track);
  }

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith("#EXT-X-STREAM-INF:")) continue;
    const next = (lines[i + 1] || "").trim();
    if (!next || next.startsWith("#")) continue;
    const attrs = {};
    const attrRe = /([A-Z0-9-]+)=("([^"]+)"|([^,]+))/g;
    let a;
    while ((a = attrRe.exec(line))) attrs[a[1]] = a[3] !== undefined ? a[3] : a[4];
    qualities.push({ resolution: attrs.RESOLUTION || "", bandwidth: attrs.BANDWIDTH || "", url: absolute(next, base) });
    i++;
  }
  return { video_qualities: qualities, audios, subtitles };
}

const heightOf = (res) => parseInt((res.split("x")[1] || "0"), 10) || 0;

function chooseBestQuality(qualities, target) {
  if (!qualities.length) return null;
  const within = qualities.filter((q) => heightOf(q.resolution) <= target);
  const pool = within.length ? within : qualities;
  return pool.reduce((best, q) => (heightOf(q.resolution) > heightOf(best.resolution) ? q : best));
}

async function masterPlaylistFor(kind, id, season, episode) {
  const src = await getContentSrc(kind, id, season, episode);
  const embedUrl = new URL(src, VIXSRC_BASE + "/").toString();
  const html = await upstreamStep("getting embed HTML", embedUrl, headersHtml());
  const info = extractMasterInfo(html);
  if (!info) throw new UpstreamError("Nessuna window.masterPlaylist trovata");
  const masterUrl = buildMasterUrl(info);

  // L'elenco delle qualità è facoltativo: l'app riproduce direttamente masterUrl.
  let parsed = { video_qualities: [], audios: [], subtitles: [] };
  let playlistError = null;
  try {
    const text = await upstreamStep("getting master playlist", masterUrl, headersPlaylist(embedUrl));
    parsed = parseMasterPlaylist(text, masterUrl);
  } catch (e) {
    if (!(e instanceof UpstreamError)) throw e;
    playlistError = e.message;
    console.error("Playlist non letta dal server (" + playlistError + "): la proverà il lettore");
  }
  const result = { embedUrl, masterUrl, parsed, best1080: chooseBestQuality(parsed.video_qualities, 1080) };
  if (playlistError) result.playlistError = playlistError;
  return result;
}

function handleVixsrc(sub) {
  let m = /^movie\/(\d+)$/.exec(sub);
  if (m) return masterPlaylistFor("movie", parseInt(m[1], 10));
  m = /^tv\/(\d+)\/(\d+)\/(\d+)$/.exec(sub);
  if (m) return masterPlaylistFor("tv", parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10));
  throw new NotFound();
}

// ---------------------------------------------------------------- HTTP

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
};

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function serveFile(req, res, file) {
  const body = fs.readFileSync(file);
  const immutable = file.split(path.sep).join("/").indexOf("/assets/") >= 0;
  res.writeHead(200, {
    "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
    "Content-Length": body.length,
    "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
  });
  res.end(req.method === "HEAD" ? undefined : body);
}

function handleStatic(req, res, pathname) {
  const root = fs.realpathSync(PUBLIC_DIR);
  const rel = pathname.replace(/^\/+/, "") || "index.html";
  const target = path.resolve(root, rel);
  if (target !== root && !target.startsWith(root + path.sep)) return sendJson(res, 404, { error: "Not found" });
  if (fs.existsSync(target) && fs.statSync(target).isFile()) return serveFile(req, res, target);
  const index = path.join(root, "index.html");
  if (path.basename(pathname).indexOf(".") < 0 && fs.existsSync(index)) return serveFile(req, res, index);
  sendJson(res, 404, { error: "Not found" });
}

async function handleApi(res, pathname, qs) {
  try {
    let data;
    if (pathname.startsWith("/api/tmdb/")) data = await handleTmdb(pathname.slice(10).replace(/^\/+|\/+$/g, ""), qs);
    else if (pathname.startsWith("/api/vixsrc/")) data = await handleVixsrc(pathname.slice(12).replace(/^\/+|\/+$/g, ""));
    else throw new NotFound();
    sendJson(res, 200, data);
  } catch (e) {
    if (e instanceof NotFound) return sendJson(res, 404, { error: "Not found" });
    if (e instanceof BadRequest) return sendJson(res, 400, { error: e.message });
    if (e instanceof UpstreamError || e instanceof SyntaxError) return sendJson(res, 500, { error: e.message });
    console.error("Errore non gestito:", e);
    sendJson(res, 500, { error: "Unknown error" });
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch (e) {
    return sendJson(res, 400, { error: "Bad request" });
  }
  console.error(req.method + " " + req.url);
  if (pathname === "/health") return sendJson(res, 200, { status: "ok" });
  if (pathname.startsWith("/api/")) return handleApi(res, pathname, url.searchParams);
  try {
    handleStatic(req, res, pathname);
  } catch (e) {
    console.error("Errore file statico:", e.message);
    if (!res.headersSent) sendJson(res, 500, { error: "Unknown error" });
  }
});

if (!process.env.TMDB_API_TOKEN) console.error("ATTENZIONE: manca TMDB_API_TOKEN (mettilo nel file .env accanto a server.js)");
if (!fs.existsSync(path.join(PUBLIC_DIR, "index.html"))) console.error("ATTENZIONE: non trovo " + PUBLIC_DIR + "/index.html");

server.listen(PORT, HOST, () => {
  console.log("MovieTheater (Node) in ascolto su http://" + (HOST === "127.0.0.1" ? "localhost" : HOST) + ":" + PORT);
});
