"use strict";

// The game's rules, with no screens and no player. Also loaded by the tests.
const Rules = (() => {
  const MAX_CLIP_S = 15;

  function makeClip(start, end = start + MAX_CLIP_S) {
    const round = (n) => Math.round(n * 100) / 100;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return null;
    return { start: round(start), end: round(Math.min(end, start + MAX_CLIP_S)) };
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

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const yearOf = (date) => date.slice(0, 4);

  // "Jun 12", "Jun" or nothing, as far as the date is known.
  function monthDay(date) {
    const [, month, day] = date.split("-");
    return month ? `${MONTHS[Number(month) - 1]}${day ? ` ${Number(day)}` : ""}` : "";
  }

  // Month and day show only on cards that share a year.
  function smallDate(cards, i) {
    const shared = cards.filter((card) => yearOf(card.date) === yearOf(cards[i].date)).length > 1;
    return shared ? monthDay(cards[i].date) : "";
  }

  // Each song plays one clip, the easy one.
  function clipOf(song) {
    const clip = song.clips?.easy?.[0];
    return clip ? makeClip(clip.start, clip.end ?? undefined) : null;
  }

  const canPlay = (song) => song.audio?.source === "youtube" && Boolean(song.audio.video_id) && clipOf(song) !== null;

  // Picks the next song. One whose date can't be ordered against this player's cards comes up only when nothing else is left.
  function pick(songs, cards, random = Math.random) {
    const clear = songs.filter((song) => cards.every((card) => compareDates(card.date, song.release_date) !== null));
    const from = clear.length ? clear : songs;
    return from[Math.floor(random() * from.length)] ?? null;
  }

  // Plays the game many times over to see how many songs it takes. Guesses miss by a typical 4 years over 60.
  function estimate(players, target) {
    const SPAN = 60, MISS = 4, GAMES = 60, SPARE = 1.15, SECONDS_PER_SONG = 42;
    const miss = () => (Array.from({ length: 6 }, Math.random).reduce((a, b) => a + b) - 3) * Math.SQRT2 * MISS;
    const spot = (row, year) => row.filter((card) => card < year).length;
    const turns = Array.from({ length: GAMES }, () => {
      const rows = Array.from({ length: players }, () => [Math.random() * SPAN]);
      for (let turn = 0; ; turn++) {
        const row = rows[turn % players];
        const year = Math.random() * SPAN;
        const place = spot(row, year);
        if (spot(row, year + miss()) === place) row.splice(place, 0, year);
        if (row.length >= target) return turn + 1;
      }
    }).sort((a, b) => a - b);
    const usual = turns[Math.floor(GAMES / 2)];
    const long = turns[Math.floor(GAMES * 0.9)];
    return { minutes: (usual * SECONDS_PER_SONG) / 60, songs: Math.ceil(((long + players) * SPARE) / 5) * 5 };
  }

  return { makeClip, compareDates, judge, djFor, nextFor, yearOf, monthDay, smallDate, clipOf, canPlay, pick, estimate };
})();

if (typeof module !== "undefined") module.exports = Rules;
