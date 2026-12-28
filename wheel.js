"use strict";

// How each player gets a starting card: the record turns into a roulette wheel, and the ball lands on a year.
// The card is January 1 of that year. It isn't a song, so it uses none up and gives nothing away.

const SPIN_MS = 5500;
const WHEEL_R = 336; // As large as the record that songs are placed on.
const START_ID = "start-"; // Tells a starting card from a song.

const isStart = (card) => card.id.startsWith(START_ID);

// Every year of the decades that aren't set to None, up to this one.
function wheelYears() {
  const decades = PoolRules.DECADES.filter((decade) => pool.settings.decades[decade] > 0);
  return decades.flatMap((decade) => Array.from({ length: 10 }, (_, i) => parseInt(decade, 10) + i)).filter((year) => year <= new Date().getFullYear());
}

function giveStart(i) {
  const { years } = game;
  const year = years[Math.floor(Math.random() * years.length)];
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

function spinScreen() {
  const spun = game.spun ?? null; // Whose ball has landed, until the phone is passed on.
  const i = spun ?? game.players.findIndex(({ cards }) => !cards.length);
  const name = esc(game.players[i].name);
  const last = game.players.every(({ cards }, n) => cards.length || n === i);
  stage("spin", `
    <div id="wheel-box">${wheelSvg(game.years)}<div id="hub"></div></div>
    <div style="${box(24, 24, 260, 120)}"><h1 class="ellipsis" style="font-size:42px">${name}</h1><p id="spin-text" style="font-size:20px;margin-top:6px;line-height:1.28">spin for your<br>starting year</p></div>
    ${last ? "" : `<button id="deal-rest" style="${box(24, 700, 150, 76)}font-size:17px">Skip the spins</button>`}
    <button id="spin" class="ink big" style="${box(645, 652, 182, 124)}">Spin</button>`);
  if (!last) on("deal-rest", () => {
    game.players.forEach(({ cards }, n) => { if (!cards.length) giveStart(n); });
    game.spun = null;
    go("first");
  });
  if (spun !== null) return landed(i, last);
  on("spin", () => {
    holdStill();
    giveStart(i);
    game.spun = i;
    save(); // Closing the app doesn't give another spin.
    document.getElementById("spin").disabled = true;
    document.getElementById("deal-rest")?.remove();
    roll(i, last);
  });
}

const pocketAngle = (i) => {
  const { years } = game;
  return (years.indexOf(Number(Rules.yearOf(game.players[i].cards[0].date))) * 360) / years.length;
};

function roll(i, last) {
  const ms = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : SPIN_MS;
  const box = document.getElementById("wheel-box");
  const orbit = document.getElementById("orbit");
  box.classList.add("roulette");
  orbit.style.display = "block";
  rattle(ms / 1000);
  // The wheel and the ball turn opposite ways, and the year ends up at the top.
  document.getElementById("wheel").animate([{ transform: "rotate(0)" }, { transform: `rotate(${1080 - pocketAngle(i)}deg)` }], { duration: ms, easing: "cubic-bezier(.2,.6,.25,1)", fill: "forwards" });
  document.getElementById("ball").animate([
    { transform: "translateY(-318px)" }, { transform: "translateY(-318px)", offset: 0.6 }, { transform: "translateY(-215px)", offset: 0.72 },
    { transform: "translateY(-262px)", offset: 0.79 }, { transform: "translateY(-204px)", offset: 0.87 }, { transform: "translateY(-222px)", offset: 0.92 }, { transform: "translateY(-204px)" },
  ], { duration: ms, fill: "forwards" });
  const turning = orbit.animate([{ transform: "rotate(0)" }, { transform: "rotate(-2520deg)" }], { duration: ms, easing: "cubic-bezier(.2,.6,.25,1)", fill: "forwards" });
  turning.onfinish = () => {
    if (!orbit.isConnected) return;
    playSound("chime");
    landed(i, last);
  };
}

// Clicks that slow down with the ball.
function rattle(seconds) {
  wakeAudio();
  keepSpeakerAwake();
  for (let at = 0.3, gap = 0.07; at < seconds - 0.3; at += gap, gap *= 1.07) scheduleSound(audio, "click", audio.currentTime + at);
}

function landed(i, last) {
  document.getElementById("wheel-box").classList.add("roulette", "still");
  const orbit = document.getElementById("orbit");
  orbit.style.display = "block";
  for (const id of ["wheel", "orbit", "ball"]) document.getElementById(id).getAnimations().forEach((animation) => animation.cancel());
  document.getElementById("wheel").style.transform = `rotate(${-pocketAngle(i)}deg)`;
  document.getElementById("ball").style.transform = "translateY(-204px)";
  const [card] = game.players[i].cards;
  document.getElementById("hub").innerHTML = `<div class="u">${Rules.yearOf(card.date)}</div><span>${Rules.monthDay(card.date)}</span>`;
  document.getElementById("spin-text").innerHTML = `${Rules.yearOf(card.date)} is your<br>starting year`;
  const next = document.getElementById("spin");
  const button = next.cloneNode(); // Without the old button's tap.
  button.disabled = false;
  button.id = "spin-next";
  button.innerHTML = last ? "Start<small>see everyone's year</small>" : `Next<small class="ellipsis">${esc(game.players[i + 1].name)} spins</small>`;
  next.replaceWith(button);
  button.addEventListener("click", () => {
    game.spun = null;
    go(last ? "first" : "spin");
  });
}
