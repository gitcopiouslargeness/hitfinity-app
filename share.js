"use strict";

// Everyone's years, won songs and results on their own phones. The game phone shows one code, a player scans it, and years.html opens there.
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
  earlier: null,
};

const canShare = () => Boolean(mailbox.link);
const hasCode = () => canShare() && share.state?.host === mailbox.link.host && Date.now() - share.state.sentAt < SHARE_NIGHT_MS;
const sharing = () => hasCode() && Boolean(share.state.sent); // Until the first one arrives, only the pop-up tries.

const nameKey = (player) => player.name.trim().toLowerCase();
const songOf = ({ title, artist, date }) => ({ title, artist, date });
const guessOf = ({ date, result }, round) => ({ decade: date ? `${date.slice(0, 3)}0s` : null, right: result === "right", game: round });
const counts = (turn, i) => turn.player === i && ["right", "wrong"].includes(turn.result); // When the dates couldn't tell, it was no guess.

// What everyone won and guessed in the games before this one, tonight, and who ever finished a game. A game that was thrown away isn't kept, so it isn't here.
// It can't change during a game, so it is put together once.
function earlier() {
  if (share.earlier?.started_at === game.started_at) return share.earlier;
  const since = Date.parse(game.started_at) - SHARE_NIGHT_MS;
  const titles = load("played") ?? {};
  const kept = load("games") ?? [];
  const veterans = new Set(kept.flatMap(({ players }) => players.filter(({ left }) => !left).map(nameKey))); // From any night.
  const games = kept.filter((old) => old.started_at !== game.started_at && Date.parse(old.ended_at) > since).map(({ players, turns }) =>
    players.map(({ name }, i) => {
      const own = turns.filter((turn) => counts(turn, i));
      const songs = own.filter((turn) => turn.result === "right" && titles[turn.song]).map((turn) => ({ ...PoolRules.readSong(titles[turn.song]), date: turn.date }));
      return { name, turns: own, songs: songs.map(songOf) };
    }));
  share.earlier = { started_at: game.started_at, games, veterans };
  return share.earlier;
}

// Whether someone with this name has finished a game on this phone before, or just now. Until then, their own phone shows
// only years. A name nobody typed can be anyone, so it always counts as new.
function hasPlayed(player) {
  if (/^player \d+$/.test(nameKey(player))) return false;
  if (game.kept && !player.left) return true;
  return earlier().veterans.has(nameKey(player));
}

// A player's songs and guesses of the night, oldest first. The phone knows players only by name, so two with the same name keep their order.
function nightOf(i) {
  const { cards } = game.players[i];
  const named = (players) => players.filter((player) => nameKey(player) === nameKey(game.players[i]));
  const nth = named(game.players).indexOf(game.players[i]);
  const before = earlier().games.map((players) => named(players)[nth]);
  const own = game.turns.filter((turn) => counts(turn, i)); // A turn is added when its answer shows.
  const won = own.map((turn) => turn.result === "right" && cards.find((card) => card.id === turn.song)).filter(Boolean);
  return {
    songs: [...before.flatMap((player) => player?.songs ?? []), ...won.map(songOf)],
    guesses: [...before.flatMap((player, n) => (player?.turns ?? []).map((turn) => guessOf(turn, n))), ...own.map((turn) => guessOf(turn, before.length))],
  };
}

// Names, the cards they won, and which guesses were right: all of it was on this screen before. Never anything about a song
// that is still being guessed, whose turn it is, or a song nobody won.
function tableContent() {
  if (!game) return share.state?.sent ? { ...JSON.parse(share.state.sent), over: true } : null;
  return {
    format: 1, kind: "table", target: game.target, over: game.screen === "win",
    // While the ball rolls, its year is already saved. It must not show up on a phone first.
    players: game.players.map(({ name, cards, left }, i) => ({ name, left: Boolean(left), dates: i === game.spun ? [] : cards.map((card) => card.date), played: hasPlayed(game.players[i]), ...nightOf(i) })),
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
      <p>You'll see your years and everyone else's. After your first game, also the songs you won and how you're doing. The code works for every game tonight.</p>
      <p>Whoever scans it can see everyone's name, years, won songs and guesses.</p></div>
    ${Qr.svg(shareLink(), "Code for your phone's camera")}</div>
    <button id="share-close" class="ink wide">Back to the game</button>`, close);
}

window.addEventListener("online", () => shareSoon());
shareSoon(); // Something may have been left when the app was closed.
