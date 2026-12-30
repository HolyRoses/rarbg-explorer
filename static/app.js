"use strict";

const byId = (id) => document.getElementById(id);
const languagePicker = byId("language");
const form = byId("search-form");
const query = byId("query");
const field = byId("field");
const category = byId("category");
const order = byId("order");
const fromDate = byId("from-date");
const toDate = byId("to-date");
const pageSize = byId("page-size");
const previous = byId("previous");
const next = byId("next");
const dates = byId("date-filters");
const dateToggle = byId("date-toggle");
const entries = byId("entries");
const releaseColumns = entries.closest("table").tHead.rows[0].cells.length;
const seasonNav = byId("season-nav");
const catalogView = byId("catalog-view");
const titleView = byId("title-view");
const titleHeading = byId("title-view-heading");
const detailPage = byId("detail-page");
const detailTitle = byId("detail-title");
const detailName = byId("detail-name");
const detailMessage = byId("detail-message");
const detailActions = byId("detail-actions");
const detailShortcuts = byId("detail-shortcuts");
const detailWatch = byId("detail-watch");
const detailContent = byId("detail-content");
const tmdbDetails = byId("tmdb-details");
const tmdbCredits = byId("tmdb-credits");
const watchCredit = byId("watch-credit");
const tmdbPoster = byId("tmdb-poster");
const tmdbGenres = byId("tmdb-genres");
const tmdbTitle = byId("tmdb-title");
const tmdbSource = byId("tmdb-source");
const shareTorrent = byId("share-torrent");
const shareStatus = byId("share-status");
const shareURL = byId("share-url");
const backToCatalog = byId("back-to-catalog");
const appTitle = document.querySelector('meta[property="og:site_name"]')?.content || "RARBG Explorer";
const canonicalLink = document.querySelector('link[rel="canonical"]');
const catalogDescription = document.querySelector('meta[name="description"]')?.dataset.catalogDescription;
const canonicalHome = new URL("/", canonicalLink?.href || location.href);
const magnetBuilder = byId("magnet-builder");
const trackers = byId("trackers");
const magnetLink = byId("magnet-link");
const copyMagnet = byId("copy-magnet");
const magnetStatus = byId("magnet-status");
const magnetNotice = byId("magnet-notice");
let number, fractionalNumber, month, day;
let imdbTitlePrefix = "";
// Locale prefixes advertised by IMDb title pages in their alternate links.
const imdbLocalePrefixes = new Map([
  ["de", "/de"],
  ["es", "/es"],
  ["es-ES", "/es-es"],
  ["fr", "/fr"],
  ["fr-CA", "/fr-ca"],
  ["hi", "/hi"],
  ["it", "/it"],
  ["pt", "/pt"],
]);
const categoriesToGroup = new Map();
const placeholders = {
  title: "Search release titles…",
  imdb: "Enter an IMDb ID…",
  hash: "Enter an info hash…",
  external: "Enter an external ID…",
  id: "Enter an entry ID…",
};
const defaults = { q: "", field: "title", category: "", from: "", to: "", order: "desc", limit: "30" };
const infoHashPattern = /^[a-f0-9]{40}$/i;
const imdbPattern = /^tt[0-9]{1,18}$/i;
const trackerProtocols = new Set(["udp:", "http:", "https:"]);
const defaultTrackers = [
  "udp://tracker.opentrackr.org:1337/announce",
  "http://tracker.opentrackr.org:1337/announce",
  "udp://tracker.wildkat.net:6969/announce",
  "udp://tracker.dler.com:6969/announce",
  "http://tracker.renfei.net:8080/announce",
  "udp://open.stealth.si:80/announce",
  "udp://tracker.qu.ax:6969/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://exodus.desync.com:6969/announce",
  "udp://retracker01-msk-virt.corbina.net:80/announce",
  "udp://t.overflow.biz:6969/announce",
  "https://tracker.zhuqiy.com:443/announce",
  "https://tracker.pmman.tech:443/announce",
  "udp://tracker.bittor.pw:1337/announce",
  "http://bt1.archive.org:6969/announce",
];

let state = { ...defaults };
let cursors = [null];
let followingCursor = null;
let pending;
let catalog;
let detailRow;
let titleImdb = null;
let tmdbRequest;
let tmdbLanguage = "en-US";
let magnetNoticeTimer;

function element(tag, label, className) {
  const node = document.createElement(tag);
  if (label !== undefined) node.textContent = label;
  if (className) node.className = className;
  return node;
}

function size(bytes) {
  if (bytes === null) return "—";
  let amount = bytes;
  let unit = 0;
  const units = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024;
    unit += 1;
  }
  const formatter = unit === 0 ? number : fractionalNumber;
  return `${formatter.format(amount)} ${units[unit]}`;
}

function formatDate(timestamp, formatter) {
  const date = timestamp.slice(0, 10);
  const value = new Date(date);
  return Number.isNaN(value.getTime()) ? date : formatter.format(value);
}

function byteCount(bytes) {
  return t(bytes === 1 ? "{count} byte" : "{count} bytes", { count: number.format(bytes) });
}

async function getJSON(path, signal) {
  let response, body;
  try {
    response = await fetch(path, { signal });
    body = await response.json();
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error(t("Could not reach the local server."));
  }
  if (!response.ok) throw new Error(t(body.error || "Could not reach the local server."));
  return body;
}

function addOption(parent, value, label) {
  const option = element("option", label);
  option.value = value;
  parent.append(option);
}

function renderCatalog() {
  byId("entry-count").textContent = number.format(catalog.total);
  byId("all-count").textContent = number.format(catalog.total);
  byId("category-count").textContent = number.format(Object.keys(catalog.categories).length);
  byId("source-name").textContent = catalog.file;
  byId("source-size").textContent = size(catalog.bytes);
  if (catalog.firstDate && catalog.lastDate) {
    const range = byId("date-range");
    range.textContent = `${formatDate(catalog.firstDate, month)} – ${formatDate(catalog.lastDate, month)}`;
    range.title = `${formatDate(catalog.firstDate, day)} – ${formatDate(catalog.lastDate, day)}`;
  }

  byId("collections").replaceChildren();
  category.replaceChildren(category.options[0]);
  categoriesToGroup.clear();
  for (const group of catalog.groups) {
    const label = t(group.label);
    const value = "group:" + group.key;
    const count = group.categories.reduce((sum, code) => sum + catalog.categories[code], 0);
    const button = element("button", undefined, "side-link");
    button.type = "button";
    button.dataset.category = value;
    button.append(element("span", "", "collection-dot tone-" + group.key),
      element("span", label), element("span", number.format(count), "side-count"));
    byId("collections").append(button);

    const options = document.createElement("optgroup");
    options.label = label;
    if (group.categories.length > 1) addOption(options, value, t("All {group}", { group: label }));
    else button.dataset.category = group.categories[0];
    for (const code of group.categories) {
      categoriesToGroup.set(code, group);
      const optionLabel = group.categories.length === 1 ? `${label} (${code})` : code;
      addOption(options, code, optionLabel);
    }
    category.append(options);
  }
  category.value = state.category;
}

function urlState(search = location.search) {
  const params = new URLSearchParams(search);
  const restored = { ...defaults };
  for (const key of Object.keys(defaults)) {
    if (params.has(key)) restored[key] = params.get(key);
  }
  return restored;
}

function writeURL() {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(state)) {
    if (value !== defaults[key]) params.set(key, value);
  }
  const search = params.size ? "?" + params.toString() : "";
  if (location.search !== search) history.pushState(null, "", "/" + search);
}

function detailRoute() {
  const params = new URLSearchParams(location.search);
  if (params.has("hash")) return { field: "hash", value: params.get("hash") };
  if (params.has("id")) return { field: "id", value: params.get("id") };
  return null;
}

function titleRoute(search = location.search) {
  return new URLSearchParams(search).get("imdb")?.toLowerCase() ?? null;
}

function titleSeason() {
  const value = new URLSearchParams(location.search).get("season");
  if (value === "other") return value;
  return /^[0-9]{1,2}$/.test(value) ? Number(value) : null;
}

function titleURL(imdb, season = null) {
  const params = new URLSearchParams({ imdb: imdb.toLowerCase() });
  if (season !== null) params.set("season", season);
  return "/?" + params;
}

function detailURL(row) {
  const params = infoHashPattern.test(row.hash)
    ? new URLSearchParams({ hash: row.hash.toUpperCase() })
    : new URLSearchParams({ id: row.id });
  return "/?" + params;
}

function plainLinkClick(event) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function setCanonical(path) {
  if (!canonicalLink) return;
  canonicalLink.href = new URL(path, canonicalHome).href;
  document.querySelector('meta[property="og:url"]')?.setAttribute("content", canonicalLink.href);
}

function updateSocialMetadata(title = appTitle, description = catalogDescription, path = "/") {
  if (!catalogDescription) return;

  setCanonical(path);
  const tags = [
    ['meta[name="description"]', description],
    ['meta[property="og:title"]', title],
    ['meta[property="og:description"]', description],
    ['meta[name="twitter:title"]', title],
    ['meta[name="twitter:description"]', description],
  ];
  for (const [selector, content] of tags) document.querySelector(selector)?.setAttribute("content", content);
}

function returnLabel(url) {
  const search = new URL(url, location.href).search;
  const params = new URLSearchParams(search);
  if (params.has("hash") || params.has("id")) return t("Entry details");
  if (params.has("imdb")) return t("Matching releases");
  return resultsTitle(urlState(search));
}

function showView(view) {
  const showDetail = view === "detail";
  const showTitle = view === "title";
  byId("catalog-heading").hidden = showDetail || showTitle;
  byId("catalog-stats").hidden = showDetail || showTitle;
  catalogView.hidden = showDetail;
  form.hidden = showTitle;
  titleView.hidden = !showTitle;
  if (!showTitle) seasonNav.hidden = true;
  backToCatalog.hidden = !(showDetail || showTitle);
  detailPage.hidden = !showDetail;

  if (showTitle && tmdbDetails.parentElement !== titleView) {
    titleView.append(tmdbDetails);
    catalogView.after(tmdbCredits);
  } else if (!showTitle && tmdbDetails.parentElement === titleView) {
    detailContent.before(tmdbDetails);
    detailPage.append(tmdbCredits);
  }
  titleHeading.hidden = !showTitle;
  tmdbTitle.hidden = showTitle;
  tmdbDetails.setAttribute("aria-labelledby", showTitle ? titleHeading.id : tmdbTitle.id);

  if (!showTitle) titleImdb = null;
  if (!showDetail) detailRow = null;
  if (showDetail || showTitle) {
    const returnTo = history.state?.returnTo;
    backToCatalog.href = returnTo || "/";
    byId("catalog-back-arrow").hidden = !returnTo;
    byId("catalog-back-label").textContent = returnTo
      ? t("Back to {view}", { view: returnLabel(returnTo) })
      : t("Browse entries");
  } else {
    clearTmdb();
    document.title = appTitle;
    updateSocialMetadata();
  }
  syncCategoryNavigation();
}

function openTitle(imdb) {
  const returnTo = location.pathname + location.search;
  history.pushState({ returnTo }, "", titleURL(imdb));
  restoreRoute();
  window.scrollTo(0, 0);
  titleHeading.focus({ preventScroll: true });
}

function openEntry(row) {
  const returnTo = location.pathname + location.search;
  history.pushState({ returnTo }, "", detailURL(row));
  pending?.abort();
  pending = null;
  showDetails(row);
  window.scrollTo(0, 0);
  detailTitle.focus({ preventScroll: true });
}

function restoreRoute() {
  if (!catalog) return;
  const detail = detailRoute();
  if (detail) {
    loadDetails(detail);
    return;
  }

  const returningFromDetail = !detailPage.hidden;
  titleImdb = titleRoute();
  showView(titleImdb === null ? "catalog" : "title");
  state = titleImdb === null ? urlState() : { ...defaults, limit: history.state?.limit || defaults.limit };
  cursors = history.state?.cursors || [null];
  toggleDates(Boolean(state.from || state.to));
  syncControls();
  if (titleImdb !== null) loadTitleMetadata();
  loadEntries();
  if (returningFromDetail && titleImdb === null) byId("catalog-heading").querySelector("h1").focus({ preventScroll: true });
}

function toggleDates(open) {
  dates.hidden = !open;
  dateToggle.setAttribute("aria-expanded", String(open));
}

function syncControls() {
  query.value = state.q;
  field.value = state.field;
  category.value = state.category;
  order.value = state.order;
  fromDate.value = state.from;
  toDate.value = state.to;
  pageSize.value = state.limit;
  query.placeholder = t(placeholders[state.field] || placeholders.title);

  const activeDates = Boolean(state.from || state.to);
  if (activeDates) toggleDates(true);
  dateToggle.classList.toggle("has-dates", activeDates);
  byId("reset").hidden = !(state.q || state.category || activeDates || state.order !== defaults.order);
  syncCategoryNavigation();
}

function syncCategoryNavigation() {
  const group = categoriesToGroup.get(state.category);
  const highlighted = group && group.categories.length > 1 ? "group:" + group.key : state.category;
  for (const button of document.querySelectorAll(".side-link")) {
    const selected = detailPage.hidden && titleView.hidden && button.dataset.category === highlighted;
    button.classList.toggle("active", selected);
    if (selected) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  }
}

function applyFilters(overrides = {}) {
  state = {
    q: query.value.trim(),
    field: field.value,
    category: category.value,
    order: order.value,
    from: fromDate.value,
    to: toDate.value,
    limit: pageSize.value,
    ...overrides,
  };
  writeURL();
  showView("catalog");
  cursors = [null];
  history.replaceState({ cursors }, "");
  syncControls();
  loadEntries();
}

function showEmpty(title, message) {
  byId("empty-title").textContent = title;
  byId("empty-message").textContent = message;
  byId("empty").hidden = false;
}

function resultsTitle({ q, category } = state) {
  if (q) return t("Search results");
  if (!category) return t("All entries");
  if (category.startsWith("group:")) {
    return t(catalog?.groups.find((group) => "group:" + group.key === category)?.label || "Entries");
  }
  return category;
}

function renderSeasonNav({ seasons, all, other }) {
  seasonNav.hidden = !seasons?.length;
  if (seasonNav.hidden) return;

  const selected = titleSeason();
  const focused = seasonNav.contains(document.activeElement) ? document.activeElement.getAttribute("href") : null;
  const links = [[null, t("All releases"), all]];
  for (const { season, count } of seasons) {
    links.push([season, t("Season {number}", { number: number.format(season) }), count]);
  }
  if (other) links.push(["other", t("Other releases"), other]);
  seasonNav.replaceChildren(...links.map(([season, label, count]) => {
    const link = element("a", label, "secondary detail-action season-link");
    link.href = titleURL(titleImdb, season);
    link.append(" ", element("span", number.format(count), "season-count"));
    if (season === selected) link.setAttribute("aria-current", "page");
    return link;
  }));
  if (focused) {
    [...seasonNav.querySelectorAll("a")].find(link => link.getAttribute("href") === focused)?.focus({ preventScroll: true });
  }
}

function episodeHeading(episodes) {
  if (!episodes.length) return t("Season packs");
  const first = episodes[0];
  if (episodes.length === 1) return t("Episode {number}", { number: number.format(first) });
  const last = episodes.at(-1);
  const range = last - first + 1 === episodes.length
    ? `${number.format(first)}–${number.format(last)}`
    : episodes.map(episode => number.format(episode)).join(", ");
  return t("Episodes {range}", { range });
}

async function loadEntries() {
  if (!catalog) return;
  pending?.abort();
  const controller = new AbortController();
  pending = controller;
  const season = titleSeason();
  const params = new URLSearchParams(titleImdb === null ? state : { imdb: titleImdb, limit: state.limit });
  if (titleImdb !== null && season !== null) params.set("season", season);
  const cursor = cursors.at(-1);
  if (cursor !== null) params.set("after", cursor);

  byId("results-title").textContent = titleImdb === null ? resultsTitle() : t("Matching releases");
  byId("results-status").textContent = t("Loading entries…");
  byId("page-number").textContent = t("Page {page}", { page: number.format(cursors.length) });
  byId("empty").hidden = true;
  entries.replaceChildren();
  followingCursor = null;
  previous.disabled = true;
  next.disabled = true;
  try {
    if (titleImdb !== null && !imdbPattern.test(titleImdb)) throw new Error(t("This page was not found."));
    const result = await getJSON("/api/items?" + params, controller.signal);
    if (controller !== pending) return;
    const { rows, total, next: nextId } = result;
    if (titleImdb !== null) renderSeasonNav(result);
    const fragment = document.createDocumentFragment();
    let lastGroup = null;
    for (const row of rows) {
      if (row.episodes) {
        const group = row.episodes.join(",");
        if (group !== lastGroup) {
          const header = element("tr", undefined, "episode-group");
          const cell = element("th", episodeHeading(row.episodes));
          cell.colSpan = releaseColumns;
          header.append(cell);
          fragment.append(header);
          lastGroup = group;
        }
      }
      fragment.append(renderRow(row));
    }
    entries.append(fragment);

    let summary = t("{count} entries", { count: number.format(0) });
    if (rows.length) {
      const first = (cursors.length - 1) * Number(state.limit) + 1;
      const last = first + rows.length - 1;
      const range = first === last ? number.format(first) : `${number.format(first)}–${number.format(last)}`;
      if (total === 1 || (total === null && first === 1 && last === 1 && nextId === null)) {
        summary = t("{count} entry", { count: number.format(1) });
      } else if (total === null) {
        summary = t("{range} entries", { range });
      } else {
        summary = t("{range} of {total} entries", { range, total: number.format(total) });
      }
    } else {
      const message = titleImdb === null ? t("Try a different search or broaden your filters.") : "";
      showEmpty(t("No matching entries"), message);
    }
    if (state.q) summary = t("{summary} for “{query}”", { summary, query: state.q });
    byId("results-status").textContent = summary;
    followingCursor = nextId;
    next.disabled = nextId === null;
  } catch (error) {
    if (controller !== pending || error.name === "AbortError") return;
    byId("results-status").textContent = t("Unable to load entries");
    showEmpty(t("Query could not be loaded"), error.message);
  } finally {
    if (controller === pending) previous.disabled = cursors.length === 1;
  }
}

function imdbLink(id, label = id, className = "imdb-link") {
  if (!/^tt[0-9]+$/i.test(id)) return null;

  const link = element("a", label, className);
  link.href = `https://www.imdb.com${imdbTitlePrefix}/title/${id.toLowerCase()}/`;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.dir = "ltr";
  return link;
}

function imdbTitle(id) {
  return imdbLink(id) || element("bdi", id || "—");
}

function magnetButtons(row, labeled = false) {
  const listingName = row.title || t("(Untitled)");
  const buttonClass = labeled ? "secondary detail-action" : "listing-shortcut";
  const copyLabel = t("Copy magnet link");
  const copy = element("button", labeled ? `🧲 ${copyLabel}` : "🧲", buttonClass);
  copy.type = "button";
  copy.title = copyLabel;
  copy.setAttribute("aria-label", t("Copy magnet link for {title}", { title: listingName }));
  copy.addEventListener("click", () => copyListingMagnet(row));

  const launchLabel = t("Open in BitTorrent client");
  const launch = element("button", labeled ? `🚀 ${launchLabel}` : "🚀", buttonClass);
  launch.type = "button";
  launch.title = launchLabel;
  launch.setAttribute("aria-label", t("Open {title} in BitTorrent client", { title: listingName }));
  launch.addEventListener("click", () => {
    const link = buildListingMagnet(row);
    if (link) window.location.assign(link);
  });
  return [copy, launch];
}

function extLink(row, labeled = false) {
  const link = element("a", labeled ? "🔍 EXT.TO" : "🔍", labeled ? "secondary detail-action" : "listing-shortcut");
  link.href = `https://ext.to/browse/?hash=${row.hash.toUpperCase()}`;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.title = "EXT.TO";
  link.setAttribute("aria-label", `EXT.TO: ${row.title || t("(Untitled)")}`);
  return link;
}

function renderRow(row) {
  const tr = document.createElement("tr");
  const title = document.createElement("td");
  const link = element("a", undefined, "title-link");
  link.href = detailURL(row);
  link.append(element("bdi", row.title || t("(Untitled)")));
  link.addEventListener("click", (event) => {
    if (!plainLinkClick(event)) return;
    event.preventDefault();
    openEntry(row);
  });
  title.append(link);

  const kind = document.createElement("td");
  const group = categoriesToGroup.get(row.cat);
  kind.append(element("bdi", row.cat, "pill tone-" + (group?.key || "other")));

  const recorded = element("td", formatDate(row.dt, day), "mono date-column");
  recorded.title = row.dt;
  const filesize = element("td", size(row.size), "mono align-end");
  if (row.size !== null) filesize.title = byteCount(row.size);

  const imdb = element("td", undefined, "mono imdb-column");
  imdb.append(imdbTitle(row.imdb));
  const magnet = element("td", undefined, "magnet-column");
  const ext = element("td", undefined, "ext-column");
  if (infoHashPattern.test(row.hash)) {
    magnet.append(...magnetButtons(row));
    ext.append(extLink(row));
  } else {
    magnet.textContent = "—";
    ext.textContent = "—";
  }
  tr.append(title, kind, recorded, filesize, imdb, magnet, ext);
  return tr;
}

function buildMagnet(row, trackerText) {
  const params = ["xt=urn:btih:" + row.hash.toLowerCase(), "dn=" + encodeURIComponent(row.title)];
  if (Number.isSafeInteger(row.size) && row.size >= 0) params.push("xl=" + row.size);

  const uniqueTrackers = new Set();
  for (const [index, line] of trackerText.split("\n").entries()) {
    const tracker = line.trim();
    if (!tracker) continue;
    const url = URL.canParse(tracker) ? new URL(tracker) : null;
    if (!url?.hostname || !trackerProtocols.has(url.protocol) || /[\s\\]/.test(tracker)) {
      return { error: t("Enter a valid UDP, HTTP, or HTTPS tracker URL on line {line}.", {
        line: number.format(index + 1),
      }) };
    }
    uniqueTrackers.add(tracker);
  }
  for (const tracker of uniqueTrackers) params.push("tr=" + encodeURIComponent(tracker));
  return { link: "magnet:?" + params.join("&") };
}

function selectMagnetLink() {
  magnetLink.focus();
  magnetLink.select();
  magnetStatus.textContent = t("Press Control-C or Command-C to copy the selected link.");
}

function openMagnetBuilder(row) {
  if (detailRow !== row) openEntry(row);
  magnetBuilder.open = true;
}

function buildListingMagnet(row) {
  const { link } = buildMagnet(row, trackers.value);
  if (!link) {
    openMagnetBuilder(row);
    trackers.focus();
  }
  return link;
}

async function copyListingMagnet(row) {
  const link = buildListingMagnet(row);
  if (!link) return;
  const sourceURL = location.href;
  try {
    await navigator.clipboard.writeText(link);
  } catch {
    if (location.href !== sourceURL) return;
    openMagnetBuilder(row);
    selectMagnetLink();
    return;
  }
  magnetNotice.textContent = t("Magnet link copied.");
  clearTimeout(magnetNoticeTimer);
  magnetNoticeTimer = setTimeout(() => { magnetNotice.textContent = ""; }, 2400);
}

function updateMagnet() {
  if (!detailRow || magnetBuilder.hidden) return;
  const { link, error } = buildMagnet(detailRow, trackers.value);
  magnetLink.value = link || "";
  copyMagnet.disabled = Boolean(error);
  if (error) trackers.setAttribute("aria-invalid", "true");
  else trackers.removeAttribute("aria-invalid");
  magnetStatus.textContent = error || "";
}

function clearTmdb() {
  tmdbRequest?.abort();
  tmdbRequest = null;
  if (detailWatch) {
    detailWatch.hidden = true;
    detailWatch.removeAttribute("href");
  }
  if (watchCredit) watchCredit.hidden = true;
  if (!tmdbDetails) return;
  tmdbDetails.hidden = titleImdb === null;
  if (tmdbCredits) {
    tmdbCredits.hidden = true;
    tmdbCredits.open = false;
  }
  tmdbPoster.hidden = true;
  tmdbPoster.removeAttribute("src");
  tmdbGenres.replaceChildren();
  tmdbTitle.textContent = "";
  byId("tmdb-subtitle").textContent = "";
  byId("tmdb-overview").textContent = "";
  tmdbSource.hidden = true;
  tmdbSource.removeAttribute("href");
}

function loadTitleMetadata() {
  const imdb = titleImdb;
  const heading = imdbPattern.test(imdb) ? `${t("IMDb ID")} ${imdb}` : t("Title");
  titleHeading.textContent = heading;
  document.title = `${heading} · ${appTitle}`;
  if (imdbPattern.test(imdb)) {
    updateSocialMetadata(`Releases for ${imdb}`, `Browse releases in the RARBG archive tagged with IMDb ID ${imdb}.`, titleURL(imdb, titleSeason()));
  } else {
    updateSocialMetadata();
  }
  loadTmdb({ imdb });
}

async function loadTmdb(lookup, linkedImdb = "") {
  clearTmdb();
  if (!imdbPattern.test(lookup.imdb || linkedImdb)) return;

  const controller = new AbortController();
  tmdbRequest = controller;
  const params = new URLSearchParams({ ...lookup, language: tmdbLanguage });
  try {
    const { metadata } = await getJSON("/api/tmdb?" + params, controller.signal);
    if (!metadata || controller !== tmdbRequest) return;

    const name = metadata.year ? `${metadata.title} (${metadata.year})` : metadata.title;
    if (lookup.imdb) {
      titleHeading.textContent = name;
      document.title = `${name} · ${appTitle}`;
      updateSocialMetadata(name, metadata.overview || catalogDescription, titleURL(lookup.imdb, titleSeason()));
    } else {
      const link = element("a", name);
      link.href = titleURL(linkedImdb);
      link.title = t("Matching releases");
      link.addEventListener("click", (event) => {
        if (!plainLinkClick(event)) return;
        event.preventDefault();
        openTitle(linkedImdb);
      });
      tmdbTitle.replaceChildren(link);
    }
    const subtitle = byId("tmdb-subtitle");
    subtitle.textContent = metadata.subtitle;
    subtitle.hidden = !metadata.subtitle;
    const overview = byId("tmdb-overview");
    overview.textContent = metadata.overview;
    overview.hidden = !metadata.overview;
    tmdbGenres.replaceChildren(...metadata.genres.map((genre) => element("li", genre, "pill")));
    tmdbGenres.hidden = !metadata.genres.length;
    if (metadata.poster_url) {
      tmdbPoster.src = metadata.poster_url;
      tmdbPoster.hidden = false;
    }
    if (linkedImdb && detailWatch && metadata.watch_url) {
      detailWatch.href = metadata.watch_url;
      detailWatch.hidden = false;
      if (watchCredit) watchCredit.hidden = false;
    }
    tmdbSource.href = metadata.url;
    tmdbSource.hidden = false;
    tmdbDetails.hidden = false;
    if (tmdbCredits) tmdbCredits.hidden = false;
  } catch {
    // The catalog entry remains usable when optional TMDB metadata is unavailable.
  }
}

tmdbPoster?.addEventListener("error", () => { tmdbPoster.hidden = true; });

function showDetailMessage(message) {
  detailRow = null;
  clearTmdb();
  detailName.textContent = t("Entry details");
  document.title = `${t("Entry details")} · ${appTitle}`;
  detailMessage.textContent = message;
  detailMessage.hidden = false;
  detailActions.hidden = true;
  detailContent.hidden = true;
}

async function loadDetails({ field, value }) {
  pending?.abort();
  const controller = new AbortController();
  pending = controller;
  showView("detail");

  if (!(field === "hash" ? infoHashPattern.test(value) : /^[1-9][0-9]{0,18}$/.test(value))) {
    showDetailMessage(t("This page was not found."));
    return;
  }

  showDetailMessage(t("Loading entries…"));
  try {
    const params = new URLSearchParams({ field, q: value, limit: "15" });
    const { rows } = await getJSON("/api/items?" + params, controller.signal);
    if (controller !== pending) return;
    if (rows.length) showDetails(rows[0]);
    else showDetailMessage(t("No matching entries"));
  } catch (error) {
    if (controller === pending && error.name !== "AbortError") showDetailMessage(error.message);
  }
}

function showDetails(row) {
  const title = row.title || t("(Untitled)");
  showView("detail");
  detailName.replaceChildren();
  for (const part of title.split(/(?<=[._-])/)) {
    if (detailName.childNodes.length) detailName.append(element("wbr"));
    detailName.append(part);
  }
  document.title = `${title} · ${appTitle}`;
  const socialDetails = [row.cat, row.dt?.slice(0, 10)];
  if (row.size !== null) socialDetails.push(`${row.size.toLocaleString("en-US")} bytes`);
  updateSocialMetadata(row.title || "Entry details", socialDetails.filter(Boolean).join(" · ") || catalogDescription, detailURL(row));
  detailMessage.hidden = true;
  detailContent.hidden = false;

  const hasHash = infoHashPattern.test(row.hash);
  const shortcuts = hasHash ? [...magnetButtons(row, true), extLink(row, true)] : [];
  const imdb = imdbLink(row.imdb, "IMDb", "secondary detail-action");
  if (imdb) {
    imdb.title = "IMDb";
    shortcuts.push(imdb);
  }
  if (detailWatch) shortcuts.push(detailWatch);
  detailShortcuts.replaceChildren(...shortcuts, shareTorrent);
  detailActions.hidden = false;
  const details = byId("detail-fields");
  const status = byId("copy-status");
  status.textContent = "";
  details.replaceChildren();
  const group = categoriesToGroup.get(row.cat);
  const categoryBadge = element("bdi", row.cat, "pill tone-" + (group?.key || "other"));
  const fields = [
    ["Entry ID", row.id],
    ["Category", row.cat, categoryBadge],
    ["Date recorded", row.dt],
    ["Size", row.size, row.size === null ? "—" : `${size(row.size)} · ${byteCount(row.size)}`],
    ["IMDb ID", row.imdb, imdbTitle(row.imdb)],
    ["External ID", row.ext_id],
    ["Info hash", row.hash],
  ];
  for (const [label, raw, display] of fields) {
    const fieldLabel = t(label);
    const line = element("div", undefined, "detail-line");
    line.append(element("dt", fieldLabel));
    const value = document.createElement("dd");
    const content = display ?? (raw === null || raw === "" ? "—" : String(raw));
    value.append(typeof content === "string" ? element("bdi", content) : content);
    if (raw !== null && raw !== "") {
      const copy = element("button", t("Copy"), "text-button");
      copy.type = "button";
      copy.setAttribute("aria-label", t("Copy {field}", { field: fieldLabel }));
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(String(raw));
          status.textContent = t("{field} copied.", { field: fieldLabel });
        } catch {
          status.textContent = t("Clipboard unavailable. Select the value to copy it.");
        }
      });
      value.append(" ", copy);
    }
    line.append(value);
    details.append(line);
  }
  const changedEntry = detailRow !== row;
  if (changedEntry) {
    magnetBuilder.open = true;
    shareStatus.textContent = "";
    shareURL.hidden = true;
  }
  detailRow = row;
  magnetBuilder.hidden = !hasHash;
  updateMagnet();
  if (changedEntry) loadTmdb({ id: row.id }, row.imdb);
}

shareTorrent.addEventListener("click", async () => {
  const row = detailRow;
  if (!row) return;

  shareStatus.textContent = "";
  shareURL.hidden = true;
  const url = new URL(detailURL(row), canonicalHome).href;
  if (navigator.share) {
    try {
      await navigator.share({ title: row.title || t("(Untitled)"), url });
      return;
    } catch (error) {
      if (error?.name === "AbortError" || detailRow !== row) return;
    }
  }

  try {
    await navigator.clipboard.writeText(url);
    if (detailRow === row) shareStatus.textContent = t("Link copied.");
  } catch {
    if (detailRow !== row) return;
    shareURL.value = url;
    shareURL.hidden = false;
    shareURL.focus();
    shareURL.select();
    shareStatus.textContent = t("Clipboard unavailable. Select the value to copy it.");
  }
});

trackers.value = defaultTrackers.join("\n");
trackers.addEventListener("input", updateMagnet);
copyMagnet.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(magnetLink.value);
    magnetStatus.textContent = t("Magnet link copied.");
  } catch {
    selectMagnetLink();
  }
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  applyFilters();
});
field.addEventListener("change", () => {
  query.placeholder = t(placeholders[field.value] || placeholders.title);
});
category.addEventListener("change", () => applyFilters());
order.addEventListener("change", () => applyFilters());
pageSize.addEventListener("change", () => {
  if (titleImdb === null) {
    applyFilters();
    return;
  }

  state.limit = pageSize.value;
  cursors = [null];
  history.replaceState({ ...history.state, cursors, limit: state.limit }, "");
  loadEntries();
});
dateToggle.addEventListener("click", () => toggleDates(dates.hidden));
byId("reset").addEventListener("click", () => {
  toggleDates(false);
  applyFilters({ ...defaults, limit: pageSize.value });
});
document.querySelector(".side-nav").addEventListener("click", (event) => {
  const button = event.target.closest(".side-link");
  if (button) applyFilters({ category: button.dataset.category });
});
seasonNav.addEventListener("click", (event) => {
  const link = event.target.closest("a");
  if (!link || !plainLinkClick(event)) return;
  event.preventDefault();
  if (link.href === location.href) return;

  cursors = [null];
  history.replaceState({ ...history.state, cursors }, "", link.href);
  setCanonical(titleURL(titleImdb, titleSeason()));
  loadEntries();
});
previous.addEventListener("click", () => {
  if (cursors.length > 1) {
    cursors.pop();
    history.replaceState({ ...history.state, cursors }, "");
    loadEntries();
    byId("results-title").scrollIntoView({ block: "nearest" });
  }
});
next.addEventListener("click", () => {
  if (followingCursor !== null) {
    cursors.push(followingCursor);
    history.replaceState({ ...history.state, cursors }, "");
    loadEntries();
    byId("results-title").scrollIntoView({ block: "nearest" });
  }
});
backToCatalog.addEventListener("click", (event) => {
  if (!plainLinkClick(event) || !history.state?.returnTo) return;
  event.preventDefault();
  history.back();
});
window.addEventListener("popstate", restoreRoute);
document.addEventListener("keydown", (event) => {
  if (event.key !== "/" || event.altKey || event.ctrlKey || event.metaKey || !detailPage.hidden || !titleView.hidden ||
      event.target.closest("input, select, textarea, [contenteditable]")) return;
  event.preventDefault();
  query.focus();
});

async function applyLanguage() {
  languagePicker.disabled = true;
  const locale = await localizePage(languagePicker.value);
  const selectedLocale = new Intl.Locale(locale);
  const { language, region } = selectedLocale;
  const metadataRegion = selectedLocale.maximize().region;
  const nextTmdbLanguage = /^[A-Z]{2}$/.test(metadataRegion) ? `${language}-${metadataRegion}` : language;
  const changedTmdbLanguage = tmdbLanguage !== nextTmdbLanguage;
  tmdbLanguage = nextTmdbLanguage;
  const localeKey = region ? `${language}-${region}` : language;
  imdbTitlePrefix = imdbLocalePrefixes.get(localeKey) ?? imdbLocalePrefixes.get(language) ?? "";
  number = new Intl.NumberFormat(locale);
  fractionalNumber = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  month = new Intl.DateTimeFormat(locale, {
    month: "short", year: "numeric", calendar: "gregory", timeZone: "UTC",
  });
  day = new Intl.DateTimeFormat(locale, {
    year: "numeric", month: "2-digit", day: "2-digit", calendar: "gregory", timeZone: "UTC",
  });
  query.placeholder = t(placeholders[field.value] || placeholders.title);
  byId("page-number").textContent = t("Page {page}", { page: number.format(cursors.length) });
  for (const option of pageSize.options) {
    option.textContent = number.format(Number(option.value));
  }
  if (catalog) {
    renderCatalog();
    syncCategoryNavigation();
    if (detailPage.hidden) {
      if (titleImdb !== null) {
        showView("title");
        if (changedTmdbLanguage) loadTitleMetadata();
      }
      loadEntries();
    } else if (detailRow) {
      showDetails(detailRow);
      if (changedTmdbLanguage) loadTmdb({ id: detailRow.id }, detailRow.imdb);
    } else restoreRoute();
  }
  languagePicker.disabled = false;
}

languagePicker.value = savedLanguage();
languagePicker.addEventListener("change", () => {
  saveLanguage(languagePicker.value);
  applyLanguage();
});
titleImdb = detailRoute() ? null : titleRoute();
showView(detailRoute() ? "detail" : titleImdb === null ? "catalog" : "title");
applyLanguage().then(() => getJSON("/api/catalog")).then((meta) => {
  catalog = meta;
  renderCatalog();
  syncControls();
  restoreRoute();
}).catch((error) => {
  if (!detailPage.hidden) {
    showDetailMessage(error.message);
    return;
  }
  byId("results-status").textContent = t("Unable to open catalog");
  showEmpty(t("Catalog unavailable"), error.message);
});
