"use strict";

// A player's own years, on their own phone. They scan the code on the game phone (share.js) and tap their name.
// It only shows what the mailbox holds: names and the dates of cards already won. It can't change anything.

const main = document.getElementById("years");
const EVERY_MS = 15_000; // While the page is open. Ten phones for a whole night stay far below what the free plan allows.
const LOST_MS = 60_000; // A connection that is gone for a moment isn't worth a word.
const NAME_KEY = "yearsName"; // Kept on this phone, so the next game knows whose phone it is.
let table = null;
let version = "";
let readAt = 0;
let busy = false;
let fresh = null; // The date of the card that was just won.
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

function yearsView(note) {
  const { name, dates, left } = mine();
  const toGo = Math.max(0, table.target - dates.length);
  const standing = table.over || left || !toGo ? plural(dates.length, "card") : `${plural(dates.length, "card")}, ${toGo} to go`;
  const text = table.over ? "This game is over. The next one shows up here by itself." : left ? "You left this game." : `First to ${table.target} wins.`;
  draw(`<h1>${esc(name)}</h1><p class="standing" role="status">${standing}</p><p>${text}</p>
    ${note ? `<p class="note">${note}</p>` : ""}
    ${dates.length ? `<ol>${dates.map((date) => `<li class="${date === fresh ? "new" : ""}">${Rules.yearOf(date)}<small>${Rules.monthDay(date) || "&nbsp;"}</small></li>`).join("")}</ol>` : '<p class="note">Spin for your starting year on the game phone. It shows up here after that.</p>'}
    <button class="quiet" id="not-me">Not ${esc(name)}?</button>`);
}

function show(note = "") {
  if (mine()) yearsView(note);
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
  }
  if (["ok", "same"].includes(status)) readAt = Date.now();
  if (table) {
    const ended = status === "empty" || status === "refused";
    const lost = !["ok", "same"].includes(status) && Date.now() - readAt > LOST_MS;
    return show(ended ? "This code has run out. For a new game, scan the new one on the game phone." : lost ? "No connection right now. New years show up once it's back." : "");
  }
  if (status === "no connection" || status === "trouble") return messageView("No connection", "It keeps trying. Your years show up once it works.");
  messageView("This code has run out", "Each code works for one night. Tap \"Years on your phone\" on the game phone and scan the new one.");
}

main.addEventListener("click", ({ target }) => {
  const button = target.closest("button");
  if (!button) return;
  fresh = null;
  if (button.id === "not-me") {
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

const start = () => { table = null; version = ""; drawn = ""; messageView("Your years", "Getting them..."); look(); };
window.addEventListener("hashchange", start); // Another code was scanned.
document.addEventListener("visibilitychange", () => { if (!document.hidden) look(); });
setInterval(() => { if (!document.hidden) look(); }, EVERY_MS);
start();
