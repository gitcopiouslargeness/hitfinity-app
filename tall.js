"use strict";

// The screens for ordinary phones, held upright. The buttons keep the ids of the wide screens, so everything they do is in
// one place, and only what is drawn differs. A phone changes between the two when it is turned (see fitStage in app.js).

const LATER = '<svg width="16" height="18" viewBox="0 0 22 24" fill="none" stroke="#17131a" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px"><path d="M7 3l10 9-10 9"/></svg>';
const EARLIER = LATER.replace("M7 3l10 9-10 9", "M15 3 5 12l10 9");

// The largest size, up to `most`, at which a line fits in the headline font. A name can be ten of the widest letters.
const ruler = document.createElement("canvas").getContext("2d");
let guessed = false; // A name was drawn before the font was there.
function sizeFor(text, most, width) {
  const font = "900 100px Unbounded";
  if (!document.fonts.check(font)) {
    guessed = true;
    return Math.floor(Math.min(most, width / text.length / 1.2));
  }
  ruler.font = font;
  return Math.floor(Math.min(most, (width * 100) / ruler.measureText(text).width));
}
document.fonts.load("900 100px Unbounded").then(() => {
  if (guessed && screenFit.tall && !document.getElementById("player-box")) drawAgain?.();
}).catch(() => {});

// On these screens a card's month shows only when that player has another card from its year. It is easier to read, and
// Steve asked for it. The table and the answer still show every date.
function shownDay(cards, card) {
  const twice = cards.filter((other) => Rules.yearOf(other.date) === Rules.yearOf(card.date)).length > 1;
  return screenFit.tall && !twice ? "" : Rules.monthDay(card.date);
}

// ---------- home and setup ----------

const tallHome = ({ note, paused }) => `<div style="height:${recordPlace().top + recordPlace().home + 4}px"></div>
  <h1 class="rise" style="font-size:54px;text-align:center">Hitfinity</h1>
  <p id="champion" class="rise middle" role="status">${note ? esc(note) : champion()}</p><div class="grow"></div>
  ${paused ? `<button id="continue" class="ink big rise" style="height:104px;font-size:36px">Continue<small>${isHere(active()) ? `${esc(active().name)}'s turn, first` : "First"} to ${game.target}</small></button>
    <button id="new-game" class="big rise" style="height:58px;font-size:22px">New game</button>`
  : `<button id="new-game" class="ink big rise" style="height:140px;font-size:38px">New game</button>`}
  <div class="row rise">${mailbox.state.leaderboard ? '<button id="leaderboard" class="grow" style="height:66px;font-size:19px">Leaderboard</button>' : ""}<button id="song-pool" class="grow" style="height:66px;font-size:19px">Song pool</button>${isNewPhone() ? '<button id="invite" class="grow" style="height:66px;font-size:19px">I have an invitation</button>' : ""}</div>`;

const tallSetup = ({ needs, loaded, fits, leftOut, songsText, stepper, problem }) => `
  <div class="row"><img src="logo.svg" alt="" width="40" height="40"><h1 class="grow" style="font-size:26px">Hitfinity</h1><button id="home">Home</button></div>
  <div id="setup-top" class="grow scroll"><div>${stepper("players", "Players or teams")}${stepper("target", "Cards to win")}</div>
  <div class="row"><b class="grow">Who's playing, in turn order</b><button id="shuffle" style="min-height:40px">Shuffle</button></div>
  <div class="names ${setup.players > 6 ? "many" : ""}">${nameInputs()}</div>
  <div class="row"><button id="explicit" aria-pressed="${setup.explicit}" class="grow ${setup.explicit ? "ink" : ""}" style="line-height:1.15">Explicit songs: ${setup.explicit ? "on" : "off"}${leftOut ? `<br><span style="font-size:14px">${sentence(roughly(leftOut))} left out</span>` : ""}</button><button id="song-pool">Song pool</button></div></div>
  <p id="problem" role="alert" class="middle" style="font-size:16px">${esc(problem)}</p>
  ${problem ? "" : `<p class="middle" style="font-size:16px">First to ${setup.target} wins. <b>${minutesText(needs.minutes)}</b>, about ${needs.songs} songs.<br><b id="ready">${loaded ? `${sentence(roughly(fits.length))} match` : "No songs ready"}.</b> ${songsText}</p>`}
  ${game ? `<button id="continue" class="ink big" style="height:60px;font-size:22px">Continue the game</button>` : ""}
  <div class="row">${game ? `<button id="start" class="grow" ${loaded ? "" : "disabled"}>New game</button>` : `<button id="start" class="ink big grow" style="height:66px;font-size:29px" ${loaded ? "" : "disabled"}>Start</button>`}
    ${pool.testPack ? `<button id="start-test" style="box-shadow:inset 0 0 0 3px var(--ink);background:none;font-size:15px;line-height:1.15">Try it with test songs<br><span style="font-size:13px">Short game, ${plural(testCount(), "song")}</span></button>` : ""}</div>
  <div class="links"><a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a><a href="https://policies.google.com/privacy">Google Privacy Policy</a></div>`;

// ---------- the wheel ----------

const tallWheel = (name, text, buttons) => `<div><h1 class="ellipsis" style="font-size:${sizeFor(name, 29, 350)}px">${esc(name)}</h1><p id="spin-text" style="font-size:18px;margin-top:3px">${text.replace("<br>", " ")}</p></div>
  <div id="wheel-box">${wheelSvg(game.years)}<div id="hub"></div></div><div class="grow"></div>${buttons}`;

const tallFirst = () => `<div class="row"><h1 class="grow" style="font-size:23px">Everyone's starting year</h1><button id="players">Players</button></div>
  <p>Copy yours onto a real card, with the month. It counts toward the ${game.target} you need.</p>
  <div class="rows starts grow scroll">${game.players.map(({ name, cards: [card], left }) => `<div class="${left ? "gone" : ""}"><span class="ellipsis">${esc(name)}</span><b>${left ? "Left the game" : `${Rules.yearOf(card.date)}, ${Rules.monthDay(card.date)}`}</b></div>`).join("")}</div>
  ${canShare() ? '<button id="share-years">Years on your phone</button>' : ""}
  ${isAlone() ? tallAlone() : tallHandOver(active().name)}`;

// ---------- a turn ----------

const tallDj = ({ name, guesser, canSwap }) => `
  ${situation() ? `<p id="situation" class="ink" style="font-size:17px;border-radius:14px;padding:8px 13px">${situation()}</p>` : `<p style="font-size:18px">${guesser}'s turn. ${standing(active())}.</p>`}
  <div id="dont-look" class="grow" style="padding:0 6px"><h1 style="font-size:47px;line-height:1.1">DON'T<br>LOOK,</h1>
    <div class="u" style="font-size:${sizeFor(`${active().name}!`, 46, 340)}px;line-height:1.15">${guesser}!</div>
    <div class="u" style="font-size:${sizeFor(`to face ${dj().name}`, 21, 340)}px;margin-top:16px;line-height:1.2">Turn the screen<br>to face ${name}</div></div>
  ${game.message ? `<p role="alert" style="font-size:16px;background:var(--paper);border-radius:14px;padding:8px 13px">${esc(game.message)}</p>` : ""}
  <button id="play" class="ink big grow" style="font-size:${sizeFor(`I'm ${dj().name}.`, 38, 320)}px">I'm ${name}. <br>Play it<small style="font-size:16px;margin-top:11px">Only ${name} should tap this.<br>It shows the answer.</small></button>
  <div class="row"><button id="table" class="grow">See the table</button>${canSwap ? '<button id="swap" class="grow">Use a different song</button>' : ""}</div>`;

const recordSize = () => Math.min(screenFit.width - 28, screenFit.height - 330, 460);

const tallPlace = ({ name, cards, usedBadClip }) => `
  <div class="row"><div class="grow"><h1 class="ellipsis" style="font-size:${sizeFor(name, 29, 235)}px;line-height:1.2">${esc(name)}</h1><p>${plural(cards.length, "card")}, ${isLastChance() ? "last chance" : game.extra ? "extra innings" : `${toGo(active())} to go`}</p></div>
    <div id="clock" class="u" role="timer" aria-label="Seconds left"></div></div>
  <div id="dial-box" style="width:${recordSize()}px;height:${recordSize()}px;--year:${cards.length < 9 ? 28 : cards.length < 13 ? 25 : 21.5}px"><div id="dial"><div class="sheen"></div><div id="arm"></div>${yearsOnRecord(cards)}<div id="mark" hidden>?</div><div id="label"></div></div><div id="pivot"></div></div>
  <div class="row"><button class="grow" data-nudge="-1">${EARLIER}&nbsp; Earlier</button><button class="grow" data-nudge="1">Later &nbsp;${LATER}</button></div>
  ${queue(3)}<div class="grow"></div>
  <div class="row" style="align-items:stretch"><div style="display:grid;gap:8px;width:42%"><button id="again">Hear it again</button>
    <button id="bad" style="line-height:1.1;padding:0" ${usedBadClip ? "disabled" : ""}>Bad clip<br><span style="font-size:13px">${usedBadClip ? "used" : "once a game"}</span></button></div>
    <button id="drop" class="ink big grow" style="font-size:27px">Drop it<small>and see the answer</small></button></div>`;

// Where the years sit. Up to 10 are spread evenly. A year is wider than it is tall, so with more of them the sides of the
// record hold more than its top, and all stay in one ring, in order.
function tallAngles(places) {
  if (places <= 10) {
    const span = Math.min(292, (places - 1) * 38);
    return (i) => 270 - span / 2 + (places > 1 ? (span * i) / (places - 1) : 0);
  }
  const [from, sweep, steps] = [106, 328, 720];
  const room = [0];
  for (let k = 1; k <= steps; k++) {
    const t = ((from + (sweep * (k - 0.5)) / steps) * Math.PI) / 180;
    room.push(room[k - 1] + Math.hypot(Math.sin(t) / 47, Math.cos(t) / 27));
  }
  return (i) => from + (sweep * room.findIndex((sum) => sum >= (room[steps] * i) / (places - 1) - 1e-9)) / steps;
}

// ---------- the answer ----------

const tallHandOver = (name) => `<button class="ink big" id="next" style="height:92px;font-size:${sizeFor(`I'm ${name}.`, 23, 320)}px"><small style="margin:0 0 5px">It's ${esc(name)}'s turn</small>I'm ${esc(name)}.<br>Start my turn</button>`;
const tallAlone = () => '<button class="ink big" id="next" style="height:80px;font-size:22px">Bring someone back,<br>or end the game</button>';

// The race again, with the names beside it, because inside it they would be too small to read.
function tallRace() {
  const lanes = raceLanes();
  const [gap, thick] = lanes.length <= 5 ? [23, 18] : [12, 9];
  return `<div id="standings" class="grow"><svg viewBox="0 0 300 300" aria-hidden="true"><circle cx="150" cy="150" r="149" fill="#17131a"/>${lanes.map(({ cards, color }, i) => {
    const r = 146 - gap / 2 - i * gap;
    const done = Math.min(game.target - 0.001, cards);
    const angle = ((-90 + (360 * done) / game.target) * Math.PI) / 180;
    return `<path d="M150 ${150 - r}A${r} ${r} 0 ${done > game.target / 2 ? 1 : 0} 1 ${(150 + r * Math.cos(angle)).toFixed(1)} ${(150 + r * Math.sin(angle)).toFixed(1)}" fill="none" stroke="${color}" stroke-width="${thick}" stroke-linecap="round"/>`;
  }).join("")}<rect x="146" y="2" width="8" height="${lanes.length * gap + 4}" fill="#fff"/><circle cx="150" cy="150" r="20" fill="${lanes[0].color}"/><circle cx="150" cy="150" r="5" fill="#17131a"/></svg>
    <div class="legend ${lanes.length > 5 ? "two" : ""}" role="img" aria-label="First to ${game.target} wins: ${lanes.map((l) => `${l.name} ${l.cards}`).join(", ")}">${lanes.map(({ name, cards, color, left }) => `<div class="${left ? "gone" : ""}"><i style="background:${color}"></i><span class="ellipsis">${name}</span><b>${cards}</b></div>`).join("")}</div></div>`;
}

const tallReveal = ({ headline, detail, long, tie, canChange }) => {
  const { title, artist, date } = game.revealed;
  return `<h1 style="font-size:${long || tie ? 19 : 23}px">${esc(RESULTS[game.result](active().name))}</h1>
    <div><div class="u" style="font-size:${long || tie ? 58 : 84}px;letter-spacing:-.06em;line-height:.95">${Rules.yearOf(date)}</div>
      <div id="date-row"><span>${Rules.monthDay(date)}</span>${wrongButton()}</div>
      <div class="u" id="title" style="font-size:${long ? 17 : 24}px;margin-top:5px;line-height:1.14;overflow-wrap:anywhere">${esc(title)}</div>
      <div id="artist" style="font-size:${long ? 16 : 20}px;margin-top:4px">${esc(artist)}</div></div>
    ${tie ? `<div class="grow"></div>${sameYearBox()}` : `<div class="grow"></div>${tallRace()}`}
    <div class="middle"><div class="u" id="headline" style="font-size:16px">${headline}</div><div id="detail" style="font-size:15px;margin-top:3px">${detail}</div></div>
    <div class="row"><button id="table" class="grow">See the table</button>${canChange ? '<button id="players" class="grow">Players</button>' : ""}</div>${nextStep()}`;
};

const tallMoment = ([headline, ...lines]) => `<div role="status" class="grow" style="display:flex;flex-direction:column;justify-content:center;text-align:center;gap:26px">
  <h1 style="font-size:58px">${headline}</h1>${lines.map((line) => `<p style="font-size:25px;font-weight:800;text-wrap:balance;overflow-wrap:anywhere">${esc(line)}</p>`).join("")}</div>
  <button id="on-with-it" class="big" style="height:58px;font-size:21px;color:var(--ink)">On with the game</button>`;

// ---------- the table, the players and the end ----------

const tallTable = ({ rows, canShow, canQuit }) => `<div class="row"><h1 class="grow">The table</h1><p>First to ${game.target} wins</p></div>
  <div class="rows grow scroll">${rows}</div>
  ${canShow ? '<button id="share-years">Years on your phone</button>' : ""}
  <button id="back" class="ink big" style="height:62px;font-size:22px">Back to the game</button>
  <div class="row">${canQuit ? '<button id="quit" class="hold grow"><span>Quit game<small>hold for 2 seconds</small></span></button>' : ""}<button id="leave" class="grow">Main menu</button></div>`;

const tallPlayers = ({ alone, text, seats }) => `<h1>${alone ? `Only ${esc(present()[0].name)} is left` : "Players"}</h1>
  <p id="players-text" role="status">${esc(text)}</p><div id="seats" class="grow scroll">${seats}</div>
  ${alone ? '<div class="row"><button id="end-game" class="ink big hold grow" style="height:66px;font-size:22px"><span>End game<small>hold for 2 seconds</small></span></button><button id="back" style="height:66px;width:110px">Back</button></div>'
  : '<button id="back" class="ink big" style="height:62px;font-size:22px">Back to the game</button>'}`;

const tallQuit = () => `<div class="grow"></div><h1 class="middle" style="font-size:33px">Should this game count?</h1>
  <p class="middle" style="font-size:18px">It ends now, with no winner. Either way, songs you heard never come back.</p><div class="grow"></div>
  <button id="quit-save" class="ink big" style="height:108px;font-size:26px">Save it to the stats<small>Everyone's guesses count</small></button>
  <button id="quit-discard" class="big" style="height:108px;font-size:24px">Throw it away<small>As if it was never played. This can't be undone.</small></button>
  <button id="back" style="height:62px">Keep playing</button>`;

const tallOut = () => `<div class="grow"></div><h1 style="font-size:36px">No new songs left</h1>
  <p style="font-size:18px;line-height:1.4">Every other song has been heard, is filtered out, or is from an album already in this game. Songs never repeat. The game is saved. Load more songs, then carry on from here.</p><div class="grow"></div>
  <button id="song-pool" class="ink big" style="height:92px;font-size:27px">Song pool</button>
  <div class="row"><button id="carry-on" class="grow" style="height:62px">Carry on</button><button id="table" class="grow" style="height:62px">See the table</button></div>`;

const tallTestOver = () => `<h1 class="middle">That's every test song</h1>
  <p class="middle">Songs don't repeat, so this test game ends here. ${leaderText()}.</p>${tallRace()}<div class="grow"></div>
  <button id="new" class="ink big" style="height:92px;font-size:29px">New game</button><button id="table">See the table</button>`;

// ---------- the Song pool ----------

const tallPoolHome = ({ ready, lines }) => `<div id="pool" class="tall">
  <h1>Song pool</h1><div class="grow"></div>
  <h1 id="pool-ready" style="font-size:44px;text-align:left">${ready.toLocaleString("en-US")} loaded</h1>
  <p id="pool-matching" style="font-size:19px">${ready ? `${sentence(roughly(matching(setup.explicit)))} match your filters, with explicit songs ${setup.explicit ? "on" : "off"}.` : noSongsYet()}</p>
  <p style="font-size:16px">${ready ? "You haven't heard any of these. A game deals only the ones that match." : ""}${pool.pack?.test ? " These are test songs."
    : ready && pool.settings.never_include.length ? " Names under Never include are kept out too, but aren't counted here, so the number can't give them away." : ""}</p><div class="grow"></div>
  <button id="pool-swap" class="big" style="height:74px">${swapButton()}</button>
  <button id="pool-steer" class="big" style="height:74px">Filter and steer<small>What the pool leans toward, never the songs</small></button>
  ${inGroup() ? "" : '<button id="pool-labels" class="big" style="height:74px">Label played songs<small>Fix how well known they were, and what\'s hip-hop</small></button>'}
  ${lines ? `<button id="pool-lines" class="big" style="height:74px">Preview song lines<small>${plural(lines, "line")} for the end of a game</small></button>` : ""}
  <button id="pool-done" class="ink big" style="height:74px;font-size:24px">Set up a game</button></div>`;

const tallPool = ({ typed, decades, fame, genres, lists }) => `<div id="pool" class="tall">
  <div class="row"><h1 class="grow">Filter</h1><div id="pool-ready" style="font-size:15px"><b class="u" style="font-size:18px">${loadedCount().toLocaleString("en-US")} loaded</b><br>
    ${pool.pack?.test ? "test songs only" : `${roughly(matching(setup.explicit))} match, explicit ${setup.explicit ? "on" : "off"}`}</div></div>
  <div id="pool-filters" class="grow scroll">
    <textarea id="pool-words" aria-label="Describe your song pool" autocomplete="off" placeholder="Anything goes. Say what you'd like more or less of.">${esc(typed)}</textarea>
    <button id="pool-apply" class="ink">Apply</button>
    <h2>How much from each decade</h2><div>${decades}</div>
    <h2>How well known</h2><div class="fame">${fame}</div>
    <h2>Genres: tap for more, again to ban</h2><div class="genres">${genres}</div>${lists}</div>
  <div class="row"><button id="pool-swap" style="height:62px;line-height:1.15">${inGroup() ? "Your<br>group" : "Swap<br>with Mac"}</button><button id="pool-save" class="ink big grow" style="height:62px;font-size:19px">Save and set up a game</button></div></div>`;

const tallLabels = ({ list, games }) => `<div id="pool" class="tall">
  <h1 style="font-size:26px">Label played songs</h1>
  <p style="font-size:15.5px">Songs you've played. The outlined buttons are the labels a song has now. Tap a better one where they're wrong. Tap again to undo.</p>
  ${games ? `<select id="which-game" aria-label="Which game">${games}</select>` : ""}
  <div id="label-list" class="grow">${list}</div>
  <button id="labels-done" class="ink big" style="height:62px">Done</button></div>`;

const tallLines = ({ tally, message, answer, first, last }) => `<div id="pool" class="tall">
  <h1 style="font-size:36px">The win</h1><p style="font-size:18px">Someone has won. The game plays only the lines you say fit.</p><p>${tally}</p><div class="grow"></div>
  <button id="line-play" class="ink big" style="height:130px;font-size:30px">Play the line</button>
  <p id="line-note" role="status" style="min-height:42px">${esc(message)}</p>
  <div class="row"><button id="line-yes" class="big grow" aria-pressed="${answer === true}" style="height:92px">It fits</button><button id="line-no" class="big grow" aria-pressed="${answer === false}" style="height:92px">Doesn't fit</button></div>
  <div class="row"><button id="line-back" class="big grow" ${first ? "disabled" : ""} style="height:62px">Back</button><button id="line-next" class="big grow" ${last ? "disabled" : ""} style="height:62px">Next</button></div><div class="grow"></div>
  <button id="lines-done" class="ink big" style="height:66px">Done</button></div>`;
