"use strict";

// Song lines: the sung lines that fit a tie, match point, last licks or the win. For now Steve only listens to them here
// and says which ones fit. The game doesn't play them yet. They come from the Mac in the songs file, only from songs
// already played. This page never names a song, but YouTube's own player does.

const MOMENTS = {
  tie: ["A tie", "The players are tied, and extra rounds begin."],
  match_point: ["Match point", "The next player is one card from winning."],
  last_licks: ["Last licks", "Someone reached the number, and the others get one last turn."],
  win: ["The win", "The game is over, and someone has won."],
};

const songLines = () => (load("songLines") ?? []).map(PoolRules.readSong);

function setLine(key, fits) {
  const at = new Date().toISOString();
  localStorage.setItem("lineAnswers", JSON.stringify([...(load("lineAnswers") ?? []).filter((entry) => entry.key !== key), { key, fits, at }]));
  syncSoon();
}

function linesScreen(at = 0, message = "") {
  const lines = songLines();
  const line = lines[Math.min(at, lines.length - 1)];
  if (!line) return poolHomeScreen();
  const answers = new Map((load("lineAnswers") ?? []).map((entry) => [entry.key, entry.fits]));
  const count = (fits) => lines.filter(({ key }) => (answers.get(key) ?? null) === fits).length;
  const [name, what] = MOMENTS[line.moment];
  show("lines", `<div id="pool">
    <h1 style="${box(28, 28, 795, 70)}font-size:56px">${name}</h1>
    <p style="${box(28, 108, 795, 36)}font-size:24px">${what}</p>
    <p style="${box(28, 146, 795, 32)}font-size:20px">Line ${at + 1} of ${lines.length}. ${count(true)} fit, ${count(false)} don't, ${count(null)} to go.</p>
    <button id="line-play" class="ink big" style="${box(28, 204, 795, 170)}font-size:48px">Play the line</button>
    <p id="line-note" role="status" style="${box(28, 384, 795, 32)}font-size:20px">${esc(message)}</p>
    <button id="line-yes" class="big" aria-pressed="${answers.get(line.key) === true}" style="${box(28, 426, 390, 130)}">It fits</button>
    <button id="line-no" class="big" aria-pressed="${answers.get(line.key) === false}" style="${box(433, 426, 390, 130)}">Doesn't fit</button>
    <button id="line-back" class="big" ${at ? "" : "disabled"} style="${box(28, 576, 390, 90)}">Back</button>
    <button id="line-next" class="big" ${at < lines.length - 1 ? "" : "disabled"} style="${box(433, 576, 390, 90)}">Next</button>
    <button id="lines-done" class="ink big" style="${box(28, 686, 795, 88)}">Done</button>
  </div>`);
  on("line-play", () => playClip(line.video_id, line, ({ error }) => linesScreen(at, error ? `It didn't play: ${error}. Try again, or go on to the next one.` : ""), 0));
  for (const [id, fits] of [["line-yes", true], ["line-no", false]]) {
    on(id, () => { setLine(line.key, answers.get(line.key) === fits ? null : fits); linesScreen(at); }); // Tapping it again takes it back.
  }
  on("line-back", () => linesScreen(at - 1));
  on("line-next", () => linesScreen(at + 1));
  on("lines-done", () => poolHomeScreen());
}
