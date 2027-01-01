"use strict";

// The pilot game: set up, turn the phone to the DJ, play one clip, place the song, reveal, pass the phone.

const LIMITS = { players: [2, 10], target: [3, 20] };
const COLORS = ["#dd8660", "#e9b44c", "#8fc4bd", "#fff3dc", "#aebc6c", "#c690b4", "#86a5d6", "#c9503f", "#4f9a63", "#7f6bd1"];
const setup = { names: [], players: 4, target: 10, ...load("setup"), explicit: false }; // Explicit starts off each time.
setup.names = Array.from({ length: LIMITS.players[1] }, (_, i) => setup.names[i] ?? ""); // Setups saved before the limit was 10 hold 8 names.
const GONE = "#8c8594"; // For players who left the game.
const PLACE_MS = 45_000; // To place a song, once it has played.
const COUNTDOWN = 5; // The last seconds, shown large and ticked out loud.
let game = load("game"); // The song being guessed stays encoded in here until it is revealed.


function save() {
  if (game) localStorage.setItem("game", JSON.stringify(game));
  else localStorage.removeItem("game");
  shareSoon();
}

function go(screenName) {
  game.screen = screenName;
  save();
  SCREENS[screenName]();
}

const count = () => game.players.length;
const active = () => game.players[game.active];
const isHere = (player) => !player.left; // Someone who left keeps their seat and cards, and can come back.
const present = () => game.players.filter(isHere);
const isAlone = () => present().length === 1;
const dj = () => game.players[Rules.djFor(game.active, count(), game.dj ?? game.active - 1, game.players.map(isHere))]; // Whoever just finished a turn.
const toGo = (player) => Math.max(0, game.target - player.cards.length);
const standing = (player) => plural(player.cards.length, "card") + (toGo(player) ? `, ${toGo(player)} to go` : "");
const contending = () => Rules.stillIn(game.contenders, game.players.map(isHere), count());
const mostCards = () => Math.max(...contending().map((i) => game.players[i].cards.length));
const upNext = () => Rules.afterTurn(game, game.players.map((player) => player.cards.length), game.players.map(isHere));
const goesAgain = () => game.result === "unsettled" && isHere(active());
const currentSong = () => PoolRules.readSong(game.song);

// Every game screen is drawn on the 851 x 800 stage.
function stage(name, html, again) {
  show(name, `<div id="stage" class="${screenFit.tall ? "tall" : ""}">${html}${game?.test && name !== "setup" ? '<div id="test-mark">Test game, test songs only</div>' : ""}</div>`, again);
}

// ---------- history ----------

// Every finished real game, for lifetime statistics. It holds names, so it stays on this phone and the Mac.
function keepResult() {
  if (game.test || game.kept) return;
  game.kept = true;
  const { started_at, ended_at, target, extra, winner, turns, rebuilt = false } = game;
  const players = game.players.map(({ name, cards, left }) => ({ name, cards: cards.map(({ id, date }) => ({ id, date })), ...(left && { left }) }));
  localStorage.setItem("games", JSON.stringify([...(load("games") ?? []), {
    id: crypto.randomUUID(), started_at, ended_at: ended_at ?? new Date().toISOString(), target, extra, winner, players, turns, rebuilt,
  }]));
  save();
  syncSoon();
}

// The time it took to place the song and whether the ball guessed are null when they aren't known, as in older games.
const turnOf = (song, player, result, at, { tookMs = null, ball = null } = {}) => ({
  player, song: song.id, date: song.release_date, genres: song.tags?.genres ?? [], familiarity: song.tags?.familiarity ?? null, result, extra: game.extra, at, took_ms: tookMs, ball,
});

// Older versions kept no list of turns, but the order songs were dealt in and everyone's cards tell most of it.
function rebuildTurns() {
  const times = new Map((load("heard") ?? []).map((song) => [song.id, song.at]));
  const songs = new Map(packSongs().map((song) => [song.id, song]));
  const current = ["reveal", "win"].includes(game.screen) ? null : game.song && currentSong().id;
  const at = game.used.map((id) => times.get(id)).filter(Boolean);
  game.rebuilt = true;
  game.started_at ??= at[0] ?? null;
  game.ended_at = game.screen === "win" ? at.at(-1) : undefined;
  return game.used.slice(count()).filter((id) => id !== current).map((id) => {
    const player = game.players.findIndex(({ cards }) => cards.some((card) => card.id === id));
    const card = game.players[player]?.cards.find((c) => c.id === id);
    const song = songs.get(id) ?? { id, release_date: card?.date ?? null };
    return turnOf(song, player < 0 ? null : player, player < 0 ? null : "right", times.get(id) ?? null);
  });
}

// ---------- dealing ----------

const cardOf = (song) => ({ id: song.id, date: song.release_date, title: song.title, artist: song.artist });

// Songs that a game may use now. Bans and new songs count at once, even in the middle of a game.
function songsFor({ test, explicit }) {
  const pack = test ? pool.testPack : pool.pack?.test ? null : pool.pack;
  if (!pack) return [];
  return PoolRules.playable(PoolRules.songsIn(pack), pool.settings, test ? new Set() : heardIds())
    .filter((song) => Rules.canPlay(song) && (explicit || song.tags?.explicit === false));
}

// Encoded, because the artist of the song being guessed is saved too.
function artistKey(song) {
  return PoolRules.writeSong(PoolRules.leadArtist(song.artist));
}

function draw(cards) {
  // Swapped songs and wrong guesses are all in game.used, so nothing comes up twice in a game.
  const unused = songsFor(game).filter((s) => !game.used.includes(s.id) && !(s.releases ?? []).some((album) => game.albums.includes(album)));
  // An artist comes up again only when there is nobody else left.
  const newArtists = unused.filter((s) => !game.artists.includes(artistKey(s)));
  const lastHeard = game.test ? {} : load("artists") ?? {};
  const song = Rules.pick(newArtists.length ? newArtists : unused, cards, (s) => lastHeard[artistKey(s)] ?? "", Math.random, PoolRules.steer(pool.settings));
  if (song) {
    game.used.push(song.id);
    game.artists.push(artistKey(song));
    game.albums.push(...song.releases ?? []);
  }
  return song;
}

function rememberArtist(song, at) {
  localStorage.setItem("artists", JSON.stringify({ ...load("artists"), [artistKey(song)]: at }));
}

// Songs heard before the app kept track of artists.
if (!load("artists") && pool.pack && !pool.pack.test) {
  const times = new Map((load("heard") ?? []).map((song) => [song.id, song.at]));
  for (const song of packSongs()) if (times.has(song.id)) rememberArtist(song, times.get(song.id));
}

// A song heard in a real game never comes back on this phone. The list also goes to the Mac.
function markHeard(song) {
  if (game.test || heardIds().has(song.id)) return;
  const at = new Date().toISOString();
  localStorage.setItem("heard", JSON.stringify([...(load("heard") ?? []), { id: song.id, at }]));
  rememberArtist(song, at);
  keepTitles([song]);
}

function flagClip() {
  if (game.test) return;
  localStorage.setItem("flags", JSON.stringify([...(load("flags") ?? []), { id: currentSong().id, reason: "clip", at: new Date().toISOString() }]));
}

function nextSong(message = "") {
  const song = draw(active().cards);
  Object.assign(game, { song: song && PoolRules.writeSong(song), gap: null, timeLeft: PLACE_MS, ball: null, result: null, sameYear: null, reported: null, message });
  go(song ? "dj" : "out");
}

function startGame(test) {
  const names = setup.names.slice(0, setup.players).map((name, i) => name.trim() || `Player ${i + 1}`);
  const rules = { test, explicit: setup.explicit };
  if (!songsFor(rules).length) return false;
  game = { ...rules, target: setup.target, players: names.map((name) => ({ name, cards: [] })), years: wheelYears(), active: 0, dj: null, contenders: names.map((_, i) => i), extra: 0, started_at: new Date().toISOString(), turns: [], used: [], artists: [], albums: [], song: null, gap: null, result: null, message: "" };
  holdStill();
  go("spin");
  return true;
}

// ---------- setup ----------

const estimates = {};
const minutesText = (minutes) => (minutes < 100 ? `${Math.max(5, Math.round(minutes / 5) * 5)} min` : `${Math.round(minutes / 30) / 2} hours`);

const nameInputs = () => setup.names.slice(0, setup.players).map((name, i) =>
  `<input data-name="${i}" maxlength="10" autocomplete="off" autocapitalize="words" value="${esc(name)}" placeholder="Player ${i + 1}" aria-label="Player ${i + 1}">`).join("");

const testCount = () => songsFor({ test: true, explicit: setup.explicit }).length;

function setupScreen(problem = "") {
  const scrolled = document.getElementById("setup-top")?.scrollTop ?? 0;
  const needs = estimates[`${setup.players} ${setup.target}`] ??= Rules.estimate(setup.players, setup.target);
  const loaded = pool.pack && !pool.pack.test ? loadedCount() : 0;
  const fits = loaded ? matchingSongs(setup.explicit) : [];
  const leftOut = loaded ? matching(true) - fits.length : 0;
  const can = PoolRules.dealable(fits);
  const songsText = !loaded ? inGroup() ? noSongsYet() : "Load real songs in Song pool."
    : can.songs < needs.songs ? `This game may need ${needs.songs} that fit your filters, so it could stop early.`
      : can.artists < needs.songs ? "Enough for this game, but an artist may come up twice." : "Songs that fit your filters. Enough for this game.";
  const stepper = (key, text) => `<div class="stepper"><span>${text}</span>
    <button data-step="-1" data-key="${key}" ${setup[key] <= LIMITS[key][0] ? "disabled" : ""} aria-label="Fewer: ${text}">&minus;</button><output class="u">${setup[key]}</output>
    <button data-step="1" data-key="${key}" ${setup[key] >= LIMITS[key][1] ? "disabled" : ""} aria-label="More: ${text}">+</button></div>`;
  stage("setup", screenFit.tall ? tallSetup({ needs, loaded, fits, leftOut, songsText, stepper, problem }) : `
    <img src="logo.svg" alt="" style="${box(28, 10, 74, 74)}">
    <h1 style="${box(116, 22, 560, 60)}font-size:52px">Hitfinity</h1>
    <button id="home" style="${box(713, 22, 110, 52)}font-size:19px">Home</button>
    <h2 style="${box(28, 100, 286, 26)}font-size:20px;margin:0">Who's playing, in turn order</h2>
    <button id="shuffle" style="${box(318, 90, 100, 44)}font-size:18px;padding:0">Shuffle</button>
    <div class="names ${setup.players > 8 ? "many" : ""}" style="${box(28, 140, 390, 226)}">${nameInputs()}</div>
    <div style="${box(28, 388, 250, 92)}line-height:1.25"><b id="ready" style="font-size:22px">${loaded ? `${sentence(roughly(fits.length))} match` : "No songs ready"}</b><br><span style="font-size:17px">${songsText}</span></div>
    <button id="song-pool" style="${box(290, 392, 128, 62)}font-size:18px">Song pool</button>
    <button id="explicit" aria-pressed="${setup.explicit}" class="${setup.explicit ? "ink" : ""}" style="${box(28, 490, 390, 58)}font-size:19px">Explicit songs: ${setup.explicit ? "on" : "off"}${leftOut ? `<br><span style="font-size:15px">${sentence(roughly(leftOut))} left out</span>` : ""}</button>
    <p id="problem" role="alert" style="${box(28, 556, 390, 48)}font-size:17px">${esc(problem)}</p>
    ${game ? `<button id="continue" class="ink big" style="${box(28, 608, 390, 78)}">Continue the game</button>
      <button id="start" class="big" style="${box(28, 696, 190, 56)}font-size:19px" ${loaded ? "" : "disabled"}>New game</button>`
    : `<button id="start" class="ink big" style="${box(28, 608, 390, 144)}font-size:34px" ${loaded ? "" : "disabled"}>Start</button>`}
    <div style="${box(450, 98, 373, 150)}">${stepper("players", "Players or teams")}${stepper("target", "Cards to win")}</div>
    <svg style="${box(446, 262, 380, 380)}" viewBox="0 0 380 380" aria-hidden="true"><circle cx="190" cy="190" r="186" fill="#17131a"/><g fill="none" stroke="#3a323f" stroke-width="2"><circle cx="190" cy="190" r="166"/><circle cx="190" cy="190" r="150"/><circle cx="190" cy="190" r="134"/></g><circle cx="190" cy="190" r="118" fill="#e9b44c"/></svg>
    <div style="${box(536, 364, 200, 176)}display:flex;flex-direction:column;justify-content:center;text-align:center;gap:5px"><span>First to ${setup.target} wins</span><b class="u" style="font-size:35px">${minutesText(needs.minutes)}</b><span>about ${needs.songs} songs</span></div>
    ${pool.testPack ? `<button id="start-test" style="${box(500, 676, 272, 76)}box-shadow:inset 0 0 0 3px var(--ink);background:none">Try it with test songs<br><span style="font-size:15px">Short game, ${plural(testCount(), "song")}</span></button>` : ""}
    <div class="links" style="${box(28, 766, 795, 24)}"><a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a><a href="https://policies.google.com/privacy">Google Privacy Policy</a></div>`, () => setupScreen(document.getElementById("problem").textContent));

  if (scrolled) document.getElementById("setup-top")?.scrollTo(0, scrolled);
  const keep = () => localStorage.setItem("setup", JSON.stringify({ names: setup.names, players: setup.players, target: setup.target }));
  main.querySelectorAll("[data-name]").forEach((input) => input.addEventListener("input", () => {
    setup.names[input.dataset.name] = input.value;
    keep();
  }));
  onAll("[data-step]", ({ dataset: { key, step } }) => {
    setup[key] += Number(step);
    keep();
    setupScreen();
    main.querySelector(`[data-key="${key}"][data-step="${step}"]`).focus();
  });
  on("shuffle", () => {
    const names = setup.names.slice(0, setup.players).map((name) => ({ name, at: Math.random() })).sort((a, b) => a.at - b.at).map(({ name }) => name);
    setup.names.splice(0, names.length, ...names);
    keep();
    setupScreen(`Shuffled. ${names[0].trim() || "Player 1"} goes first.`); // The order can come out the same, so it says it did something.
    document.getElementById("shuffle").focus();
  });
  on("explicit", () => { setup.explicit = !setup.explicit; setupScreen(); });
  on("home", () => homeScreen());
  on("song-pool", () => poolHomeScreen());
  on("start", () => askThenStart(false));
  if (pool.testPack) on("start-test", () => askThenStart(true));
  if (game) on("continue", () => { holdStill(); resume(); });
  offerUpdate();
}

function askThenStart(test) {
  const start = () => {
    if (dialog.open) dialog.close();
    if (!startGame(test)) setupScreen("There aren't enough songs for this many players. Load more in Song pool, loosen your filters, or turn explicit songs on.");
  };
  const checkGame = () => {
    if (!game || game.screen === "win") return start();
    openDialog(`<h1>End the game you're in?</h1><p>Its cards will be gone. The songs you heard still never come back.</p>
      <button id="end-yes" class="ink wide">End it and start a new one</button><button id="end-no" class="wide">Keep it</button>`,
    { "end-yes": start, "end-no": () => dialog.close() });
  };
  if (load("agreed")) return checkGame();
  openDialog(`<h1>Songs play through YouTube</h1>
    <p>To play, you agree to the <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>. YouTube handles your data as the <a href="https://policies.google.com/privacy">Google Privacy Policy</a> says.</p>
    <p>Hitfinity keeps names, results and heard songs on this phone. ${inGroup() ? 'They go, locked, to the other phones in your group. The computer that makes the songs gets only which ones you played. <a href="privacy.html" target="_blank" rel="noopener">What happens with your data</a>.' : "They leave it only for your Mac: in a file you send, or locked, if you connect the two."} Names, years, won songs and guesses also go, locked, to players who scan the code for their own phone, if you show it.</p>
    <button id="agree" class="ink wide">I agree</button><button id="not-now" class="wide">Not now</button>`, {
    agree: () => { localStorage.setItem("agreed", JSON.stringify(new Date().toISOString())); checkGame(); },
    "not-now": () => dialog.close(),
  });
}

// ---------- first cards ----------

function firstScreen() {
  stage("table", screenFit.tall ? tallFirst() : `
    <h1 style="${box(28, 28, 795, 50)}font-size:38px">Everyone's starting year</h1>
    <button id="players" style="${box(693, 24, 130, 52)}font-size:19px">Players</button>
    ${canShare() ? `<button id="share-years" style="${box(573, 84, 250, 52)}font-size:18px">Years on your phone</button>` : ""}
    <p style="${canShare() ? box(28, 82, 530, 56) : box(28, 80, 795, 28)}font-size:20px">Copy yours onto a real card, with the month. It counts toward the ${game.target} you need.</p>
    <div class="rows ${count() > 8 ? "many" : ""}" style="${canShare() ? box(28, 146, 795, 516) : box(28, 118, 795, 540)}">${game.players.map(({ name, cards: [card], left }) =>
      `<div class="${left ? "gone" : ""}"><div class="who ellipsis">${esc(name)}</div><div class="first"><b>${Rules.yearOf(card.date)}<small>${Rules.monthDay(card.date)}</small></b><span>${left ? "Left the game" : isStart(card) ? "Starting card" : `${esc(card.title)}, ${esc(card.artist)}`}</span></div></div>`).join("")}</div>
    ${isAlone() ? aloneStep(676, 98) : handOver(active().name, 676, 98)}`, firstScreen);
  on("next", () => { if (isAlone()) return playersScreen(firstScreen); holdStill(); nextSong(); });
  on("players", () => playersScreen(firstScreen));
  if (canShare()) on("share-years", shareDialog);
}

// ---------- the DJ plays ----------

const isLastChance = () => mostCards() >= game.target && active().cards.length < mostCards();

// One card from winning. Not when someone already has enough cards: then the next card can only tie.
const isMatchPoint = () => mostCards() < game.target && toGo(active()) === 1;

function situation() {
  if (isLastChance()) return `Last chance. ${esc(active().name)} needs this song to tie.`;
  if (game.extra) return `Extra innings, round ${game.extra}. ${esc(active().name)} is up, tied at ${mostCards()}.`;
  return "";
}

function djScreen() {
  const canSwap = game.message && game.failed !== false; // Only when the video failed, so cutting a clip short is no way to get another song.
  const name = esc(dj().name);
  const guesser = esc(active().name);
  stage("dj", screenFit.tall ? tallDj({ name, guesser, canSwap }) : `
    ${situation() ? `<p id="situation" class="ink" style="${box(28, 26, 795, 44)}font-size:20px;border-radius:14px;padding:0 16px;display:flex;align-items:center">${situation()}</p>`
      : `<p style="${box(28, 34, 795, 34)}font-size:24px">${guesser}'s turn. ${standing(active())}.</p>`}
    <div id="dont-look" style="${box(28, 82, 795, 304)}"><h1 style="font-size:86px;line-height:1.2">DON'T LOOK,</h1>
      <div class="u" style="font-size:${active().name.length > 8 ? 50 : 62}px">${guesser}!</div>
      <div class="u" style="font-size:${dj().name.length > 8 ? 25 : 32}px;margin-top:22px">Turn the screen to face ${name}</div></div>
    ${game.message ? `<p role="alert" style="${box(28, 398, 795, 52)}font-size:20px;background:var(--paper);border-radius:16px;padding:4px 16px;display:grid;align-items:center">${esc(game.message)}</p>` : ""}
    <button id="play" class="ink big" style="${game.message ? box(28, 462, 795, 244) : box(28, 402, 795, 304)}font-size:${dj().name.length > 8 ? 42 : 58}px">I'm ${name}. <br>Play it<small style="font-size:21px;margin-top:14px">Only ${name} should tap this. It shows the answer.</small></button>
    <button id="table" style="${box(28, 718, 190, 60)}">See the table</button>
    ${canSwap ? `<button id="swap" style="${box(583, 718, 240, 60)}">Use a different song</button>` : ""}`, djScreen);
  on("play", () => {
    if (!document.fullscreenElement) holdStill(); // Only after the app was closed and reopened here.
    game.message = "";
    const song = currentSong();
    markHeard(song); // The DJ sees it now, so it counts even if the phone is closed halfway.
    save();
    playClip(song.audio.video_id, Rules.clipOf(song), (clip) => {
      if (clip.completed) {
        playSound("chime");
        keepSpeakerAwake(); // Until the answer.
        return go("place");
      }
      game.failed = Boolean(clip.error);
      game.message = clip.error ? `That didn't play: ${clip.error}. Try again, or use a different song.` : "The clip was cut short. Play it again.";
      go("dj");
    });
  });
  on("table", () => tableScreen(djScreen));
  if (canSwap) on("swap", swapSong);
}

// Like a mulligan: each player may turn down one song in a game. A video that won't play is swapped without using it up.
function badClip() {
  active().usedBadClip = true;
  swapSong();
}

// A clip that plays badly or not at all: flag it for the Mac, and give the same player another song.
function swapSong() {
  holdStill();
  flagClip();
  nextSong();
}

// ---------- the guesser places ----------

const EDGE = 281; // How far the years sit from the record's center.
let angles = [];

function gapLabel(cards, gap) {
  const line = (word, i) => {
    const small = shownDay(cards, cards[i]);
    return `<span>${word}${small ? ` ${small},` : ""}</span><b class="u">${Rules.yearOf(cards[i].date)}</b>`;
  };
  return (gap > 0 ? line("after", gap - 1) : "") + (gap < cards.length ? line("before", gap) : "");
}

function queue(most = 8) {
  const { active: now } = game;
  const contenders = contending();
  const order = [...contenders.filter((i) => i > now), ...contenders.filter((i) => i < now)].map((i) => game.players[i]);
  const more = order.length > most ? order.length - most + 1 : 0; // A longer list would run under the record.
  return `<button id="queue" class="queue" aria-label="See the table"><span>Next</span>${order.slice(0, more ? most - 1 : most).map((player, i) =>
    `<span class="ellipsis ${i ? "" : "next"}">${esc(player.name)} ${player.cards.length}</span>`).join("")}${more ? `<span>+${more} more</span>` : ""}</button>`;
}

const yearsOnRecord = (cards) => cards.map((card, i) => `<div class="year" data-card="${i}"><span>${Rules.yearOf(card.date)}<small>${shownDay(cards, card)}</small></span></div>`).join("");

function placeScreen() {
  const { name, cards, usedBadClip } = active();
  const arrow = (path) => `<svg width="22" height="24" viewBox="0 0 22 24" fill="none" stroke="#17131a" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
  stage("place", screenFit.tall ? tallPlace({ name, cards, usedBadClip }) : `
    <div id="dial" class="${cards.length > 15 ? "crowded" : ""}"><div class="sheen"></div>
      ${yearsOnRecord(cards)}
      <div id="mark" hidden>?</div><div id="label"></div>
      <button class="nudge" data-nudge="-1" aria-label="Earlier" style="left:126px">${arrow("M15 3 5 12l10 9")}</button>
      <button class="nudge" data-nudge="1" aria-label="Later" style="left:494px">${arrow("M7 3l10 9-10 9")}</button></div>
    <div id="arm"></div><div id="pivot"></div>
    <div style="${box(24, 24, 250, 120)}"><h1 class="ellipsis" style="font-size:42px">${esc(name)}</h1><p style="font-size:20px;margin-top:6px;line-height:1.28">${plural(cards.length, "card")},<br>${isLastChance() ? "last chance" : game.extra ? "extra innings" : `${toGo(active())} to go`}</p></div>
    <div id="clock" class="u" role="timer" aria-label="Seconds left"></div>
    ${queue()}
    <button id="bad" style="${box(24, 584, 116, 58)}font-size:17px;padding:4px;line-height:1.15" ${usedBadClip ? "disabled" : ""}>Bad clip<br><span style="font-size:14px">${usedBadClip ? "used" : "once a game"}</span></button>
    <button id="again" class="big" style="${box(24, 652, 150, 124)}font-size:20px">Hear it again</button>
    <button id="drop" class="ink big" style="${box(645, 652, 182, 124)}">Drop it<small>and see the answer</small></button>`, placeScreen);
  aimNeedle();
  showClock();
  onAll("[data-nudge]", ({ dataset }) => {
    moveTo(game.gap === null ? Math.ceil(cards.length / 2) : game.gap + Number(dataset.nudge));
  });
  on("queue", () => tableScreen(placeScreen));
  on("again", () => { holdStill(); go("dj"); });
  on("bad", badClip);
  on("drop", () => reveal());

  // Touch anywhere on the record and slide.
  const dial = document.getElementById("dial");
  const follow = (event) => {
    const { left, top, width, height } = dial.getBoundingClientRect();
    const x = event.clientX - left - width / 2;
    const y = event.clientY - top - height / 2;
    if (Math.hypot(x, y) < width * 0.2) return; // Too near the middle to tell a direction.
    let angle = (Math.atan2(y, x) * 180) / Math.PI;
    if (angle < 90) angle += 360; // Years run clockwise from the bottom.
    moveTo(angles.filter((a) => angle > a).length);
  };
  dial.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button")) return;
    dial.setPointerCapture(event.pointerId);
    follow(event);
  });
  dial.addEventListener("pointermove", (event) => { if (dial.hasPointerCapture(event.pointerId)) follow(event); });
}

function moveTo(gap) {
  const inside = Math.min(active().cards.length, Math.max(0, gap));
  if (inside === game.gap) return;
  game.gap = inside;
  save();
  aimNeedle();
}

// Spreads the years around the edge, with room for the question mark, and points the needle at it.
function aimNeedle() {
  const { cards } = active();
  const { gap } = game;
  const places = cards.length + (gap === null ? 0 : 1);
  const span = Math.min(292, (places - 1) * 38);
  const angleAt = screenFit.tall ? tallAngles(places) : (i) => 270 - span / 2 + (places > 1 ? (span * i) / (places - 1) : 0);
  // The record's middle, how far out the years sit, where the needle turns, and how far it stops from the question mark.
  const size = recordSize();
  const { middle, edge, pivot, stop } = screenFit.tall ? { middle: size / 2, edge: size * 0.408, pivot: [size - 24, 6], stop: 24 } : { middle: 336, edge: EDGE, pivot: [679, 32], stop: 40 };
  const put = (element, angle) => {
    const radians = (angle * Math.PI) / 180;
    const [x, y] = [middle + edge * Math.cos(radians), middle + edge * Math.sin(radians)];
    element.style.transform = `translate(${x}px,${y}px)`;
    return [x, y];
  };
  angles = cards.map((_, i) => angleAt(gap !== null && i >= gap ? i + 1 : i));
  main.querySelectorAll(".year").forEach((year, i) => {
    put(year, angles[i]);
    year.classList.toggle("near", gap !== null && (i === gap || i === gap - 1));
  });
  const mark = document.getElementById("mark");
  const arm = document.getElementById("arm");
  mark.hidden = gap === null;
  if (screenFit.tall) Object.assign(arm.style, { left: `${pivot[0]}px`, top: `${pivot[1]}px` });
  const moved = screenFit.tall ? "" : "translate(89px,60px) "; // The wide record's own place on the stage.
  if (gap === null) {
    arm.style.width = screenFit.tall ? "64px" : "92px";
    arm.style.transform = `${moved}rotate(112deg)`;
  } else {
    const [x, y] = put(mark, angleAt(gap));
    const [dx, dy] = [x - pivot[0], y - pivot[1]];
    arm.style.width = `${Math.max(20, Math.hypot(dx, dy) - stop)}px`;
    arm.style.transform = `${moved}rotate(${(Math.atan2(dy, dx) * 180) / Math.PI}deg)`;
  }
  document.getElementById("label").innerHTML = gap === null
    ? `<b class="u" style="font-size:${screenFit.tall ? 20 : 29}px">Swing the needle</b><span>slide around the record</span>`
    : gapLabel(cards, gap);
  document.getElementById("drop").disabled = gap === null;
}

// ---------- the clock ----------

const secondsLeft = () => Math.max(0, Math.ceil((game.timeLeft ??= PLACE_MS) / 1000));

function showClock() {
  const clock = document.getElementById("clock");
  if (!clock) return; // Someone is looking at the table.
  clock.textContent = secondsLeft();
  clock.classList.toggle("last", secondsLeft() <= COUNTDOWN);
}

// Out of time counts as a wrong guess, wherever the needle is.

// Runs only while the guesser can place the song or look at the table. It waits while the song plays again, on the main
// menu, and while the app is closed or behind another one, and then goes on where it was.
let lastLook = null;
setInterval(() => {
  const now = performance.now();
  const running = game?.screen === "place" && ["place", "table"].includes(document.body.dataset.screen) && !document.hidden;
  const passed = running && lastLook !== null ? Math.min(now - lastLook, 1000) : 0; // Not the time the phone was asleep.
  lastLook = running ? now : null;
  if (!passed) return;
  const before = secondsLeft();
  game.timeLeft -= passed;
  const left = secondsLeft();
  if (left === before) return;
  if (!left) return ballGuesses();
  save();
  showClock();
  if (left <= COUNTDOWN) playSound("tick");
}, 100);

// ---------- the reveal ----------

function reveal() {
  const song = currentSong();
  const card = cardOf(song);
  game.result = Rules.judge(active().cards, game.gap, card.date);
  game.revealed = card;
  game.turns.push(turnOf(song, game.active, game.result, new Date().toISOString(), {
    tookMs: Math.round(Math.min(PLACE_MS, PLACE_MS - Math.max(0, game.timeLeft))), ball: Boolean(game.ball),
  }));
  game.sameYear = Rules.sameYear(active().cards, game.gap, card);
  if (game.result === "right") active().cards.splice(game.gap, 0, card);
  playSound(game.result);
  go("reveal");
}

const RESULTS = {
  right: (name) => (game.ball ? `Lucky spin for ${name}!` : `${name} keeps it!`),
  wrong: () => `${game.ball ? "Unlucky spin." : "Wrong spot."} Nobody gets it.`,
  unsettled: () => "Too close to call. It's set aside.",
};

// One groove for each player. The first to reach the white line wins.
const raceLanes = () => game.players.map((player, i) => ({ name: esc(player.name.slice(0, 8)), cards: player.cards.length, color: player.left ? GONE : COLORS[i], left: Boolean(player.left) })).sort((a, b) => a.left - b.left || b.cards - a.cards);

function race(x, y, size) {
  const lanes = raceLanes();
  const few = lanes.length <= 6;
  const [gap, thick, font] = few ? [32, 26, 19] : lanes.length <= 8 ? [24, 19, 17] : [20, 16, 15];
  return `<svg style="${box(x, y, size, size)}" viewBox="0 0 564 564" role="img" aria-label="First to ${game.target} wins: ${lanes.map((l) => `${l.name} ${l.cards}`).join(", ")}"><circle cx="282" cy="282" r="280" fill="#17131a"/>
    ${lanes.map(({ cards, color }, i) => {
      const r = 257 - i * gap;
      const done = Math.min(game.target - 0.001, cards);
      const angle = ((-90 + (360 * done) / game.target) * Math.PI) / 180;
      const [endX, endY] = [282 + r * Math.cos(angle), 282 + r * Math.sin(angle)].map((n) => n.toFixed(1));
      return `<circle cx="282" cy="282" r="${r}" fill="none" stroke="#352c3a" stroke-width="2"/><path d="M282 ${282 - r}A${r} ${r} 0 ${done > game.target / 2 ? 1 : 0} 1 ${endX} ${endY}" fill="none" stroke="${color}" stroke-width="${thick}"/><circle cx="${endX}" cy="${endY}" r="${thick / 2 + 2}" fill="${color}"/>`;
    }).join("")}
    <rect x="277" y="4" width="10" height="${lanes.length * gap + 6}" fill="#fff"/>
    ${lanes.map(({ name, cards, color, left }, i) => {
      const won = !left && cards >= game.target;
      return `<text x="270" y="${31 + i * gap}" text-anchor="end" fill="${won ? "#17131a" : color}" stroke="${won ? "none" : "#17131a"}" stroke-width="6" paint-order="stroke" style="font:800 ${font}px DM Sans,sans-serif">${name} ${cards}</text>`;
    }).join("")}
    <circle cx="282" cy="282" r="${few ? 58 : 52}" fill="${lanes[0].color}"/><circle cx="282" cy="282" r="8" fill="#17131a"/></svg>`;
}

function leaderText() {
  const most = Math.max(...present().map((player) => player.cards.length));
  const leaders = present().filter((player) => player.cards.length === most).map((player) => esc(player.name));
  if (most >= game.target) return leaders.length === 1 ? `${leaders[0]} has ${most}` : `${leaders.length === 2 ? leaders.join(" and ") : `${leaders.length} players`} are tied at ${most}`;
  const who = leaders.length > 2 ? `${leaders.length} tied in front` : leaders.length === 2 ? `${leaders.join(" and ")} lead` : `${leaders[0]} leads`;
  return `${who}, ${game.target - most} to go`;
}

// A headline and a line about where the game stands after this turn.
function news() {
  if (isAlone()) return [`Only ${esc(present()[0].name)} is left`, "Bring someone back, or end the game."];
  if (mostCards() < game.target) return [`First to ${game.target} wins`, leaderText()];
  if (goesAgain()) return [game.extra ? "Extra innings" : "Last chance", leaderText()];
  const next = upNext();
  if (next.winner !== undefined) return [`${esc(game.players[next.winner].name)} wins!`, "Nobody can catch up"];
  const name = esc(game.players[next.active].name);
  if (next.extra > game.extra) return [next.extra === 1 ? "Extra innings!" : "Still tied!", `${leaderText()}. Everyone tied gets one more turn.`];
  return game.players[next.active].cards.length < mostCards() ? [`Last chance for ${name}`, `${leaderText()}. ${name} can still tie.`] : ["Extra innings", leaderText()];
}

// Whose turn it is, and a button for that player. It never says to hand over the phone: they turn it to the DJ first, so
// that confused people. No arrows or sides, because play can go around the table either way.
function handOver(name, y, height) {
  if (screenFit.tall) return tallHandOver(name);
  const size = name.length > 8 ? 22 : name.length > 5 ? 30 : 38;
  return `<div id="hand-over" style="${box(28, y, 390, height)}"><span>It's</span><div class="u" style="font-size:${size}px">${esc(name)}'s turn</div></div>
    <button class="ink big" id="next" style="${box(430, y, 393, height)}font-size:${name.length > 8 ? 24 : 32}px">I'm ${esc(name)}. <br>Start my turn</button>`;
}

const aloneStep = (y, height) => screenFit.tall ? tallAlone() : `<button class="ink big" id="next" style="${box(28, y, 795, height)}font-size:28px">Bring someone back,<br>or end the game</button>`;

function nextStep(y, height) {
  if (isAlone()) return aloneStep(y, height);
  const next = goesAgain() ? null : upNext();
  if (next && next.winner === undefined && next.active !== game.active) return handOver(game.players[next.active].name, y, height);
  return `<button class="ink big" id="next" style="${screenFit.tall ? "height:92px;font-size:24px" : `${box(28, y, 795, height)}font-size:32px`}">${next?.winner === undefined ? `${esc(active().name)} goes again` : "See the winner"}</button>`;
}

const listNames = (names) => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

// What the whole table should know before the next turn: last licks begin, or a tie sends the game to another round.
// null for any other turn. extraBefore is the round of extra innings that just ended, 0 for none.
function bigMoment(extraBefore) {
  const most = mostCards();
  const cards = plural(most, "card");
  const name = active().name;
  if (game.extra > extraBefore) {
    const tied = contending().map((i) => game.players[i].name);
    const who = tied.length > 3 ? `${tied.length} players` : listNames(tied);
    return [game.extra === 1 ? "It's a tie!" : "Still tied!", `${who} have ${cards} each.`, `Extra innings: one more turn each. ${name} goes first.`];
  }
  if (most < game.target) game.lastLicks = false; // Also when the player with enough cards left the game.
  if (game.extra || game.lastLicks || most < game.target) return null;
  game.lastLicks = true; // Said once. After that, each player's own screen says it's their last chance.
  save();
  const leaders = present().filter((player) => player.cards.length === most).map((player) => player.name); // Two when one came back.
  const chasing = contending().filter((i) => i >= game.active && game.players[i].cards.length + 1 === most).map((i) => game.players[i].name);
  const chance = chasing.length === 1 ? `${name} needs this song to tie.`
    : `${chasing.length > 3 ? `${chasing.length} players` : listNames(chasing)} can still tie. ${name} goes first.`;
  return ["Last licks!", `${listNames(leaders)} ${leaders.length > 1 ? "have" : "has"} ${cards}.`, chance];
}

// Big and silent. Only a tap moves on, and its button is nowhere near the DJ's, so a double tap can't start the video.
function momentScreen(moment) {
  const [headline, ...lines] = moment;
  stage("moment", screenFit.tall ? tallMoment(moment) : `
    <div role="status" style="${box(28, 28, 795, 660)}display:flex;flex-direction:column;justify-content:center;text-align:center;gap:30px">
      <h1 style="font-size:104px;overflow-wrap:anywhere">${headline}</h1>
      ${lines.map((line) => `<p style="font-size:36px;font-weight:800;line-height:1.25;text-wrap:balance">${esc(line)}</p>`).join("")}</div>
    <button id="on-with-it" class="big" style="${box(234, 714, 383, 66)}color:var(--ink)">On with the game</button>`, () => momentScreen(moment));
  on("on-with-it", djScreen);
}

function advance() {
  if (isAlone()) return playersScreen(revealScreen);
  holdStill();
  const extraBefore = game.extra;
  if (!goesAgain()) {
    const next = upNext();
    if (next.winner === undefined) next.dj = game.active;
    Object.assign(game, next);
    if (next.winner !== undefined) {
      keepResult();
      checkForUpdate(); // Downloaded now, it is ready once they leave the winner's screen.
      playSound("win");
      letSpeakerSleep();
      return go("win");
    }
  }
  nextSong();
  if (game.screen !== "dj") return; // No song was left.
  if (isMatchPoint()) playSound("heartbeat"); // As they take the phone.
  const moment = bigMoment(extraBefore);
  if (moment) momentScreen(moment);
}

// Shows how a shared year was settled: the cards in the order they came out, and what that means for the guess.
function sameYearBox() {
  const { settledBy, earlier, later } = game.sameYear;
  const year = Rules.yearOf(game.revealed.date);
  const owner = `${esc(active().name)}'s card`;
  const [head, reason] = {
    month: [`Both are from ${year}, so the month decided it.`, ""],
    day: [`Both are from the same month of ${year}, so the day decided it.`, ""],
    "same day": ["Both came out on the same day.", "Either side is right."],
    null: [`Both are from ${year}.`, "We don't know the exact dates, so nobody wins or loses."],
  }[settledBy];
  const side = later.length ? "before" : "after";
  const verdict = game.result === "wrong" ? `This song came out ${side === "before" ? "first" : "later"}, so it belonged ${side} the other ${year} card.` : reason;
  const chip = (card, label) => `<div class="${label ? "" : "new"}"><b>${Rules.monthDay(card.date) || "Month unknown"}, ${year}</b><span class="ellipsis">${label || "This song"}${label && !isStart(card) ? `: ${esc(card.title)}` : ""}</span></div>`;
  return `<div id="same-year" style="${screenFit.tall ? "" : box(28, 476, 795, 158)}"><p><b>${earlier.length + later.length > 1 ? head.replace("Both", "All three") : head}</b> ${verdict}</p>
    <div class="order">${[...earlier.map((card) => chip(card, owner)), chip(game.revealed, ""), ...later.map((card) => chip(card, owner))].join(`<i>${settledBy ? "then" : "or"}</i>`)}</div></div>`;
}

const wrongButton = () => `<button id="wrong" class="${game.reported ? "ink" : ""}">${game.reported ? "Reported" : "Something's wrong"}</button>`;

function revealScreen() {
  const [headline, detail] = news();
  const { title, artist, date } = game.revealed;
  const long = title.length + artist.length > 60;
  const tie = Boolean(game.sameYear);
  const canChange = !isWon() || present().length < count(); // Once it's won, only a mistake can be undone.
  stage("reveal", screenFit.tall ? tallReveal({ headline, detail, long, tie, canChange }) : `
    <h1 style="${box(28, 30, 380, 84)}font-size:30px;display:flex;align-items:center">${esc(RESULTS[game.result](active().name))}</h1>
    <div style="${box(28, tie ? 112 : 128, 380, tie ? 356 : 474)}overflow:hidden">
      <div class="u" style="font-size:104px;letter-spacing:-7px;line-height:.95">${Rules.yearOf(date)}</div>
      <div id="date-row" style="margin-top:${tie ? 2 : 8}px"><span>${Rules.monthDay(date)}</span>${wrongButton()}</div>
      <div class="u" id="title" style="font-size:${long ? 24 : 32}px;margin-top:${tie ? 8 : 18}px;line-height:1.14;overflow-wrap:anywhere">${esc(title)}</div>
      <div id="artist" style="font-size:${long ? 21 : 27}px;margin-top:10px">${esc(artist)}</div></div>
    ${tie ? race(484, 20, 290) : race(424, 24, 410)}
    ${tie ? sameYearBox() : ""}
    <div style="${tie ? box(424, 318, 410, 150) : box(424, 444, 410, 160)}text-align:center"><div class="u" id="headline" style="font-size:${headline.length > 20 ? 20 : 25}px">${headline}</div><div id="detail" style="font-size:${detail.length > 40 ? 17 : 20}px;line-height:1.2;margin-top:6px">${detail}</div>
      <button id="table" style="height:52px;margin-top:10px;font-size:18px;padding:0 24px">See the table</button>
      ${canChange ? '<button id="players" style="height:52px;margin:10px 0 0 6px;font-size:18px;padding:0 24px">Players</button>' : ""}</div>
    ${tie ? nextStep(650, 124) : nextStep(626, 148)}`, revealScreen);
  on("next", advance);
  on("wrong", reportDialog);
  on("table", () => tableScreen(revealScreen));
  if (canChange) on("players", () => playersScreen(revealScreen));
}

// ---------- something's wrong ----------

const PROBLEMS = {
  date: ["Wrong date", "The album came out at another time"],
  title: ["Wrong title or artist", "The name on this screen isn't right"],
  video: ["Bad video", "Another version, another song, or bad sound"],
};

// Only once the answer shows, so it gives nothing away. It never changes the turn, and it has nothing to do with "Bad clip".
function reportDialog() {
  openDialog(`<h1>What's wrong?</h1>
    <p>${game.test ? "This is a test song, so nobody hears about it." : `${inGroup() ? "The computer that makes your songs" : "Your Mac"} gets this after the game. The turn stays as it is.`}</p>
    ${Object.entries(PROBLEMS).map(([kind, [name, hint]]) => `<button id="wrong-${kind}" class="wide ${game.reported === kind ? "ink" : ""}" aria-pressed="${game.reported === kind}"><span><b>${name}</b><br>${hint}</span></button>`).join("")}
    ${game.reported ? '<button id="wrong-undo" class="wide">Take the report back</button>' : ""}
    <button id="wrong-close" class="wide">Close</button>`, {
    ...Object.fromEntries(Object.keys(PROBLEMS).map((kind) => [`wrong-${kind}`, () => report(kind)])),
    ...(game.reported && { "wrong-undo": () => report(null) }),
    "wrong-close": () => dialog.close(),
  });
}

// The newest report about a song counts, and null takes it back. The Mac gets it after the game, like everything else.
function report(problem) {
  game.reported = problem;
  save();
  if (!game.test) {
    const { id } = game.revealed;
    localStorage.setItem("reports", JSON.stringify([...(load("reports") ?? []).filter((entry) => entry.id !== id), { id, problem, at: new Date().toISOString() }]));
    syncSoon();
  }
  dialog.close();
  revealScreen();
}

// ---------- leaving the game and coming back ----------

const HOLD_MS = 2000;
const isWon = () => game.screen === "reveal" && !isAlone() && !goesAgain() && upNext().winner !== undefined;

// Only between turns: from the screens that say who gets the phone next.
function playersScreen(back, { chosen = null, message = "" } = {}) {
  const alone = isAlone();
  const canLeave = !alone && !isWon();
  const text = message || (alone ? "Bring someone back, or end the game with no winner."
    : canLeave ? "Someone has to go? Tap their name." : "The game is won. You can still bring someone back.");
  const seats = game.players.map((player, i) => `<div class="seat ${player.left ? "gone" : ""}">
      <button class="name" data-seat="${i}" aria-expanded="${chosen === i}" ${player.left || !canLeave ? "disabled" : ""}><span class="ellipsis">${esc(player.name)}</span><small>${player.left ? `Left with ${plural(player.cards.length, "card")}` : standing(player)}</small></button>
      ${player.left ? `<button class="act" data-return="${i}">Bring back</button>` : chosen === i && canLeave ? '<button id="leave-game" class="act ink hold"><span>Leave the game<small>hold for 2 seconds</small></span></button>' : ""}</div>`).join("");
  stage("players", screenFit.tall ? tallPlayers({ alone, text, seats }) : `
    <h1 style="${box(28, 28, 795, 50)}font-size:38px">${alone ? `Only ${esc(present()[0].name)} is left` : "Players"}</h1>
    <p id="players-text" role="status" style="${box(28, 84, 795, 30)}font-size:20px">${esc(text)}</p>
    <div id="seats" style="${box(28, 124, 795, 560)}">${seats}</div>
    ${alone ? `<button id="end-game" class="ink big hold" style="${box(28, 702, 560, 76)}"><span>End game<small>hold for 2 seconds</small></span></button>
      <button id="back" style="${box(602, 702, 221, 76)}">Back</button>`
    : `<button id="back" class="ink big" style="${box(28, 702, 795, 76)}">Back to the game</button>`}`, () => playersScreen(back, { chosen, message }));
  onAll("[data-seat]", ({ dataset }) => playersScreen(back, { chosen: Number(dataset.seat) === chosen ? null : Number(dataset.seat) }));
  onAll("[data-return]", ({ dataset }) => setLeft(Number(dataset.return), false, back));
  onHold("leave-game", () => setLeft(chosen, true, back));
  onHold("end-game", endWithoutWinner);
  on("back", () => back());
}

function setLeft(i, left, back) {
  const player = game.players[i];
  player.left = left;
  if (game.screen === "first") game.active = game.players.findIndex(isHere); // Nobody has had a turn yet.
  save();
  playersScreen(back, { message: left ? `${player.name} left the game. ${isAlone() ? "Bring someone back, or end the game with no winner." : "Bring back works until the game ends."}` : `${player.name} is back, with ${plural(player.cards.length, "card")}.` });
}

// Two seconds with a finger on the button. Letting go, or sliding off it, stops it.
function onHold(id, done) {
  const button = document.getElementById(id);
  if (!button) return;
  let timer = null;
  const stop = () => {
    clearTimeout(timer);
    timer = null;
    button.classList.remove("holding");
  };
  const start = () => {
    if (timer !== null) return;
    button.classList.add("holding");
    timer = setTimeout(() => { stop(); if (button.isConnected && !document.hidden) done(); }, HOLD_MS);
  };
  button.addEventListener("pointerdown", (event) => { if (event.isPrimary && event.button === 0) start(); });
  for (const name of ["pointerup", "pointercancel", "pointerleave", "keyup", "blur"]) button.addEventListener(name, stop);
  button.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") start(); });
  button.addEventListener("contextmenu", (event) => event.preventDefault()); // A long press opens a menu on Android.
}

// Nobody wins just because the others went home. The guesses still count.
function endWithoutWinner() {
  game.winner = null;
  if (game.turns.length) keepResult();
  closeGame("The game ended with no winner.");
}

function closeGame(note) {
  letSpeakerSleep();
  game = null;
  save();
  homeScreen({ note });
  syncSoon();
}

// ---------- quitting the game ----------

// A real game with guesses in it can count or not. This isn't a saved screen, so closing the app here keeps the game going.
function quitScreen(back) {
  if (game.test) return closeGame("The test game is over. It doesn't count.");
  if (!game.turns.length) return closeGame("The game is over. Nobody had guessed yet.");
  stage("quit", screenFit.tall ? tallQuit() : `
    <h1 style="${box(28, 60, 795, 70)}font-size:48px;text-align:center">Should this game count?</h1>
    <p style="${box(28, 146, 795, 70)}font-size:22px;line-height:1.4;text-align:center">It ends now, with no winner.<br>Either way, songs you heard never come back.</p>
    <button id="quit-save" class="ink big" style="${box(28, 250, 795, 150)}font-size:34px">Save it to the stats<small style="font-size:20px">Everyone's guesses count</small></button>
    <button id="quit-discard" class="big" style="${box(28, 416, 795, 120)}font-size:28px">Throw it away<small style="font-size:20px">As if it was never played. This can't be undone.</small></button>
    <button id="back" style="${box(228, 600, 395, 76)}font-size:22px">Keep playing</button>`, () => quitScreen(back));
  on("quit-save", endWithoutWinner);
  on("quit-discard", () => closeGame("The game was thrown away."));
  on("back", () => back());
}

// ---------- the table: everyone's row ----------

function tableScreen(back) {
  const longest = Math.max(...game.players.map((player) => player.cards.length));
  const canShow = canShare() && game.screen !== "place"; // Not while the clock runs.
  const canQuit = !isWon(); // Once it's won, the winner's screen is one tap away.
  const size = count() > 8 && longest > 11 ? "compact many" : count() > 5 && longest > 10 ? "compact" : count() <= 4 && longest <= 16 ? "roomy" : "";
  const rows = game.players.map(({ name, cards, left }, i) => `<div class="${left ? "gone" : i === game.active ? "active" : ""}">
      <div class="who"><div class="ellipsis">${esc(name)}</div><small>${left ? `${plural(cards.length, "card")}, left` : standing({ cards })}</small></div>
      <div class="cards">${cards.map((card) => {
        const small = Rules.monthDay(card.date);
        const fresh = back === revealScreen && i === game.active && game.result === "right" && card.id === game.revealed.id;
        return `<span class="${fresh ? "new" : ""}">${Rules.yearOf(card.date)}${small ? `<small>${small}</small>` : ""}</span>`;
      }).join("")}</div></div>`).join("");
  stage("table", screenFit.tall ? tallTable({ rows, canShow, canQuit }) : `
    <h1 style="${box(28, 28, 300, 50)}font-size:38px">The table</h1>
    ${canShow ? `<button id="share-years" style="${box(340, 24, 250, 52)}font-size:18px">Years on your phone</button>` : ""}
    <p style="${box(600, 34, 223, 40)}text-align:right;font-size:20px">First to ${game.target} wins</p>
    <div class="rows ${size}" style="${box(28, 88, 795, 600)}">${rows}</div>
    <button id="back" class="ink big" style="${canQuit ? box(28, 702, 409, 76) : box(28, 702, 610, 76)}">Back to the game</button>
    ${canQuit ? `<button id="quit" class="hold" style="${box(451, 702, 187, 76)}"><span>Quit game<small>hold for 2 seconds</small></span></button>` : ""}
    <button id="leave" style="${box(652, 702, 171, 76)}">Main menu</button>`, () => tableScreen(back));
  main.querySelector(".tall .rows .active")?.scrollIntoView({ block: "nearest" });
  on("back", () => back());
  if (canShow) on("share-years", shareDialog);
  onHold("quit", () => quitScreen(back));
  on("leave", () => homeScreen());
}

// ---------- the end ----------

function endGame() {
  game = null;
  save();
  setupScreen();
  syncSoon();
}

function outScreen() {
  if (game.test) return testOverScreen();
  stage("out", screenFit.tall ? tallOut() : `
    <h1 style="${box(28, 60, 795, 170)}font-size:54px">No new songs left</h1>
    <p style="${box(28, 220, 795, 160)}font-size:24px;line-height:1.4">Every other song has been heard, is filtered out, or is from an album already in this game. Songs never repeat. The game is saved. Load more songs, then carry on from here.</p>
    <button id="song-pool" class="ink big" style="${box(28, 420, 795, 120)}">Song pool</button>
    <button id="carry-on" class="big" style="${box(28, 560, 390, 100)}">Carry on</button>
    <button id="table" class="big" style="${box(433, 560, 390, 100)}">See the table</button>`, outScreen);
  on("song-pool", () => poolHomeScreen());
  on("carry-on", () => nextSong());
  on("table", () => tableScreen(outScreen));
}

// A test game ends here, because its few songs don't repeat either.
function testOverScreen() {
  stage("out", screenFit.tall ? tallTestOver() : `
    <h1 style="${box(28, 34, 795, 60)}font-size:44px;text-align:center">That's every test song</h1>
    <p style="${box(28, 104, 795, 60)}font-size:21px;text-align:center">Songs don't repeat, so this test game ends here.<br>${leaderText()}.</p>
    ${race(190, 184, 470)}
    <button id="new" class="ink big" style="${box(228, 682, 395, 94)}">New game</button>
    <button id="table" style="${box(28, 712, 170, 64)}">See the table</button>`, outScreen);
  on("table", () => tableScreen(outScreen));
  on("new", endGame);
}

const SCREENS = { spin: spinScreen, first: firstScreen, dj: djScreen, place: placeScreen, ball: ballScreen, reveal: revealScreen, win: winScreen, out: outScreen };

// The player is never a saved screen, so a clip that was cut off reopens on the screen that asks for the DJ.
function resume() {
  // A song dealt before a filter changed, and not played yet, makes way for one that fits.
  if (game?.screen === "dj" && !game.test && !heardIds().has(currentSong().id) && PoolRules.isBanned(currentSong(), pool.settings)) return nextSong();
  if (game && SCREENS[game.screen]) SCREENS[game.screen]();
  else homeScreen({ opens: true }); // Only when the app starts: every other way here has a game.
}

document.addEventListener("visibilitychange", () => { if (!document.hidden && game) keepAwake(); });
if (game) { // A game saved by an older version of the app.
  game.contenders ??= game.players.map((_, i) => i);
  game.extra ??= 0;
  game.artists ??= game.players.flatMap((player) => player.cards.map(artistKey));
  game.albums ??= [];
  game.turns ??= rebuildTurns();
  if (game.screen === "win") {
    game.winner ??= game.players.findIndex((player) => player.cards.length >= game.target);
    keepResult();
  }
}
const cameBack = backFromLeaderboard();
const unfinished = game && game.screen !== "win";
if (!showArrived()) {
  if (cameBack) homeScreen();
  else if (leftAlone()) homeScreen({ opens: !unfinished });
  else resume();
}
