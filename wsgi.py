"""Hosted catalog API. NGINX serves the frontend directly."""
import json
import logging
import os
import sqlite3
from contextlib import closing
from http import HTTPStatus
from pathlib import Path
from urllib.parse import parse_qs

from serve import browse, connect, metadata

logger = logging.getLogger(__name__)


def create_app(database_path=None):
    database = Path(database_path or os.environ["RARBG_DATABASE"]).expanduser().resolve(strict=True)
    catalog = metadata(database)

    def application(environ, start_response):
        method = environ["REQUEST_METHOD"]
        path = environ.get("PATH_INFO", "")
        status = HTTPStatus.OK
        try:
            if method not in ("GET", "HEAD"):
                status = HTTPStatus.METHOD_NOT_ALLOWED
                result = {"error": "Method not allowed."}
            elif path == "/api/catalog":
                result = catalog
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
        except sqlite3.Error:
            logger.exception("SQLite catalog query failed")
            status = HTTPStatus.INTERNAL_SERVER_ERROR
            result = {"error": "The SQLite query failed. See the server terminal for details."}

        body = json.dumps(result).encode("utf-8")
        headers = [
            ("Content-Type", "application/json; charset=utf-8"),
            ("Content-Length", str(len(body))),
            ("Cache-Control", "no-store"),
        ]
        if status == HTTPStatus.METHOD_NOT_ALLOWED:
            headers.append(("Allow", "GET, HEAD"))
        start_response(f"{status.value} {status.phrase}", headers)
        return [] if method == "HEAD" else [body]

    return application
