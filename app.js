"use strict";

// Small helpers that every screen uses.

const main = document.getElementById("main");
let wakeLock = null;

function load(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

let drawAgain = null; // Draws the screen that is showing once more, after the phone was turned.

function show(name, html, again = null) {
  drawAgain = again;
  document.body.dataset.screen = name;
  // Android paints its own bars in this color, so it follows the screen.
  document.querySelector("meta[name=theme-color]").content = getComputedStyle(document.body).backgroundColor;
  main.innerHTML = html;
  window.scrollTo(0, 0);
}

function on(id, handler) {
  document.getElementById(id).addEventListener("click", handler);
}

function onAll(selector, handler) {
  main.querySelectorAll(selector).forEach((element) => element.addEventListener("click", () => handler(element)));
}

const plural = (n, word) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

// Screens are laid out at 851 x 800, like ux-mockup.html, then scaled to fit.
const box = (x, y, w, h) => `left:${x}px;top:${y}px;width:${w}px;height:${h}px;`;

// An ordinary phone held upright gets the screens in tall.js instead: a column at least 390 wide and 664 high, before scaling.
const screenFit = { tall: false, width: 390, height: 664 };

function fitStage() {
  if (screenFit.tall && document.activeElement?.matches("input, textarea")) return; // The keyboard takes half of the screen on some phones.
  const scale = Math.min(innerWidth / 390, innerHeight / 664);
  Object.assign(screenFit, { tall: innerHeight > innerWidth * 1.2, width: innerWidth / scale, height: innerHeight / scale });
  const { style } = document.documentElement;
  style.setProperty("--scale", Math.min(innerWidth / 851, innerHeight / 800, 1.3));
  style.setProperty("--tall-scale", scale);
  style.setProperty("--tall-w", `${screenFit.width}px`);
  style.setProperty("--tall-h", `${screenFit.height}px`);
}
window.addEventListener("resize", () => {
  const before = JSON.stringify(screenFit);
  const { tall } = screenFit;
  fitStage();
  if (!tall && !screenFit.tall) return; // The wide screens only change size.
  // Never while YouTube's player is there: it has to be stopped before it is taken away.
  if (JSON.stringify(screenFit) !== before && !document.getElementById("player-box")) drawAgain?.();
});
fitStage();

// Full screen plus an orientation lock is what stops the page flipping when the phone turns.
async function holdStill() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    await screen.orientation.lock(screen.orientation.type);
  } catch { /* The page may flip. The game still works. */ }
  keepAwake();
}

async function keepAwake() {
  if (wakeLock && !wakeLock.released) return;
  try {
    wakeLock = await navigator.wakeLock.request("screen");
  } catch { /* The screen may dim. The game still works. */ }
}
