"use strict";

// Song lines: the sung lines about winning. The game offers one when it is over, and never during play, when a song would
// sound like the next turn. Steve listens to them here first, and the game plays only those that Steve said fit.
// They come from the Mac in the songs file, from songs already played or kept for this alone. The app never names a
// song, but YouTube's own player does.

const songLines = () => (load("songLines") ?? []).map(PoolRules.readSong).filter(({ moment }) => moment === "win");
const lineAnswers = () => new Map((load("lineAnswers") ?? []).map((entry) => [entry.key, entry.fits]));

// The line for the end of this game: one that fits (a group gets only those), heard longest ago. Nothing once the game has played its line.
function winningLine() {
  if (game.line) return null;
  const answers = lineAnswers();
  const played = load("linesPlayed") ?? {};
  return songLines().filter(({ key }) => inGroup() || answers.get(key) === true)
    .sort((a, b) => (played[a.key] ?? "").localeCompare(played[b.key] ?? ""))[0] ?? null;
}

// It plays inside the pixel television, unless that would be smaller on this screen than YouTube allows.
function playWinningLine(line, back) {
  const tv = document.getElementById("tv");
  const { width, height } = tv.getBoundingClientRect();
  const inside = Math.min(width, height) >= LEAST_PLAYER;
  if (inside) { // The player has to be stopped before it is taken away, so the only way on is Stop.
    document.querySelectorAll(".menu").forEach((button) => (button.disabled = true));
    document.getElementById("new").outerHTML = document.getElementById("new").outerHTML.replace('id="new"', 'id="stop"').replace("New game", "Stop").replace('disabled=""', "");
    const note = document.getElementById("credits-target"); // Where the player says how it is going.
    note.id = "note";
    note.textContent = "Starting...";
  }
  playClip(line.video_id, line, ({ started, error }) => {
    if (started) {
      game.line = line.key;
      save();
      localStorage.setItem("linesPlayed", JSON.stringify({ ...load("linesPlayed"), [line.key]: new Date().toISOString() }));
    }
    if (tv.isConnected || document.body.dataset.screen === "player") back(error && !started ? `It didn't play: ${error}.` : "");
  }, { stopEarlyMs: 0, host: inside ? tv : null });
}

function setLine(key, fits) {
  const at = new Date().toISOString();
  localStorage.setItem("lineAnswers", JSON.stringify([...(load("lineAnswers") ?? []).filter((entry) => entry.key !== key), { key, fits, at }]));
  syncSoon();
}

function linesScreen(at = null, message = "") {
  const lines = songLines();
  const answers = lineAnswers();
  at ??= Math.max(0, lines.findIndex(({ key }) => typeof answers.get(key) !== "boolean")); // The first one without an answer.
  const line = lines[Math.min(at, lines.length - 1)];
  if (!line) return poolHomeScreen();
  const count = (fits) => lines.filter(({ key }) => (answers.get(key) ?? null) === fits).length;
  const again = () => linesScreen(at, message);
  const tally = `Line ${at + 1} of ${lines.length}. ${count(true)} fit, ${count(false)} don't, ${count(null)} to go.`;
  if (screenFit.tall) show("lines", tallLines({ tally, message, answer: answers.get(line.key), first: !at, last: at >= lines.length - 1 }), again);
  else show("lines", `<div id="pool">
    <h1 style="${box(28, 28, 795, 70)}font-size:56px">The win</h1>
    <p style="${box(28, 108, 795, 36)}font-size:24px">Someone has won. The game plays only the lines you say fit.</p>
    <p style="${box(28, 146, 795, 32)}font-size:20px">${tally}</p>
    <button id="line-play" class="ink big" style="${box(28, 204, 795, 170)}font-size:48px">Play the line</button>
    <p id="line-note" role="status" style="${box(28, 384, 795, 32)}font-size:20px">${esc(message)}</p>
    <button id="line-yes" class="big" aria-pressed="${answers.get(line.key) === true}" style="${box(28, 426, 390, 130)}">It fits</button>
    <button id="line-no" class="big" aria-pressed="${answers.get(line.key) === false}" style="${box(433, 426, 390, 130)}">Doesn't fit</button>
    <button id="line-back" class="big" ${at ? "" : "disabled"} style="${box(28, 576, 390, 90)}">Back</button>
    <button id="line-next" class="big" ${at < lines.length - 1 ? "" : "disabled"} style="${box(433, 576, 390, 90)}">Next</button>
    <button id="lines-done" class="ink big" style="${box(28, 686, 795, 88)}">Done</button>
  </div>`, again);
  on("line-play", () => playClip(line.video_id, line, ({ error }) => linesScreen(at, error ? `It didn't play: ${error}. Try again, or go on to the next one.` : ""), { stopEarlyMs: 0 }));
  for (const [id, fits] of [["line-yes", true], ["line-no", false]]) {
    on(id, () => { setLine(line.key, answers.get(line.key) === fits ? null : fits); linesScreen(at); }); // Tapping it again takes it back.
  }
  on("line-back", () => linesScreen(at - 1));
  on("line-next", () => linesScreen(at + 1));
  on("lines-done", () => poolHomeScreen());
}
