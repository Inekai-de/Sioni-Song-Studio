export const ALL = "";
export const UNASSIGNED = "@unassigned";
export const NEW = "@new";

export const presets = [
  ["ambient", "Ambiente", "#65aaa7"],
  ["dark-ambient", "Dark Ambient", "#53ae7a"],
  ["epic", "Epic", "#d1a956"],
  ["cinematic", "Cinematic", "#9a8bd0"],
  ["rock", "Rock", "#c67d68"],
  ["pop", "Pop", "#d389ad"],
  ["electronic", "Electronic", "#68a3d0"],
  ["synthwave", "Synthwave", "#ae87d2"],
  ["dance", "Dance", "#68b8c7"],
  ["metal", "Metal", "#a2a8b8"],
  ["hip-hop", "Hip-Hop", "#c69b6a"],
  ["jazz", "Jazz", "#cba372"],
  ["blues", "Blues", "#789bcb"],
  ["classical", "Klassik", "#abb780"],
  ["folk", "Folk", "#bfa97c"],
  ["gregorian", "Gregorianik", "#ab8d79"]
];

const categories = "categories";
const links = "songCategories";
const lists = "playlists";
const marks = "markers";
const journal = "restore";
const timingCache = "importedTimings";
const coreTables = [categories, links, lists, marks];
export const workTables = ["templates", "primaryTakes", "manualLyrics", "shortTests", "runTimings"];
const tables = [...coreTables, ...workTables];
const listeners = new Set();
let connection;
let channel;
let revision = 0;
let initialLoad;
let snapshot = { ready: false, error: false, categories: [], bySong: new Map(), playlists: [], markers: new Map() };

function nameKey(name) {
  return name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}
function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function complete(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error || new Error("storage"));
  });
}
function publish(value) {
  snapshot = value;
  for (const notify of listeners) notify();
}
function openDatabase() {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const request = indexedDB.open("sioni-song-categories", 3);
    request.onupgradeneeded = event => {
      const db = request.result;
      if (event.oldVersion === 0) {
        const registry = db.createObjectStore(categories, { keyPath: "id" });
        registry.createIndex("nameKey", "nameKey", { unique: true });
        db.createObjectStore(links, { keyPath: "songId" }).createIndex("categoryId", "categoryId");
        for (const [id, name, color] of presets) {
          registry.add({ id, name, color, nameKey: nameKey(name) });
        }
      }
      if (event.oldVersion < 2) {
        const playlists = db.createObjectStore(lists, { keyPath: "id" });
        playlists.createIndex("nameKey", "nameKey", { unique: true });
        db.createObjectStore(marks, { keyPath: "songId" });
        db.createObjectStore(journal);
        db.createObjectStore(timingCache, {keyPath:"song_id"});
      }
      if (event.oldVersion < 3) {
        const templates = db.createObjectStore("templates", {keyPath:"id"});
        templates.createIndex("nameKey","nameKey",{unique:true});
        db.createObjectStore("primaryTakes", {keyPath:"groupId"});
        for (const name of ["manualLyrics","shortTests"]) db.createObjectStore(name, {keyPath:"songId"});
        const runs=db.createObjectStore("runTimings",{keyPath:"songId"});
        runs.createIndex("profile","profile");runs.createIndex("status","status");
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); connection = undefined; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => publish({ ...snapshot, error: true });
  }).catch(error => {
    connection = undefined;
    throw error;
  });
  return connection;
}

async function refresh() {
  const ticket = ++revision;
  try {
    const db = await openDatabase();
    const tx = db.transaction(coreTables);
    const result = await Promise.all([
      requestResult(tx.objectStore(categories).getAll()),
      requestResult(tx.objectStore(links).getAll()),
      requestResult(tx.objectStore(lists).getAll()),
      requestResult(tx.objectStore(marks).getAll()),
      complete(tx)
    ]);
    if (ticket !== revision) return;
    const bySong = new Map(result[1].map(link => [link.songId, link.categoryId]));
    publish({ ready: true, error: false, categories: result[0], bySong, playlists: result[2],
      markers: new Map(result[3].map(mark => [mark.songId, mark.seconds])) });
  } catch (error) {
    if (ticket === revision) publish({ ...snapshot, error: true });
    throw error;
  }
}

export function startStore() {
  if (!channel && typeof BroadcastChannel === "function") {
    try {
      channel = new BroadcastChannel("sioni-song-categories-v1");
      channel.onmessage = () => { refresh().catch(() => {}); };
    } catch { /* A single studio window still updates through its local subscription. */ }
  }
  if (!initialLoad) initialLoad = refresh().catch(() => { initialLoad = undefined; });
  return initialLoad;
}

export const retryStore = () => refresh().catch(() => {});
export const getSnapshot = () => snapshot;
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function change(stores, operation, announce = true) {
  const db = await openDatabase();
  const tx = db.transaction(stores, "readwrite");
  const done = complete(tx);
  // An IDB request error aborts its transaction. Attach a handler before awaiting the request.
  done.catch(() => {});
  let value;
  try {
    value = await operation(tx);
    await done;
  } catch (error) {
    try { tx.abort(); } catch { /* IDB may already have completed the abort. */ }
    await done.catch(() => {});
    throw error;
  }
  if (announce) { await refresh(); channel?.postMessage("changed"); }
  return value;
}

export async function assignMany(songIds, categoryId) {
  const ids = [...new Set(songIds)];
  if (!ids.length || ids.some(id => !id)) throw new Error("missing");
  return change([categories, links], async tx => {
    const store = tx.objectStore(links);
    if (categoryId && !await requestResult(tx.objectStore(categories).getKey(categoryId))) throw new Error("missing");
    await Promise.all(ids.map(songId => requestResult(categoryId ? store.put({ songId, categoryId }) : store.delete(songId))));
  });
}
export const assignCategory = (songId, categoryId) => assignMany([songId], categoryId);

export async function saveCategory(id, rawName, color, songId) {
  const name = rawName.normalize("NFC").trim().replace(/\s+/gu, " ");
  if (!name || name.length > 60) throw new Error("name");
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error("color");
  return change([categories, links], async tx => {
    const registry = tx.objectStore(categories);
    if (id && !await requestResult(registry.getKey(id))) throw new Error("missing");
    const key = nameKey(name);
    const owner = await requestResult(registry.index("nameKey").getKey(key));
    if (owner && owner !== id) throw new Error("duplicate");
    const record = { id: id || crypto.randomUUID(), name, color: color.toLowerCase(), nameKey: key };
    await requestResult(registry.put(record));
    if (songId) await requestResult(tx.objectStore(links).put({ songId, categoryId: record.id }));
    return record;
  });
}

export function removeCategory(id) {
  return change([categories, links], async tx => {
    const assignments = tx.objectStore(links);
    const keys = await requestResult(assignments.index("categoryId").getAllKeys(id));
    await Promise.all(keys.map(key => requestResult(assignments.delete(key))));
    await requestResult(tx.objectStore(categories).delete(id));
  });
}

export async function savePlaylist(id, rawName, initialSongs = []) {
  const name = rawName.normalize("NFC").trim().replace(/\s+/gu," ");
  if (!name || name.length > 60) throw new Error("name");
  return change([lists], async tx => {
    const store = tx.objectStore(lists);
    const previous = id ? await requestResult(store.get(id)) : undefined;
    if (id && !previous) throw new Error("missing");
    const entry = { id: id || crypto.randomUUID(), name, nameKey: nameKey(name),
      songIds: previous?.songIds || [...new Set(initialSongs)] };
    await requestResult(store.put(entry));
    return entry;
  });
}

export function editMembership(id, action, ids, destination) {
  return change([lists], async tx => {
    const store = tx.objectStore(lists);
    const entry = await requestResult(store.get(id));
    if (!entry) throw new Error("missing");
    const ordered = entry.songIds;
    const picked = new Set(ids);
    let result;
    if (action === "add") result = [...new Set([...ordered, ...ids])];
    else if (action === "remove") result = ordered.filter(song => !picked.has(song));
    else if (action === "move") {
      const index = ordered.indexOf(ids[0]);
      const target = ordered.indexOf(destination);
      if (index < 0 || target < 0 || index === target) return;
      result = [...ordered];
      result.splice(index, 1);
      result.splice(target, 0, ids[0]);
    } else throw new Error("action");
    await requestResult(store.put({...entry, songIds: result}));
  });
}

export const deletePlaylist = id => change([lists], tx => requestResult(tx.objectStore(lists).delete(id)));
export function setMarker(songId, seconds) {
  if (!songId || (seconds !== null && (!Number.isFinite(seconds) || seconds < 0))) throw new Error("marker");
  return change([marks], tx => {
    const store = tx.objectStore(marks);
    return requestResult(seconds === null ? store.delete(songId) : store.put({songId, seconds}));
  });
}
export function forgetSong(songId) {
  return change([links, lists, marks, timingCache, ...workTables.slice(1)], async tx => {
    for (const name of ["manualLyrics", "shortTests", "runTimings"]) tx.objectStore(name).delete(songId);
    const takes = tx.objectStore("primaryTakes");
    for (const row of await requestResult(takes.getAll())) if (row.songId === songId) takes.delete(row.groupId);
    tx.objectStore(links).delete(songId);
    tx.objectStore(marks).delete(songId);
    tx.objectStore(timingCache).delete(songId);
    const store = tx.objectStore(lists);
    for (const row of await requestResult(store.getAll())) {
      if (row.songIds.includes(songId)) store.put({...row, songIds: row.songIds.filter(id => id !== songId)});
    }
  }).then(()=>notifyWork());
}
export async function exportStudio() {
  const db = await openDatabase();
  const tx = db.transaction(tables);
  const data = await Promise.all(tables.map(name => requestResult(tx.objectStore(name).getAll())));
  return Object.fromEntries(tables.map((name, i) => [name, data[i]]));
}
export async function pendingRestore() {
  const db = await openDatabase();
  return requestResult(db.transaction(journal).objectStore(journal).get("pending"));
}
export function stageRestore(record) {
  return change([journal], async tx => {
    const store = tx.objectStore(journal);
    if (await requestResult(store.getKey("pending"))) throw new Error("pending");
    await requestResult(store.put(record, "pending"));
  });
}
export function finishStudioRestore(data, times = []) {
  return change([...tables, journal, timingCache], tx => {
    for (const name of tables) {
      if (!data[name] && workTables.includes(name)) continue;
      const store = tx.objectStore(name);
      store.clear();
      for (const row of data[name] || []) store.add(row);
    }
    const cache = tx.objectStore(timingCache);
    cache.clear();
    for (const row of times) cache.put(row);
    tx.objectStore(journal).delete("pending");
  }).then(() => notifyWork());
}
export const clearPendingRestore = () => change([journal], tx => requestResult(tx.objectStore(journal).delete("pending")));

export async function importedTimings(id) {
  const db = await openDatabase();
  const store = db.transaction(timingCache).objectStore(timingCache);
  return requestResult(id === undefined ? store.getAll() : store.get(id));
}


// Workbench records are loaded lazily. A progress notification never reloads the song library.
const workListeners = new Set();
let workChannel;
function connectWork() {
  if (workChannel || !globalThis.BroadcastChannel) return;
  workChannel = new BroadcastChannel("sioni-workbench-3");
  workChannel.onmessage = event => { for (const listener of workListeners) listener(event.data); };
}
export function listenWork(listener) {
  connectWork(); workListeners.add(listener);
  return () => workListeners.delete(listener);
}
function notifyWork(table = "*", key) {
  connectWork();
  const event = {table, key};
  for (const listener of workListeners) listener(event);
  workChannel?.postMessage(event);
}
export async function readWork(table, key, index) {
  const db = await openDatabase(), store = db.transaction(table).objectStore(table);
  return requestResult(index ? store.index(index).getAll(key) : key === undefined ? store.getAll() : store.get(key));
}
export async function writeWork(table, key, update) {
  const result = await change([table], async tx => {
    const store = tx.objectStore(table);
    const old = await requestResult(store.get(key));
    const value = typeof update === "function" ? update(old) : update;
    if (value === undefined) return;
    await requestResult(value === null ? store.delete(key) : store.put(value));
    return true;
  }, false);
  if (result) notifyWork(table, key);
}
export async function saveTemplate(id, rawName, engine, values, selection) {
  const name = rawName.normalize("NFC").trim().replace(/\s+/gu, " ");
  if (!name || name.length > 60) throw new Error("name");
  const key = id || crypto.randomUUID();
  await writeWork("templates",key,{id:key,name,nameKey:nameKey(name),engine,values,selection:selection || null});
  return key;
}
