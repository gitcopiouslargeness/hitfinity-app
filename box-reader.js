"use strict";

// Reads one box of the mailbox, for pages that someone opens with a link: the leaderboard and a player's own years.
// The key and the mailbox's address are after the # of the link, which browsers never send to the site.
// The same locks as in mailbox.js, but with that link's own secret, which opens nothing else.
const BoxReader = (() => {
  const NONCE = 12; // The first bytes of each file, which are also its version.
  const utf8 = new TextEncoder();
  const bytesOf = (text) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

  async function keyFor(secret, use) {
    const raw = await crypto.subtle.importKey("raw", bytesOf(secret), "HKDF", false, ["deriveBits"]);
    return crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: utf8.encode(`hitfinity ${use}`) }, raw, 256);
  }

  function linkIn(hash, box) {
    const [, name, secret, host] = hash.match(/^#([a-z]+)=([\w-]{43})@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/) ?? [];
    return name === box ? { secret, host } : null;
  }

  // status: "ok" with the content and its version, "same" as the version in `seen`, "empty", "no connection", "refused", "trouble" or "damaged".
  async function read({ secret, host }, box, seen = "") {
    let response;
    let bytes;
    try {
      const access = btoa(String.fromCharCode(...new Uint8Array(await keyFor(secret, "access")))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      response = await fetch(`https://${host}/${box}${seen && `?not=${seen}`}`, { headers: { Authorization: `Bearer ${access}` }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch {
      return { status: "no connection" };
    }
    if (response.status === 204) return { status: "same" };
    if (response.status === 404) return { status: "empty" };
    if (response.status === 401) return { status: "refused" };
    if (!response.ok) return { status: "trouble" };
    try {
      const key = await crypto.subtle.importKey("raw", await keyFor(secret, box), "AES-GCM", false, ["decrypt"]);
      const text = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, NONCE), additionalData: utf8.encode(box) }, key, bytes.slice(NONCE));
      const content = JSON.parse(new TextDecoder().decode(text));
      if (content.kind !== box) return { status: "damaged" };
      return { status: "ok", content, version: Array.from(bytes.slice(0, NONCE), (b) => b.toString(16).padStart(2, "0")).join("") };
    } catch {
      return { status: "damaged" };
    }
  }

  return { linkIn, read };
})();
