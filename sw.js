"use strict";
// Keeps one whole build of the app on the phone and opens it from there, also without a connection. A new build is
// downloaded beside it and waits until update.js says it may take over, so old and new files never mix.
// A file that isn't in FILES doesn't work offline. Never touches requests to YouTube or the mailbox.
const CACHE = "hitfinity-40";
const FILES = ["./", "rules.js?v=40", "pool-rules.js?v=40", "app.js?v=40", "tall.js?v=40", "tall.css?v=40", "sounds.js?v=40", "player.js?v=40", "pool.js?v=40", "labels.js?v=40", "lines.js?v=40", "mailbox.js?v=40", "qr.js?v=40", "share.js?v=40", "wheel.js?v=40", "home.js?v=40", "update.js?v=40", "ending.js?v=40", "ending.css?v=40", "game.js?v=40", "game.css?v=40", "pool.css?v=40",
  "fonts/dm-sans.woff2", "fonts/unbounded.woff2", "fonts/press-start-2p.woff2", "manifest.webmanifest", "logo.svg", "logo-192.png", "logo-512.png"];

const BUILD = CACHE.split("-")[1];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES.map((file) => new Request(file, { cache: "reload" }))); // All of them or none.
    const page = await (await cache.match("./")).text();
    // While a new build is being published, the page can still be the old one. The next check tries again.
    if (!page.includes(`update.js?v=${BUILD}"`)) throw new Error("This page is from another build.");
  })());
});

self.addEventListener("message", ({ data, ports }) => {
  if (data === "which build") ports[0].postMessage(Number(BUILD));
  if (data === "take over") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((names) =>
    Promise.all(names.filter((name) => name.startsWith("hitfinity-") && name !== CACHE).map((name) => caches.delete(name)))));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== location.origin) return;
  event.respondWith((async () => {
    if (request.mode === "navigate" && /\/(board|years)\.html$/.test(new URL(request.url).pathname)) return fetch(request); // The leaderboard and a player's own years are pages of their own.
    const saved = await (await caches.open(CACHE)).match(request.mode === "navigate" ? "./" : request);
    return saved ?? fetch(request);
  })());
});
