"use strict";

// Everyone's years on their own phones. The game phone shows one code, a player scans it, and years.html opens there.
// It is off until someone taps the button, and it is only for looking: nothing on those phones can change the game.
// The game never waits for this. Without a connection it plays on, and the other phones catch up later.

const SHARE_NIGHT_MS = 10 * 3600_000; // One code works for all games of a night. The mailbox forgets it after 12 hours.
const SHARE_WAIT_MS = 1500;
const SHARE_AGAIN_MS = 20_000;
const share = {
  state: load("share"), // host, secret: the key in the code, sent: what the mailbox has, sentAt
  timer: null,
  busy: false,
  problem: "",
};

const canShare = () => Boolean(mailbox.link);
const hasCode = () => canShare() && share.state?.host === mailbox.link.host && Date.now() - share.state.sentAt < SHARE_NIGHT_MS;
const sharing = () => hasCode() && Boolean(share.state.sent); // Until the first one arrives, only the pop-up tries.

// Names and the dates of the cards they won, all of which the table has seen. Never a title, or anything about a song that is still being guessed.
function tableContent() {
  if (!game) return share.state?.sent ? { ...JSON.parse(share.state.sent), over: true } : null;
  return {
    format: 1, kind: "table", target: game.target, over: game.screen === "win",
    // While the ball rolls, its year is already saved. It must not show up on a phone first.
    players: game.players.map(({ name, cards, left }, i) => ({ name, left: Boolean(left), dates: i === game.spun ? [] : cards.map((card) => card.date) })),
  };
}

async function sendTable() {
  clearTimeout(share.timer);
  share.timer = null;
  if (!hasCode()) return;
  if (share.busy) return shareSoon();
  const content = tableContent();
  const text = content && JSON.stringify(content);
  const { state } = share;
  if (!text || text === state.sent) return;
  share.busy = true;
  try {
    const reader = toBase64url(await mailboxKey("access", state.secret));
    const print = hexOf(await crypto.subtle.digest("SHA-256", utf8.encode(reader)));
    await askMailbox(`table?reader=${print}`, await lockFor("table", text, state.secret));
    Object.assign(state, { sent: text, sentAt: Date.now() });
    if (share.state === state) localStorage.setItem("share", JSON.stringify(state));
    share.problem = "";
  } catch (error) {
    share.problem = ["TypeError", "TimeoutError", "AbortError"].includes(error.name) ? "There's no connection right now. The game works without it." : error.message;
    shareSoon(SHARE_AGAIN_MS);
  }
  share.busy = false;
}

// Called after every step of the game. A call while one waits changes nothing, because steps can come every second.
function shareSoon(wait = SHARE_WAIT_MS) {
  if (sharing()) share.timer ??= setTimeout(sendTable, wait);
}

const shareLink = () => `${new URL("years.html", location.href).href}#table=${share.state.secret}@${share.state.host}`;

async function shareDialog() {
  if (!hasCode()) share.state = { host: mailbox.link.host, secret: toBase64url(crypto.getRandomValues(new Uint8Array(32))), sent: null, sentAt: Date.now() };
  const close = { "share-close": () => dialog.close() };
  if (!share.state.sent) {
    openDialog('<h1>Years on your phone</h1><p id="share-wait" role="status">Getting the code ready...</p><button id="share-close" class="wide">Close</button>', close);
    await sendTable();
    if (!document.getElementById("share-wait")) return; // Closed in the meantime.
    if (!share.state.sent) {
      return openDialog(`<h1>Years on your phone</h1><p role="alert">${esc(share.problem || "That took too long.")}</p>
        <button id="share-again" class="ink wide">Try again</button><button id="share-close" class="wide">Close</button>`, { "share-again": shareDialog, ...close });
    }
  }
  openDialog(`<div id="share"><div><h1>Years on your phone</h1>
      <p>Point your own phone's camera at this code, open the link, and tap your name.</p>
      <p>You'll see your years, and new ones as you win them. The code works for every game tonight.</p>
      <p>Whoever scans it can see everyone's name and years.</p></div>
    ${Qr.svg(shareLink(), "Code for your phone's camera")}</div>
    <button id="share-close" class="ink wide">Back to the game</button>`, close);
}

window.addEventListener("online", () => shareSoon());
shareSoon(); // Something may have been left when the app was closed.
