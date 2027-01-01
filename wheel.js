"use strict";

// The record turns into a roulette wheel, and the ball lands on a year. It has two uses:
// - Each player's starting card is January 1 of the year it lands on. That isn't a song, so it uses none up and gives nothing away.
// - When a guesser runs out of time, the ball guesses for them.

const SPIN_MS = 5500;
const WHEEL_R = 336; // As large as the record that songs are placed on.
const START_ID = "start-"; // Tells a starting card from a song.

const isStart = (card) => card.id.startsWith(START_ID);

// Every year of the decades that aren't set to None, up to this one.
function wheelYears() {
  const on = PoolRules.DECADES.filter((decade) => pool.settings.decades[decade] > 0);
  return (on.length ? on : PoolRules.DECADES).flatMap((decade) => Array.from({ length: 10 }, (_, i) => parseInt(decade, 10) + i)).filter((year) => year <= new Date().getFullYear());
}

const randomBelow = (n) => Math.floor(Math.random() * n);
const randomYear = () => game.years[randomBelow(game.years.length)];

function giveStart(i) {
  const year = randomYear();
  game.players[i].cards = [{ id: `${START_ID}${i}`, date: `${year}-01-01`, title: "", artist: "" }];
}

function wheelSvg(years) {
  const step = 360 / years.length;
  const at = (r, degrees) => [r * Math.sin((degrees * Math.PI) / 180), -r * Math.cos((degrees * Math.PI) / 180)].map((n) => n.toFixed(2)).join(" ");
  // Red and black take turns. An odd number of pockets needs a green one, like the zero.
  const color = (i) => (i === 0 && years.length % 2 ? "#2f7a4f" : i % 2 ? "#b23a2a" : "#17131a");
  const size = Math.min(26, 5.2 * step);
  return `<svg id="wheel" viewBox="-340 -340 680 680" aria-hidden="true">
    <circle r="${WHEEL_R}" fill="#17131a"/>
    <g id="grooves" fill="none" stroke="#3a323f" stroke-width="2"><circle r="300"/><circle r="262"/><circle r="224"/><circle r="188"/></g>
    <g id="pockets"><circle r="${WHEEL_R}" fill="#8a5a34"/>
      ${years.map((year, i) => `<path d="M${at(300, (i - 0.5) * step)}A300 300 0 0 1 ${at(300, (i + 0.5) * step)}L${at(178, (i + 0.5) * step)}A178 178 0 0 0 ${at(178, (i - 0.5) * step)}Z" fill="${color(i)}" stroke="#e9b44c" stroke-width="1"/>
        <text transform="rotate(${i * step}) translate(0 -270) rotate(-90)" text-anchor="middle" dominant-baseline="central" fill="#fff" style="font:800 ${size}px DM Sans,sans-serif">${year}</text>`).join("")}</g></svg>
    <svg id="orbit" viewBox="-340 -340 680 680" aria-hidden="true"><circle id="ball" r="10" fill="#fff" stroke="#17131a" stroke-width="2"/></svg>`;
}

function wheelStage(name, text, more, again) {
  stage("spin", screenFit.tall ? tallWheel(name, text, more) : `
    <div id="wheel-box">${wheelSvg(game.years)}<div id="hub"></div></div>
    <div style="${box(24, 24, 260, 120)}"><h1 class="ellipsis" style="font-size:42px">${esc(name)}</h1><p id="spin-text" style="font-size:20px;margin-top:6px;line-height:1.28">${text}</p></div>
    ${more}`, again);
}

const spinButton = () => (screenFit.tall ? "height:104px;font-size:29px" : box(645, 652, 182, 124));
const cornerButton = () => (screenFit.tall ? "" : box(24, 700, 150, 76));

function spinScreen() {
  if (game.spun != null) return startLanded(game.spun); // Whose ball has landed, until the phone is passed on.
  const i = game.players.findIndex(({ cards }) => !cards.length);
  const last = i === count() - 1;
  wheelStage(game.players[i].name, "spin for your<br>starting year", `
    ${last ? "" : `<button id="deal-rest" style="${cornerButton()}font-size:17px">Skip the spins</button>`}
    <button id="spin" class="ink big" style="${spinButton()}">Spin</button>`, spinScreen);
  if (!last) on("deal-rest", () => {
    game.players.forEach(({ cards }, n) => { if (!cards.length) giveStart(n); });
    go("first");
  });
  on("spin", () => {
    holdStill();
    giveStart(i);
    game.spun = i;
    save(); // Closing the app doesn't give another spin.
    document.getElementById("spin").disabled = true;
    document.getElementById("deal-rest")?.remove();
    roll(startYear(i), () => startLanded(i));
  });
}

const startYear = (i) => Number(Rules.yearOf(game.players[i].cards[0].date));

function startLanded(i) {
  const next = game.players[i + 1];
  const year = startYear(i);
  wheelStage(game.players[i].name, `${year} is your<br>starting year`, `
    ${next && !screenFit.tall ? `<div id="hand-over" class="corner" style="${box(24, 690, 210, 86)}"><span>It's</span><div class="u ellipsis" style="font-size:${next.name.length > 6 ? 16 : 24}px">${esc(next.name)}'s</div><span>turn</span></div>` : ""}
    <button id="spin-next" class="ink big" style="${spinButton()}">${next ? `My spin<small class="ellipsis">I'm ${esc(next.name)}</small>` : "Start<small>see everyone's year</small>"}</button>`, spinScreen);
  rest(year, Rules.monthDay(game.players[i].cards[0].date));
  on("spin-next", () => {
    game.spun = null;
    go(next ? "spin" : "first");
  });
}

// Time ran out, so the ball guesses. Its year is random and has nothing to do with the song.
function ballGuesses() {
  game.years ??= wheelYears(); // A game from before the wheel.
  const year = randomYear();
  const years = active().cards.map((card) => Number(Rules.yearOf(card.date)));
  const same = years.filter((y) => y === year).length;
  game.ball = year;
  game.gap = years.filter((y) => y < year).length + randomBelow(same + 1); // Any side of cards from the same year.
  game.screen = "ball";
  save(); // Closing the app doesn't give another spin, or more time.
  wheelStage(active().name, "Time's up. The<br>ball guesses.", "", ballScreen);
  roll(year, ballScreen);
}

function ballScreen() {
  const { cards } = active();
  const before = cards[game.gap - 1];
  const after = cards[game.gap];
  const day = (card) => [shownDay(cards, card), Rules.yearOf(card.date)].filter(Boolean).join(", ");
  wheelStage(active().name, `The ball<br>says ${game.ball}`, `<button id="ball-answer" class="ink big" style="${spinButton()}${screenFit.tall ? ";font-size:24px" : ""}">See the answer</button>`, ballScreen);
  rest(game.ball, [before && `after ${day(before)}`, after && `before ${day(after)}`].filter(Boolean).join("<br>"));
  on("ball-answer", () => reveal());
}

const pocketAngle = (year) => (game.years.indexOf(year) * 360) / game.years.length;

function roll(year, landed) {
  const ms = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : SPIN_MS;
  const orbit = document.getElementById("orbit");
  document.getElementById("wheel-box").getBoundingClientRect(); // Drawn as a record first, so that it changes shape.
  document.getElementById("wheel-box").classList.add("roulette");
  orbit.style.display = "block";
  rattle(ms / 1000);
  // The wheel and the ball turn opposite ways, and the year ends up at the top.
  const slowing = { duration: ms, easing: "cubic-bezier(.2,.6,.25,1)", fill: "forwards" };
  document.getElementById("wheel").animate([{ transform: "rotate(0)" }, { transform: `rotate(${1080 - pocketAngle(year)}deg)` }], slowing);
  document.getElementById("ball").animate([
    { transform: "translateY(-318px)" }, { transform: "translateY(-318px)", offset: 0.6 }, { transform: "translateY(-215px)", offset: 0.72 },
    { transform: "translateY(-262px)", offset: 0.79 }, { transform: "translateY(-204px)", offset: 0.87 }, { transform: "translateY(-222px)", offset: 0.92 }, { transform: "translateY(-204px)" },
  ], { duration: ms, fill: "forwards" });
  orbit.animate([{ transform: "rotate(0)" }, { transform: "rotate(-2520deg)" }], slowing).onfinish = () => {
    if (!orbit.isConnected) return;
    playSound("chime");
    landed();
  };
}

// Clicks that slow down with the ball.
function rattle(seconds) {
  wakeAudio();
  keepSpeakerAwake();
  for (let at = 0.3, gap = 0.07; at < seconds - 0.3; at += gap, gap *= 1.07) scheduleSound(audio, "click", audio.currentTime + at);
}

// The ball at rest in its pocket, with the year in the middle.
function rest(year, text) {
  document.getElementById("wheel-box").classList.add("roulette", "still");
  document.getElementById("orbit").style.display = "block";
  document.getElementById("wheel").style.transform = `rotate(${-pocketAngle(year)}deg)`;
  document.getElementById("ball").style.transform = "translateY(-204px)";
  document.getElementById("hub").innerHTML = `<div class="u">${year}</div><span>${text}</span>`;
}
