"use strict";
// Opens the app without a connection. Never touches requests to YouTube.
const CACHE = "hitfinity-16";
const FILES = ["./", "rules.js?v=16", "pool-rules.js?v=16", "app.js?v=16", "sounds.js?v=16", "player.js?v=16", "pool.js?v=16", "labels.js?v=16", "wheel.js?v=16", "game.js?v=16", "game.css?v=16", "pool.css?v=16",
  "fonts/dm-sans.woff2", "fonts/unbounded.woff2", "manifest.webmanifest", "icon-192.png", "icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((names) =>
    Promise.all(names.filter((name) => name.startsWith("hitfinity-") && name !== CACHE).map((name) => caches.delete(name)))));
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== location.origin) return;
  // Newest version when online, saved copy when not.
  event.respondWith(fetch(event.request).then(async (response) => {
    if (response.ok) await (await caches.open(CACHE)).put(event.request, response.clone());
    return response;
  }).catch(() => caches.match(event.request)));
});
