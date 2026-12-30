"""Fetch display metadata directly from TMDB without a local cache."""

import json
import os
import re
from http.client import HTTPException
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

API = "https://api.themoviedb.org/3"
IMAGE = "https://image.tmdb.org/t/p/w500"
MAX_RESPONSE_BYTES = 1024 * 1024
TIMEOUT_SECONDS = 4
IMDB_ID = re.compile(r"tt[0-9]+", re.IGNORECASE)
POSTER_PATH = re.compile(r"/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)")


class TMDBUnavailable(Exception):
    """A TMDB request failed without exposing its URL or credentials."""


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        return None


HTTP = build_opener(NoRedirect())


def enabled():
    return bool(os.environ.get("TMDB_READ_ACCESS_TOKEN", "").strip() or os.environ.get("TMDB_API_KEY", "").strip())


def request_json(path, language, **params):
    token = os.environ.get("TMDB_READ_ACCESS_TOKEN", "").strip()
    headers = {"Accept": "application/json", "Cache-Control": "no-store"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    else:
        params["api_key"] = os.environ.get("TMDB_API_KEY", "").strip()

    query = urlencode({"language": language, **params})
    try:
        request = Request(f"{API}/{path}?{query}", headers=headers)
        with HTTP.open(request, timeout=TIMEOUT_SECONDS) as response:
            body = response.read(MAX_RESPONSE_BYTES + 1)
        if len(body) > MAX_RESPONSE_BYTES:
            raise TMDBUnavailable
        result = json.loads(body)
    except HTTPError as error:
        error.close()
        if error.code == 404:
            return {}
        raise TMDBUnavailable from None
    except (HTTPException, OSError, ValueError):
        raise TMDBUnavailable from None
    if not isinstance(result, dict) or result.get("success") is False:
        raise TMDBUnavailable
    return result


def first_match(results, key, id_field="id"):
    matches = results.get(key)
    if not isinstance(matches, list):
        return None
    for match in matches:
        if not isinstance(match, dict) or match.get("adult") is True:
            continue
        media_id = match.get(id_field)
        if type(media_id) is int and media_id > 0:
            return match
    return None


def text(value):
    return value.strip() if isinstance(value, str) else ""


def watch_link(data, country):
    providers = data.get("watch/providers")
    results = providers.get("results") if isinstance(providers, dict) else None
    availability = results.get(country) if isinstance(results, dict) else None
    link = text(availability.get("link")) if isinstance(availability, dict) else ""
    return link if link.startswith("https://www.themoviedb.org/") else ""


def title_metadata(imdb_id, language):
    if not IMDB_ID.fullmatch(imdb_id or ""):
        return None
    if not re.fullmatch(r"[a-z]{2}(?:-[A-Z]{2})?", language):
        language = "en-US"

    matches = request_json(f"find/{imdb_id.lower()}", language, external_source="imdb_id")
    movie = first_match(matches, "movie_results")
    series = first_match(matches, "tv_results")
    episode = first_match(matches, "tv_episode_results", "show_id")
    if movie:
        media_type, media_id = "movie", movie["id"]
    elif series:
        media_type, media_id = "tv", series["id"]
    elif episode:
        media_type, media_id = "tv", episode["show_id"]
    else:
        return None

    data = request_json(f"{media_type}/{media_id}", language, append_to_response="watch/providers")
    if data.get("id") != media_id or data.get("adult") is True:
        return None

    title = text(data.get("title") or data.get("name") or data.get("original_title") or data.get("original_name"))
    if not title:
        return None

    date = text(data.get("release_date")) or text(data.get("first_air_date"))
    overview = text(data.get("overview"))
    subtitle = ""
    if episode and media_type == "tv" and episode["show_id"] == media_id:
        subtitle = text(episode.get("name"))
        overview = text(episode.get("overview")) or overview

    poster = text(data.get("poster_path"))
    genres = data.get("genres")
    if not isinstance(genres, list):
        genres = []
    names = [text(item.get("name")) for item in genres if isinstance(item, dict)]
    return {
        "title": title,
        "year": date[:4] if re.match(r"[0-9]{4}-", date) else "",
        "subtitle": subtitle,
        "overview": overview,
        "genres": [name for name in names if name],
        "poster_url": IMAGE + poster if POSTER_PATH.fullmatch(poster) else "",
        "url": f"https://www.themoviedb.org/{media_type}/{media_id}",
        "watch_url": watch_link(data, language.partition("-")[2]),
    }
