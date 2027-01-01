"use strict";

// Swaps with the Mac by itself, through a mailbox that only holds locked files. The key and the address come from a
// code on the Mac's screen and stay on this phone. They must never be in this public code.
// It works only between games, and nothing in a game waits for it. pool/mailbox.py does the same on the Mac.

const mailbox = {
  link: load("mailboxLink"), // { host, secret }, once the phone is connected. With group: true it is a group's phone (group.js).
  state: load("mailboxState") ?? {}, // sent: a fingerprint, sentAt, readAt: which file the Mac has read, seen: the last songs version, leaderboard: the key to its page, problem
  busy: false,
  timer: null,
};
const MAILBOX_NONCE = 12; // The first bytes of each file. They are never used twice, so they also serve as its version.
const MAILBOX_EVERY = 2 * 60_000; // While the app is open and no game is going.
const BOARD_KEY = /^[\w-]{43}@[a-z0-9-]+(\.[a-z0-9-]+)+$/; // The Mac sends it only while the leaderboard is on.
const PAUSED_GAME_MS = 12 * 3600_000; // A game left alone this long no longer holds new songs back.

function saveMailbox() {
  if (mailbox.link) localStorage.setItem("mailboxLink", JSON.stringify(mailbox.link));
  else localStorage.removeItem("mailboxLink");
  localStorage.setItem("mailboxState", JSON.stringify(mailbox.state));
}

// ---------- locking ----------

const utf8 = new TextEncoder();
const hexOf = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
const fromBase64url = (text) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const toBase64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// One secret makes the access code and a key for each direction.
async function mailboxKey(use, from = mailbox.link.secret) {
  const secret = await crypto.subtle.importKey("raw", fromBase64url(from), "HKDF", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: utf8.encode(`hitfinity ${use}`) }, secret, 256);
}

async function boxCipher(box, iv, use, from) {
  const key = await crypto.subtle.importKey("raw", await mailboxKey(box, from), "AES-GCM", false, [use]);
  return [{ name: "AES-GCM", iv, additionalData: utf8.encode(box) }, key];
}

async function lockFor(box, text, from) {
  const nonce = crypto.getRandomValues(new Uint8Array(MAILBOX_NONCE));
  const locked = new Uint8Array(await crypto.subtle.encrypt(...await boxCipher(box, nonce, "encrypt", from), utf8.encode(text)));
  const all = new Uint8Array(nonce.length + locked.length);
  all.set(nonce);
  all.set(locked, nonce.length);
  return all;
}

async function unlockFrom(box, bytes) {
  return new TextDecoder().decode(await crypto.subtle.decrypt(...await boxCipher(box, bytes.slice(0, MAILBOX_NONCE), "decrypt"), bytes.slice(MAILBOX_NONCE)));
}

async function askMailbox(path, body) {
  const response = await fetch(`https://${mailbox.link.host}/${path}`, {
    method: body ? "PUT" : "GET", body, cache: "no-store", signal: AbortSignal.timeout(30_000),
    headers: { Authorization: `Bearer ${toBase64url(await mailboxKey("access"))}` },
  });
  if (response.ok || (response.status === 404 && !body)) return response;
  if (response.status === 404 && !inGroup()) throw new Error("The mailbox needs its new code first. On the Mac, run: uv run python -m pool.helper code");
  throw new Error(response.status === 401 ? inGroup() ? "This invitation doesn't work anymore. Ask whoever invited you." : "The mailbox has another key now. Connect this phone again." : "The mailbox had a problem. It will try again.");
}

// ---------- swapping ----------

// Also true for a test game. A paused game counts, unless it was left alone for hours.
function gameGoing() {
  if (!game || game.screen === "win") return false;
  const last = Date.parse(game.turns?.at(-1)?.at ?? game.started_at);
  return !["home", "setup", "pool-home"].includes(document.body.dataset.screen) || !(Date.now() - last > PAUSED_GAME_MS);
}

async function sendByMailbox() {
  const { changes, made_at, ...rest } = phoneContent();
  const print = hexOf(await crypto.subtle.digest("SHA-256", utf8.encode(JSON.stringify(rest))));
  if (!unsent() && print === mailbox.state.sent) return;
  await askMailbox("phone", await lockFor("phone", JSON.stringify({ made_at, changes, ...rest })));
  Object.assign(mailbox.state, { sent: print, sentAt: made_at });
  pool.sentThrough = Math.max(pool.sentThrough, changes.at(-1)?.at ?? 0);
  savePool();
}

async function receiveByMailbox() {
  // Builds before 24 passed over the leaderboard's key, and those before 26 the song lines, so the same file is read once more.
  const seen = (mailbox.state.leaderboard === undefined && !inGroup()) || load("songLines") === null ? "" : mailbox.state.seen ?? "";
  const response = await askMailbox(`songs?not=${seen}`);
  if (response.status !== 200) return;
  const bytes = new Uint8Array(await response.arrayBuffer());
  let text;
  try {
    text = await unlockFrom("songs", bytes);
  } catch {
    throw new Error("The songs file couldn't be opened, so nothing changed.");
  }
  if (gameGoing()) return; // One was started while this was on its way. It comes again after the game.
  const { pack, problem } = PoolRules.readSongsFile(text);
  if (problem || pack.test || !pack.songs.length) throw new Error("The songs file was damaged, so nothing changed.");
  const message = loadSongs(text);
  const newest = Date.parse(pool.pack?.made_at);
  if (!(newest >= Date.parse(pack.made_at))) throw new Error(message); // Such as no space left.
  mailbox.state.seen = hexOf(bytes.slice(0, MAILBOX_NONCE));
  const { phone_read, leaderboard, group } = JSON.parse(text);
  if (inGroup()) return void (mailbox.state.name = typeof group === "string" ? group : ""); // A group makes its own leaderboard.
  mailbox.state.readAt = phone_read ?? null;
  mailbox.state.leaderboard = BOARD_KEY.test(leaderboard) ? leaderboard : null;
}

async function syncMailbox() {
  if (!mailbox.link || mailbox.busy || gameGoing()) return;
  mailbox.busy = true;
  const { link } = mailbox;
  const before = JSON.stringify([mailbox.state, pool.pack?.made_at]);
  try {
    if (inGroup()) await syncGroup();
    else {
      await sendByMailbox();
      await receiveByMailbox();
    }
    mailbox.state.problem = "";
  } catch (error) {
    // A lost connection has the browser's own words, which help nobody.
    mailbox.state.problem = ["TypeError", "TimeoutError", "AbortError"].includes(error.name) ? "No connection to the mailbox. It will try again." : error.message;
  }
  mailbox.busy = false;
  if (mailbox.link !== link) return; // Disconnected, or connected to another one, meanwhile.
  saveMailbox();
  if (JSON.stringify([mailbox.state, pool.pack?.made_at]) !== before) showSwapped();
}

// Brings the numbers on the screen up to date, unless someone is typing or reading a pop-up.
function showSwapped() {
  if (dialog.open) {
    if (document.getElementById("mailbox-status")) swapDialog();
    return;
  }
  if (document.activeElement?.matches("input, textarea, select")) return;
  const { screen } = document.body.dataset;
  if (screen === "home" && !opening.running && Boolean(mailbox.state.leaderboard) !== Boolean(document.getElementById("leaderboard"))) homeScreen();
  if (screen === "setup") setupScreen(document.getElementById("problem").textContent);
  if (screen === "pool-home") poolHomeScreen();
}

// Called after anything the Mac should know. It waits a moment, because choices often come in a row.
function syncSoon(wait = 3000) {
  clearTimeout(mailbox.timer);
  mailbox.timer = setTimeout(syncMailbox, wait);
}

// ---------- connecting ----------

function readLink(text) {
  const [, secret, host] = text.match(/#connect=([\w-]{43})@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/) ?? [];
  return secret ? { secret, host } : null;
}

// Always asks first, because a link from a stranger would send the players' names to them.
function askToConnect(link) {
  if (inGroup()) return openDialog(`<h1>This phone is in a group</h1><p>It plays with ${esc(groupName())}. To connect it to a Mac, first leave the group, under Song pool, Your group.</p><button id="connect-no" class="ink wide">OK</button>`, { "connect-no": () => dialog.close() });
  openDialog(`<h1>Connect to your Mac?</h1>
    <p>Do this only if you just scanned the code on your own Mac. This phone will then send what was played, the players' names and your choices to it, and get new songs back, all by itself.</p>
    <p>Everything is locked on the way. Only this phone and your Mac have the key. The mailbox is at ${esc(link.host)}.</p>
    <button id="connect-yes" class="ink wide">Connect</button><button id="connect-no" class="wide">Not now</button>`, {
    "connect-yes": () => {
      mailbox.link = link;
      mailbox.state = {};
      saveMailbox();
      swapDialog(gameGoing() ? "Connected. It starts after this game." : "Connected. The first swap is on its way.");
      syncSoon(0);
    },
    "connect-no": () => dialog.close(),
  });
}

// The camera opens the app with the key after the #. It is taken out of the address at once.
function connectFromAddress() {
  if (!/^#(connect|join)=/.test(location.hash)) return;
  const link = readLink(location.hash);
  const invited = invitationIn(location.hash);
  history.replaceState(null, "", location.pathname);
  if (link) askToConnect(link);
  if (invited) askToJoin(invited);
}

function disconnectMailbox() {
  mailbox.link = null;
  mailbox.state = {};
  saveMailbox();
  swapDialog("Disconnected. You can still swap files by hand.");
}

const mailboxTime = (at) => new Date(at).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });

// The top part of the swap pop-up.
function mailboxHtml() {
  if (!mailbox.link) {
    return `<h2>Let it happen by itself</h2><p>On the Mac, run the helper's setup, then scan its code with this phone's camera. If the code opens the wrong browser, paste its link here.</p>
      <div class="buttons"><input id="connect-link" aria-label="Link from the Mac" placeholder="Link from the Mac" autocomplete="off"><button id="connect" class="ink">Connect</button></div>`;
  }
  const { sentAt, readAt, problem } = mailbox.state;
  const read = sentAt && readAt && Date.parse(readAt) >= Date.parse(sentAt);
  const lines = [
    problem,
    gameGoing() && "It waits until this game is over.",
    !sentAt ? "Nothing sent yet." : read ? `The Mac has everything up to ${mailboxTime(sentAt)}.` : `Sent ${mailboxTime(sentAt)}. The Mac reads it within about five minutes, if it's awake.`,
    pool.pack && !pool.pack.test ? `The songs here were made ${madeAt(pool.pack)}.` : "No songs from the Mac yet.",
  ].filter(Boolean);
  return `<div id="mailbox-status"><h2>This happens by itself</h2>${lines.map((line) => `<p>${esc(line)}</p>`).join("")}</div>
    <div class="buttons"><button id="check-now" class="ink">Check now</button><button id="disconnect">Disconnect</button></div>`;
}

function mailboxButtons() {
  if (mailbox.link) {
    on("check-now", async () => { await syncMailbox(); if (dialog.open) swapDialog(); });
    on("disconnect", disconnectMailbox);
    return;
  }
  on("connect", () => {
    const link = readLink(document.getElementById("connect-link").value.trim());
    if (link) askToConnect(link);
    else swapDialog("That isn't the link from the Mac's code.");
  });
}

window.addEventListener("load", () => { connectFromAddress(); syncSoon(500); });
window.addEventListener("hashchange", connectFromAddress);
window.addEventListener("online", () => syncSoon());
document.addEventListener("visibilitychange", () => { if (!document.hidden) syncSoon(500); });
setInterval(() => { if (!document.hidden) syncMailbox(); }, MAILBOX_EVERY);
