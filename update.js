"use strict";

// Brings new builds in without closing the app. sw.js downloads a whole new build beside the old one, and this page picks
// the moment to switch: only on the home and setup screens, and by itself only when no game is going. A paused game gets a button.

const BUILD = Number(new URL(document.currentScript.src).searchParams.get("v"));
const update = {
  worker: null, // Holds a whole new build that waits to take over.
  build: null, // Which build that is.
  tookOver: false, // The new build is in charge, but this page is still the old one.
  asked: false, // Someone tapped "Update now".
  arrived: JSON.parse(sessionStorage.getItem("updating")), // Set just before the page refreshed for a new build.
  failed: Number(sessionStorage.getItem("updateFailed")), // A build that a refresh didn't bring. It is never tried again by itself.
  lastTouch: 0,
};
sessionStorage.removeItem("updating");
if (update.arrived && update.arrived.build !== BUILD) sessionStorage.setItem("updateFailed", update.failed = update.arrived.build);

// Workers from before this file don't answer.
function buildOf(worker) {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data }) => resolve(data);
    setTimeout(resolve, 3000, null);
    worker.postMessage("which build", [port2]);
  });
}

async function buildReady(worker) {
  const build = await buildOf(worker);
  if (build === BUILD) return worker.postMessage("take over"); // This page already is that build, so there is nothing to refresh.
  if (!build) return;
  Object.assign(update, { worker, build, tookOver: false });
  offerUpdate();
}

function watchWorker(worker) {
  worker?.addEventListener("statechange", () => {
    if (worker.state === "installed" && navigator.serviceWorker.controller) buildReady(worker);
  });
}

const onMenu = () => ["home", "setup"].includes(document.body.dataset.screen);

function mayRefresh() {
  if (!onMenu() || opening.running || document.hidden || dialog.open || mailbox.busy) return false;
  if (update.asked) return true;
  return !gameGoing() && update.build !== update.failed && !document.activeElement?.matches("input, textarea, select")
    && Date.now() - update.lastTouch > 3000; // Not under someone's finger.
}

// Called whenever the home or setup screen is drawn, and every second while a build waits.
function offerUpdate() {
  if (!update.build) return;
  if (mayRefresh()) {
    if (update.tookOver) return refreshPage();
    update.worker.postMessage("take over"); // The page refreshes once that is done.
  } else if (onMenu() && game && !document.getElementById("update-now")) {
    const place = document.body.dataset.screen === "home" ? box(28, 24, 150, 56) : box(228, 696, 190, 56);
    const button = (style) => `<button id="update-now" style="${style}">Update now</button>`;
    // The tall setup screen is full, so there it goes in the row with "New game".
    if (screenFit.tall && document.body.dataset.screen === "setup") document.getElementById("start").insertAdjacentHTML("afterend", button("position:static"));
    else document.getElementById("stage").insertAdjacentHTML("beforeend", button(screenFit.tall ? "" : `${place}font-size:19px`));
    on("update-now", () => { update.asked = true; offerUpdate(); });
  }
}

function refreshPage() {
  sessionStorage.setItem("updating", JSON.stringify({ build: update.build, explicit: setup.explicit, screen: document.body.dataset.screen }));
  location.reload();
}

// After a refresh for a new build: the same screen as before, with the paused game still on it, and no opening.
function showArrived() {
  if (!update.arrived) return false;
  setup.explicit = update.arrived.explicit;
  const note = update.arrived.build === BUILD ? "Updated to the newest version." : "";
  if (update.arrived.screen === "home") homeScreen({ note });
  else setupScreen(note);
  return true;
}

async function checkForUpdate() {
  const registration = await navigator.serviceWorker?.getRegistration();
  await registration?.update().catch(() => {}); // Offline. The next check gets it.
}

async function startUpdates() {
  const registration = await navigator.serviceWorker.register("sw.js");
  registration.addEventListener("updatefound", () => watchWorker(registration.installing));
  watchWorker(registration.installing);
  if (registration.waiting) buildReady(registration.waiting);
  checkForUpdate();
}

navigator.serviceWorker?.addEventListener("controllerchange", async () => {
  const build = await buildOf(navigator.serviceWorker.controller);
  if (!build || build === BUILD) return;
  Object.assign(update, { worker: null, build, tookOver: true });
  offerUpdate(); // A game that started in the meantime goes on, and the refresh waits.
});
document.addEventListener("pointerdown", () => { update.lastTouch = Date.now(); }, true);
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkForUpdate(); });
window.addEventListener("online", checkForUpdate);
setInterval(offerUpdate, 1000);
if (navigator.serviceWorker) startUpdates().catch(() => {});
