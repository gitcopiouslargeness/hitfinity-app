"use strict";

// A player's own years, won songs and results, on their own phone. They scan the code on the game phone (share.js) and tap
// their name. It only shows what the mailbox holds, all of which the table has seen. It can't change anything.

const main = document.getElementById("years");
const EVERY_MS = 15_000; // While the page is open. Ten phones for a whole night stay far below what the free plan allows.
const LOST_MS = 60_000; // A connection that is gone for a moment isn't worth a word.
const NAME_KEY = "yearsName"; // Kept on this phone, so the next game knows whose phone it is.
const LAST_KEY = "yearsLast"; // What this code showed last, so the songs can still be looked up after the code has run out.
let table = null;
let version = "";
let readAt = 0;
let busy = false;
let fresh = null; // The date of the card that was just won.
let everyone = false; // Whether everyone's years are showing instead of their own.
let me = JSON.parse(localStorage.getItem(NAME_KEY)); // name, and which one of the players with that name.

const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const named = (name, players = table.players) => players.filter((player) => player.name === name);
const mine = (players) => (me ? named(me.name, players)[me.nth] : null);

// The page is drawn again only when something changed, so a tap never lands on a button that just moved.
let drawn = "";
function draw(html) {
  if (html !== drawn) main.innerHTML = drawn = html;
}

const messageView = (title, text) => draw(`<h1>${title}</h1><p role="status">${text}</p>`);

function namesView() {
  draw(`<h1>Who are you?</h1><p>Tap your name to see your years.</p>
    <div class="names">${table.players.map(({ name }, i) => `<button data-player="${i}">${esc(name)}</button>`).join("")}</div>`);
}

const listNames = (names) => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

// Everyone who still plays, most cards first, then those who left. How many each one needs, as on the game phone.
function raceHtml(over) {
  const own = mine();
  const rows = [...table.players].sort((a, b) => a.left - b.left || b.dates.length - a.dates.length);
  const text = ({ dates, left }) => (left ? `${plural(dates.length, "card")}, left` : standingOf(dates.length, over));
  return `<h2>The race</h2>${over ? "" : raceNews()}<ul class="race">${rows.map((player) => `<li class="${player === own ? "me" : ""}">
    <div><b>${esc(player.name)}${player === own ? " (you)" : ""}</b><span>${text(player)}</span></div>
    <progress max="${table.target}" value="${Math.min(table.target, player.dates.length)}" aria-hidden="true"></progress></li>`).join("")}</ul>`;
}

function raceNews() {
  const here = table.players.filter((player) => !player.left);
  const most = Math.max(...here.map((player) => player.dates.length));
  const leaders = here.filter((player) => player.dates.length === most);
  if (most < table.target - 1) return "";
  const names = listNames(leaders.map((player) => (player === mine() ? "you" : esc(player.name))));
  const Names = names[0].toUpperCase() + names.slice(1);
  const one = leaders.length === 1 && leaders[0] !== mine();
  return `<p class="alert">${most < table.target ? `<b>Match point!</b> ${Names} ${one ? "needs" : "need"} one more card.`
    : `<b>${Names} ${one ? "has" : "have"} ${plural(most, "card")}.</b> The round gets finished first.`}</p>`;
}

// The decade with the best average, then the most right guesses. One lucky guess doesn't make a decade.
function bestDecade(guesses) {
  const rows = [...new Set(guesses.map((guess) => guess.decade).filter(Boolean))].map((decade) => ({ decade, own: guesses.filter((guess) => guess.decade === decade) }));
  return rows.filter(({ own }) => BoardStats.right(own) >= 2).sort((a, b) => BoardStats.average(b.own) - BoardStats.average(a.own) || b.own.length - a.own.length)[0] ?? null;
}

function cardHtml({ guesses = [] }) {
  if (!guesses.length) return "";
  const best = bestDecade(guesses);
  const streak = BoardStats.streak(guesses);
  const stat = (name, value, small) => `<div><dt>${name}</dt><dd>${value}<small>${small}</small></dd></div>`;
  return `<h2>Your night</h2><dl>
    ${stat("Average", BoardStats.show(BoardStats.average(guesses)), BoardStats.tally(guesses))}
    ${stat("Best decade", best ? best.decade : "None yet", best ? BoardStats.tally(best.own) : "2 right to get one")}
    ${stat("Best streak", streak, "right in a row")}</dl>`;
}

// A search, so nothing of YouTube's has to be sent here.
const findLink = ({ title, artist }) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${artist} ${title}`)}`;

function songsHtml({ songs = [] }) {
  if (!songs.length) return "";
  return `<h2>Songs you won tonight</h2><ul class="songs">${[...songs].reverse().map((song) => `<li><div><b>${esc(song.title)}</b><span>${esc(song.artist)}, ${Rules.yearOf(song.date)}</span></div>
    <a href="${esc(findLink(song))}" target="_blank" rel="noopener" aria-label="Find ${esc(song.title)} on YouTube">Find on YouTube</a></li>`).join("")}</ul>`;
}

const standingOf = (cards, over) => plural(cards, "card") + (over || cards >= table.target ? "" : `, ${table.target - cards} to go`);

const yearsHtml = (dates, isNew = () => false) => dates.map((date) => `<li class="${isNew(date) ? "new" : ""}">${Rules.yearOf(date)}<small>${Rules.monthDay(date) || "&nbsp;"}</small></li>`).join("");

function everyoneView(note) {
  draw(`<h1>Everyone's years</h1>${note ? `<p class="note">${note}</p>` : ""}
    <button id="own">Back to my years</button>
    ${table.players.map((player) => `<section><h2>${esc(player.name)}${player === mine() ? " (you)" : ""}</h2><p>${plural(player.dates.length, "card")}${player.left ? ", left" : ""}</p>
      <ol class="small">${yearsHtml(player.dates)}</ol></section>`).join("")}`);
}

// Someone's first game shows only years, so there isn't too much to take in. The rest comes once they have finished one.
function yearsView(note, ended) {
  const { name, dates, left, played } = mine();
  const over = table.over || ended;
  const text = ended ? "" : table.over ? "This game is over. The next one shows up here by itself." : left ? "You left this game." : `First to ${table.target} wins.`;
  draw(`<h1>${esc(name)}</h1><p class="standing" role="status">${standingOf(dates.length, over || left)}</p>${text && `<p>${text}</p>`}
    ${note ? `<p class="note">${note}</p>` : ""}
    ${dates.length ? `<ol>${yearsHtml(dates, (date) => date === fresh)}</ol>` : '<p class="note">Spin for your starting year on the game phone. It shows up here after that.</p>'}
    <button id="everyone">See everyone's years</button>
    ${played ? raceHtml(over) + cardHtml(mine()) + songsHtml(mine()) : ""}
    <button class="quiet" id="not-me">Not ${esc(name)}?</button>`);
}

function show(note = "", ended = false) {
  if (mine()) (everyone ? everyoneView : yearsView)(note, ended);
  else namesView();
}

// The one card that was added since the last look, if the others are still the same.
function justWon(before, now) {
  if (!before?.length || !now || now.length !== before.length + 1) return null;
  const at = now.findIndex((date, i) => date !== before[i]);
  return JSON.stringify(now.filter((_, i) => i !== at)) === JSON.stringify(before) ? now[at] : null;
}

async function look() {
  const link = BoxReader.linkIn(location.hash, "table");
  if (!link) return messageView("That link is missing a piece", "Scan the code on the game phone again.");
  if (busy) return;
  busy = true;
  const { status, content, version: newest } = await BoxReader.read(link, "table", version);
  busy = false;
  if (status === "ok" && content.format === 1) {
    if (table) fresh = justWon(mine()?.dates, mine(content.players)?.dates);
    table = content;
    version = newest;
    localStorage.setItem(LAST_KEY, JSON.stringify({ code: location.hash, table }));
  }
  if (["ok", "same"].includes(status)) readAt = Date.now();
  if (table) {
    const ended = status === "empty" || status === "refused";
    const lost = !["ok", "same"].includes(status) && Date.now() - readAt > LOST_MS;
    return show(ended ? "This code has run out. For a new game, scan the new one on the game phone." : lost ? "No connection right now. New years show up once it's back." : "", ended);
  }
  if (status === "no connection" || status === "trouble") return messageView("No connection", "It keeps trying. Your years show up once it works.");
  messageView("This code has run out", "Each code works for one night. Tap \"Years on your phone\" on the game phone and scan the new one.");
}

main.addEventListener("click", ({ target }) => {
  const button = target.closest("button");
  if (!button) return;
  fresh = null;
  if (["everyone", "own"].includes(button.id)) {
    everyone = button.id === "everyone";
  } else if (button.id === "not-me") {
    me = null;
    localStorage.removeItem(NAME_KEY);
  } else {
    const player = table.players[button.dataset.player];
    me = { name: player.name, nth: named(player.name).indexOf(player) };
    localStorage.setItem(NAME_KEY, JSON.stringify(me));
  }
  show();
  scrollTo(0, 0);
});

function start() {
  const last = JSON.parse(localStorage.getItem(LAST_KEY));
  table = last?.code === location.hash ? last.table : null;
  version = drawn = "";
  if (table) show();
  else messageView("Your years", "Getting them...");
  look();
}

window.addEventListener("hashchange", start); // Another code was scanned.
document.addEventListener("visibilitychange", () => { if (!document.hidden) look(); });
setInterval(() => { if (!document.hidden) look(); }, EVERY_MS);
start();
