"use strict";

// The home screen, and the opening that leads to it when the app starts with no game to return to.
// The opening is drawn by draw(ms), so any moment of it can be painted alone. A tap skips it.

const opening = { running: false };
const setupLogo = new Image();
setupLogo.src = "logo.svg"; // Ready before the setup screen shows it, so it doesn't blink in.
const OPENING_MS = 3940;
const BUTTONS_MS = 3520; // From here the buttons show, so a tap on one counts.

const between = (a, b, p) => a + (b - a) * p;
const part = (t, from, to) => Math.min(1, Math.max(0, (t - from) / (to - from)));
const easeOut = (p) => 1 - (1 - p) ** 3;
const ease = (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2);
const pop = (p) => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2;

// The shapes are those of logo.svg, in its own coordinates: a record of radius 200 around 256, 256.
const LETTERS = [
  [179, "M128.3 166.5H159.8V258H128.3ZM198.8 166.5H230.3V258H198.8ZM146.1 197.4H211.2V225.2H146.1Z"],
  [261, "M245 166.5H276.4V258H245Z"],
  [335, "M319.3 180H350.7V258H319.3ZM286.3 166.5H383.7V194.6H286.3Z"],
];
const INFINITY = "M227.8 300.2L284.2 349.8A33 33 0 1 0 284.2 300.2L227.8 349.8A33 33 0 1 1 227.8 300.2Z";
const PIVOT = { x: 470, y: 75 };
const LOOP = `fill="none" stroke="#e9b44c" stroke-width="26" stroke-linejoin="round" d="${INFINITY}"`;
// Where the record is on the stage: its middle, how high it lifts, where it lands, and its place on the home screen.
const recordPlace = () => (screenFit.tall
  ? { width: screenFit.width, height: screenFit.height, small: 80, lifted: 172, landed: 155, home: 106, top: Math.round(130 + (screenFit.height - 664) * 0.3) }
  : { width: 851, height: 800, small: 80, lifted: 300, landed: 270, home: 141, top: 176 });
const recordSvg = ({ width, height }) => `<svg id="record" viewBox="0 0 ${width} ${height}" aria-hidden="true">
  <circle id="ripple" cx="${width / 2}" cy="${height / 2}" fill="none" stroke="#fff8ea"/><circle id="record-shadow" cx="${width / 2}"/>
  <g id="disc"><circle cx="256" cy="256" r="200" fill="#17131a"/><circle cx="256" cy="256" r="184" fill="none" stroke="#4a404f" stroke-width="5"/>
    <g id="grooves" fill="none" stroke="#3a323f" stroke-width="2.5">${[162, 140, 118, 96, 74].map((r) => `<circle cx="256" cy="256" r="${r}"/>`).join("")}</g>
    <foreignObject id="shine" x="62" y="62" width="388" height="388"><div></div></foreignObject>
    <g id="first-logo"><path fill="#fff8ea" d="${LETTERS.map(([, d]) => d).join("")}"/><path ${LOOP}/></g>
    <path id="loop" ${LOOP}/>
    <g fill="#fff8ea">${LETTERS.map(([x, d]) => `<path class="letter" data-x="${x}" d="${d}"/>`).join("")}</g>
    <g id="needle"><line class="edge" stroke="#17131a" stroke-width="20"/><line stroke="#fff8ea" stroke-width="10"/><circle id="needle-tip" r="9" fill="#fff8ea"/>
      <circle cx="${PIVOT.x}" cy="${PIVOT.y}" r="29" fill="#fff8ea"/><circle cx="${PIVOT.x}" cy="${PIVOT.y}" r="13" fill="#17131a"/></g></g></svg>`;

function openingPainter() {
  const find = (selector) => main.querySelector(selector);
  const set = (element, values) => { for (const [name, value] of Object.entries(values)) element.setAttribute(name, value); };
  const [ripple, shadow, disc, grooves, shine, firstLogo, loop, needle, edge, tip] = ["#ripple", "#record-shadow", "#disc", "#grooves", "#shine", "#first-logo", "#loop", "#needle", ".edge", "#needle-tip"].map(find);
  const lines = main.querySelectorAll("#needle line");
  const letters = main.querySelectorAll(".letter");
  const rising = main.querySelectorAll(".rise");
  const length = loop.getTotalLength();
  const place = recordPlace();

  return function draw(t) {
    // The record starts as the icon on Android's launch screen, lifts, drops, and at the end slides up.
    const lift = ease(part(t, 0, 620));
    const land = ease(part(t, 620, 1000));
    const up = ease(part(t, 3080, 3680));
    const radius = between(between(between(place.small, place.lifted, lift), place.landed, land), place.home, up);
    const y = between(place.height / 2, place.top, up);
    const height = lift * (1 - land);
    set(disc, { transform: `translate(${place.width / 2} ${y}) scale(${radius / 200}) translate(-256 -256)` });
    set(shadow, { cy: y + radius / 25 * part(t, 0, 60) + 46 * height, r: radius, opacity: between(0.12, 0.08, height) });
    const wave = part(t, 930, 1700);
    set(ripple, { r: between(place.landed - 2, place.landed * 1.63, easeOut(wave)), "stroke-width": 9 * (1 - wave), opacity: wave > 0 ? 0.4 * (1 - wave) : 0 });
    shine.firstChild.style.transform = `rotate(${t * 0.2}deg)`;
    set(shine, { opacity: part(t, 0, 400) });
    set(grooves, { opacity: part(t, 150, 600) * (1 - part(t, 2150, 2600)) });
    set(firstLogo, { opacity: 1 - ease(part(t, 120, 560)), transform: `rotate(${70 * part(t, 0, 600) ** 2} 256 256)` });

    // The needle draws the infinity sign, then HIT lands.
    const drawn = (ease(part(t, 1440, 2300)) + part(t, 1440, 2300)) / 2;
    const point = loop.getPointAtLength(drawn * length);
    set(loop, { "stroke-dasharray": drawn < 1 ? `${drawn * length} ${length * 2}` : "none", opacity: drawn ? 1 : 0 });
    const onRecord = ease(part(t, 1060, 1440)) * (1 - ease(part(t, 2300, 2660)));
    const angle = between(Math.PI / 2, Math.atan2(point.y - PIVOT.y, point.x - PIVOT.x), onRecord);
    const reach = between(235, Math.hypot(point.x - PIVOT.x, point.y - PIVOT.y), onRecord);
    const end = { x: PIVOT.x + reach * Math.cos(angle), y: PIVOT.y + reach * Math.sin(angle) };
    for (const line of lines) set(line, { x1: PIVOT.x, y1: PIVOT.y, x2: end.x, y2: end.y });
    set(edge, { opacity: onRecord });
    set(tip, { cx: end.x, cy: end.y });
    set(needle, { transform: `translate(${PIVOT.x} ${PIVOT.y}) scale(${easeOut(part(t, 760, 1060))}) translate(${-PIVOT.x} ${-PIVOT.y})` });
    letters.forEach((letter, i) => {
      const grown = part(t, 2440 + i * 50, 2780 + i * 50);
      set(letter, { transform: `translate(${letter.dataset.x} 212) scale(${grown ? pop(grown) : 0}) translate(${-letter.dataset.x} -212)` });
    });

    rising.forEach((element, i) => {
      const p = easeOut(part(t, 3480 + i * 60, 3760 + i * 60));
      element.style.opacity = p;
      element.style.transform = `translateY(${46 * (1 - p)}px)`;
    });
  };
}

function playOpening(draw) {
  const record = document.getElementById("record");
  let started = null;
  let t = 0;
  opening.running = true;
  const stop = () => {
    opening.running = false;
    document.removeEventListener("click", skip, true);
    if (record.isConnected) draw(OPENING_MS);
  };
  // A click, not the first touch, or the same tap could also press a button that had just appeared under it.
  const skip = (event) => {
    if (!main.contains(event.target) && event.target.closest("dialog")) return;
    if (t < BUTTONS_MS) { event.preventDefault(); event.stopPropagation(); }
    stop();
  };
  const frame = (now) => {
    if (!opening.running) return;
    started ??= now;
    t = now - started;
    if (t >= OPENING_MS || !record.isConnected) return stop();
    draw(t);
    requestAnimationFrame(frame);
  };
  document.addEventListener("click", skip, true);
  draw(0);
  requestAnimationFrame(frame);
}

// Whoever won the last finished game. Test games are never kept, so they don't count.
function champion() {
  const winner = (load("games") ?? []).map((one) => one.players?.[one.winner]).filter(Boolean).at(-1); // A game can end with no winner.
  return winner ? `Reigning champ: <b>${esc(winner.name)}, ${plural(winner.cards.length, "card")}</b>` : "";
}

// The leaderboard is a page of its own. Its key comes from the Mac and is only on this phone, never in this public code.
function openLeaderboard() {
  if (!navigator.onLine) return homeScreen({ note: "The leaderboard needs an internet connection." });
  sessionStorage.setItem("leaderboard", "open"); // Tells that page to offer a way back, and this one to skip the opening.
  location.href = `board.html#board=${mailbox.state.leaderboard}`;
}

function backFromLeaderboard() {
  const back = sessionStorage.getItem("leaderboard") !== null;
  sessionStorage.removeItem("leaderboard");
  return back;
}
window.addEventListener("pageshow", ({ persisted }) => { if (persisted) backFromLeaderboard(); }); // The phone kept this page as it was.

function homeScreen({ note = "", opens = false } = {}) {
  const paused = game && game.screen !== "win";
  stage("home", recordSvg(recordPlace()) + (screenFit.tall ? tallHome({ note, paused }) : `
    <h1 class="rise" style="${box(28, 344, 795, 104)}font-size:88px;line-height:104px;text-align:center">Hitfinity</h1>
    <p id="champion" class="rise" role="status" style="${box(28, 450, 795, 36)}font-size:25px;text-align:center">${note ? esc(note) : champion()}</p>
    ${paused ? `<button id="continue" class="ink big rise" style="${box(28, 504, 540, 168)}font-size:50px">Continue<small style="font-size:22px">${isHere(active()) ? `${esc(active().name)}'s turn, first` : "First"} to ${game.target}</small></button>
      <button id="new-game" class="big rise" style="${box(583, 504, 240, 168)}">New game</button>`
    : `<button id="new-game" class="ink big rise" style="${box(28, 504, 795, 168)}font-size:58px">New game</button>`}
    ${mailbox.state.leaderboard ? `<button id="leaderboard" class="rise" style="${box(28, 688, 390, 82)}font-size:25px">Leaderboard</button>` : ""}
    <button id="song-pool" class="rise" style="${mailbox.state.leaderboard ? box(433, 688, 390, 82) : isNewPhone() ? box(28, 688, 390, 82) : box(28, 688, 795, 82)}font-size:25px">Song pool</button>
    ${isNewPhone() ? `<button id="invite" class="rise" style="${box(433, 688, 390, 82)}font-size:25px">I have an invitation</button>` : ""}`), () => homeScreen({ note }));
  if (mailbox.state.leaderboard) on("leaderboard", openLeaderboard);
  if (paused) on("continue", () => { holdStill(); resume(); });
  on("new-game", () => setupScreen());
  on("song-pool", () => poolHomeScreen());
  if (isNewPhone()) on("invite", () => inviteDialog());
  const draw = openingPainter();
  if (opens && !matchMedia("(prefers-reduced-motion: reduce)").matches) playOpening(draw);
  else draw(OPENING_MS);
  offerUpdate();
}

// ---------- left alone ----------

// After hours without a touch, the app is back on the home screen, where an unfinished game waits to be continued.
const LEFT_ALONE_MS = 3 * 3600_000;
let lastTouch = load("lastTouch") ?? Date.now(); // Kept, because Android may close the app in the meantime.
const leftAlone = () => Date.now() - lastTouch > LEFT_ALONE_MS;

for (const name of ["pointerdown", "keydown", "click"]) {
  document.addEventListener(name, () => { lastTouch = Date.now(); localStorage.setItem("lastTouch", lastTouch); }, true);
}

function goHomeIfLeftAlone() {
  if (document.hidden || document.body.dataset.screen === "home" || !leftAlone()) return;
  if (document.getElementById("player-box")) return; // YouTube's player is stopped before it is taken away. The next look comes in a second.
  if (dialog.open) dialog.close();
  letSpeakerSleep();
  homeScreen();
}
document.addEventListener("visibilitychange", goHomeIfLeftAlone);
setInterval(goHomeIfLeftAlone, 1000);
