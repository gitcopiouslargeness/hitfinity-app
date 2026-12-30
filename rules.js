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

  // Whoever just finished a turn, or the nearest player before them who is still here. Never the guesser.
  function djFor(active, count, last = active - 1, here = []) {
    for (let back = 0; back < count; back++) {
      const i = (last - back + count) % count;
      if (i !== active && here[i] !== false) return i;
    }
    return null;
  }

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const yearOf = (date) => date.slice(0, 4);

  // "Jun 12", "Jun" or nothing, as far as the date is known.
  function monthDay(date) {
    const [, month, day] = date.split("-");
    return month ? `${MONTHS[Number(month) - 1]}${day ? ` ${Number(day)}` : ""}` : "";
  }

  // When a card next to the chosen gap shares the song's year, says what settled it: "month", "day", "same day" or null
  // when the known dates can't tell. The cards come back in the order they came out, with the song among them.
  function sameYear(cards, gap, song) {
    const tied = (card) => card && yearOf(card.date) === yearOf(song.date);
    const [before, after] = [cards[gap - 1], cards[gap]];
    const near = [tied(before) && [before, compareDates(before.date, song.date)], tied(after) && [after, compareDates(after.date, song.date)]].filter(Boolean);
    // A wrong spot because of another year has nothing to do with the month.
    const otherYearWrong = (before && !tied(before) && compareDates(before.date, song.date) === 1) || (after && !tied(after) && compareDates(song.date, after.date) === 1);
    if (!near.length || otherYearWrong) return null;
    const result = judge(cards, gap, song.date);
    // For a wrong spot, only the card that made it wrong matters.
    const shown = result === "wrong" ? near.filter(([card, order]) => order === (card === before ? 1 : -1)) : near;
    const orders = shown.map(([, order]) => order);
    const sameMonth = shown.some(([card]) => card.date.slice(0, 7) === song.date.slice(0, 7));
    const settledBy = orders.includes(null) ? null : orders.every((order) => order === 0) ? "same day" : sameMonth ? "day" : "month";
    const earlier = shown.filter(([card, order]) => order === -1 || (order !== 1 && card === before)).map(([card]) => card);
    const later = shown.map(([card]) => card).filter((card) => !earlier.includes(card));
    return { settledBy, earlier, later };
  }

  // Each song plays one clip, the easy one.
  function clipOf(song) {
    const clip = song.clips?.easy?.[0];
    return clip ? makeClip(clip.start, clip.end ?? undefined) : null;
  }

  const canPlay = (song) => song.audio?.source === "youtube" && Boolean(song.audio.video_id) && clipOf(song) !== null;

  // Picks the next song. One whose date can't be ordered against this player's cards comes up only when nothing else is left.
  // Among the rest, artists nobody has heard come first, then those heard longest ago. lastHeard gives a time, or "" for never.
  // steer.narrow picks which of the songs to choose among first, and steer.weigh says how likely each one is.
  function pick(songs, cards, lastHeard = () => "", random = Math.random, steer = { narrow: (list) => list, weigh: (list) => list.map(() => 1) }) {
    const clear = songs.filter((song) => cards.every((card) => compareDates(card.date, song.release_date) !== null));
    const known = steer.narrow(clear.length ? clear : songs, random);
    const times = known.map(lastHeard).sort();
    const from = known.filter((song) => lastHeard(song) <= times[Math.floor(times.length / 4)] && (times[0] !== "" || lastHeard(song) === ""));
    const weights = steer.weigh(from);
    let left = random() * weights.reduce((a, b) => a + b, 0);
    return from.find((_, i) => (left -= weights[i]) < 0) ?? from.at(-1) ?? null;
  }

  // Whose turn it is next, or who won. Like baseball, a round is finished after someone reaches the target, so everyone
  // gets the same number of turns. Turns that can't even tie are skipped. A tie goes to extra rounds between those tied.
  // counts holds each player's cards, contenders the players still in it, in turn order. here is false for a player who
  // left the game: they are skipped, their cards don't count, and they keep their place in case they come back.
  function afterTurn({ target, active, contenders, extra }, counts, here = []) {
    const inIt = stillIn(contenders, here, counts.length);
    const most = Math.max(...inIt.map((i) => counts[i]));
    const tied = inIt.filter((i) => counts[i] === most);
    if (inIt.some((i) => contenders.includes(i))) {
      if (extra && inIt.length === 1) return { winner: inIt[0] }; // The others in the tie left.
      // Someone who came back can already have enough cards. They wait while the others finish the round.
      const waits = (i) => counts[i] === most && (!extra || tied.length === 1);
      const next = inIt.find((i) => i > active && (most < target || (counts[i] + 1 >= most && !waits(i))));
      if (next !== undefined) return { active: next, contenders, extra };
    }
    if (most < target) return { active: inIt[0], contenders: counts.map((_, i) => i), extra: 0 };
    if (tied.length === 1) return { winner: tied[0] };
    return { active: tied[0], contenders: counts.map((_, i) => i).filter((i) => tied.includes(i) || (here[i] === false && counts[i] >= most)), extra: extra + 1 };
  }

  // Who can still win. If everyone in the extra innings left, that is everyone who is still here.
  function stillIn(contenders, here, count) {
    const present = Array.from({ length: count }, (_, i) => i).filter((i) => here[i] !== false);
    const inIt = present.filter((i) => contenders.includes(i));
    return inIt.length ? inIt : present;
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
        if (turn % players === players - 1 && rows.some((r) => r.length >= target)) return turn + 1;
      }
    }).sort((a, b) => a - b);
    const usual = turns[Math.floor(GAMES / 2)];
    const long = turns[Math.floor(GAMES * 0.9)];
    return { minutes: (usual * SECONDS_PER_SONG) / 60, songs: Math.ceil((long * SPARE) / 5) * 5 };
  }

  return { makeClip, compareDates, judge, djFor, afterTurn, stillIn, yearOf, monthDay, sameYear, clipOf, canPlay, pick, estimate };
})();

if (typeof module !== "undefined") module.exports = Rules;
