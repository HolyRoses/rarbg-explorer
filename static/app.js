"use strict";

const byId = (id) => document.getElementById(id);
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
const dialog = byId("details");
const magnetBuilder = byId("magnet-builder");
const trackers = byId("trackers");
const magnetLink = byId("magnet-link");
const copyMagnet = byId("copy-magnet");
const magnetStatus = byId("magnet-status");
const magnetNotice = byId("magnet-notice");
const number = new Intl.NumberFormat("en-US");
const month = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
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
  return `${amount.toLocaleString("en-US", { maximumFractionDigits: unit === 0 ? 0 : 2 })} ${units[unit]}`;
}

async function getJSON(path, signal) {
  const response = await fetch(path, { signal });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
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
    const start = catalog.firstDate.slice(0, 10);
    const end = catalog.lastDate.slice(0, 10);
    range.textContent = `${month.format(new Date(start))} – ${month.format(new Date(end))}`;
    range.title = `${start} through ${end}`;
  }

  for (const group of catalog.groups) {
    const value = "group:" + group.key;
    const count = group.categories.reduce((sum, code) => sum + catalog.categories[code], 0);
    const button = element("button", undefined, "side-link");
    button.type = "button";
    button.dataset.category = value;
    button.append(element("span", "", "collection-dot tone-" + group.key),
      element("span", group.label), element("span", number.format(count), "side-count"));
    byId("collections").append(button);

    const options = document.createElement("optgroup");
    options.label = group.label;
    if (group.categories.length > 1) addOption(options, value, "All " + group.label);
    else button.dataset.category = group.categories[0];
    for (const code of group.categories) {
      categoriesToGroup.set(code, group);
      const label = group.categories.length === 1 ? `${group.label} (${code})` : code;
      addOption(options, code, label);
    }
    category.append(options);
  }
}

function urlState() {
  const params = new URLSearchParams(window.location.search);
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
  query.placeholder = placeholders[state.field] || placeholders.title;

  const activeDates = Boolean(state.from || state.to);
  if (activeDates) toggleDates(true);
  dateToggle.classList.toggle("has-dates", activeDates);
  byId("reset").hidden = !(state.q || state.category || activeDates || state.order !== defaults.order);
  const group = categoriesToGroup.get(state.category);
  const highlighted = group && group.categories.length > 1 ? "group:" + group.key : state.category;
  for (const button of document.querySelectorAll(".side-link")) {
    const selected = button.dataset.category === highlighted;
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
  resetPages();
}

function resetPages() {
  cursors = [null];
  syncControls();
  loadEntries();
}

function showEmpty(title, message) {
  byId("empty-title").textContent = title;
  byId("empty-message").textContent = message;
  byId("empty").hidden = false;
}

function resultsTitle() {
  if (state.q) return "Search results";
  if (!state.category) return "All entries";
  if (state.category.startsWith("group:")) {
    return catalog.groups.find((group) => "group:" + group.key === state.category)?.label || "Entries";
  }
  return state.category;
}

async function loadEntries() {
  if (!catalog) return;
  pending?.abort();
  const controller = new AbortController();
  pending = controller;
  const params = new URLSearchParams(state);
  const cursor = cursors.at(-1);
  if (cursor !== null) params.set("after", cursor);

  byId("results-title").textContent = resultsTitle();
  byId("results-status").textContent = "Loading entries…";
  byId("page-number").textContent = `Page ${number.format(cursors.length)}`;
  byId("empty").hidden = true;
  entries.replaceChildren();
  followingCursor = null;
  previous.disabled = true;
  next.disabled = true;
  try {
    const { rows, total, next: nextId } = await getJSON("/api/items?" + params, controller.signal);
    if (controller !== pending) return;
    const fragment = document.createDocumentFragment();
    for (const row of rows) fragment.append(renderRow(row));
    entries.append(fragment);

    let summary = "0 entries";
    if (rows.length) {
      const first = (cursors.length - 1) * Number(state.limit) + 1;
      const last = first + rows.length - 1;
      summary = `${number.format(first)}–${number.format(last)}`;
      if (total !== null) summary += " of " + number.format(total);
      summary += total === 1 || (total === null && first === 1 && last === 1 && nextId === null)
        ? " entry" : " entries";
    } else {
      showEmpty("No matching entries", "Try a different search or broaden your filters.");
    }
    if (state.q) summary += ` for “${state.q}”`;
    byId("results-status").textContent = summary;
    followingCursor = nextId;
    next.disabled = nextId === null;
  } catch (error) {
    if (controller !== pending || error.name === "AbortError") return;
    byId("results-status").textContent = "Unable to load entries";
    showEmpty("Query could not be loaded", error.message);
  } finally {
    if (controller === pending) previous.disabled = cursors.length === 1;
  }
}

function imdbTitle(id) {
  if (!/^tt[0-9]+$/i.test(id)) return element("span", id || "—");

  const link = element("a", id, "imdb-link");
  link.href = "https://www.imdb.com/title/" + id.toLowerCase() + "/";
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function renderRow(row) {
  const tr = document.createElement("tr");
  const title = document.createElement("td");
  const button = element("button", row.title || "(Untitled)", "title-button");
  button.type = "button";
  button.addEventListener("click", () => showDetails(row));
  title.append(button);

  const kind = document.createElement("td");
  const group = categoriesToGroup.get(row.cat);
  kind.append(element("span", row.cat, "pill tone-" + (group?.key || "other")));

  const recorded = element("td", row.dt.slice(0, 10), "mono date-column");
  recorded.title = row.dt;
  const filesize = element("td", size(row.size), "mono right");
  if (row.size !== null) filesize.title = number.format(row.size) + " bytes";

  const imdb = element("td", undefined, "mono imdb-column");
  imdb.append(imdbTitle(row.imdb));
  const magnet = element("td", undefined, "magnet-column");
  if (infoHashPattern.test(row.hash)) {
    const listingName = row.title || "entry " + row.id;
    const shortcut = element("button", "🧲", "magnet-shortcut");
    shortcut.type = "button";
    shortcut.title = "Copy magnet link";
    shortcut.setAttribute("aria-label", "Copy magnet link for " + listingName);
    shortcut.addEventListener("click", () => copyListingMagnet(row));

    const launch = element("button", "🚀", "magnet-shortcut");
    launch.type = "button";
    launch.title = "Open in BitTorrent client";
    launch.setAttribute("aria-label", "Open " + listingName + " in BitTorrent client");
    launch.addEventListener("click", () => {
      const link = buildListingMagnet(row);
      if (link) window.location.assign(link);
    });
    magnet.append(shortcut, launch);
  } else {
    magnet.textContent = "—";
  }
  tr.append(title, kind, recorded, filesize, imdb, magnet);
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
      return { error: `Enter a valid UDP, HTTP, or HTTPS tracker URL on line ${index + 1}.` };
    }
    uniqueTrackers.add(tracker);
  }
  for (const tracker of uniqueTrackers) params.push("tr=" + encodeURIComponent(tracker));
  return { link: "magnet:?" + params.join("&") };
}

function selectMagnetLink() {
  magnetLink.focus();
  magnetLink.select();
  magnetStatus.textContent = "Press Control-C or Command-C to copy the selected link.";
}

function buildListingMagnet(row) {
  const { link } = buildMagnet(row, trackers.value);
  if (!link) {
    showDetails(row);
    magnetBuilder.open = true;
    trackers.focus();
  }
  return link;
}

async function copyListingMagnet(row) {
  const link = buildListingMagnet(row);
  if (!link) return;
  try {
    await navigator.clipboard.writeText(link);
  } catch {
    showDetails(row);
    magnetBuilder.open = true;
    selectMagnetLink();
    return;
  }
  magnetNotice.textContent = "Magnet link copied.";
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

function showDetails(row) {
  byId("detail-title").textContent = row.title || "(Untitled)";
  const details = byId("detail-fields");
  const status = byId("copy-status");
  status.textContent = "";
  details.replaceChildren();
  const fields = [
    ["Entry ID", row.id],
    ["Category", row.cat],
    ["Date recorded", row.dt],
    ["Size", row.size, row.size === null ? "—" : `${size(row.size)} · ${number.format(row.size)} bytes`],
    ["IMDb ID", row.imdb, imdbTitle(row.imdb)],
    ["External ID", row.ext_id],
    ["Info hash", row.hash],
  ];
  for (const [label, raw, display] of fields) {
    const line = element("div", undefined, "detail-line");
    line.append(element("dt", label));
    const value = document.createElement("dd");
    value.append(display ?? (raw === null || raw === "" ? "—" : String(raw)));
    if (raw !== null && raw !== "") {
      const copy = element("button", "Copy", "text-button");
      copy.type = "button";
      copy.setAttribute("aria-label", "Copy " + label.toLowerCase());
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(String(raw));
          status.textContent = label + " copied.";
        } catch {
          status.textContent = "Clipboard unavailable. Select the value to copy it.";
        }
      });
      value.append(" ", copy);
    }
    line.append(value);
    details.append(line);
  }
  detailRow = row;
  magnetBuilder.open = false;
  magnetBuilder.hidden = !infoHashPattern.test(row.hash);
  updateMagnet();
  dialog.showModal();
}

trackers.value = defaultTrackers.join("\n");
trackers.addEventListener("input", updateMagnet);
copyMagnet.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(magnetLink.value);
    magnetStatus.textContent = "Magnet link copied.";
  } catch {
    selectMagnetLink();
  }
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  applyFilters();
});
field.addEventListener("change", () => {
  query.placeholder = placeholders[field.value];
});
category.addEventListener("change", () => applyFilters());
order.addEventListener("change", () => applyFilters());
pageSize.addEventListener("change", () => applyFilters());
dateToggle.addEventListener("click", () => toggleDates(dates.hidden));
byId("reset").addEventListener("click", () => {
  toggleDates(false);
  applyFilters({ ...defaults, limit: pageSize.value });
});
document.querySelector(".side-nav").addEventListener("click", (event) => {
  const button = event.target.closest(".side-link");
  if (button) applyFilters({ category: button.dataset.category });
});
previous.addEventListener("click", () => {
  if (cursors.length > 1) {
    cursors.pop();
    loadEntries();
    byId("results-title").scrollIntoView({ block: "nearest" });
  }
});
next.addEventListener("click", () => {
  if (followingCursor !== null) {
    cursors.push(followingCursor);
    loadEntries();
    byId("results-title").scrollIntoView({ block: "nearest" });
  }
});
dialog.addEventListener("click", (event) => {
  if (event.target !== dialog) return;
  const bounds = dialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
});
window.addEventListener("popstate", () => {
  state = urlState();
  toggleDates(Boolean(state.from || state.to));
  resetPages();
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "/" || event.altKey || event.ctrlKey || event.metaKey || dialog.open ||
      event.target.closest("input, select, textarea, [contenteditable]")) return;
  event.preventDefault();
  query.focus();
});

getJSON("/api/catalog").then((meta) => {
  catalog = meta;
  renderCatalog();
  state = urlState();
  resetPages();
}).catch((error) => {
  byId("results-status").textContent = "Unable to open catalog";
  showEmpty("Catalog unavailable", error.message);
});
