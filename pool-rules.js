"use strict";

// What the Song pool leans toward, with no screens. Also loaded by the tests.
// pool/settings.py and pool/bans.py do the same on the Mac. tests/bans.json checks that both agree on bans.
const PoolRules = (() => {
  const DECADES = ["1960s", "1970s", "1980s", "1990s", "2000s", "2010s", "2020s"];
  const GENRES = {
    pop: "Pop", rock: "Rock", "hip-hop": "Hip-hop", "r&b": "R&B", soul: "Soul", disco: "Disco", funk: "Funk",
    metal: "Metal", country: "Country", dance: "Dance", indie: "Indie", "movie songs": "Movie songs",
  };
  const GENRE_WORDS = {
    rap: "hip-hop", "hip hop": "hip-hop", hiphop: "hip-hop", rnb: "r&b", "r and b": "r&b", "r n b": "r&b",
    "rhythm and blues": "r&b", "heavy metal": "metal", movie: "movie songs", movies: "movie songs",
    soundtrack: "movie songs", soundtracks: "movie songs", film: "movie songs", films: "movie songs",
  };
  for (const genre of Object.keys(GENRES)) if (genre !== "r&b" && genre !== "hip-hop") GENRE_WORDS[genre] = genre;
  const FAMILIARITY = { hits: "Radio hits", known: "Well known", deep: "Deep cuts" };
  const MOST = { decades: 3, genres: 2, familiarity: 3 };
  const DECADE_AMOUNTS = ["None", "A few", "Some", "Lots"];
  const GENRE_AMOUNTS = ["Never", "Normal", "More"];
  // The same as pool.example.yaml. Used until the first songs file arrives.
  const DEFAULTS = {
    description: "Big singalong hits, mostly 70s to 90s.",
    decades: { "1960s": 1, "1970s": 3, "1980s": 3, "1990s": 3, "2000s": 2, "2010s": 1, "2020s": 1 },
    genres: { pop: 1, rock: 1, "hip-hop": 1, "r&b": 1, soul: 2, disco: 2, funk: 1, metal: 1, country: 1, dance: 1, indie: 1, "movie songs": 1 },
    always_include: [], never_include: [], seed_playlists: [],
    familiarity: { hits: 2, known: 1, deep: 1 }, region: "US", languages: ["English"], explicit: true, unheard_goal: 1000, phone_changes_through: 0,
  };

  // ---------- bans ----------

  // Lower case, with no accents, punctuation or leading "the".
  function plain(text) {
    const words = text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’‘`]/g, "").replace(/&/g, " and ")
      .replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ");
    if (words.length > 1 && words[0] === "the" && !(words.length === 2 && words[1] === "the")) words.shift();
    return words.join(" ");
  }

  // "A feat. B" and "A & B" both count as A, so a guest never makes it look like another artist.
  const leadArtist = (name) => plain(name.split(/\s*[,;&+(]\s*|\s+(?:feat\.?|ft\.?|featuring|with|and|x|vs\.?)\s+/i)[0]) || plain(name) || name;

  const withoutMusic = (words) => words.replace(/ (music|songs)$/, "");
  const lookUp = (words) => (Object.hasOwn(GENRE_WORDS, words) ? GENRE_WORDS[words] : null);
  const genreNamed = (text) => lookUp(plain(text)) ?? lookUp(withoutMusic(plain(text)));
  const decadeOf = (song) => `${song.release_date.slice(0, 3)}0s`;
  const hasWords = (text, words) => ` ${plain(text)} `.includes(` ${words} `);

  function matchesOne(entry, song, wholeArtist) {
    const genre = genreNamed(entry);
    if (genre) return (song.tags?.genres ?? []).includes(genre);
    const ban = plain(entry);
    if (!ban) { // Only punctuation, such as a band called "!!!".
      const raw = entry.trim().toLowerCase();
      return raw !== "" && [song.title, song.artist].some((name) => name.trim().toLowerCase() === raw);
    }
    const isArtist = (name) => name !== "" && (wholeArtist ? plain(song.artist) === name : hasWords(song.artist, name));
    const isTitle = (name) => {
      const short = song.title.replace(/\s*[([].*?[)\]]|\s+-\s.*$/g, "");
      return name !== "" && [plain(song.title), plain(short)].includes(name);
    };
    if (isArtist(ban) || isTitle(ban) || (song.tags?.styles ?? []).some((style) => hasWords(style, withoutMusic(ban)))) return true;
    for (const split of entry.matchAll(/\s+by\s+|\s+[-–—]\s+/gi)) {
      const left = plain(entry.slice(0, split.index));
      const right = plain(entry.slice(split.index + split[0].length));
      if (isTitle(left) && isArtist(right)) return true;
      if (split[0].trim().toLowerCase() !== "by" && isArtist(left) && isTitle(right)) return true;
    }
    return false;
  }

  // True when an entry such as an artist, a song, "song by artist" or a style describes the song.
  function matches(entry, song) {
    if (matchesOne(entry, song, false)) return true;
    // Some names have commas in them, and some people type a list. Either way it works.
    const parts = entry.split(",");
    return parts.length > 1 && parts.some((part) => matchesOne(part, song, true));
  }

  // A song without a clear familiarity counts as the kind wanted least, so it stays out when any kind is switched off.
  const familiarityAmount = (song, settings) => settings.familiarity[song.tags?.familiarity] ?? Math.min(...Object.values(settings.familiarity));
  // Banning every genre but one, or all but those on "More", asks for only those. Then a song needs just one of them, since
  // most songs have a second genre that is banned. Otherwise one banned genre keeps a song out.
  function genreSwitchedOff(song, settings) {
    const genres = song.tags?.genres ?? [];
    const amounts = Object.values(settings.genres);
    const kept = amounts.filter((amount) => amount > 0);
    const onlyKept = kept.length > 0 && kept.length < amounts.length && (kept.length === 1 || kept.every((amount) => amount === 2));
    return onlyKept ? !genres.some((genre) => settings.genres[genre] > 0) : genres.some((genre) => settings.genres[genre] === 0);
  }
  const isSwitchedOff = (song, settings) => !settings.decades[decadeOf(song)] || familiarityAmount(song, settings) === 0
    || genreSwitchedOff(song, settings);
  const isBanned = (song, settings) => isSwitchedOff(song, settings) || settings.never_include.some((entry) => matches(entry, song));

  // Songs a game may use right now.
  const playable = (songs, settings, heardIds) => songs.filter((song) => !heardIds.has(song.id) && !isBanned(song, settings));

  // Makes a game follow the amounts, whatever the loaded songs hold most of. Each step up comes up three times as often.
  // The decade is drawn first. Inside it, familiarity gets its share, and "More" genres and "Always include" count extra.
  const SHARES = [0, 1, 3, 9]; // None, a few, some, lots.
  const EXTRA = 5;
  function steer(settings) {
    const often = (song) => SHARES[familiarityAmount(song, settings)];
    return {
      narrow(songs, random) {
        const decades = [...new Set(songs.map(decadeOf))];
        let left = random() * decades.reduce((sum, d) => sum + SHARES[settings.decades[d]], 0);
        const decade = decades.find((d) => (left -= SHARES[settings.decades[d]]) < 0) ?? decades.at(-1);
        return songs.filter((song) => decadeOf(song) === decade);
      },
      weigh(songs) {
        const kinds = {};
        for (const song of songs) kinds[song.tags?.familiarity] = (kinds[song.tags?.familiarity] ?? 0) + 1;
        return songs.map((song) => (often(song) / kinds[song.tags?.familiarity])
          * ((song.tags?.genres ?? []).some((genre) => settings.genres[genre] === 2) ? EXTRA : 1)
          * (settings.always_include.some((entry) => matches(entry, song)) ? EXTRA : 1));
      },
    };
  }

  // How many unheard songs the filters leave, for warning that a game may run short. The number itself is never
  // shown, because a drop tells what was in the pool. Bans on an artist, song or style are left out for the same reason.
  function fitting(songs, settings, heardIds, test) {
    const leftOut = test ? isBanned : isSwitchedOff;
    return songs.filter((song) => !heardIds.has(song.id) && !leftOut(song, settings));
  }
  const count = (...args) => fitting(...args).length;

  // How many of these one game could deal, since two songs from one album never share a game, and by how many artists.
  function dealable(songs) {
    const albums = new Set();
    const dealt = songs.filter(({ releases = [] }) => {
      if (releases.some((album) => albums.has(album))) return false;
      releases.forEach((album) => albums.add(album));
      return true;
    });
    return { songs: dealt.length, artists: new Set(dealt.map((song) => leadArtist(song.artist))).size };
  }

  // ---------- changes, sent to the Mac later ----------

  function playlistId(link) {
    return link.trim().match(/^https:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\/\S*[?&]list=([\w-]{10,})(?=[&#]|$)/)?.[1] ?? null;
  }

  const entryKey = (entry) => (typeof entry === "string" ? entry.trim().toLowerCase() : playlistId(entry.link));

  function applyChange(settings, change) {
    const next = structuredClone(settings);
    const { path } = change;
    const dot = path.indexOf(".");
    if (dot > 0) next[path.slice(0, dot)][path.slice(dot + 1)] = change.value;
    else if ("value" in change) next[path] = change.value;
    else {
      const key = entryKey(change.add ?? change.remove);
      const others = (list) => list.filter((entry) => entryKey(entry) !== key);
      next[path] = others(next[path]);
      if ("add" in change) {
        next[path].push(change.add);
        // The same name can't be wanted and banned. The latest choice wins.
        if (path === "never_include") next.always_include = others(next.always_include);
        if (path === "always_include") next.never_include = others(next.never_include);
      }
    }
    return next;
  }

  // Adds a change to those not yet on the Mac. Numbers only go up, so the Mac can tell which it has seen.
  function recordChange(changes, change, now) {
    const target = (c) => c.path + ("value" in c ? "" : ` ${entryKey(c.add ?? c.remove)}`);
    const at = Math.max(now, ...changes.map((c) => c.at + 1));
    return [...changes.filter((c) => target(c) !== target(change)), { at, ...change }];
  }

  // Settings from the Mac, with the choices made here on top. A later request in the project chat replaces a choice.
  function mergeSettings(fromMac, changes) {
    const waiting = changes.filter(({ at, path }) => at > fromMac.phone_changes_through && at > (fromMac.chat_changed?.[path] ?? 0)
      && !(path === "seed_playlists" && at <= (fromMac.phone_playlists_through ?? 0)));
    return { settings: waiting.reduce(applyChange, fromMac), changes: waiting };
  }

  // ---------- the songs file ----------

  function readSong(encoded) {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))));
  }

  const writeSong = (song) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(song))));

  // Never puts anything from the file in a message, because the file holds sealed songs.
  const isLine = ({ key, moment, video_id, start, end }) => typeof key === "string" && ["tie", "match_point", "last_licks", "win"].includes(moment)
    && /^[\w-]{11}$/.test(video_id) && start >= 0 && end > start && end - start <= 5.01;

  function readSongsFile(text) {
    try {
      const file = JSON.parse(text);
      if (file.kind !== "songs" || file.format !== 1) return { problem: "That isn't a Hitfinity songs file." };
      const songs = file.songs.map(readSong);
      const s = file.settings;
      const good = songs.every((song) => song.id && song.title && song.artist && /^\d{4}/.test(song.release_date))
        && !Number.isNaN(Date.parse(file.made_at))
        && DECADES.every((d) => Number.isInteger(s.decades[d])) && Object.keys(GENRES).every((g) => Number.isInteger(s.genres[g]))
        && Object.keys(FAMILIARITY).every((f) => Number.isInteger(s.familiarity[f]))
        && [s.always_include, s.never_include, s.seed_playlists].every(Array.isArray)
        && typeof s.description === "string" && Number.isInteger(s.unheard_goal) && Number.isInteger(s.phone_changes_through);
      if (!good) return { problem: "That songs file is damaged. Make a new one on the Mac." };
      // One sealed song is enough to treat the whole file as secret.
      const test = file.test === true && songs.every((song) => song.sealed === false);
      // Songs already played in real games, for labeling them. Older files don't have the list.
      const played = (file.played ?? []).map(readSong);
      if (!played.every((song) => song.id && song.title && song.artist)) return { problem: "That songs file is damaged. Make a new one on the Mac." };
      // Lines for the big moments. A damaged one is left out, and never keeps the songs from loading.
      const lines = (Array.isArray(file.lines) ? file.lines : []).filter((text) => {
        try { return isLine(readSong(text)); } catch { return false; }
      });
      return { pack: { made_at: file.made_at, test, songs: file.songs }, settings: s, played, lines };
    } catch {
      return { problem: "That file can't be read. Pick the newest file from the Mac whose name starts with hitfinity-songs." };
    }
  }

  // A test song never counts as a real one, even if it slips into a real file.
  const songsIn = (pack) => pack.songs.map(readSong).filter((song) => pack.test || song.sealed !== false);

  // ---------- understanding the description ----------

  const NUMBER_WORDS = { sixties: 1960, seventies: 1970, eighties: 1980, nineties: 1990, noughties: 2000, "two thousands": 2000, fifties: 1950 };
  const DECADE = `(?:(?:19|20)?\\d0'?s|${Object.keys(NUMBER_WORDS).join("|")})`;
  const TO = "\\s*(?:to|through|thru|until|-|–)\\s*(?:the\\s+)?";
  const GENRE = ["hip[- ]?hop", "r ?& ?b", "r ?(?:n|and) ?b", "rhythm (?:and|&) blues", ...Object.keys(GENRE_WORDS).filter((w) => !/hop|^r | b$/.test(w))]
    .sort((a, b) => b.length - a.length).join("|");
  const PARTS = [
    ["range", `between\\s+(?:the\\s+)?${DECADE}\\s+and\\s+(?:the\\s+)?${DECADE}|${DECADE}${TO}${DECADE}|(?:19|20)\\d\\d${TO}(?:19|20)\\d\\d`],
    ["decade", DECADE],
    ["only", "nothing but|only|exclusively|strictly"],
    ["less", "not (?:too |so |that )?(?:much|many)|less|fewer"],
    ["no", "(?:anything|everything|all) (?:but|except)|except|without|never|nothing|not any|no more|don't want|ban|skip|avoid|hate|not|no"],
    ["few", "a few|few|a little|a bit of|little"],
    ["some", "some"],
    ["more", "more|extra"],
    ["most", "mostly|mainly|lots|plenty|loads|tons|love"],
    ["reset", "but|plus|also|then|with|and"],
    ["or", "or|nor"],
    ["fame", "deep cuts?|deep tracks?|b-sides?|(?:well|widely)[- ]known|familiar|radio (?:hits?|play)|hits?|mainstream|chart[- ]toppers?"],
    ["genre", GENRE],
    ["comma", ","],
    ["word", "[\\p{L}\\p{N}'&-]+"],
  ];
  const SCANNER = new RegExp(PARTS.map(([name, source]) => (name === "comma" ? `(?<${name}>,)` : `(?<${name}>(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}]))`)).join("|"), "giu");

  function decadeNumber(text) {
    if (NUMBER_WORDS[text]) return NUMBER_WORDS[text];
    const digits = Number(text.match(/\d+/)[0]);
    if (digits >= 1000) return Math.floor(digits / 10) * 10;
    return digits >= 30 ? 1900 + digits : 2000 + digits;
  }

  // Finds amounts for decades, genres and familiarity in plain words. It runs on the phone, so it only knows
  // the words above. The rest of the description still guides the next songs.
  function understand(text, settings) {
    const found = { decades: new Map(), genres: new Map(), familiarity: new Map() }; // name to the word that set it
    const unknownBans = [];
    let explicit = false;
    let onlyGenre = false;
    for (const sentence of text.toLowerCase().replace(/[’‘]/g, "'").split(/[.;!?\n]+/)) {
      const parts = [...sentence.matchAll(SCANNER)].map((m) => Object.entries(m.groups).find(([, value]) => value !== undefined));
      const exclusive = parts.some(([kind]) => kind === "only");
      let mode = "plain";
      let phrase = null; // Words after a "no" that don't match anything yet.
      const endPhrase = () => {
        if (phrase?.length) {
          if (phrase.some((word) => /^(explicit|swear|curs|dirty|profan)/.test(word))) explicit = true;
          else unknownBans.push(phrase.join(" "));
        }
        phrase = null;
      };
      parts.forEach(([kind, value], i) => {
        if (kind === "word") {
          if (phrase && !/^(the|any|from|of|music|songs|please|to|too|really)$/.test(value)) phrase.push(value);
          return;
        }
        if (kind === "decade" || kind === "range") {
          const [from, to = from] = (kind === "range" ? value.match(new RegExp(`${DECADE}|(?:19|20)\\d\\d`, "g")) : [value]).map(decadeNumber);
          for (const decade of DECADES) {
            if (parseInt(decade, 10) >= from && parseInt(decade, 10) <= to) found.decades.set(decade, exclusive && mode === "plain" ? "only" : mode);
          }
          phrase &&= null;
        } else if (kind === "fame") {
          const level = /deep|side/.test(value) ? "deep" : /known|familiar/.test(value) ? "known" : "hits";
          found.familiarity.set(level, exclusive && mode === "plain" ? "only" : mode);
          phrase &&= null;
        } else if (kind === "genre") {
          if (exclusive && mode === "plain") onlyGenre = true;
          found.genres.set(genreNamed(value), mode);
          phrase &&= null;
        } else if (kind === "comma" || kind === "or" || kind === "reset") {
          const banning = mode === "no";
          endPhrase();
          // "No country, metal or disco" bans all three. "No country, lots of soul" and "no country, soul" ban one.
          const later = parts.slice(i + 1);
          const stop = later.findIndex(([k]) => ["no", "less", "few", "some", "more", "most", "only", "reset"].includes(k));
          const listGoesOn = (stop < 0 ? later : later.slice(0, stop)).some(([k]) => k === "or");
          const joins = kind === "or" || value === "and" || (kind === "comma" && (!banning || listGoesOn));
          if (!joins) mode = "plain";
          else if (banning) phrase = [];
        } else {
          endPhrase();
          mode = kind === "only" ? "plain" : kind;
          if (kind === "no") phrase = [];
        }
      });
      endPhrase();
    }

    const changes = [];
    const set = (group, name, amount) => changes.push({ path: `${group}.${name}`, value: amount });
    // Asking for some decades pushes the others down. "More" and "less" leave them alone.
    for (const [group, names] of [["decades", DECADES], ["familiarity", Object.keys(FAMILIARITY)]]) {
      const words = [...found[group].values()];
      const rest = words.includes("only") ? 0 : words.some((w) => w === "plain" || w === "most") ? 1 : null;
      for (const name of names) {
        const now = settings[group][name];
        const word = found[group].get(name);
        if (word) {
          set(group, name, { no: 0, few: 1, some: 2, less: Math.min(now, Math.max(1, now - 1)), more: Math.min(3, now + 1) }[word] ?? 3);
        } else if (rest !== null) set(group, name, now === 0 ? 0 : rest); // What was switched off stays off.
      }
    }
    for (const [genre, word] of found.genres) {
      set("genres", genre, { no: 0, few: 1, some: 1, less: Math.min(1, settings.genres[genre]) }[word] ?? 2);
    }
    return { changes, unknownBans: [...new Set(unknownBans)], explicit, onlyGenre };
  }

  // Such as "Lots: 1970s, 1980s". Says what the changes set, in the screen's own words.
  function readBack(changes) {
    const lines = [];
    for (const [group, amounts, nameOf] of [["decades", DECADE_AMOUNTS, (n) => n], ["familiarity", DECADE_AMOUNTS, (n) => FAMILIARITY[n]], ["genres", GENRE_AMOUNTS, (n) => GENRES[n]]]) {
      for (let amount = MOST[group]; amount >= 0; amount--) {
        const names = changes.filter((c) => c.path.startsWith(`${group}.`) && c.value === amount).map((c) => nameOf(c.path.slice(group.length + 1)));
        if (names.length) lines.push(`${amounts[amount]}: ${names.join(", ")}`);
      }
    }
    return lines;
  }

  return {
    DECADES, GENRES, FAMILIARITY, MOST, DECADE_AMOUNTS, DEFAULTS, genreNamed, leadArtist, matches, isBanned, playable, steer, fitting, count, dealable,
    playlistId, applyChange, recordChange, mergeSettings, readSong, writeSong, readSongsFile, songsIn, understand, readBack,
  };
})();

if (typeof module !== "undefined") module.exports = PoolRules;
