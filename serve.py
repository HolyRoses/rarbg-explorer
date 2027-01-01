#!/usr/bin/env python3
"""Serve a read-only browser for the RARBG SQLite catalog."""
import argparse
import json
import re
import sqlite3
import webbrowser
from collections import defaultdict
from contextlib import closing
from datetime import date
from html import escape, unescape
from html.entities import html5
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from string import Template
from urllib.parse import parse_qs, urlencode, urlsplit

import tmdb

APP_DIR = Path(__file__).resolve().parent
FIELDS = "id, hash, title, dt, cat, size, ext_id, imdb"
SEARCH_FIELDS = {"id": "id", "hash": "hash", "external": "ext_id", "imdb": "imdb"}
TITLE_ENTITY = re.compile(r"&([A-Za-z][A-Za-z0-9]*;|#(?:[0-9]{1,7}|[xX][0-9a-fA-F]{1,6});)")
C1_CONTROL = re.compile(r"[\x80-\x9f]")
CYRILLIC_BYTE_PAIR = re.compile(r"[\xd0\xd1][\x80-\xbf]")
INCOMPLETE_CYRILLIC = re.compile(r"[\xd0\xd1]\ufffd|(?:[\xd0\xd1]|&ETH|&Ntilde)\Z")
TV_POSITION = re.compile(
    r"(?<![A-Za-z0-9])(?:"
    r"S(?P<season>[0-9]{1,2})(?P<episodes>(?:E[0-9]{1,3})*)(?:-E?(?P<last>[0-9]{1,3}))?"
    r"|(?P<x_season>[0-9]{1,2})x(?P<x_episode>[0-9]{2,3})"
    r"|Season[ ._-]+(?P<word_season>[0-9]{1,2})(?:[ ._-]+Episode[ ._-]+(?P<word_episode>[0-9]{1,3}))?"
    r")(?![A-Za-z0-9])",
    re.IGNORECASE,
)
GROUPS = {
    "movies": ("Movies", "movies"),
    "tv": ("TV", "tv"),
    "music": ("Music", "music"),
    "games": ("Games", "games"),
    "software": ("Software", "software"),
    "books": ("Books", "ebooks"),
    "adult": ("Adult", "xxx"),
}
PAGE_PATHS = {"/", "/index.html"}
ASSETS = {
    "/app.css": ("app.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/i18n.js": ("i18n.js", "text/javascript; charset=utf-8"),
    "/theme.js": ("theme.js", "text/javascript; charset=utf-8"),
    "/rarbg-logo.png": ("rarbg-logo.png", "image/png"),
    "/favicon.ico": ("favicon.ico", "image/vnd.microsoft.icon"),
    "/apple-touch-icon.png": ("apple-touch-icon.png", "image/png"),
    "/apple-touch-icon-167.png": ("apple-touch-icon-167.png", "image/png"),
    "/apple-touch-icon-152.png": ("apple-touch-icon-152.png", "image/png"),
    "/social-preview.jpg": ("social-preview.jpg", "image/jpeg"),
    "/tmdb-logo.svg": ("tmdb-logo.svg", "image/svg+xml"),
}


def connect(path):
    database = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)
    database.row_factory = sqlite3.Row
    database.execute("PRAGMA query_only = ON")
    database.create_function(
        "searchable_title", 1, lambda title: readable_title(title).casefold(), deterministic=True
    )
    return database


def metadata(path):
    with closing(connect(path)) as database:
        rows = database.execute("SELECT cat, count(*) AS total FROM items GROUP BY cat")
        categories = {row["cat"]: row["total"] for row in rows}
        first, last = database.execute("SELECT min(dt), max(dt) FROM items").fetchone()

    groups = []
    for key, (label, prefix) in GROUPS.items():
        names = sorted(name for name in categories if name == prefix or name.startswith(prefix + "_"))
        if names:
            groups.append({"key": key, "label": label, "categories": names})
    other = sorted(set(categories) - {name for group in groups for name in group["categories"]})
    if other:
        groups.append({"key": "other", "label": "Other", "categories": other})

    return {
        "file": path.name,
        "bytes": path.stat().st_size,
        "total": sum(categories.values()),
        "firstDate": first,
        "lastDate": last,
        "categories": categories,
        "groups": groups,
    }


def integer(value, label):
    if not re.fullmatch(r"\d{1,19}", value) or not 0 < int(value) <= 2**63 - 1:
        raise ValueError(f"{label} must be a positive integer.")
    return int(value)


def day(value):
    try:
        if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            return date.fromisoformat(value).isoformat()
    except ValueError:
        pass
    raise ValueError("Enter dates in YYYY-MM-DD format.")


def escape_like(word):
    return word.replace("!", "!!").replace("%", "!%").replace("_", "!_")


def decode_title_entity(match):
    reference = match[1]
    if reference.startswith("#"):
        return unescape(match[0])
    return html5.get(reference, match[0])


def readable_title(title):
    if not title:
        return title

    # Some archived titles contain UTF-8 bytes that were read as Latin-1.
    while not title.isascii():
        try:
            title = title.encode("latin-1").decode("utf-8")
        except UnicodeError:
            break

    # Some titles were escaped more than once, such as &amp;amp;.
    while "&" in title:
        decoded = TITLE_ENTITY.sub(decode_title_entity, title)
        if decoded == title:
            break
        title = decoded
    if "\ufffd" not in title and not C1_CONTROL.search(title):
        return title

    # HTML escaping and missing bytes can prevent decoding a whole title.
    restored = CYRILLIC_BYTE_PAIR.sub(lambda pair: pair[0].encode("latin-1").decode("utf-8"), title)
    if restored == title:
        return title
    return INCOMPLETE_CYRILLIC.sub("\ufffd", restored)


def page_limit(params):
    limit = integer(params.get("limit", ["30"])[0], "Page size")
    if limit not in {15, 30, 60, 100}:
        raise ValueError("Choose 15, 30, 60, or 100 entries per page.")
    return limit


def listing(row):
    result = dict(row)
    result["title"] = readable_title(result["title"])
    return result


def browse(database, meta, params):
    if "imdb" in params:
        return title_releases(database, params)

    def get(key, default=""):
        return params.get(key, [default])[0]

    conditions, values = [], []
    category = get("category")
    total = meta["total"]
    if category:
        if category in meta["categories"]:
            names = [category]
        else:
            names = next(
                (group["categories"] for group in meta["groups"] if "group:" + group["key"] == category),
                [],
            )
        if not names:
            raise ValueError("Unknown category.")
        placeholders = ", ".join("?" for _ in names)
        conditions.append(f"cat IN ({placeholders})")
        values.extend(names)
        total = sum(meta["categories"][name] for name in names)

    term = get("q").strip()
    field = get("field", "title")
    if field not in ("title", *SEARCH_FIELDS):
        raise ValueError("Unknown search field.")
    if len(term) > 180:
        raise ValueError("Search is limited to 180 characters.")
    if term:
        total = None
        if field == "title":
            pattern = "%" + "%".join(escape_like(word) for word in term.split()) + "%"
            raw_match = "title LIKE ? ESCAPE '!'"
            corrected_match = "searchable_title(title) LIKE ? ESCAPE '!'"
            correction_candidate = (
                "length(CAST(title AS BLOB)) > length(title) "
                "OR (instr(title, '&') > 0 AND instr(title, ';') > 0)"
            )
            if pattern.isascii():
                conditions.append(
                    f"({raw_match} OR CASE WHEN {correction_candidate} THEN {corrected_match} END)"
                )
                values.extend((pattern, pattern.casefold()))
            else:
                # A Unicode pattern cannot match a plain ASCII title. CASE skips
                # all three raw LIKE checks and the correction on those rows.
                # ASCII HTML entities can still decode to Unicode.
                misread = pattern.encode("utf-8").decode("latin-1")
                double_misread = misread.encode("utf-8").decode("latin-1")
                matches = " OR ".join((raw_match, raw_match, raw_match, corrected_match))
                conditions.append(f"(CASE WHEN {correction_candidate} THEN ({matches}) END)")
                values.extend((pattern, misread, double_misread, pattern.casefold()))
        elif field == "hash":
            conditions.append("hash IN (?, ?)")
            values.extend((term.upper(), term.lower()))
        else:
            conditions.append(f"{SEARCH_FIELDS[field]} = ?")
            if field == "id":
                values.append(integer(term, "Entry ID"))
            else:
                values.append(term.lower() if field == "imdb" else term)

    start, end = get("from"), get("to")
    if start:
        conditions.append("dt >= ?")
        values.append(day(start))
    if end:
        conditions.append("dt <= ?")
        values.append(day(end) + " 23:59:59.999999")
    if start and end and start > end:
        raise ValueError("The start date must be on or before the end date.")
    if start or end:
        total = None

    order = get("order", "desc")
    if order not in {"asc", "desc"}:
        raise ValueError("Unknown sort order.")
    if term and field == "imdb":
        where = " AND ".join(conditions)
        total = database.execute(f"SELECT COUNT(*) FROM items WHERE {where}", values).fetchone()[0]

    after = get("after")
    if after:
        operator = "<" if order == "desc" else ">"
        conditions.append(f"id {operator} ?")
        values.append(integer(after, "Page cursor"))
    limit = page_limit(params)

    where = " WHERE " + " AND ".join(conditions) if conditions else ""
    rows = database.execute(
        f"SELECT {FIELDS} FROM items{where} ORDER BY id {order.upper()} LIMIT ?",
        [*values, limit + 1],
    ).fetchall()
    return {
        "rows": [listing(row) for row in rows[:limit]],
        "total": total,
        "next": rows[limit - 1]["id"] if len(rows) > limit else None,
    }


def detail_record(params, database, catalog):
    for field, pattern in (("hash", r"[0-9a-fA-F]{40}"), ("id", r"[1-9][0-9]{0,18}")):
        if field not in params:
            continue
        value = params[field][0]
        if re.fullmatch(pattern, value) and (field != "id" or int(value) <= 2**63 - 1):
            with closing(connect(database)) as connection:
                rows = browse(connection, catalog, {"field": [field], "q": [value]})["rows"]
            if rows:
                return rows[0]
        break
    return None


def title_imdb(params):
    value = params.get("imdb", [""])[0]
    return value.lower() if re.fullmatch(r"tt[0-9]{1,18}", value, re.IGNORECASE) else None


def title_season(params):
    value = params.get("season", [""])[0]
    if value == "other":
        return value
    return int(value) if re.fullmatch(r"[0-9]{1,2}", value) else None


def release_position(title):
    matches = list(TV_POSITION.finditer(title or ""))
    if len(matches) != 1:
        return None, ()

    match = matches[0]
    season = int(match["season"] or match["x_season"] or match["word_season"])
    if match["season"] is not None:
        episodes = tuple(int(episode) for episode in re.findall(r"[0-9]+", match["episodes"]))
    else:
        episode = match["x_episode"] or match["word_episode"]
        episodes = (int(episode),) if episode is not None else ()

    if match["last"] is not None:
        last = int(match["last"])
        if len(episodes) != 1 or last < episodes[0]:
            return None, ()
        episodes = tuple(range(episodes[0], last + 1))
    elif re.match(r"\s*-\s*E?[0-9]{1,3}(?![A-Za-z0-9])", title[match.end():], re.IGNORECASE):
        # An unparsed range can span several seasons or episodes.
        return None, ()
    return season, tuple(sorted(set(episodes)))


def title_releases(database, params):
    imdb = title_imdb(params)
    if not imdb:
        raise ValueError("This page was not found.")

    limit = page_limit(params)
    season = title_season(params)
    rows = database.execute(
        f"SELECT {FIELDS} FROM items WHERE imdb = ? ORDER BY id DESC", (imdb,),
    ).fetchall()
    groups = defaultdict(list)
    if any((row["cat"] or "").split("_", 1)[0] == "tv" for row in rows):
        for row in rows:
            row_season, episodes = release_position(row["title"])
            groups[row_season].append((row, episodes))

    seasons = [{"season": value, "count": len(groups[value])} for value in sorted(
        value for value in groups if value is not None
    )]
    if not seasons or season is None:
        selected = [(row, None) for row in rows]
    elif season == "other":
        selected = groups.get(None, [])
    else:
        selected = sorted(groups.get(season, []), key=lambda item: item[1])

    after = params.get("after", [""])[0]
    start = 0
    if after:
        cursor = integer(after, "Page cursor")
        start = next((index + 1 for index, (row, _) in enumerate(selected) if row["id"] == cursor), len(selected))
    page = selected[start:start + limit]
    results = []
    for row, episodes in page:
        result = listing(row)
        if seasons and isinstance(season, int):
            result["episodes"] = episodes
        results.append(result)
    return {
        "rows": results,
        "total": len(selected),
        "next": page[-1][0]["id"] if start + len(page) < len(selected) else None,
        "seasons": seasons,
        "all": len(rows),
        "other": len(groups.get(None, [])) if seasons else 0,
    }


def tmdb_metadata(query, database, catalog):
    if not tmdb.enabled():
        return {"metadata": None}
    params = parse_qs(query, keep_blank_values=True, max_num_fields=3)
    if "imdb" in params and "hash" not in params and "id" not in params:
        imdb = title_imdb(params)
        if imdb:
            with closing(connect(database)) as connection:
                match = connection.execute(
                    "SELECT 1 FROM items WHERE imdb = ? AND COALESCE(cat, '') <> 'xxx' "
                    "AND COALESCE(cat, '') NOT GLOB 'xxx_*' LIMIT 1",
                    (imdb,),
                ).fetchone()
            if not match:
                imdb = None
    else:
        record = detail_record(params, database, catalog)
        imdb = record["imdb"] if record and (record["cat"] or "").split("_", 1)[0] != "xxx" else None
    language = params.get("language", ["en-US"])[0]
    return {"metadata": tmdb.title_metadata(imdb, language) if imdb else None}


def render_page(template, origin, query, database, catalog):
    params = parse_qs(query, keep_blank_values=True)
    record = detail_record(params, database, catalog)
    app_title = "RARBG Explorer"
    preview_title = app_title
    page_title = app_title
    catalog_description = "Browse and search releases from the RARBG archive."
    description = catalog_description
    canonical = origin + "/"
    if record:
        preview_title = record["title"] or "Entry details"
        page_title = f"{preview_title} · {app_title}"
        details = [record["cat"], (record["dt"] or "")[:10]]
        if record["size"] is not None:
            details.append(f'{record["size"]:,} bytes')
        description = " · ".join(filter(None, details)) or description
        if re.fullmatch(r"[0-9a-fA-F]{40}", record["hash"] or ""):
            canonical += "?" + urlencode({"hash": record["hash"].upper()})
        else:
            canonical += "?" + urlencode({"id": record["id"]})
    elif "hash" not in params and "id" not in params and (imdb := title_imdb(params)):
        preview_title = f"Releases for {imdb}"
        page_title = f"{preview_title} · {app_title}"
        description = f"Browse releases in the RARBG archive tagged with IMDb ID {imdb}."
        title_params = {"imdb": imdb}
        if (season := title_season(params)) is not None:
            title_params["season"] = season
        canonical += "?" + urlencode(title_params)

    image_url = escape(origin + "/social-preview.jpg?v=2")
    image_secure_tag = (
        f'  <meta property="og:image:secure_url" content="{image_url}">\n'
        if origin.startswith("https://") else ""
    )
    return template.substitute(
        page_title=escape(page_title),
        preview_title=escape(preview_title),
        description=escape(description),
        catalog_description=escape(catalog_description),
        canonical_url=escape(canonical),
        image_url=image_url,
        image_secure_tag=image_secure_tag,
    ).encode("utf-8")


class ExplorerServer(ThreadingHTTPServer):
    def __init__(self, port, database):
        self.database = database
        self.meta = metadata(database)
        self.page_template = Template((APP_DIR / "static" / "index.html").read_text(encoding="utf-8"))
        self.assets = {
            url: ((APP_DIR / "static" / name).read_bytes(), mime)
            for url, (name, mime) in ASSETS.items()
        }
        self.assets.update({
            f"/locales/{locale.name}": (locale.read_bytes(), "application/json; charset=utf-8")
            for locale in (APP_DIR / "static" / "locales").glob("*.json")
        })
        super().__init__(("127.0.0.1", port), ExplorerHandler)


class ExplorerHandler(BaseHTTPRequestHandler):
    def reply(self, status, body, mime):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; img-src 'self' https://image.tmdb.org; base-uri 'none'; frame-ancestors 'none'")
        self.end_headers()
        if self.command == "HEAD":
            return
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def json(self, status, data):
        self.reply(status, json.dumps(data).encode("utf-8"), "application/json; charset=utf-8")

    def do_GET(self):
        port = self.server.server_port
        if self.headers.get("Host") not in {f"127.0.0.1:{port}", f"localhost:{port}"}:
            self.json(403, {"error": "Use the address printed by the local server."})
            return

        url = urlsplit(self.path)
        try:
            if url.path in PAGE_PATHS:
                body = render_page(
                    self.server.page_template, f'http://{self.headers["Host"]}',
                    url.query, self.server.database, self.server.meta,
                )
                self.reply(200, body, "text/html; charset=utf-8")
            elif url.path in self.server.assets:
                self.reply(200, *self.server.assets[url.path])
            elif url.path == "/api/catalog":
                self.json(200, self.server.meta)
            elif url.path == "/api/tmdb":
                payload = {"metadata": None} if self.command == "HEAD" else tmdb_metadata(
                    url.query, self.server.database, self.server.meta,
                )
                self.json(200, payload)
            elif url.path == "/api/items":
                params = parse_qs(url.query, max_num_fields=12)
                with closing(connect(self.server.database)) as database:
                    result = browse(database, self.server.meta, params)
                self.json(200, result)
            else:
                self.json(404, {"error": "This page was not found."})
        except ValueError as error:
            self.json(400, {"error": str(error)})
        except tmdb.TMDBUnavailable:
            self.json(502, {"error": "Could not load TMDB metadata."})
        except sqlite3.Error as error:
            self.log_error("%s", error)
            self.json(500, {"error": "The SQLite query failed. See the server terminal for details."})


    do_HEAD = do_GET


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, default=APP_DIR / "database" / "rarbg_db.sqlite")
    parser.add_argument("--port", type=int, default=8765, help="use 0 for an available port")
    parser.add_argument("--open", action="store_true", help="open the explorer in your browser")
    args = parser.parse_args()
    path = args.db.expanduser().resolve()
    if not path.is_file():
        parser.exit(1, f"Database file not found: {path}\n")

    try:
        server = ExplorerServer(args.port, path)
    except (OSError, sqlite3.Error, OverflowError) as error:
        parser.exit(1, f"Could not start the explorer: {error}\n")

    with server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"RARBG Explorer · {url}\nPress Control-C to stop.", flush=True)
        if args.open:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
