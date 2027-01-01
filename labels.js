"use strict";

// Where Steve says how well known the songs already played really are, and which are hip-hop. The choices go to the Mac in the phone file.
// It never shows a song that hasn't been played, or one from a game that is still going.

const LABELS = { hits: "Radio hit", known: "Well known", deep: "Deep cut", obscure: "Nobody knew it" };

// The next songs file deals only unheard songs, so the titles of played ones are kept here, encoded like the rest.
function keepTitles(songs) {
  const kept = load("played") ?? {};
  const genresOf = (song) => song.tags?.genres ?? song.genres;
  // Titles kept before the genres were get them once the Mac sends them.
  const missing = songs.filter((song) => !kept[song.id] || (genresOf(song)?.length && !PoolRules.readSong(kept[song.id]).genres));
  if (!missing.length) return;
  for (const song of missing) {
    const { id, title, artist, release_date, tags, familiarity } = song;
    const before = kept[id] ? PoolRules.readSong(kept[id]) : { id, title, artist, release_date, familiarity: tags?.familiarity ?? familiarity ?? null };
    kept[id] = PoolRules.writeSong({ ...before, genres: genresOf(song) });
  }
  localStorage.setItem("played", JSON.stringify(kept));
}

// Songs played before the app kept titles, while they are still in the loaded file.
if (pool.pack && !pool.pack.test) {
  const heard = heardIds();
  keepTitles(packSongs().filter((song) => heard.has(song.id)));
}

// The finished games, newest first, then what was played outside them, such as in a game that was given up.
function playedLists() {
  const kept = load("played") ?? {};
  const listed = new Set();
  // Every turn also kept its song's genres, so games from before the titles had them can be labeled too.
  const genres = new Map((load("games") ?? []).flatMap(({ turns }) => turns.filter((turn) => turn.genres?.length).map((turn) => [turn.song, turn.genres])));
  const read = (ids) => {
    const unique = [...new Set(ids)];
    unique.forEach((id) => listed.add(id));
    return { songs: unique.filter((id) => kept[id]).map((id) => PoolRules.readSong(kept[id])).map((song) => ({ ...song, genres: genres.get(song.id) ?? song.genres ?? [] })), unnamed: unique.filter((id) => !kept[id]).length };
  };
  const lists = (load("games") ?? []).map(({ started_at, ended_at, players, turns }) => {
    const dealt = turns.map((turn) => turn.song);
    const cards = players.flatMap((player) => player.cards.filter((card) => !isStart(card)).map((card) => card.id));
    const when = new Date(started_at ?? ended_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
    return { name: `${when}, ${players.map((player) => player.name).join(", ")}`, ...read([...cards.filter((id) => !dealt.includes(id)), ...dealt]) };
  }).reverse();
  const going = new Set(game?.used ?? []);
  const others = read((load("heard") ?? []).map((song) => song.id).filter((id) => !listed.has(id) && !going.has(id)));
  if (others.songs.length) lists.push({ name: "Played outside a finished game", ...others });
  return lists.filter((list) => list.songs.length || list.unnamed);
}

function setLabel(id, label) {
  const at = new Date().toISOString();
  localStorage.setItem("labels", JSON.stringify([...(load("labels") ?? []).filter((entry) => entry.id !== id), { id, label, at }]));
  syncSoon();
}

// Whether a song is hip-hop: true, false, or null when the tap is taken back.
function setHipHop(id, is) {
  const at = new Date().toISOString();
  localStorage.setItem("hipHop", JSON.stringify([...(load("hipHop") ?? []).filter((entry) => entry.id !== id), { id, is, at }]));
  syncSoon();
}

function hipHopRow({ id, genres }, answer) {
  const names = genres.map((genre) => PoolRules.GENRES[genre] ?? genre).join(", ");
  const now = genres.length ? genres.includes("hip-hop") : null;
  return `<span class="genres">${names ? `Tagged ${esc(names)}` : "Its tags aren't on this phone"}</span>
        ${[[true, "Hip-hop"], [false, "Not hip-hop"]].map(([is, name]) => `<button data-song="${esc(id)}" data-hip-hop="${is}" class="${now === is ? "now" : ""}" aria-pressed="${answer === is}">${name}</button>`).join("")}`;
}

function labelsScreen(back = poolHomeScreen, chosen = 0) {
  const lists = playedLists();
  const { songs, unnamed } = lists[chosen] ?? { songs: [], unnamed: 0 };
  const labels = new Map((load("labels") ?? []).map((entry) => [entry.id, entry.label]));
  const hipHop = new Map((load("hipHop") ?? []).map((entry) => [entry.id, entry.is]));
  const list = `${songs.map((song) => `<div class="label-row"><div><b>${esc(song.title)}</b><span>${esc(song.artist)}${song.release_date ? `, ${Rules.yearOf(song.release_date)}` : ""}</span></div>
        ${Object.entries(LABELS).map(([label, name]) => `<button data-song="${esc(song.id)}" data-label="${label}" class="${song.familiarity === label ? "now" : ""}" aria-pressed="${labels.get(song.id) === label}">${name}</button>`).join("")}
        ${hipHopRow(song, hipHop.get(song.id))}</div>`).join("")}
      ${unnamed ? `<p>${plural(unnamed, "song")} can't be named here, because a newer songs file replaced the one with the titles.</p>` : ""}
      ${lists.length ? "" : "<p>No songs played yet.</p>"}`;
  const again = () => labelsScreen(back, chosen);
  const games = lists.map(({ name }, i) => `<option value="${i}" ${i === chosen ? "selected" : ""}>${esc(name)}</option>`).join("");
  if (screenFit.tall) show("labels", tallLabels({ list, games }), again);
  else show("labels", `<div id="pool">
    <h1 style="${box(28, 22, 795, 56)}font-size:42px">Label played songs</h1>
    <p style="${box(28, 78, 795, 56)}font-size:18px">Songs you've played. The outlined buttons are the labels a song has now. Tap a better one where they're wrong. Tap again to undo.</p>
    ${lists.length ? `<select id="which-game" aria-label="Which game" style="${box(28, 142, 795, 54)}">${games}</select>` : ""}
    <div id="label-list" style="${box(28, 206, 795, 480)}">
      ${list}</div>
    <button id="labels-done" class="ink big" style="${box(28, 698, 795, 76)}">Done</button>
  </div>`, again);
  document.getElementById("which-game")?.addEventListener("change", (event) => labelsScreen(back, Number(event.target.value)));
  // Only these buttons change, so the list doesn't jump back to the top.
  const choose = (kind, save) => onAll(kind, (button) => {
    const undo = button.getAttribute("aria-pressed") === "true";
    save(button.dataset, undo);
    for (const other of button.parentElement.querySelectorAll(kind)) other.setAttribute("aria-pressed", String(!undo && other === button));
  });
  choose("[data-label]", ({ song, label }, undo) => setLabel(song, undo ? null : label));
  choose("[data-hip-hop]", ({ song, hipHop: is }, undo) => setHipHop(song, undo ? null : is === "true"));
  on("labels-done", () => back());
}
