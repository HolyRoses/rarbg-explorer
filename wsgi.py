"""Hosted catalog API and HTML pages. NGINX serves the static assets."""
import json
import logging
import os
import re
import sqlite3
from contextlib import closing
from http import HTTPStatus
from pathlib import Path
from string import Template
from urllib.parse import parse_qs

from serve import APP_DIR, PAGE_PATHS, browse, connect, metadata, render_page, tmdb_metadata
from tmdb import TMDBUnavailable

logger = logging.getLogger(__name__)


def create_app(database_path=None):
    database = Path(database_path or os.environ["RARBG_DATABASE"]).expanduser().resolve(strict=True)
    catalog = metadata(database)
    static_dir = APP_DIR / "static"
    if not static_dir.is_dir():
        static_dir = APP_DIR.parent / "public"
    page_template = Template((static_dir / "index.html").read_text(encoding="utf-8"))

    def application(environ, start_response):
        method = environ["REQUEST_METHOD"]
        path = environ.get("PATH_INFO", "")
        status = HTTPStatus.OK
        try:
            if method in ("GET", "HEAD") and path in PAGE_PATHS:
                scheme = environ.get("HTTP_X_FORWARDED_PROTO") or environ.get("wsgi.url_scheme", "http")
                host = environ.get("HTTP_HOST") or environ.get("SERVER_NAME", "localhost")
                if scheme not in ("http", "https") or not re.fullmatch(
                    r"(?:[A-Za-z0-9.-]+|\[[A-Fa-f0-9:.]+\])(?::[0-9]{1,5})?", host
                ):
                    raise ValueError("Invalid site address.")
                body = render_page(
                    page_template, f"{scheme}://{host}",
                    environ.get("QUERY_STRING", ""), database, catalog,
                )
                return respond(method, start_response, HTTPStatus.OK, body, "text/html; charset=utf-8")
            if method not in ("GET", "HEAD"):
                status = HTTPStatus.METHOD_NOT_ALLOWED
                result = {"error": "Method not allowed."}
            elif path == "/api/catalog":
                result = catalog
            elif path == "/api/tmdb":
                result = {"metadata": None} if method == "HEAD" else tmdb_metadata(
                    environ.get("QUERY_STRING", ""), database, catalog,
                )
            elif path == "/api/items":
                params = parse_qs(environ.get("QUERY_STRING", ""), max_num_fields=12)
                with closing(connect(database)) as connection:
                    result = browse(connection, catalog, params)
            else:
                status = HTTPStatus.NOT_FOUND
                result = {"error": "This page was not found."}
        except ValueError as error:
            status = HTTPStatus.BAD_REQUEST
            result = {"error": str(error)}
        except TMDBUnavailable:
            status = HTTPStatus.BAD_GATEWAY
            result = {"error": "Could not load TMDB metadata."}
        except sqlite3.Error:
            logger.exception("SQLite catalog query failed")
            status = HTTPStatus.INTERNAL_SERVER_ERROR
            result = {"error": "The SQLite query failed. See the server terminal for details."}

        body = json.dumps(result).encode("utf-8")
        return respond(method, start_response, status, body, "application/json; charset=utf-8")

    return application


def respond(method, start_response, status, body, content_type):
    headers = [
        ("Content-Type", content_type),
        ("Content-Length", str(len(body))),
        ("Cache-Control", "no-store"),
    ]
    if status == HTTPStatus.METHOD_NOT_ALLOWED:
        headers.append(("Allow", "GET, HEAD"))
    start_response(f"{status.value} {status.phrase}", headers)
    return [] if method == "HEAD" else [body]
