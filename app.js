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

function show(name, html) {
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

function fitStage() {
  document.documentElement.style.setProperty("--scale", Math.min(innerWidth / 851, innerHeight / 800, 1.3));
}
window.addEventListener("resize", fitStage);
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
