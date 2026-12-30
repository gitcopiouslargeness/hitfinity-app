"use strict";

// Turns the finished games into averages, titles and head-to-heads. No screens here. Also loaded by the tests.
// An average is right guesses divided by all guesses, like a batting average. There are no points.
const BoardStats = (() => {
  const RANKED = 20;  // Guesses before someone is ranked.
  const CLUTCH = 6;   // Guesses near the end of a game, for the clutch title.
  const CROWN = 3;    // Right guesses in a decade, for its crown.
  const TIMED = 10;   // Guesses with a known time, for the fastest title.
  const BEST_GAME = 5; // Guesses in one game, for the best game.
  const NEAR = 2;     // Cards from winning.
  const SPOKEN = 3;   // Guesses in a decade before it is called strong or shaky.

  const right = (turns) => turns.filter((turn) => turn.right).length;
  const average = (turns) => (turns.length ? right(turns) / turns.length : null);
  // .667, and 1.000 for perfect.
  const show = (value) => (value === null ? "" : value >= 1 ? "1.000" : (value + 1e-9).toFixed(3).slice(1));
  const tally = (turns) => `${right(turns)} for ${turns.length}`;
  const median = (numbers) => {
    const sorted = [...numbers].sort((a, b) => a - b);
    const half = sorted.length >> 1;
    return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
  };
  const keyOf = (name) => name.trim().toLocaleLowerCase("en");
  const isGuest = (name) => /^player \d+$/i.test(name.trim()); // Nobody typed a name, so it can be anyone.

  function streak(turns) {
    let [best, run] = [0, 0];
    turns.forEach((turn, i) => {
      if (i && turns[i - 1].game !== turn.game) run = 0; // A streak lasts within one game.
      run = turn.right ? run + 1 : 0;
      best = Math.max(best, run);
    });
    return best;
  }

  // The holders of a title, best first. Those with the same value share a place.
  function ranking(players, value) {
    const rows = players.map((player) => ({ player, value: value(player) })).filter((row) => row.value !== null);
    rows.sort((a, b) => b.value - a.value || a.player.name.localeCompare(b.player.name));
    return rows.map((row) => ({ ...row, place: 1 + rows.filter((other) => other.value > row.value + 1e-9).length }));
  }

  function read(games) {
    const players = new Map(); // By name, because the phone knows players only by what was typed.
    const all = [];
    games.forEach((game, g) => {
      const cards = game.players.map(() => 1);
      const people = game.players.map(({ name, cards: held, left }, i) => {
        if (isGuest(name)) return null;
        const key = keyOf(name);
        if (!players.has(key)) players.set(key, { key, color: players.size, turns: [], games: [] });
        const player = players.get(key);
        player.name = name.trim(); // As it was typed last.
        // Leaving isn't a loss, and neither is a game that ended with no winner. The guesses still count.
        if (!left && game.winner !== null) player.games.push({ game: g, cards: held, won: game.winner === i });
        return player;
      });
      // The oldest games kept only right guesses, which would make every average too high.
      if (game.turns.some((turn) => turn.player === null || !turn.result)) return;
      for (const turn of game.turns) {
        if (turn.result === "unsettled") continue; // The dates couldn't tell, so it was no guess.
        const entry = {
          game: g, right: turn.result === "right", decade: turn.decade, cards: cards[turn.player],
          clutch: game.target - Math.max(...cards) <= NEAR, ms: turn.took_ms ?? null,
        };
        if (entry.right) cards[turn.player]++;
        all.push(entry);
        people[turn.player]?.turns.push(entry);
      }
    });

    const everyone = [...players.values()].map((player) => {
      const { turns } = player;
      const inGames = Object.values(Object.groupBy?.(turns, (turn) => turn.game) ?? turns.reduce((by, turn) => { (by[turn.game] ??= []).push(turn); return by; }, {}));
      const best = inGames.filter((list) => list.length >= BEST_GAME).sort((a, b) => average(b) - average(a) || b.length - a.length)[0] ?? null;
      const times = turns.map((turn) => turn.ms).filter((ms) => ms !== null);
      return {
        ...player, average: average(turns), streak: streak(turns), clutch: turns.filter((turn) => turn.clutch), best,
        time: times.length >= TIMED ? median(times) : null, wins: player.games.filter((game) => game.won).length,
      };
    });
    const ranked = ranking(everyone.filter((player) => player.turns.length >= RANKED), (player) => player.average);
    const warming = everyone.filter((player) => player.turns.length < RANKED).sort((a, b) => b.turns.length - a.turns.length || a.name.localeCompare(b.name));

    const decades = [...new Set(all.map((turn) => turn.decade).filter(Boolean))].sort().map((decade) => {
      const turns = all.filter((turn) => turn.decade === decade);
      // The best average wins the crown, then the most right guesses.
      const holders = ranking(everyone, (player) => {
        const own = player.turns.filter((turn) => turn.decade === decade);
        return right(own) >= CROWN ? average(own) + right(own) / 1e6 : null;
      }).filter((row) => row.place === 1).map((row) => row.player);
      return { decade, turns, average: average(turns), holders };
    });

    const steps = [[1, 2], [3, 4], [5, 6], [7, 9], [10, Infinity]].map(([from, to]) => {
      const turns = all.filter((turn) => turn.cards >= from && turn.cards <= to);
      return { label: to === Infinity ? `${from} or more` : to - from === 1 ? `${from} or ${to}` : `${from} to ${to}`, turns, average: average(turns) };
    }).filter((step) => step.turns.length >= 5);

    const titles = {
      clutch: ranking(everyone, (player) => (player.clutch.length >= CLUTCH ? average(player.clutch) : null)),
      streak: ranking(everyone, (player) => (player.streak >= 2 ? player.streak : null)),
      best: ranking(everyone, (player) => (player.best ? average(player.best) + player.best.length / 1e6 : null)),
      fastest: ranking(everyone, (player) => (player.time === null ? null : -player.time)),
    };
    return { games, turns: all, players: everyone, ranked, warming, decades, steps, titles };
  }

  // How one player did against each other player: who had more cards when they were in the same game.
  function against(player, others) {
    return others.filter((other) => other.key !== player.key).map((other) => {
      const pairs = player.games.map((own) => [own.cards, other.games.find((theirs) => theirs.game === own.game)?.cards]).filter(([, theirs]) => theirs !== undefined);
      return { other, ahead: pairs.filter(([a, b]) => a > b).length, behind: pairs.filter(([a, b]) => a < b).length, tied: pairs.filter(([a, b]) => a === b).length };
    }).filter(({ ahead, behind, tied }) => ahead + behind + tied);
  }

  // The player's own best and worst decade, or null when there's too little to say.
  function extremes(player) {
    const rows = [...new Set(player.turns.map((turn) => turn.decade).filter(Boolean))].map((decade) => {
      const turns = player.turns.filter((turn) => turn.decade === decade);
      return { decade, turns, average: average(turns) };
    }).filter((row) => row.turns.length >= SPOKEN).sort((a, b) => b.average - a.average || b.turns.length - a.turns.length);
    return rows.length > 1 && rows[0].average > rows.at(-1).average ? { strong: rows[0].decade, shaky: rows.at(-1).decade } : null;
  }

  return { RANKED, CLUTCH, CROWN, TIMED, read, against, extremes, average, show, tally, right, streak };
})();

if (typeof module !== "undefined") module.exports = BoardStats;
