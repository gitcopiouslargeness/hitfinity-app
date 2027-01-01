"use strict";

// The Song pool screens, and swapping files with the Mac. They show how many songs are loaded and
// roughly how many match the filters, never songs and never counts by decade or genre. What the pool leans toward is a
// hint too, so it stays behind a button.

const LISTS = {
  always_include: { label: "Always include", hint: "Artists or styles you love", add: "One artist or style" },
  never_include: {
    label: "Never include", hint: "Artists, songs or styles", add: "One artist, song or style",
    note: "For a song, you can add the artist: song by artist. A ban works at once. You won't be told if it took a song out, because that would be a hint, and the number of songs that match doesn't count it.",
  },
  seed_playlists: {
    label: "Learn from a playlist", hint: "Paste a YouTube playlist link", add: "YouTube playlist link",
    note: "You know these songs already, so choose if they may come up in a game.",
  },
};

const pool = {
  settings: load("poolSettings") ?? PoolRules.DEFAULTS,
  changes: load("poolChanges") ?? [], // Made on this phone. They stay on top of the Mac's settings.
  sentThrough: load("poolSentThrough") ?? 0,
  pack: load("poolPack"), // Songs from the Mac, still encoded.
  testPack: load("testPack"), // Kept beside the real songs, so the game can always be tried out.
};
if (pool.pack?.test && !pool.testPack) keepTestPack(pool.pack);
let poolSongs = null; // Decoded once, in memory only.
const dialog = document.createElement("dialog");
dialog.id = "pool-dialog";
document.body.append(dialog);

const heardIds = () => new Set((load("heard") ?? []).map((song) => song.id));
const unsent = () => pool.changes.filter((change) => change.at > pool.sentThrough).length;

function savePool() {
  localStorage.setItem("poolSettings", JSON.stringify(pool.settings));
  localStorage.setItem("poolChanges", JSON.stringify(pool.changes));
  localStorage.setItem("poolSentThrough", JSON.stringify(pool.sentThrough));
}

function keepTestPack(pack) {
  localStorage.setItem("testPack", JSON.stringify(pack));
  pool.testPack = pack;
}

function changePool(...changes) {
  for (const change of changes) {
    pool.settings = PoolRules.applyChange(pool.settings, change);
    pool.changes = PoolRules.recordChange(pool.changes, change, Math.max(Date.now(), pool.settings.phone_changes_through + 1));
  }
  savePool();
  syncSoon();
}

const packSongs = () => (poolSongs ??= pool.pack ? PoolRules.songsIn(pool.pack) : []);

// Every unheard song that was loaded. Filters don't change it, so it can't tell what they took out.
function loadedCount() {
  const heard = heardIds();
  return packSongs().filter((song) => !heard.has(song.id)).length;
}

// Those a game could deal now. Bans on an artist, song or style aren't taken off a real pool, and the number
// shown is rounded down, so that changing a filter hints at the mix as little as possible.
function matchingSongs(explicit) {
  const heard = heardIds();
  const songs = packSongs().filter((song) => Rules.canPlay(song) && (explicit || song.tags?.explicit === false));
  return PoolRules.fitting(songs, pool.settings, heard, pool.pack?.test ?? false);
}
const matching = (explicit) => matchingSongs(explicit).length;

const sentence = (text) => text[0].toUpperCase() + text.slice(1);
const roughly = (number) => (number >= 10 ? `about ${(Math.floor(number / 10) * 10).toLocaleString("en-US")}` : number ? "fewer than 10" : "none");

// ---------- the screen ----------

function listSummary(key) {
  const entries = pool.settings[key];
  if (key === "seed_playlists") return entries.length ? plural(entries.length, "playlist") : "";
  return entries.join(", ");
}

const noSongsYet = () => (inGroup() ? "The songs are on their way." : "Load songs from the Mac to get started.");
// A group's phones have no Mac of their own, and only the answers of whoever fills the pool count as labels.
const swapButton = () => (inGroup() ? `Your group<small>${esc(groupName())}. New songs come by themselves</small>` : `Swap with Mac<small>${mailbox.link ? "Happens by itself. Tap to see how it went" : "Load new songs, or send your choices"}</small>`);

function poolHomeScreen() {
  const { settings } = pool;
  const ready = loadedCount();
  const lines = inGroup() ? 0 : songLines().length;
  const row = (n) => box(28, 360 + n * (lines ? 78 : 98), 795, lines ? 70 : 88);
  if (screenFit.tall) show("pool-home", tallPoolHome({ ready, lines }), poolHomeScreen);
  else show("pool-home", `<div id="pool">
    <h1 style="${box(28, 22, 480, 60)}font-size:46px">Song pool</h1>
    <h1 id="pool-ready" style="${box(28, 130, 795, 90)}font-size:72px;text-align:left">${ready.toLocaleString("en-US")} loaded</h1>
    <p id="pool-matching" style="${box(28, 224, 795, 34)}font-size:25px">${ready ? `${sentence(roughly(matching(setup.explicit)))} match your filters, with explicit songs ${setup.explicit ? "on" : "off"}.` : noSongsYet()}</p>
    <p style="${box(28, 266, 795, 90)}font-size:20px;line-height:1.35">${ready ? "You haven't heard any of these. A game deals only the ones that match." : ""}${pool.pack?.test ? " These are test songs."
      : ready && settings.never_include.length ? " Names under Never include are kept out too, but aren't counted here, so the number can't give them away." : ""}</p>
    <button id="pool-swap" class="big" style="${row(0)}">${swapButton()}</button>
    <button id="pool-steer" class="big" style="${row(1)}">Filter and steer<small>Shows what the pool leans toward, never the songs</small></button>
    ${inGroup() ? "" : `<button id="pool-labels" class="big" style="${row(2)}">Label played songs<small>Fix how well known they were, and what's hip-hop</small></button>`}
    ${lines ? `<button id="pool-lines" class="big" style="${row(3)}">Preview song lines<small>${plural(lines, "line")} for the end of a game</small></button>` : ""}
    <button id="pool-done" class="ink big" style="${lines ? box(28, 680, 795, 94) : box(28, 666, 795, 108)}">Set up a game</button>
  </div>`, poolHomeScreen);
  on("pool-swap", () => swapDialog());
  on("pool-steer", () => poolScreen());
  if (!inGroup()) on("pool-labels", () => labelsScreen());
  if (lines) on("pool-lines", () => linesScreen());
  on("pool-done", () => setupScreen());
}

function poolScreen() {
  const { settings } = pool;
  const typed = document.getElementById("pool-words")?.value ?? ""; // Never filled in from the settings, which say what to expect.
  const focused = document.activeElement?.closest?.("[data-key]")?.dataset.key;
  const waiting = unsent();
  const scrolled = main.querySelector("#pool-filters")?.scrollTop ?? 0;
  const decades = PoolRules.DECADES.map((decade) => {
    const amount = settings.decades[decade];
    return `<div class="decade"><span>${decade}</span>
          <button data-key="less ${decade}" data-decade="${decade}" data-step="-1" ${amount === 0 ? "disabled" : ""} aria-label="Fewer ${decade} songs">&minus;</button>
          <div class="bar" style="--w:${(amount / PoolRules.MOST.decades) * 100}%"><b>${PoolRules.DECADE_AMOUNTS[amount]}</b></div>
          <button data-key="more ${decade}" data-decade="${decade}" data-step="1" ${amount === PoolRules.MOST.decades ? "disabled" : ""} aria-label="More ${decade} songs">+</button></div>`;
  }).join("");
  const fame = Object.entries(PoolRules.FAMILIARITY).map(([kind, name]) => {
    const amount = PoolRules.DECADE_AMOUNTS[settings.familiarity[kind]];
    return `<button data-key="fame ${kind}" data-fame="${kind}" class="${amount === "None" ? "no" : ""}" aria-label="${name}: ${amount}. Tap to change.">
          ${name}<small>${amount}</small></button>`;
  }).join("");
  const genres = Object.entries(PoolRules.GENRES).map(([genre, name]) => {
    const amount = settings.genres[genre];
    return `<button data-key="genre ${esc(genre)}" data-genre="${esc(genre)}" class="${["no", "", "more"][amount]}" aria-label="${esc(name)}, ${["never", "normal", "more"][amount]}">
          ${esc(name)}</button>`;
  }).join("");
  const lists = Object.entries(LISTS).filter(([key]) => !inGroup() || key !== "seed_playlists").map(([key, { label, hint }]) => {
    const summary = listSummary(key);
    return `<div><h2>${label}</h2><button class="field ${summary ? "" : "empty"}" data-key="${key}" data-list="${key}" aria-label="${label}: ${esc(summary || "nothing yet")}">${esc(summary || hint)}</button></div>`;
  }).join("");
  if (screenFit.tall) show("pool", tallPool({ typed, decades, fame, genres, lists }), poolScreen);
  else show("pool", `<div id="pool">
    <h1 style="${box(28, 22, 480, 60)}font-size:46px">Song pool</h1>
    <div id="pool-ready" style="${box(500, 24, 323, 56)}"><b class="u">${loadedCount().toLocaleString("en-US")} loaded</b><br>
      ${pool.pack?.test ? "test songs only" : `${roughly(matching(setup.explicit))} match, explicit ${setup.explicit ? "on" : "off"}`}</div>
    <textarea id="pool-words" aria-label="Describe your song pool" autocomplete="off" placeholder="Anything goes. Say what you'd like more or less of." style="${box(28, 96, 646, 86)}">${esc(typed)}</textarea>
    <button id="pool-apply" class="ink" style="${box(686, 96, 137, 86)}font-size:22px">Apply</button>
    <h2 style="${box(28, 198, 390, 26)}">How much from each decade</h2>
    <div style="${box(28, 232, 390, 440)}display:grid;gap:8px;align-content:start">
      ${decades}</div>
    <div class="fame" style="${box(28, 624, 390, 52)}">
      ${fame}</div>
    <h2 style="${box(450, 198, 373, 26)}">Genres: tap for more, again to ban</h2>
    <div class="genres" style="${box(450, 232, 373, 212)}">
      ${genres}</div>
    <div style="${box(450, 450, 373, 230)}display:grid;gap:5px;align-content:start">
      ${lists}</div>
    <button id="pool-save" class="ink big" style="${box(28, 686, 540, 88)}">Save and set up a game</button>
    <button id="pool-swap" class="big" style="${box(580, 686, 243, 88)}font-size:21px">${inGroup() ? "Your group" : "Swap with Mac"}<small>${mailbox.link ? "happens by itself" : waiting ? `${plural(waiting, "change")} to send` : "nothing to send"}</small></button>
  </div>`, poolScreen);
  if (scrolled) document.getElementById("pool-filters")?.scrollTo(0, scrolled);
  if (focused) main.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus();

  onAll("[data-decade]", ({ dataset: { decade, step } }) => {
    changePool({ path: `decades.${decade}`, value: settings.decades[decade] + Number(step) });
    poolScreen();
  });
  onAll("[data-genre]", ({ dataset: { genre } }) => {
    changePool({ path: `genres.${genre}`, value: [1, 2, 0][settings.genres[genre]] });
    poolScreen();
  });
  onAll("[data-fame]", ({ dataset: { fame } }) => {
    changePool({ path: `familiarity.${fame}`, value: (settings.familiarity[fame] + 1) % (PoolRules.MOST.familiarity + 1) });
    poolScreen();
  });
  onAll("[data-list]", ({ dataset: { list } }) => listDialog(list));
  on("pool-apply", () => { if (document.getElementById("pool-words").value.trim()) applyWords(poolScreen); });
  on("pool-save", () => {
    const words = document.getElementById("pool-words").value.trim();
    if (!words || words === pool.settings.description) return setupScreen(); // An empty box changes nothing.
    applyWords(setupScreen); // Words typed but not applied yet are never lost.
  });
  on("pool-swap", () => swapDialog());
}

// ---------- pop-ups ----------

function openDialog(html, buttons) {
  dialog.innerHTML = html;
  for (const [id, handler] of Object.entries(buttons)) document.getElementById(id).addEventListener("click", handler);
  if (!dialog.open) dialog.showModal();
}

dialog.addEventListener("close", () => {
  if (document.body.dataset.screen === "pool") poolScreen();
  if (document.body.dataset.screen === "pool-home") poolHomeScreen();
});

function applyWords(after) {
  const words = document.getElementById("pool-words").value.trim();
  const heard = PoolRules.understand(words, pool.settings);
  changePool({ path: "description", value: words }, ...heard.changes);
  poolScreen();
  const lines = PoolRules.readBack(heard.changes);
  const notes = [
    !lines.length && "I didn't find a decade, genre or type of song in that, so those stay the same.",
    heard.onlyGenre && "I set that genre to more. To get nothing else, ban the other genres.",
    heard.explicit && "Explicit songs are switched on or off for each game night, not here.",
    !inGroup() && "This changes your games. To change which songs get added, ask for it in the project chat.",
  ].filter(Boolean);
  openDialog(`
    <h1>Here's what I heard</h1>
    ${lines.length ? `<ul>${lines.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>` : ""}
    ${heard.unknownBans.map((ban, i) => `<div class="entry"><span>${esc(ban)}</span><button id="ban-${i}">Ban this too</button></div>`).join("")}
    ${notes.map((note) => `<p>${note}</p>`).join("")}
    <button id="heard-ok" class="ink wide">OK</button>`, {
    "heard-ok": () => { dialog.close(); after(); },
    ...Object.fromEntries(heard.unknownBans.map((ban, i) => [`ban-${i}`, ({ currentTarget }) => {
      changePool({ path: "never_include", add: ban });
      currentTarget.disabled = true;
      currentTarget.textContent = "Banned";
    }])),
  });
}

function listDialog(key, message = "") {
  const { label, add, note } = LISTS[key];
  const isPlaylist = key === "seed_playlists";
  const entries = pool.settings[key];
  const addButtons = isPlaylist
    ? '<button id="add-learn" class="ink">Learn from it only</button><button id="add-songs" class="ink">Use its songs too</button>'
    : '<button id="add" class="ink">Add</button>';

  function addEntry(includeSongs) {
    const text = document.getElementById("entry").value.trim();
    if (!text) return;
    if (isPlaylist) {
      if (!PoolRules.playlistId(text)) return listDialog(key, "That isn't a YouTube playlist link. Open the playlist, tap Share, then Copy link.");
      changePool({ path: key, add: { link: text, include_songs: includeSongs } });
      return listDialog(key, "Added.");
    }
    const genre = PoolRules.genreNamed(text);
    if (genre) {
      const never = key === "never_include";
      changePool({ path: `genres.${genre}`, value: never ? 0 : 2 });
      return listDialog(key, `${PoolRules.GENRES[genre]} has its own button. I set it to ${never ? "never" : "more"}.`);
    }
    changePool({ path: key, add: text });
    listDialog(key, key === "never_include" ? "Banned." : "Added.");
  }

  openDialog(`
    <h1>${label}</h1>
    ${note ? `<p>${note}</p>` : ""}
    <form id="entry-form"><input id="entry" type="${isPlaylist ? "url" : "text"}" placeholder="${add}" aria-label="${add}" autocomplete="off" autocapitalize="words" maxlength="200">
      <div class="buttons">${addButtons}</div></form>
    <p role="status">${esc(message)}</p>
    <div class="entries">${entries.map((entry, i) => `<div class="entry">
      <span>${isPlaylist ? `Playlist ${i + 1}, ${entry.include_songs ? "songs may come up" : "learn from it only"}` : esc(entry)}</span>
      <button id="remove-${i}" aria-label="Remove ${isPlaylist ? `playlist ${i + 1}` : esc(entry)}">Remove</button></div>`).join("")}</div>
    <button id="list-done" class="wide">Done</button>`, {
    ...(isPlaylist ? { "add-learn": () => addEntry(false), "add-songs": () => addEntry(true) } : { add: () => addEntry() }),
    "list-done": () => dialog.close(),
    ...Object.fromEntries(entries.map((entry, i) => [`remove-${i}`, () => {
      changePool({ path: key, remove: entry });
      listDialog(key, "Removed.");
    }])),
  });
  // Each button has its own handler. Enter on the keyboard adds a name, but a playlist needs a choice.
  document.getElementById("entry-form").addEventListener("submit", (event) => event.preventDefault());
}

// ---------- swapping files with the Mac ----------

const madeAt = ({ made_at }) => new Date(made_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

// Such as "hitfinity-phone 2026-12-27 10.38 PM.txt", in the phone's own time. Android and the Mac don't take ":" in a name.
function phoneFileName(now = new Date()) {
  const two = (n) => String(n).padStart(2, "0");
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  return `hitfinity-phone ${day} ${now.getHours() % 12 || 12}.${two(now.getMinutes())} ${now.getHours() < 12 ? "AM" : "PM"}.txt`;
}

function swapDialog(message = "") {
  if (inGroup()) return groupDialog(message);
  const waiting = unsent();
  const { pack } = pool;
  const loaded = pack
    ? `Last loaded: ${plural(pack.songs.length, pack.test ? "test song" : "song")}, made ${madeAt(pack)}.`
    : "No songs loaded yet.";
  openDialog(`
    <h1>Swap with Mac</h1>
    <p role="status"><b>${esc(message)}</b></p>
    ${mailboxHtml()}
    <details ${mailbox.link ? "" : "open"}><summary>Swap files by hand</summary>
    <p>Do this between games. The phone never needs the Mac while you play.</p>
    <h2>1. Send your choices</h2>
    <p>${waiting ? `${plural(waiting, "change")} to send.` : "No new changes."} This also sends which songs you've heard, without naming them, the results of ${plural((load("games") ?? []).length, "finished game")}, and your labels for played songs.</p>
    <button id="send" class="ink wide">Send to Mac</button>
    <h2>2. Load new songs</h2>
    <p>${loaded}</p>
    <label class="file ink">Load songs<input id="songs-file" type="file" accept=".txt,text/plain"></label></details>
    <button id="swap-done" class="wide">Done</button>`, {
    send: sendToMac,
    "swap-done": () => dialog.close(),
  });
  mailboxButtons();
  document.getElementById("songs-file").addEventListener("change", async (event) => {
    const [file] = event.target.files;
    if (file) swapDialog(loadSongs(await file.text().catch(() => "")));
  });
}

// Everything the Mac should know, for the file and for the mailbox.
const phoneContent = () => ({
  format: 1, kind: "phone", made_at: new Date().toISOString(),
  changes: pool.changes, heard: load("heard") ?? [], flags: load("flags") ?? [], games: load("games") ?? [], labels: load("labels") ?? [],
  hip_hop: load("hipHop") ?? [], line_answers: load("lineAnswers") ?? [], reports: load("reports") ?? [],
});

async function sendToMac() {
  const through = pool.changes.at(-1)?.at ?? pool.sentThrough;
  const file = new File([JSON.stringify(phoneContent())], phoneFileName(), { type: "text/plain" });
  let message = `Sent as "${file.name}". Your filters also stay on this phone.`;
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      return swapDialog(error.name === "AbortError" ? "Not sent." : "The phone couldn't share the file. Try again.");
    }
  } else {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    message = `Saved "${file.name}" in Downloads. Move it to the Mac.`;
  }
  pool.sentThrough = through;
  savePool();
  swapDialog(message);
}

// Returns what to tell the person.
function loadSongs(text) {
  const { problem, pack, settings, played, lines } = PoolRules.readSongsFile(text);
  if (problem) return problem;
  if (!pack.test) keepTitles(played);
  if (pool.pack && pool.pack.test === pack.test && Date.parse(pack.made_at) < Date.parse(pool.pack.made_at)) {
    return `That file is older, made ${madeAt(pack)}. The songs here were made ${madeAt(pool.pack)}, so nothing changed.`;
  }
  try {
    if (pack.test) keepTestPack(pack);
    if (pack.test && pool.pack && !pool.pack.test) return "Test songs loaded. The real songs are still here.";
    localStorage.setItem("poolPack", JSON.stringify(pack));
    if (!pack.test) localStorage.setItem("songLines", JSON.stringify(lines));
  } catch {
    return "The phone is out of space for songs, so nothing changed.";
  }
  pool.pack = pack;
  poolSongs = null;
  Object.assign(pool, PoolRules.mergeSettings(settings, pool.changes));
  savePool();
  navigator.storage?.persist?.(); // Asks the phone not to clear the songs when space runs low.
  return `Loaded the file made ${madeAt(pack)}. ${plural(loadedCount(), "song")} ready.`;
}
