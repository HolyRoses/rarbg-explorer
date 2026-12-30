# RARBG Explorer

A local, read-only browser for the RARBG SQLite catalog. It requires Python 3 and runs without package installs. The catalog works offline, with optional on-demand enrichment from TMDB.

The logo and favicon are served locally. The logo comes from the image referenced by the May 30, 2023 homepage, and the favicon comes from an April 2023 capture of `rarbg.to/favicon.ico`. [Archived homepage](https://arquivo.pt/noFrame/replay/20230530011753/http://rarbg.to/index80.php), [logo file](https://arquivo.pt/noFrame/replay/20230202121143id_/https://dyncdn.me/static/20/img/logo_dark_nodomain2_optimized.png), [favicon file](https://arquivo.pt/noFrame/replay/20230430051839id_/https://rarbg.to/favicon.ico).

## Run locally

The source archive, `rarbg_db.zip`, has the BitTorrent info hash `a2ca83e177df5cb1966dfc1d262bc751e4987405`. The ZIP and SQLite database are excluded from the repository.

Place the extracted `rarbg_db.sqlite` in the Git-ignored `database/` directory at the repo root. Create the directory if needed.

Double-click **Open Explorer.command** on macOS to open the catalog in your browser. Leave the Terminal window open while browsing. Press Control-C in that window to stop the server.

You can also launch it from Terminal with Python 3:

```sh
python3 serve.py --open
```

The server prints its local URL. It uses port 8765 by default. Pass `--port 0` to select an available port or `--db /path/to/rarbg_db.sqlite` to open a different copy of the same schema.

The **Language** selector defaults to your browser's preferred languages on Windows and macOS. Pick a different language to override that choice, or select **Browser default** to resume automatic detection. The explorer remembers the selection for this browser and address.

Choose Spanish (Spain or Mexico) or French (France or Canada) to set regional date and number formatting and open the corresponding IMDb title pages. Each pair shares the same interface translation.

The interface supports Azerbaijani, Bengali, Bulgarian, Catalan, Czech, English, French, German, Hebrew, Hindi, Indonesian, Italian, Japanese, Korean, Persian, Portuguese, Russian, Simplified Chinese, Slovak, Spanish, and Traditional Chinese. English is the fallback. Hebrew and Persian use right-to-left layouts. Dates follow the Gregorian calendar and use regional formatting, as do numbers. The explorer corrects recoverable text encoding errors and HTML escapes in archived titles, keeping `�` where characters are missing. Identifiers and category codes appear as stored.

The **Theme** selector follows your system appearance by default. Choose **Light** or **Dark** to save an override for this browser and address, or choose **System** to follow your system again. The macOS launcher uses port 8765 so it can reuse the saved settings across launches.

## Deploy with NGINX

The configuration in [deploy](deploy/) uses NGINX, Gunicorn, systemd, and Certbot on Ubuntu. The example hostname is `rarbg.example.com`. NGINX serves the static assets and forwards document and `/api/` requests to the Python application over a Unix socket.

1. Install Gunicorn and create a `rarbg-explorer` system user and group. Under `/var/www/rarbg.example.com/`, copy `static/` into `public/` and place `serve.py`, `wsgi.py`, and `tmdb.py` in `app/`.
2. Copy the extracted SQLite file separately to `data/rarbg_db.sqlite`. Set the data directory to mode `0750` and the database to `0440`, both owned by `root:rarbg-explorer`. Install the service unit and enable it with systemd.
3. Enable the port 80 server block from the NGINX configuration, then use Certbot's webroot authenticator with `/var/lib/letsencrypt` to issue a certificate for the hostname. Enable the HTTPS block once the certificate is present, then test and reload NGINX.
4. Install `deploy/renew-nginx.sh` as an executable in Certbot's renewal deploy-hooks directory. It checks and reloads NGINX after this site's certificate renews. After replacing the app or database, restart the API service to refresh its catalog summary.

The rendered HTML includes Open Graph and X card metadata for the catalog and shared detail pages. Canonical and preview image URLs use the HTTPS virtual host. The bundled Apple touch icons support Home Screen bookmarks on iPhone and iPad.

## Optional TMDB metadata

Set `TMDB_READ_ACCESS_TOKEN` in the environment to enable the poster, genres, and synopsis on detail pages. TMDB’s API Read Access Token is the preferred credential. The v3 API key also works through `TMDB_API_KEY`. Set one credential on the server running the Explorer.

To launch the local preview without putting a token in shell history, run this in Bash:

```sh
read -rs -p "TMDB API Read Access Token: " TMDB_READ_ACCESS_TOKEN
printf '\n'
export TMDB_READ_ACCESS_TOKEN
python3 serve.py --open
```

On Ubuntu, the example systemd service reads credentials from the optional `/etc/rarbg-explorer/tmdb.env` file. Create it with mode `0600` and add `TMDB_READ_ACCESS_TOKEN=your_token` or `TMDB_API_KEY=your_key`. Restart `rarbg-explorer.service` after setting the credential. Use the accompanying NGINX configuration to allow poster images from `image.tmdb.org`.

Only an opened detail page requests TMDB metadata. The lookup uses its IMDb title ID and the active interface language. The server does not save or cache the metadata or posters, and the SQLite catalog remains read-only. Entries without a match keep their existing release details. If TMDB returns a watch link for the country inferred from the active locale, **Where to watch** opens that country’s TMDB watch page in a new tab. Streaming availability data comes from JustWatch.

This product uses the TMDB API but is not endorsed or certified by TMDB. The TMDB logo is credited to Travis Bell and included without modification under CC BY-SA 4.0. [TMDB attribution](https://developer.themoviedb.org/docs/faq) · [Logo source](https://commons.wikimedia.org/wiki/File:Tmdb.new.logo.svg) · [Licence](https://creativecommons.org/licenses/by-sa/4.0/)

## Browse the catalog

- Search titles as they appear in the listings by typing words in their original order. Spaces can match separators like dots. Select IMDb ID, info hash, external ID, or entry ID for an exact lookup.
- Select a category family in the sidebar or an individual SQLite category in the filter bar. The date range uses the timestamps stored in the archive.
- Open a title to see its category, date recorded, exact byte size, and identifiers on a shareable detail page. Use the address bar link (for example, `/?hash=67D540297F28C6ACB3B2E62AFA77EF90D14BD0C9`) to reopen that entry directly. The back button returns to the previous filters and results page. Direct links show **Browse entries**. Press `/` to focus catalog search.
- Click the title in the TMDB card to open a shareable title view, such as `/?imdb=tt0816462`. The view shows metadata when TMDB is configured and lists every release in the catalog with that exact IMDb ID. TV titles with recognizable season tags offer shareable season filters. Within each season, season packs appear first, followed by releases grouped by episode.
- Click an IMDb ID or the IMDb button on a detail page to open the title page in a new tab. Links use IMDb’s published locale paths when available, including separate versions for Spanish in Spain and French in Canada. Other locales use the standard IMDb title URL.
- Click 🧲 to copy a magnet link, 🚀 to open it in your default BitTorrent client, or 🔍 to search for the info hash on EXT.TO in a new tab. These actions are available in the listings and on the detail page. Both magnet buttons use the current tracker list.
- Expand **Build magnet link** in an entry's details to copy a link built from its hash, title, and available byte size. Edit the prefilled tracker list one URL per line, or clear it for a trackerless link.

- **Share this torrent** opens the device’s share sheet when available. On other browsers, it copies the detail-page link.

## SQLite data

The archive contains **2,843,691 rows** in the `items` table across **25 category codes**. Each row describes a torrent release. The earliest and latest stored timestamps are `2007-06-06 19:52:57` and `2023-05-31 00:50:20`.

| Column | SQLite type | Meaning |
| --- | --- | --- |
| `id` | `INTEGER` | Auto-incrementing primary key for the catalog entry. The explorer sorts by this key. |
| `hash` | `TEXT` | Unique BitTorrent info hash. All hashes in this archive are stored as 40 uppercase hexadecimal characters. |
| `title` | `TEXT` | Release title as stored in the catalog. It can include details such as resolution, codec, and release group. |
| `dt` | `TEXT` | Recorded timestamp in `YYYY-MM-DD HH:MM:SS` format, with no time zone stored. |
| `cat` | `TEXT` | Original category code, such as `movies_x265`, `tv_uhd`, or `music_flac`. |
| `size` | `INTEGER` | Recorded torrent size in bytes. Nullable. |
| `ext_id` | `TEXT` | External identifier supplied by the source. Nullable. |
| `imdb` | `TEXT` | IMDb title ID, such as `tt0133093`. Multiple releases can share the same ID. Nullable. |

In this snapshot, 5,948 rows lack a size, 281,665 lack an external ID, and 2,017,490 lack an IMDb ID. The database has indexes on `cat`, `imdb`, and `ext_id`, plus unique indexes for `id` and `hash`. SQLite uses its internal `sqlite_sequence` table to track the auto-increment counter.

The database contains release metadata. Per-torrent file lists, folder paths, individual file sizes, and piece hashes live in the torrent metadata. The explorer builds magnet links using `hash`, `title`, and `size` when available, along with the editable tracker list in the app.

### Query the archive directly

Open the database read-only with the SQLite CLI.

```sh
sqlite3 -readonly database/rarbg_db.sqlite
```

Count entries by category.

```sql
SELECT cat, COUNT(*) AS entries
FROM items
GROUP BY cat
ORDER BY entries DESC, cat;
```

Find releases for a specific IMDb title.

```sql
SELECT id, title, dt, cat, size
FROM items
WHERE imdb = 'tt0133093'
ORDER BY id DESC
LIMIT 20;
```
