"use strict";

// The leaderboard: a page of its own that anyone with its link can read. The key and the mailbox's address are after
// the # of the link, which browsers never send to the site. They must never be in this public code.
// The Mac fills the mailbox's "board" box (pool/board.py). Nothing here can change anything.

const main = document.getElementById("board");
const COLORS = ["#e9b44c", "#e9956f", "#8fc4bd", "#aebc6c", "#d3a1c2", "#93b0de", "#fff3dc", "#ff6a98", "#b3a5f0", "#7fd08a"];
const AGAIN_MS = 5 * 60_000; // Coming back to the page after this long reads it again.
let stats = null;
let readAt = 0;
let pictureUrl = null;

const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const { show, tally } = BoardStats;
const colorOf = (player) => COLORS[player.color % COLORS.length];
const up = (player) => esc(player.name.toUpperCase());
const and = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]);
const dayOf = (day) => new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(day.slice(0, 4) === String(new Date().getFullYear()) ? {} : { year: "numeric" }) });
const place = (n) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const seconds = (ms) => plural(Math.max(1, Math.round(ms / 1000)), "second");
// Only when this page was opened from the game on the phone, never for someone with the link.
const toGame = () => (sessionStorage.getItem("leaderboard") ? '<button class="back" data-game-app>Back to the game</button>' : "");
const nameButton = (player) => `<button class="name px" data-player="${esc(player.key)}" style="color:${colorOf(player)}">${up(player)}</button>`;

// ---------- reading the mailbox ----------

class Trouble extends Error {}

const utf8 = new TextEncoder();
const bytesOf = (text) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

// The same locks as in mailbox.js, but with the leaderboard's own secret, which opens nothing else.
async function keyFor(secret, use) {
  const raw = await crypto.subtle.importKey("raw", bytesOf(secret), "HKDF", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: utf8.encode(`hitfinity ${use}`) }, raw, 256);
}

async function readBoard() {
  const [, secret, host] = location.hash.match(/^#board=([\w-]{43})@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/) ?? [];
  if (!secret) throw new Trouble("This link is missing a piece. Ask for the whole link again, and open it without changing it.");
  const access = btoa(String.fromCharCode(...new Uint8Array(await keyFor(secret, "access")))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  let response;
  let bytes;
  try {
    response = await fetch(`https://${host}/board`, { headers: { Authorization: `Bearer ${access}` }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch {
    throw new Trouble("The scores can't be reached right now. Check your connection and try again.");
  }
  if (response.status === 404) return [];
  if (response.status === 401) throw new Trouble("This link doesn't work anymore. Ask for the new one.");
  if (!response.ok) throw new Trouble("The scores can't be reached right now. Try again in a few minutes.");
  try {
    const key = await crypto.subtle.importKey("raw", await keyFor(secret, "board"), "AES-GCM", false, ["decrypt"]);
    const text = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: utf8.encode("board") }, key, bytes.slice(12));
    const board = JSON.parse(new TextDecoder().decode(text));
    if (board.kind !== "board" || board.format !== 1) throw new Error("another format");
    return board.games;
  } catch {
    throw new Trouble("The scores couldn't be opened. Ask for the link again.");
  }
}

// ---------- the leaderboard ----------

const bar = (label, value, dark, more = "") => `<div class="row${more ? " decade" : ""}"><b>${label}</b><div class="track"><div class="fill${dark ? " dark" : ""}" style="width:${value * 100}%">${show(value)}</div></div>${more}</div>`;

function rankTable() {
  const row = ({ player, place: n }) => `<tr><td class="left px" style="color:${colorOf(player)}">${place(n).toUpperCase()}</td><th scope="row" class="left">${nameButton(player)}</th>
    <td class="px average" style="color:${colorOf(player)}">${show(player.average)}</td><td class="dim">${tally(player.turns)}</td></tr>`;
  const newer = (player) => `<tr><th scope="row" class="left">${nameButton(player)}</th><td class="px average" style="color:${colorOf(player)}">${show(player.average)}</td><td class="dim">${player.turns.length ? tally(player.turns) : "no guesses yet"}</td></tr>`;
  return `<section class="band ink" style="padding-top:24px">
    ${stats.ranked.length ? `<table><thead><tr><th class="left" style="width:18%">Rank</th><th class="left" style="width:34%">Player</th><th style="width:23%">Average</th><th style="width:25%">Right</th></tr></thead><tbody>${stats.ranked.map(row).join("")}</tbody></table>` : ""}
    <p class="dim">It works like a batting average: right guesses divided by all guesses. Two right out of three is .667.</p>
    ${stats.warming.length ? `<h3>Warming up: ranked after ${BoardStats.RANKED} guesses</h3><table><thead hidden><tr><th>Player</th><th>Average</th><th>Right</th></tr></thead><tbody>${stats.warming.map(newer).join("")}</tbody></table>` : ""}</section>`;
}

function stepsBand() {
  if (stats.steps.length < 2) return "";
  const harder = stats.steps.every((step, i, all) => !i || step.average < all[i - 1].average);
  return `<section class="band ochre"><h2>${harder ? "Every card makes it harder" : "By cards on the table"}</h2><p>The whole group's average, by how many cards were on the table.</p>
    <div class="rows">${stats.steps.map((step) => bar(step.label, step.average, true)).join("")}</div></section>`;
}

const TITLES = [
  { key: "clutch", name: "Clutch hitter", say: ({ player }) => `${show(BoardStats.average(player.clutch))} once anyone is within 2 cards of winning`, next: ({ player }) => show(BoardStats.average(player.clutch)), open: `Open. It takes ${BoardStats.CLUTCH} guesses once anyone is within 2 cards of winning.` },
  { key: "streak", name: "Longest streak", say: ({ value }) => `${value} right in a row in one game`, next: ({ value }) => value, open: "Open. It takes 2 right in a row." },
  { key: "best", name: "Best game", say: ({ player: { best } }) => `${tally(best)}${BoardStats.average(best) === 1 ? ", a perfect game" : ""}`, next: ({ player }) => tally(player.best), open: "Open. It takes 5 guesses in one game." },
  { key: "fastest", name: "Fastest guesser", say: ({ value }) => `${seconds(-value)} to place a song on a typical turn`, next: ({ value }) => seconds(-value), open: `Open. It takes ${BoardStats.TIMED} timed guesses.` },
];

function titlesBand() {
  const card = ({ key, name, say, next, open }) => {
    const rows = stats.titles[key];
    if (!rows.length) return `<div class="title"><h3>${name}</h3><p class="dim">${open}</p></div>`;
    const holders = rows.filter((row) => row.place === 1);
    const chasers = rows.filter((row) => row.place === holders.length + 1);
    return `<div class="title"><div class="px">${holders.map(({ player }) => `<span style="color:${colorOf(player)}">${up(player)}</span>`).join("<br>")}</div><h3>${name}</h3><p>${say(rows[0])}</p>
      ${chasers.length ? `<p class="dim">Next: ${chasers.length > 3 ? `${chasers.length} players` : and(chasers.map(({ player }) => esc(player.name)))}, ${next(chasers[0])}</p>` : ""}</div>`;
  };
  return `<section class="band teal"><h2>Titles to steal</h2>${TITLES.map(card).join("")}</section>`;
}

function decadesBand() {
  if (!stats.decades.length) return "";
  const enough = stats.decades.filter((row) => row.turns.length >= 8).sort((a, b) => a.average - b.average);
  const hardest = enough.length > 1 && enough[0].average < enough[1].average ? enough[0].decade : null;
  const holders = (row) => (!row.holders.length ? "OPEN" : row.holders.length > 2 ? `${row.holders.length} TIED` : row.holders.map(up).join("<br>"));
  return `<section class="band olive"><h2>Kings and queens of each decade</h2><p>Bars show the whole group's average.${hardest ? ` The ${hardest} are the hardest.` : ""}</p>
    <div class="rows">${stats.decades.map((row) => bar(row.decade, row.average, row.decade === hardest, `<span class="px">${holders(row)}</span>`)).join("")}</div>
    <p>The crown goes to the best average, with at least ${BoardStats.CROWN} right.</p></section>`;
}

const tallyIn = (game, i) => {
  const turns = game.turns.filter((turn) => turn.player === i && ["right", "wrong"].includes(turn.result));
  return { turns: turns.map((turn) => ({ right: turn.result === "right" })), known: game.turns.every((turn) => turn.player !== null && turn.result) };
};

function gamesBand() {
  const { games } = stats;
  const last = games.at(-1);
  const { turns, known } = tallyIn(last, last.winner);
  const winnerOf = (game) => (game.winner === null ? "Nobody" : esc(game.players[game.winner].name));
  const earlier = games.slice(0, -1).map((game, i) => ({ game, i })).reverse().slice(0, 10);
  return `<section class="band clay"><h2>Last game</h2><p>${dayOf(last.day)}, first to ${last.target}. <b>${winnerOf(last)} won${last.winner !== null && known ? `, going ${tally(turns)}` : ""}.</b></p>
    <button class="button" data-game="${games.length - 1}">See the picture</button>
    ${earlier.length ? `<h3>Earlier games</h3><div>${earlier.map(({ game, i }) => `<button class="game" data-game="${i}"><span>${dayOf(game.day)}, first to ${game.target}</span><b>${winnerOf(game)} won</b></button>`).join("")}</div>` : ""}
    <p>${plural(games.length, "game")}, ${plural(stats.players.length, "player")} and ${plural(stats.turns.length, "guess").replace(/guesss$/, "guesses")} so far.</p></section>`;
}

function boardView() {
  main.innerHTML = `<header class="band clay">${toGame()}<div class="brand">Hitfinity</div><h1>Leaderboard</h1></header><div class="stripes"></div>
    ${rankTable()}${stepsBand()}${titlesBand()}${decadesBand()}${gamesBand()}`;
}

// ---------- one player ----------

function playerView(key) {
  const player = stats.players.find((one) => one.key === key);
  if (!player) return boardView();
  const { turns } = player;
  const row = stats.ranked.find((one) => one.player === player);
  const holds = TITLES.filter(({ key: title }) => stats.titles[title].some((one) => one.player === player && one.place === 1)).map(({ name }) => name.toLowerCase());
  const crowns = stats.decades.filter((one) => one.holders.includes(player)).map((one) => one.decade);
  const about = [row ? `${place(row.place)} on the leaderboard` : `Warming up, ${plural(BoardStats.RANKED - turns.length, "guess").replace(/guesss$/, "guesses")} to go`,
    holds.length && `Titles: ${and(holds)}`, crowns.length && `Best of the ${and(crowns)}`].filter(Boolean);
  const ends = BoardStats.extremes(player);
  const fact = (value, text) => `<div><div class="px" style="color:${colorOf(player)}">${value}</div><p>${text}</p></div>`;
  const decades = stats.decades.map(({ decade }) => ({ decade, own: turns.filter((turn) => turn.decade === decade) })).filter(({ own }) => own.length);
  const size = Math.max(0, ...decades.map(({ own }) => own.length)) > 21 ? 14 : 24;
  const pairs = BoardStats.against(player, [...stats.ranked.map((one) => one.player), ...stats.warming]);
  main.innerHTML = `<header class="band" style="background:${colorOf(player)}"><button class="back" data-back>Leaderboard</button>
      <h1 class="px" style="font-size:min(66px, calc((100vw - 40px) / ${Math.max(1, player.name.length)}))">${up(player)}</h1>${about.map((line) => `<p><b>${line}</b></p>`).join("")}</header>
    <section class="band ink"><div class="stats">
      ${turns.length ? fact(show(player.average), "average") + fact(BoardStats.right(turns), `right out of ${turns.length}`) : ""}
      ${player.clutch.length ? fact(show(BoardStats.average(player.clutch)), `in the clutch, ${tally(player.clutch)}`) : ""}
      ${fact(player.wins, `${player.wins === 1 ? "win" : "wins"} in ${plural(player.games.length, "game")}`)}
      ${player.best ? fact(tally(player.best), "best game") : ""}${turns.length ? fact(player.streak, "right in a row, best streak") : ""}
      ${player.time === null ? "" : fact(`${Math.max(1, Math.round(player.time / 1000))}s`, "to place a song, typically")}</div></section>
    ${decades.length ? `<section class="band olive"><h2>${ends ? `Strong in the ${ends.strong}, shaky in the ${ends.shaky}` : "By decade"}</h2><p>Each square is one guess. Filled means right.</p>
      <div class="rows">${decades.map(({ decade, own }) => `<div class="row own"><b>${decade}</b><div class="squares" style="--size:${size}px" role="img" aria-label="${tally(own)}">${[...own].sort((a, b) => b.right - a.right).map((turn) => `<i${turn.right ? ' class="right"' : ""}></i>`).join("")}</div><span class="count">${tally(own)}</span></div>`).join("")}</div></section>` : ""}
    ${pairs.length ? `<section class="band ink"><h2>Head to head</h2><p class="dim">Who finished with more cards when they played in the same game.</p>
      <table><thead><tr><th class="left" style="width:37%">Against</th><th>Ahead</th><th>Behind</th><th>Tied</th></tr></thead><tbody>${pairs.map(({ other, ahead, behind, tied }) =>
        `<tr><th scope="row" class="left">${nameButton(other)}</th>${[ahead, behind, tied].map((n) => `<td class="px${n ? "" : " dim"}">${n}</td>`).join("")}</tr>`).join("")}</tbody></table></section>` : ""}`;
}

// ---------- the picture ----------

async function pictureView(index) {
  const game = stats.games[index];
  if (!game) return boardView();
  main.innerHTML = `<section class="band ochre message"><button class="back" data-back>Leaderboard</button><p id="drawing">Drawing the picture...</p></section>`;
  const tallies = game.players.map((_, i) => tallyIn(game, i));
  const byName = (name) => stats.players.find((one) => one.key === name.trim().toLocaleLowerCase("en"));
  const winner = game.winner === null ? null : byName(game.players[game.winner].name);
  const facts = [];
  if (game.winner !== null && tallies[game.winner].known && tallies[game.winner].turns.length) facts.push([show(BoardStats.average(tallies[game.winner].turns)), "average,", tally(tallies[game.winner].turns)]);
  if (index === stats.games.length - 1 && winner?.turns.length) facts.push([show(winner.average), "average over", "all games"]);
  const blob = await drawGame(game, (player) => (byName(player.name) ? colorOf(byName(player.name)) : "#fff8ea"), { day: dayOf(game.day), facts, tallies: tallies.map(({ turns, known }) => (known ? tally(turns) : "")) });
  if (!document.getElementById("drawing")) return; // Someone went back meanwhile.
  if (pictureUrl) URL.revokeObjectURL(pictureUrl);
  pictureUrl = URL.createObjectURL(blob);
  const file = new File([blob], `hitfinity-${game.day}.png`, { type: "image/png" });
  const canShare = navigator.canShare?.({ files: [file] });
  main.innerHTML = `<section class="band ochre message"><button class="back" data-back>Leaderboard</button>
    <img class="picture" src="${pictureUrl}" width="1080" height="1350" alt="${esc(`${game.winner === null ? "No winner" : `${game.players[game.winner].name} wins`}. ${game.players.map((player) => `${player.name} ${player.cards}`).join(", ")}`)}" style="height:auto">
    ${canShare ? '<button class="button" id="share">Send the picture</button>' : `<a class="button" id="save" href="${pictureUrl}" download="${file.name}" style="text-decoration:none">Save the picture</a>`}</section>`;
  document.getElementById("share")?.addEventListener("click", () => navigator.share({ files: [file] }).catch(() => {})); // Closing the share sheet isn't an error.
}

// ---------- moving around ----------

// The address never changes, so any link that is copied or shared opens the leaderboard itself.
function showView(view = history.state) {
  if (!stats) return;
  if (view?.player !== undefined) playerView(view.player);
  else if (view?.game !== undefined) pictureView(view.game);
  else boardView();
}

function go(view) {
  history.replaceState({ ...history.state, top: scrollY }, "");
  history.pushState({ ...view, inside: true }, "");
  showView();
  scrollTo(0, 0);
}

function messageView(title, text, again = true) {
  main.innerHTML = `<section class="band clay message">${toGame()}<div class="brand">Hitfinity</div><h1>${title}</h1><p>${esc(text)}</p>${again ? '<button class="button" id="again">Try again</button>' : ""}</section>`;
  document.getElementById("again")?.addEventListener("click", load);
}

async function load() {
  if (!stats) messageView("Leaderboard", "Getting the scores...", false);
  try {
    const games = await readBoard();
    readAt = Date.now();
    if (!games.length) {
      stats = null;
      return messageView("No games yet", "The leaderboard is on, but no scores have arrived. They show up here a few minutes after they reach the Mac.");
    }
    const top = scrollY;
    stats = BoardStats.read(games);
    showView();
    scrollTo(0, top);
  } catch (error) {
    if (stats && error instanceof Trouble) return; // What is on the screen is still good.
    messageView("No scores", error instanceof Trouble ? error.message : "Something went wrong with the scores. Try again in a few minutes.");
  }
}

main.addEventListener("click", ({ target }) => {
  const button = target.closest("button");
  if (!button) return;
  if (button.dataset.player !== undefined) go({ player: button.dataset.player });
  if (button.dataset.game !== undefined) go({ game: Number(button.dataset.game) });
  if (button.dataset.gameApp !== undefined) location.replace("./");
  if (button.dataset.back !== undefined) {
    history.replaceState(null, "");
    showView();
    scrollTo(0, 0);
  }
});
window.addEventListener("popstate", ({ state }) => { showView(state); scrollTo(0, state?.top ?? 0); });
window.addEventListener("hashchange", () => { stats = null; load(); }); // Another link was pasted in.
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - readAt > AGAIN_MS) load(); });
load();
