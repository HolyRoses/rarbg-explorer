# RARBG Explorer

A local, read-only browser for the RARBG SQLite catalog. It requires Python 3 and runs without package installs or external services.

## Run locally

The source archive, `rarbg_db.zip`, has the BitTorrent info hash `a2ca83e177df5cb1966dfc1d262bc751e4987405`. The ZIP and SQLite database are excluded from the repository.

Place the extracted `rarbg_db.sqlite` in the Git-ignored `database/` directory at the repo root. Create the directory if needed.

Double-click **Open Explorer.command** on macOS to open the catalog in your browser. Leave the Terminal window open while browsing. Press Control-C in that window to stop the server.

You can also launch it from Terminal with Python 3:

```sh
python3 serve.py --open
```

The server prints its local URL. It uses port 8765 by default. Pass `--port 0` to select an available port or `--db /path/to/rarbg_db.sqlite` to open a different copy of the same schema.

## Browse the catalog

- Search titles by typing words in their original order. Spaces can match separators like dots. Select IMDb ID, info hash, external ID, or entry ID for an exact lookup.
- Select a category family in the sidebar or an individual SQLite category in the filter bar. The date range uses the timestamps stored in the archive.
- Open any title to see all eight fields, including the original category code, exact byte size, and identifiers. Press `/` to focus search and Escape to close record details.
- Click an IMDb ID in the table or in the record details to open its IMDb title page in a new tab.
- Click 🧲 in the listings to copy a magnet link, or 🚀 to open it in your default BitTorrent client. Both buttons use the current tracker list.
- Expand **Build magnet link** in an entry's details to copy a link built from its hash, title, and available byte size. Edit the prefilled tracker list one URL per line, or clear it for a trackerless link.

