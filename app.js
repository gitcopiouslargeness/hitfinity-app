"use strict";

// Phase 1 game test: choose a level, turn to the DJ, play, turn back, place, reveal.
// Nothing from YouTube is requested until someone taps a play button.

const STOP_EARLY_MS = 300; // The stop command goes out this long before the clip's end, so the sound ends inside it.
const TICK_MS = 50;
const SECOND_TAP_HINT_MS = 3000;
const NUDGES = [-1, -0.25, 0.25, 1];
const LEVEL_NAMES = { easy: "Easy", medium: "Medium", hard: "Hard" };
// Not songs. They only give the first placements something to sit between.
const PRACTICE_CARDS = ["1978-05-12", "1989-09-30", "1999-03-03"];
const main = document.getElementById("main");

let songs = load("testSongs") ?? []; // Pasted in on this phone and kept only here.
let game = load("testGame");
let audio = null;
let wakeLock = null;

// ---------- small helpers ----------

function load(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function save() {
  localStorage.setItem("testSongs", JSON.stringify(songs));
  if (game) localStorage.setItem("testGame", JSON.stringify(game));
  else localStorage.removeItem("testGame");
}

function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function show(name, html) {
  document.body.dataset.screen = name;
  main.innerHTML = html;
  window.scrollTo(0, 0);
}

function on(id, handler) {
  document.getElementById(id).addEventListener("click", handler);
}

function onAll(selector, handler) {
  main.querySelectorAll(selector).forEach((element) => element.addEventListener("click", () => handler(element)));
}

function sizeText() {
  const turned = screen.orientation ? `${screen.orientation.type} ${screen.orientation.angle}` : "unknown";
  return `${innerWidth} x ${innerHeight}, ${turned}${document.fullscreenElement ? ", full screen" : ""}`;
}

// Full screen plus an orientation lock is what stops the page flipping when the phone turns.
async function holdStill() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    await screen.orientation.lock(screen.orientation.type);
  } catch { /* The page may flip. The game still works. */ }
  keepAwake();
}

async function keepAwake() {
  if (wakeLock && !wakeLock.released) return;
  try {
    wakeLock = await navigator.wakeLock.request("screen");
  } catch { /* The screen may dim. The game still works. */ }
}

const active = () => game.players[game.active];
const dj = () => game.players[Rules.djFor(game.active, game.players.length)];
const nextPlayer = () => game.players[Rules.nextFor(game.active, game.players.length)];

function go(screenName) {
  game.screen = screenName;
  save();
  SCREENS[screenName]();
}

// ---------- setup ----------

const EXAMPLE = "link | 1987-06-12 | 48 | 82.5 | 141.5-154 | title | artist";

function setupScreen() {
  const text = songs.map((s) => [s.videoId, s.date, ...Rules.LEVELS.map((l) => `${s.clips[l].start}-${s.clips[l].end}`), s.title, s.artist].join(" | ")).join("\n");
  const names = game?.players.map((p) => p.name) ?? load("testNames") ?? ["Maya", "Sam", "Theo"];
  const installed = matchMedia("(display-mode: standalone)").matches || document.fullscreenElement;
  show("setup", `
    <h1>Game test</h1>
    ${installed ? "" : "<p><b>This is open in the browser, not as the installed app. Open it from its icon.</b></p>"}
    <label>Players, in turn order <input id="names" class="wide" autocomplete="off" value="${esc(names.join(", "))}"></label>
    <label>Test songs, one on each line <textarea id="songs" class="wide" rows="7" autocomplete="off" spellcheck="false" placeholder="${EXAMPLE}">${esc(text)}</textarea></label>
    <p id="problem" role="alert"></p>
    <button id="start" class="main">Start the game</button>
    <button id="tune">Check start points</button>
    <button id="song-pool">Song pool</button>
    <footer>
      <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>
      <a href="https://policies.google.com/privacy">Google Privacy Policy</a>
    </footer>`);

  function readForm() {
    const names = document.getElementById("names").value.split(",").map((n) => n.trim()).filter(Boolean);
    const parsed = Rules.parseSongs(document.getElementById("songs").value);
    const problems = [...parsed.problems];
    if (names.length < 2 || names.length > 8) problems.unshift("Type 2 to 8 player names with commas between them.");
    document.getElementById("problem").textContent = problems.join(" ");
    if (problems.length) return null;
    songs = parsed.songs;
    localStorage.setItem("testNames", JSON.stringify(names));
    game = null;
    save();
    return names;
  }
  on("start", () => {
    const names = readForm();
    if (!names) return;
    holdStill();
    game = {
      players: names.map((name) => ({ name, cards: PRACTICE_CARDS.map((date) => ({ date, practice: true })) })),
      active: 0, song: 0, level: null, gap: null, result: null, message: "", clips: [],
    };
    go("level");
  });
  on("song-pool", () => poolScreen());
  on("tune", () => { if (readForm()) tuneScreen(); });
}

// ---------- check start points ----------

function tuneScreen(message = "") {
  show("tune", `
    <h1>Check start points</h1>
    <p>Tap Listen to hear a clip. The buttons move its start by that many seconds.</p>
    <p role="alert">${esc(message)}</p>
    ${songs.map((song, i) => `<section><h2>Song ${i + 1}</h2>
      ${Rules.LEVELS.map((level) => `<div class="row"><b>${LEVEL_NAMES[level]}</b>
        <span class="time" id="time-${i}-${level}">${clipText(song.clips[level])}</span>
        <button data-listen="${i} ${level}">Listen</button>
        ${NUDGES.map((n) => nudgeButton(i, level, n)).join("")}</div>`).join("")}</section>`).join("")}
    <button id="done" class="main">Done</button>`);
  wireNudges();
  onAll("[data-listen]", (button) => {
    const [i, level] = button.dataset.listen.split(" ");
    holdStill();
    playClip(Number(i), level, (clip) => tuneScreen(clip.error ? `That didn't play: ${clip.error}.` : ""));
  });
  on("done", setupScreen);
}

function clipText(clip) {
  return `${clip.start} to ${clip.end} s`;
}

function nudgeButton(song, level, seconds) {
  return `<button data-nudge="${song} ${level} ${seconds}">${seconds > 0 ? "+" : "&minus;"}${Math.abs(seconds)}</button>`;
}

function wireNudges() {
  onAll("[data-nudge]", (button) => {
    const [i, level, seconds] = button.dataset.nudge.split(" ");
    const clips = songs[i].clips;
    clips[level] = Rules.nudge(clips[level], Number(seconds));
    document.getElementById(`time-${i}-${level}`).textContent = clipText(clips[level]);
    save();
  });
}

// ---------- the guesser chooses ----------

function timeline(cards) {
  return `<p class="timeline">${cards.map((card, i) => `<span>${Rules.cardDate(cards, i)}</span>`).join("")}</p>`;
}

function levelScreen() {
  show("level", `
    <h1>${esc(active().name)}, pick a clip</h1>
    <p>Song ${game.song + 1} of ${songs.length}. Your cards:</p>
    ${timeline(active().cards)}
    <div class="choices">${Rules.LEVELS.map((level) => `<button class="big" data-level="${level}">${LEVEL_NAMES[level]}</button>`).join("")}</div>
    <p>${esc(dj().name)} is the DJ. After you pick, turn the screen to them. Keep holding the phone.</p>`);
  onAll("[data-level]", (button) => {
    holdStill();
    game.level = button.dataset.level;
    game.message = "";
    go("turn");
  });
}

// ---------- the DJ plays ----------

function turnScreen() {
  const name = esc(dj().name);
  const lookAway = [...new Set([active().name, nextPlayer().name])].filter((n) => n !== dj().name).map(esc).join(" and ");
  show("turn", `
    <h1>Turn the screen to ${name}</h1>
    ${game.message ? `<p role="alert"><b>${esc(game.message)}</b></p>` : ""}
    <p>${esc(active().name)} picked ${LEVEL_NAMES[game.level]}. Don't pass the phone.</p>
    <button id="play" class="huge">I'm ${name}. Play it</button>
    <p>Only ${name} should tap this, because it shows the answer. ${lookAway} must not see the screen.</p>
    <button id="back">Pick a different clip</button>
    ${game.message ? '<button id="skip">Leave this song out</button>' : ""}`);
  on("play", () => {
    if (!document.fullscreenElement) holdStill(); // Only after the app was closed and reopened here.
    playClip(game.song, game.level, (clip) => {
      game.clips.push(clip);
      if (clip.completed) {
        chime();
        return go("place");
      }
      game.message = clip.error ? `That didn't play: ${clip.error}. Try it again.` : "The clip was cut short. Play it again.";
      go("turn");
    });
  });
  on("back", () => go("level"));
  if (game.message) on("skip", nextSong);
}

function loadYouTube() {
  if (window.YT?.Player) return Promise.resolve();
  return new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = resolve;
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = () => {
      script.remove();
      reject(new Error("youtube"));
    };
    document.head.append(script);
  });
}

// Shows the player, plays one clip, stops it, removes the player, then calls onEnd.
async function playClip(songIndex, level, onEnd) {
  const tappedAt = performance.now();
  audio ??= new AudioContext();
  audio.resume();

  const { videoId, clips } = songs[songIndex];
  const { start, end } = clips[level];
  const stopAfterMs = (end - start) * 1000 - STOP_EARLY_MS;
  const clip = {
    song: songIndex + 1, level, askedStart: start, askedEnd: end, playerShownMs: null, musicStartedMs: null,
    measuredStart: null, playedMs: 0, oneTap: true, autoplayBlocked: false, error: null,
    states: [], flips: [], endedBy: null, completed: false, titleAfter: null, answers: {},
  };

  show("player", `
    <div id="player-box"><div id="player"></div></div>
    <div id="player-text"><p id="note">Starting...</p><button id="stop">Stop now</button></div>`);
  const note = document.getElementById("note");
  const onFlip = () => clip.flips.push(sizeText());
  const onHide = () => { if (document.hidden) finish("screen closed"); };
  const onOffline = () => {
    clip.error = "the connection dropped";
    finish("error");
  };
  screen.orientation?.addEventListener("change", onFlip);
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("offline", onOffline);

  let player = null;
  let timer = null;
  let finished = false;

  async function finish(endedBy) {
    if (finished) return;
    finished = true;
    clip.endedBy = endedBy;
    // A clip counts once the song was heard, unless something outside the table cut it off.
    clip.completed = clip.musicStartedMs !== null && ["time", "stop button", "video ended"].includes(endedBy);
    clearInterval(timer);
    screen.orientation?.removeEventListener("change", onFlip);
    document.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("offline", onOffline);
    if (player?.stopVideo) {
      player.stopVideo();
      // Stop first, then remove. Wait briefly for YouTube to confirm.
      for (let i = 0; i < 10 && player.getPlayerState() === 1; i++) {
        await new Promise((r) => setTimeout(r, 25));
      }
      player.destroy();
    }
    document.getElementById("player-box").remove();
    clip.titleAfter = document.title === "Hitfinity" ? "clear" : "changed";
    onEnd(clip);
  }
  on("stop", () => finish("stop button"));

  try {
    await loadYouTube();
  } catch {
    clip.error = "could not reach YouTube";
    return finish("error");
  }
  if (finished) return;

  player = new YT.Player("player", {
    width: "100%",
    height: "100%",
    videoId,
    playerVars: { playsinline: 1, origin: location.origin },
    events: {
      onReady: () => {
        if (finished) return;
        clip.playerShownMs = Math.round(performance.now() - tappedAt);
        // This starts playing by itself, and takes fractions of a second.
        player.loadVideoById({ videoId, startSeconds: start });
        setTimeout(() => {
          if (!finished && clip.musicStartedMs === null && player.getPlayerState() !== 1) askForSecondTap();
        }, SECOND_TAP_HINT_MS);
      },
      onStateChange: (event) => {
        clip.states.push([Math.round(performance.now() - tappedAt), event.data]);
        if (event.data === 0) finish("video ended");
      },
      onAutoplayBlocked: () => {
        clip.autoplayBlocked = true;
        askForSecondTap();
      },
      onError: (event) => {
        clip.error = `YouTube error ${event.data}`;
        finish("error");
      },
    },
  });

  function askForSecondTap() {
    if (clip.musicStartedMs !== null) return;
    clip.oneTap = false;
    note.textContent = "If it isn't playing, tap YouTube's own play button.";
  }

  // The clock runs only while the song itself moves forward, so ads and buffering don't use up the clip.
  let last = performance.now();
  let first = null;
  timer = setInterval(() => {
    const now = performance.now();
    const elapsed = now - last;
    last = now;
    if (!player?.getPlayerState || player.getPlayerState() !== 1) return;
    const position = player.getCurrentTime();
    const inClip = position >= start - 3 && position <= end + 5;
    if (clip.musicStartedMs === null) {
      if (inClip && first && position > first.position) {
        // Work back from this reading to the moment the song began to move.
        const lag = Math.min((position - first.position) * 1000, now - first.at);
        clip.measuredStart = Number(first.position.toFixed(2));
        clip.musicStartedMs = Math.round(now - lag - tappedAt);
        clip.playedMs = lag;
        note.textContent = "Playing";
      } else if (inClip && !first) {
        first = { position, at: now };
      }
      return;
    }
    if (inClip) clip.playedMs += elapsed;
    if (clip.playedMs >= stopAfterMs || position >= end) finish("time");
  }, TICK_MS);
}

function chime() {
  if (!audio) return;
  [[784, 0], [1175, 0.18]].forEach(([frequency, delay]) => {
    const at = audio.currentTime + delay;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.exponentialRampToValueAtTime(0.4, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
    tone.connect(volume).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 1);
  });
}

// ---------- the guesser places ----------

function placeScreen() {
  const { cards } = active();
  const rows = [];
  for (let gap = 0; gap <= cards.length; gap++) {
    rows.push(`<button class="gap" data-gap="${gap}" aria-pressed="${gap === game.gap}">${Rules.gapText(cards, gap)}</button>`);
    if (gap < cards.length) rows.push(`<div class="card">${Rules.cardDate(cards, gap)}</div>`);
  }
  show("place", `
    <h1>${esc(active().name)}, where does it go?</h1>
    <p>Turn the phone back. Tap a spot, then drop it.</p>
    <div class="gaps">${rows.join("")}</div>
    <button id="drop" class="main" ${game.gap === null ? "disabled" : ""}>Drop it</button>
    <button id="again">Hear it again</button>
    ${game.level === "easy" ? "" : '<button id="easier">Easier clip</button>'}`);
  onAll("[data-gap]", (button) => {
    game.gap = Number(button.dataset.gap);
    save();
    main.querySelectorAll("[data-gap]").forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
    document.getElementById("drop").disabled = false;
  });
  const replay = (level) => {
    holdStill();
    game.level = level;
    game.message = "";
    go("turn");
  };
  on("again", () => replay(game.level));
  if (game.level !== "easy") on("easier", () => replay(Rules.LEVELS[Rules.LEVELS.indexOf(game.level) - 1]));
  on("drop", () => go("check"));
}

// ---------- the next player reveals ----------

function checkScreen() {
  show("check", `
    <h1>Pass the phone to ${esc(nextPlayer().name)}</h1>
    ${timeline(active().cards)}
    <p>${esc(active().name)} says it came out <b>${Rules.gapText(active().cards, game.gap)}</b>.</p>
    <button id="reveal" class="huge">I'm ${esc(nextPlayer().name)}. Reveal</button>
    <button id="undo">Undo, ${esc(active().name)} wants to move it</button>`);
  on("undo", () => go("place"));
  on("reveal", () => {
    const { date, title, artist } = songs[game.song];
    game.result = Rules.judge(active().cards, game.gap, date);
    if (game.result === "right") active().cards.splice(game.gap, 0, { date, title, artist });
    go("reveal");
  });
}

const RESULT_TEXT = {
  right: (name) => `${name} keeps it!`,
  wrong: () => "Wrong spot. Nobody gets it.",
  unsettled: () => "The known dates can't settle this one, so it is set aside.",
};

const QUESTIONS = [
  ["ad", "Did an ad appear or play?", ["No", "Yes"]],
  ["title", "Did the title show anywhere before the DJ's tap or after the chime?", ["No", "Yes"]],
  ["start", "Did it start in the right place?", ["Yes", "Too early", "Too late"]],
  ["sound", "Where did the sound come from?", ["Speaker", "Phone"]],
];

function revealScreen() {
  const song = songs[game.song];
  const clip = game.clips.findLast((c) => c.song === game.song + 1 && c.completed);
  const lastSong = game.song === songs.length - 1;
  show("reveal", `
    <h1>${esc(song.title)}</h1>
    <p>${esc(song.artist)}, <b>${Rules.dateText(song.date, true)}</b></p>
    <p><b>${esc(RESULT_TEXT[game.result](active().name))}</b></p>
    ${timeline(active().cards)}
    <h2>For the test</h2>
    ${QUESTIONS.map(([key, text, options]) => `<fieldset><legend>${text}</legend>
      ${options.map((o) => `<button data-key="${key}" aria-pressed="${clip.answers[key] === o}">${o}</button>`).join("")}</fieldset>`).join("")}
    <div class="row"><span>Move the ${LEVEL_NAMES[clip.level]} start:</span>
      <span class="time" id="time-${game.song}-${clip.level}">${clipText(song.clips[clip.level])}</span>
      ${NUDGES.map((n) => nudgeButton(game.song, clip.level, n)).join("")}</div>
    <button id="next" class="main">${lastSong ? "See the results" : `Start ${esc(nextPlayer().name)}'s turn`}</button>`);
  wireNudges();
  onAll("[data-key]", (button) => {
    clip.answers[button.dataset.key] = button.textContent;
    save();
    main.querySelectorAll(`[data-key="${button.dataset.key}"]`).forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
  });
  on("next", () => {
    game.active = Rules.nextFor(game.active, game.players.length);
    nextSong();
  });
}

function nextSong() {
  Object.assign(game, { song: game.song + 1, level: null, gap: null, result: null, message: "" });
  go(game.song < songs.length ? "level" : "results");
}

// ---------- results ----------

function resultLines() {
  const plays = game.clips.map((c) => {
    const off = c.measuredStart === null ? null : c.measuredStart - c.askedStart;
    const startText = off === null ? "never started" : `started ${off.toFixed(2)} s from the set point (${Math.abs(off) <= 0.5 ? "within" : "NOT within"} half a second)`;
    const answers = Object.entries(c.answers).map(([k, v]) => `${k}: ${v}`).join(", ") || "no answers";
    return `Song ${c.song} ${c.level}: ${startText}, played ${(c.playedMs / 1000).toFixed(1)} s, ` +
      `${c.oneTap ? "one tap" : "second tap needed"}, flips ${c.flips.length}, ended by ${c.endedBy}${c.error ? `, ${c.error}` : ""}\n   ${answers}`;
  });
  const points = songs.map((s, i) => `Song ${i + 1}: ${Rules.LEVELS.map((l) => `${l} ${s.clips[l].start}-${s.clips[l].end}`).join(", ")}`);
  return `Page size: ${sizeText()}\n\n${plays.join("\n")}\n\nStart points now\n${points.join("\n")}`;
}

function resultsScreen() {
  const text = resultLines();
  show("results", `<h1>Results</h1><p id="copied">Copy these and paste them to Claude.</p>
    <button id="copy" class="main">Copy results</button><button id="restart">Back to the start</button>
    <pre id="text"></pre>`);
  document.getElementById("text").textContent = text;
  on("restart", () => {
    game = null;
    save();
    setupScreen();
  });
  on("copy", async () => {
    const copied = await navigator.clipboard.writeText(`${text}\n\n${JSON.stringify(game.clips)}`).then(() => true, () => false);
    document.getElementById("copied").textContent = copied
      ? "Copied. Paste them to Claude."
      : "Could not copy. Take a screenshot of this page and send it to Claude.";
  });
}

const SCREENS = { level: levelScreen, turn: turnScreen, place: placeScreen, check: checkScreen, reveal: revealScreen, results: resultsScreen };

document.addEventListener("visibilitychange", () => { if (!document.hidden && game) keepAwake(); });
navigator.serviceWorker?.register("sw.js");
// A saved game reopens where it was. The player is never a saved screen, so a cut-off clip reopens on the turn screen.
if (game && SCREENS[game.screen]) SCREENS[game.screen]();
else setupScreen();
