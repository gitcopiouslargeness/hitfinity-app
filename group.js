"use strict";

// A group: a household that plays on its own phones, with songs from someone else's Mac. A private link lets a phone in.
// All phones of a group share what was heard, the finished games and the leaderboard, through the group's own boxes in the
// mailbox. Each phone adds what the others don't have yet, so they can write in any order and nothing is lost.
// The Mac reads only "heard": song IDs and what was wrong with them. "games" holds names and results, and the mailbox
// doesn't give it to the Mac. Nothing here may say who runs the Mac, because this code is public.

const inGroup = () => Boolean(mailbox.link?.group);
const groupName = () => mailbox.state.name || "Your group";
const GROUP_KEYS = ["poolPack", "songLines", "heard", "games", "played", "artists", "flags", "reports", "labels", "hipHop", "lineAnswers", "linesPlayed", "game", "share",
  "poolSettings", "poolChanges", "poolSentThrough", "mailboxLink", "mailboxState", "setup"];

// ---------- adding up what the phones know ----------

// The newest entry for each ID, in the order they first came.
function newestById(...lists) {
  const all = new Map();
  for (const entry of lists.flat()) if (!all.has(entry.id) || entry.at > all.get(entry.id).at) all.set(entry.id, entry);
  return [...all.values()];
}
const inOrder = (list, key) => [...list].sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0));
const gamesOf = (...lists) => inOrder([...new Map(lists.flat().map((one) => [one.id, one])).values()], "ended_at");

// What each box holds: how this phone reads its own share, adds the others', and keeps the sum.
const GROUP_BOXES = {
  heard: {
    mine: () => ({ heard: load("heard") ?? [], reports: load("reports") ?? [] }),
    add: (a, b) => ({ heard: inOrder(newestById(a.heard, b.heard), "id"), reports: inOrder(newestById(a.reports, b.reports), "id") }),
    good: ({ heard, reports }) => [heard, reports].every((list) => Array.isArray(list) && list.every(({ id, at }) => typeof id === "string" && !Number.isNaN(Date.parse(at)))),
    keep: ({ heard, reports }) => {
      localStorage.setItem("heard", JSON.stringify(newestById(load("heard") ?? [], heard)));
      localStorage.setItem("reports", JSON.stringify(newestById(load("reports") ?? [], reports)));
    },
  },
  games: {
    mine: () => ({ games: load("games") ?? [] }),
    add: (a, b) => ({ games: gamesOf(a.games, b.games) }),
    good: ({ games }) => Array.isArray(games) && games.every(({ id, ended_at, players, turns }) => typeof id === "string" && typeof ended_at === "string" && Array.isArray(players) && Array.isArray(turns)),
    keep: ({ games }) => localStorage.setItem("games", JSON.stringify(gamesOf(load("games") ?? [], games))),
  },
};
const NOTHING = { heard: [], reports: [], games: [] };

async function swapGroupBox(box) {
  const { mine, add, good, keep } = GROUP_BOXES[box];
  const seen = (mailbox.state.boxes ??= {})[box] ??= { version: "", holds: "" }; // `holds` is a fingerprint of what the mailbox has.
  const printOf = async (content) => hexOf(await crypto.subtle.digest("SHA-256", utf8.encode(JSON.stringify(content))));
  const response = await askMailbox(`${box}?not=${seen.version}`);
  let theirs = null;
  if (response.status === 200) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    try {
      const content = JSON.parse(await unlockFrom(box, bytes));
      if (content.kind === box && good(content)) theirs = content;
    } catch { /* Damaged. This phone writes what it has over it. */ }
    seen.version = hexOf(bytes.slice(0, MAILBOX_NONCE));
    seen.holds = theirs ? await printOf(add(theirs, NOTHING)) : "";
  } else if (response.status === 404) {
    Object.assign(seen, { version: "", holds: "" });
  }
  if (gameGoing()) return false; // One was started while this was on its way.
  if (theirs) keep(theirs);
  const all = add(mine(), NOTHING);
  const print = await printOf(all);
  const empty = Object.values(all).every((list) => !list.length);
  if (print === seen.holds || empty) return false;
  const locked = await lockFor(box, JSON.stringify({ format: 1, kind: box, ...all }));
  await askMailbox(box, locked);
  Object.assign(seen, { version: hexOf(locked.slice(0, MAILBOX_NONCE)), holds: print });
  return true;
}

// ---------- the leaderboard ----------

// Only first names. Two people with the same one keep an initial. pool/board.py does the same on the Mac.
function firstNames(names) {
  const split = names.map((name) => name.trim().split(/\s+/).filter(Boolean)).map((words) => (words.length ? words : ["?"]));
  const short = split.map((words) => (words.length > 1 && /^\d+$/.test(words[1]) ? words.slice(0, 2).join(" ") : words[0]));
  return short.map((name, i) => (short.filter((other) => other === name).length > 1 && split[i].length > 1 && name === split[i][0] ? `${name} ${[...split[i][1]][0]}` : name));
}

// Every field is named here, so nothing new in a game can slip out.
function boardContent(games) {
  const two = (n) => String(n).padStart(2, "0");
  return { format: 1, kind: "board", games: inOrder(games, "started_at").map((one) => {
    const started = new Date(one.started_at ?? one.ended_at);
    const names = firstNames(one.players.map(({ name }) => name));
    return {
      day: `${started.getFullYear()}-${two(started.getMonth() + 1)}-${two(started.getDate())}`, target: one.target, winner: one.winner, extra: one.extra,
      players: one.players.map(({ cards, left }, i) => ({ name: names[i], cards: cards.length, ...(left && { left: true }) })),
      turns: one.turns.map(({ player, date, result, extra, took_ms, ball }) => ({
        player, decade: date ? `${date.slice(0, 3)}0s` : null, result, extra, ...(took_ms != null && { took_ms }), ...(ball != null && { ball }),
      })),
    };
  }) };
}

// It has a key of its own, made from the group's. That key can't be turned back into the group's.
async function sendGroupBoard() {
  const games = load("games") ?? [];
  const text = JSON.stringify(boardContent(games));
  const print = hexOf(await crypto.subtle.digest("SHA-256", utf8.encode(text)));
  if (!games.length || mailbox.state.board === print) return;
  const secret = toBase64url(await mailboxKey("board secret"));
  const reader = hexOf(await crypto.subtle.digest("SHA-256", utf8.encode(toBase64url(await mailboxKey("access", secret)))));
  await askMailbox(`board?reader=${reader}`, await lockFor("board", text, secret));
  Object.assign(mailbox.state, { board: print, leaderboard: `${secret}@${mailbox.link.host}` });
}

// ---------- swapping ----------

async function syncGroup() {
  const { state } = mailbox;
  await swapGroupBox("heard"); // First, so that no song another phone heard is dealt here.
  await swapGroupBox("games");
  await sendGroupBoard();
  await receiveByMailbox();
  state.checkedAt = new Date().toISOString();
  // A phone that is new to the group learns which artists were heard, so that they come back later.
  const known = load("artists") ?? {};
  const titles = load("played") ?? {};
  for (const { id, at } of load("heard") ?? []) {
    if (!titles[id]) continue;
    const key = artistKey(PoolRules.readSong(titles[id]));
    if (!(known[key] >= at)) known[key] = at;
  }
  localStorage.setItem("artists", JSON.stringify(known));
}

// ---------- joining and leaving ----------

const invitationIn = (text) => {
  const [, secret, host] = text.match(/#join=([\w-]{43})@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/) ?? [];
  return secret ? { secret, host, group: true } : null;
};
// A phone with nothing of its own yet. Only there does the home screen offer to paste an invitation.
const isNewPhone = () => !mailbox.link && !(pool.pack && !pool.pack.test) && !load("heard")?.length;
const invitation = () => `${new URL("./", location.href).href}#join=${mailbox.link.secret}@${mailbox.link.host}`;
// Only an iPhone or iPad has this, and there the app on the home screen can't see what the browser kept.
const inAppleBrowser = () => navigator.standalone === false;

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Copying didn't work";
  }
}

// A phone that already has its own songs and games never mixes them with a group's.
function askToJoin(link) {
  const close = { "join-no": () => dialog.close() };
  if (inGroup() && mailbox.link.secret === link.secret && mailbox.link.host === link.host) return groupDialog("This phone is in the group already.");
  if (!isNewPhone()) {
    return openDialog(`<h1>This phone is taken</h1><p>${inGroup() ? `It plays with ${esc(groupName())}. To join another group, first leave that one, under Song pool, Your group.` : "It has its own songs and games, which don't mix with a group's. Open the invitation on another phone."}</p>
      <button id="join-no" class="ink wide">OK</button>`, close);
  }
  const text = `${new URL("./", location.href).href}#join=${link.secret}@${link.host}`;
  openDialog(`<h1>You're invited</h1>
    <p>Hitfinity is a music game for 2 to 10 people around one phone. Songs play through YouTube. Join, and this phone gets its songs by itself.</p>
    ${inAppleBrowser() ? `<p><b>On an iPhone, do this first:</b> copy the invitation, tap Share, then Add to Home Screen. Open Hitfinity from there, tap "I have an invitation" and paste it. Otherwise the phone may forget your games.</p>
      <button id="join-copy" class="ink wide">Copy the invitation</button>` : ""}
    <p>Everyone in your group shares the names, scores and heard songs, and all of it is locked on the way. The computer that makes the songs gets only which ones you played. <a href="privacy.html" target="_blank" rel="noopener">What happens with your data</a></p>
    <p>The songs come from ${esc(link.host)}. Join only if you know who sent this.</p>
    <button id="join-yes" class="${inAppleBrowser() ? "" : "ink "}wide">${inAppleBrowser() ? "Join in this browser anyway" : "Join"}</button><button id="join-no" class="wide">Not now</button>`, {
    "join-yes": () => {
      mailbox.link = link;
      mailbox.state = {};
      saveMailbox();
      groupDialog(gameGoing() ? "You're in. The songs come after this game." : "You're in. The songs are on their way.");
      syncSoon(0);
    },
    ...(inAppleBrowser() && { "join-copy": ({ currentTarget }) => copyText(text, currentTarget) }),
    ...close,
  });
}

function inviteDialog(message = "") {
  openDialog(`<h1>I have an invitation</h1><p>Paste the whole link that someone sent you.</p>
    <input id="invite-link" aria-label="Invitation link" placeholder="Invitation link" autocomplete="off">
    <p role="status">${esc(message)}</p>
    <button id="invite-go" class="ink wide">Go on</button><button id="invite-close" class="wide">Close</button>`, {
    "invite-go": () => {
      const link = invitationIn(document.getElementById("invite-link").value.trim());
      if (link) askToJoin(link);
      else inviteDialog("That isn't a whole invitation link. Copy it again from the message.");
    },
    "invite-close": () => dialog.close(),
  });
}

// What a group sees instead of "Swap with Mac".
function groupDialog(message = "") {
  const { problem, checkedAt } = mailbox.state;
  const lines = [
    problem,
    gameGoing() && "New songs wait until this game is over.",
    checkedAt ? `Last checked ${mailboxTime(checkedAt)}.` : "Not checked yet.",
    pool.pack && !pool.pack.test ? `${plural(loadedCount(), "song")} nobody in the group has heard.` : "No songs yet.",
  ].filter(Boolean);
  openDialog(`<h1>${esc(groupName())}</h1>
    <p role="status"><b>${esc(message)}</b></p>
    <div id="mailbox-status">${lines.map((line) => `<p>${esc(line)}</p>`).join("")}</div>
    <p>To play on another phone too, send it the same invitation. All your phones share the songs you've heard and the leaderboard.</p>
    <div class="buttons"><button id="check-now" class="ink">Check now</button><button id="group-copy">Copy the invitation</button></div>
    <p><a href="privacy.html" target="_blank" rel="noopener">What happens with your data</a></p>
    <button id="group-leave" class="wide">Leave the group</button><button id="swap-done" class="wide">Done</button>`, {
    "check-now": async () => { await syncMailbox(); if (document.getElementById("group-leave")) groupDialog(); },
    "group-copy": ({ currentTarget }) => copyText(invitation(), currentTarget),
    "group-leave": askToLeave,
    "swap-done": () => dialog.close(),
  });
}

function askToLeave() {
  openDialog(`<h1>Leave ${esc(groupName())}?</h1>
    <p>This phone forgets the group's songs, games and names, and any game you're in. The group's other phones keep theirs. With the same invitation you can come back, and get everything back that was sent.</p>
    <button id="leave-yes" class="ink wide">Leave</button><button id="leave-no" class="wide">Stay</button>`, {
    "leave-yes": () => {
      clearTimeout(mailbox.timer);
      mailbox.link = null; // A swap that is still going keeps nothing after this.
      for (const key of GROUP_KEYS) localStorage.removeItem(key);
      location.reload();
    },
    "leave-no": () => groupDialog(),
  });
}
