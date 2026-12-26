"use strict";

// The game's rules, with no screens and no player. Also loaded by the tests.
const Rules = (() => {
  const LEVELS = ["easy", "medium", "hard"];
  const MAX_CLIP_S = 15;

  function videoIdFrom(text) {
    const trimmed = text.trim();
    if (/^[\w-]{11}$/.test(trimmed)) return trimmed;
    return trimmed.match(/(?:[?&]v=|youtu\.be\/|\/embed\/)([\w-]{11})(?![\w-])/)?.[1] ?? null;
  }

  // Dates are "1987", "1987-06" or "1987-06-12": only as precise as they are known.
  function isDate(text) {
    if (!/^\d{4}(-\d{2}(-\d{2})?)?$/.test(text)) return false;
    const [year, month = "01", day = "01"] = text.split("-");
    const date = new Date(`${year}-${month}-${day}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(`${year}-${month}-${day}`);
  }

  function makeClip(start, end = start + MAX_CLIP_S) {
    const round = (n) => Math.round(n * 100) / 100;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return null;
    return { start: round(start), end: round(Math.min(end, start + MAX_CLIP_S)) };
  }

  // Moves the start. An end that was set by hand (a clip shorter than 15 s) stays where it is.
  function nudge(clip, seconds) {
    const fullLength = clip.end - clip.start >= MAX_CLIP_S - 0.001;
    const start = Math.max(0, clip.start + seconds);
    return makeClip(start, fullLength ? undefined : clip.end) ?? clip;
  }

  // One song per line: link | date | easy | medium | hard | title | artist
  // A level is a start in seconds, or a start and an end such as 181.5-194.5.
  function parseSongs(text) {
    const songs = [];
    const problems = [];
    const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
    lines.forEach((line, i) => {
      const parts = line.split("|").map((part) => part.trim());
      const [link = "", date = "", ...rest] = parts;
      const clips = {};
      LEVELS.forEach((level, k) => {
        const match = (rest[k] ?? "").match(/^(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?$/);
        clips[level] = match && makeClip(Number(match[1]), match[2] ? Number(match[2]) : undefined);
      });
      const song = { videoId: videoIdFrom(link), date, clips, title: rest[3] ?? "", artist: rest[4] ?? "" };
      const missing = [
        !song.videoId && "a YouTube link",
        !isDate(date) && "a release date such as 1987-06-12",
        ...LEVELS.map((level) => !clips[level] && `a start time for ${level}`),
        !song.title && "a title",
        !song.artist && "an artist",
      ].filter(Boolean);
      if (missing.length) problems.push(`Song ${i + 1} needs ${missing.join(", ")}.`);
      songs.push(song);
    });
    if (!lines.length) problems.push("Paste at least one song.");
    return { songs, problems };
  }

  // -1 when a came out first, 1 when b did, 0 for the same day, null when the known dates can't tell.
  function compareDates(a, b) {
    const [x, y] = [a.split("-"), b.split("-")];
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    }
    return x.length === 3 && y.length === 3 ? 0 : null;
  }

  // Gap 0 is before the first card, gap 1 is after it, and so on.
  function judge(cards, gap, date) {
    const checks = [];
    if (gap > 0) checks.push(compareDates(cards[gap - 1].date, date));
    if (gap < cards.length) checks.push(compareDates(date, cards[gap].date));
    if (checks.includes(1)) return "wrong";
    return checks.includes(null) ? "unsettled" : "right";
  }

  const djFor = (active, count) => (active - 1 + count) % count;
  const nextFor = (active, count) => (active + 1) % count;

  function dateText(date, withDay) {
    const [year, month, day] = date.split("-");
    if (!withDay || !month) return year;
    const name = new Date(Date.UTC(2000, Number(month) - 1, 1)).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
    return day ? `${name} ${Number(day)}, ${year}` : `${name} ${year}`;
  }

  // Month and day show only on cards that share a year.
  function cardDate(cards, i) {
    const year = cards[i].date.slice(0, 4);
    return dateText(cards[i].date, cards.filter((card) => card.date.startsWith(year)).length > 1);
  }

  function gapText(cards, gap) {
    const before = gap > 0 ? `after ${cardDate(cards, gap - 1)}` : "";
    const after = gap < cards.length ? `before ${cardDate(cards, gap)}` : "";
    return [before, after].filter(Boolean).join(", ");
  }

  return { LEVELS, isDate, makeClip, nudge, parseSongs, compareDates, judge, djFor, nextFor, dateText, cardDate, gapText };
})();

if (typeof module !== "undefined") module.exports = Rules;
