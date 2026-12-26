"use strict";

// Phase 1 playback test. Nothing from YouTube is requested until the DJ taps play.

const DJ = "Maya";
const CLIP_MS = 14700; // Stop command goes out here, so the sound ends inside 15 s.
const TICK_MS = 50;
const SECOND_TAP_HINT_MS = 3000;
const main = document.getElementById("main");

const report = {
  userAgent: navigator.userAgent,
  installed: matchMedia("(display-mode: standalone)").matches,
  sizes: [],
  turns: [],
  clips: [],
};
let songs = []; // [{ videoId, start }], typed in on this phone and kept only here
let song = 0;
let audio = null;
let wakeLock = null;

// ---------- small helpers ----------

function show(name, html) {
  document.body.dataset.screen = name;
  main.innerHTML = html;
  window.scrollTo(0, 0);
}

function on(id, handler) {
  document.getElementById(id).addEventListener("click", handler);
}

function pageSize() {
  return {
    width: innerWidth,
    height: innerHeight,
    pixelRatio: devicePixelRatio,
    screen: `${screen.width} x ${screen.height}`,
    orientation: screen.orientation ? `${screen.orientation.type} ${screen.orientation.angle}` : "unknown",
    fullScreen: Boolean(document.fullscreenElement),
  };
}

function recordSize(why) {
  report.sizes.push({ why, ...pageSize() });
}

function sizeText() {
  const s = pageSize();
  return `${s.width} x ${s.height}, ${s.orientation}${s.fullScreen ? ", full screen" : ""}`;
}

// ---------- start screen ----------

function videoIdFrom(text) {
  const trimmed = text.trim();
  if (/^[\w-]{11}$/.test(trimmed)) return trimmed;
  return trimmed.match(/(?:[?&]v=|youtu\.be\/|\/embed\/)([\w-]{11})(?![\w-])/)?.[1] ?? null;
}

function startScreen() {
  const kept = JSON.parse(localStorage.getItem("songs") || "[]");
  recordSize("start");
  show("start", `
    <h1>Playback test</h1>
    ${report.installed ? "" : "<p><b>This is open in the browser, not as the installed app. Install it first, then open it from its icon.</b></p>"}
    <p>Paste the three test song links. Then type where each should start, in seconds. Pick a spot you will recognise, such as the first word of a chorus.</p>
    ${[0, 1, 2].map((i) => `<fieldset>
      <label>Song ${i + 1} link <input id="link${i}" class="link" autocomplete="off"></label>
      <label>starts at <input id="s${i}" type="number" inputmode="decimal" min="0" step="0.1"> seconds</label></fieldset>`).join("")}
    <p id="problem" role="alert"></p>
    <button id="go" class="main">Next: turn test</button>
    <footer>
      <a href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>
      <a href="https://policies.google.com/privacy">Google Privacy Policy</a>
    </footer>`);
  [0, 1, 2].forEach((i) => {
    document.getElementById(`link${i}`).value = kept[i]?.videoId ?? "";
    document.getElementById(`s${i}`).value = kept[i]?.start ?? 45;
  });
  on("go", () => {
    songs = [0, 1, 2].map((i) => ({
      videoId: videoIdFrom(document.getElementById(`link${i}`).value),
      start: parseFloat(document.getElementById(`s${i}`).value),
    }));
    const bad = songs.findIndex((s) => !s.videoId || !(s.start >= 0));
    if (bad !== -1) {
      document.getElementById("problem").textContent = `Song ${bad + 1} needs a YouTube link and a start time.`;
      return;
    }
    localStorage.setItem("songs", JSON.stringify(songs));
    turnTest();
  });
}

// ---------- turn test ----------

function turnTest() {
  const flips = [];
  const listener = () => {
    flips.push(sizeText());
    document.getElementById("flips").textContent = String(flips.length);
    document.getElementById("size").textContent = sizeText();
  };
  const orientation = screen.orientation;
  orientation?.addEventListener("change", listener);

  show("turntest", `
    <h1>Turn test</h1>
    <p>Turn the phone as if you were showing the DJ, then turn it back. Try it a few times.</p>
    <p>Screen flips seen: <b id="flips">0</b><br>Page size: <b id="size">${sizeText()}</b></p>
    <button id="lock">Go full screen and hold the screen still</button>
    <p id="lock-result"></p>
    <button id="next" class="main">Next: song 1</button>`);

  let locked = "not tried";
  on("lock", async () => {
    report.turns.push({ lock: locked, flips: flips.splice(0) });
    try {
      await document.documentElement.requestFullscreen();
      await orientation.lock(orientation.type);
      locked = "locked";
    } catch (error) {
      locked = `refused: ${error.name}`;
    }
    recordSize("after lock");
    document.getElementById("flips").textContent = "0";
    document.getElementById("size").textContent = sizeText();
    document.getElementById("lock-result").textContent =
      locked === "locked" ? "Locked. Turn the phone again and see if it still flips." : `The browser said no (${locked}).`;
  });
  on("next", async () => {
    orientation?.removeEventListener("change", listener);
    report.turns.push({ lock: locked, flips });
    try {
      wakeLock = await navigator.wakeLock.request("screen");
    } catch { /* The screen may dim. The test still works. */ }
    guesserScreen();
  });
}

// ---------- one song ----------

function guesserScreen() {
  show("turn", `
    <h1>Song ${song + 1} of ${songs.length}</h1>
    <p>Turn the screen toward ${DJ}. Don't pass the phone.</p>
    <button id="play" class="huge">I'm ${DJ}. Play it</button>`);
  on("play", playClip);
}

function loadYouTube() {
  if (window.YT?.Player) return Promise.resolve();
  return new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = resolve;
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = () => {
      script.remove();
      reject(new Error("youtube"));
    };
    document.head.append(script);
  });
}

async function playClip() {
  const tappedAt = performance.now();
  audio ??= new AudioContext();
  audio.resume();

  const clip = {
    song: song + 1, askedStart: songs[song].start, playerShownMs: null, musicStartedMs: null,
    measuredStart: null, playedMs: 0, oneTap: true, autoplayBlocked: false, error: null,
    states: [], flips: [], endedBy: null, titleAfter: null,
  };
  report.clips.push(clip);

  show("player", `
    <div id="player-box"><div id="player"></div></div>
    <div id="player-text"><p id="note">Starting...</p><button id="stop">Stop now</button></div>`);
  const note = document.getElementById("note");
  const onFlip = () => clip.flips.push(sizeText());
  screen.orientation?.addEventListener("change", onFlip);

  let player = null;
  let timer = null;
  let finished = false;

  async function finish(endedBy) {
    if (finished) return;
    finished = true;
    clip.endedBy = endedBy;
    clearInterval(timer);
    screen.orientation?.removeEventListener("change", onFlip);
    if (player?.stopVideo) {
      player.stopVideo();
      // Stop first, then remove. Wait briefly for YouTube to confirm.
      for (let i = 0; i < 10 && player.getPlayerState() === 1; i++) {
        await new Promise((r) => setTimeout(r, 25));
      }
      player.destroy();
    }
    document.getElementById("player-box").remove();
    chime();
    clip.titleAfter = document.title;
    afterScreen(clip);
  }
  on("stop", () => finish("stop button"));

  const { videoId } = songs[song];
  try {
    await loadYouTube();
  } catch {
    clip.error = "could not reach YouTube";
    return finish("error");
  }
  if (finished) return;

  player = new YT.Player("player", {
    width: "100%",
    height: "100%",
    videoId,
    playerVars: { playsinline: 1, origin: location.origin },
    events: {
      onReady: () => {
        if (finished) return;
        clip.playerShownMs = Math.round(performance.now() - tappedAt);
        // This starts playing by itself, and takes fractions of a second.
        player.loadVideoById({ videoId, startSeconds: clip.askedStart });
        setTimeout(() => {
          if (!finished && clip.musicStartedMs === null && player.getPlayerState() !== 1) askForSecondTap();
        }, SECOND_TAP_HINT_MS);
      },
      onStateChange: (event) => {
        clip.states.push([Math.round(performance.now() - tappedAt), event.data]);
        if (event.data === 0) finish("video ended");
      },
      onAutoplayBlocked: () => {
        clip.autoplayBlocked = true;
        askForSecondTap();
      },
      onError: (event) => {
        clip.error = `YouTube error ${event.data}`;
        finish("error");
      },
    },
  });

  function askForSecondTap() {
    if (clip.musicStartedMs !== null) return;
    clip.oneTap = false;
    note.textContent = "If it isn't playing, tap YouTube's own play button.";
  }

  // The clock runs only while the song itself moves forward, so ads and buffering don't use up the clip.
  let last = performance.now();
  let first = null;
  timer = setInterval(() => {
    const now = performance.now();
    const elapsed = now - last;
    last = now;
    if (!player?.getPlayerState || player.getPlayerState() !== 1) return;
    const position = player.getCurrentTime();
    const inClip = position >= clip.askedStart - 3 && position <= clip.askedStart + 20;
    if (clip.musicStartedMs === null) {
      if (inClip && first && position > first.position) {
        // Work back from this reading to the moment the song began to move.
        const lag = Math.min((position - first.position) * 1000, now - first.at);
        clip.measuredStart = Number(first.position.toFixed(2));
        clip.musicStartedMs = Math.round(now - lag - tappedAt);
        clip.playedMs = lag;
        note.textContent = "Playing";
      } else if (inClip && !first) {
        first = { position, at: now };
      }
      return;
    }
    if (inClip) clip.playedMs += elapsed;
    if (clip.playedMs >= CLIP_MS || position >= clip.askedStart + 15) finish("time");
  }, TICK_MS);
}

function chime() {
  if (!audio) return;
  [[784, 0], [1175, 0.18]].forEach(([frequency, delay]) => {
    const at = audio.currentTime + delay;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.exponentialRampToValueAtTime(0.4, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
    tone.connect(volume).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 1);
  });
}

// ---------- questions after each song ----------

const QUESTIONS = [
  ["title", "Before anything else, pull down the notification shade, then check the lock screen. Is the song's title there?", ["No", "Yes"]],
  ["ad", "Did an ad appear or play?", ["No", "Yes"]],
  ["start", "Did it start in the right place?", ["Yes", "Too early", "Too late"]],
  ["tap", "Did one tap start the sound?", ["Yes", "Needed a second tap", "No sound"]],
  ["flip", "Did the screen flip while turning the phone?", ["No", "Yes"]],
];

function afterScreen(clip) {
  clip.answers = {};
  const lastSong = song === songs.length - 1;
  show("after", `
    <h1>Turn the phone back</h1>
    ${clip.error ? `<p><b>This one failed: ${clip.error}</b></p>` : ""}
    ${QUESTIONS.map(([key, text, options]) => `<fieldset><legend>${text}</legend>
      ${options.map((o) => `<button data-key="${key}" aria-pressed="false">${o}</button>`).join("")}</fieldset>`).join("")}
    <button id="again">Play this song again</button>
    <button id="next" class="main">${lastSong ? "See the results" : `Next: song ${song + 2}`}</button>`);
  main.querySelectorAll("[data-key]").forEach((button) => button.addEventListener("click", () => {
    clip.answers[button.dataset.key] = button.textContent;
    main.querySelectorAll(`[data-key="${button.dataset.key}"]`).forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
  }));
  on("again", guesserScreen);
  on("next", () => {
    if (lastSong) return resultsScreen();
    song += 1;
    guesserScreen();
  });
}

// ---------- results ----------

async function resultsScreen() {
  recordSize("end");
  wakeLock?.release();
  if (document.fullscreenElement) await document.exitFullscreen();
  const lines = report.clips.map((c) => {
    const off = c.measuredStart === null ? "never started" : `started ${(c.measuredStart - c.askedStart).toFixed(2)} s from the set point`;
    const answers = Object.entries(c.answers).map(([k, v]) => `${k}: ${v}`).join(", ") || "no answers";
    return `Song ${c.song}: ${off}, played ${(c.playedMs / 1000).toFixed(1)} s, ` +
      `${c.oneTap ? "one tap" : "second tap needed"}, ended by ${c.endedBy}${c.error ? `, ${c.error}` : ""}\n   ${answers}`;
  });
  show("results", `<h1>Results</h1><p id="copied">Copy these and paste them to Claude.</p>
    <button id="copy" class="main">Copy results</button><button id="restart">Run the test again</button>
    <pre id="text"></pre>`);
  document.getElementById("text").textContent = `Page size: ${sizeText()}\n\n${lines.join("\n")}`;
  on("restart", () => location.reload());
  on("copy", async () => {
    const text = `${document.getElementById("text").textContent}\n\n${JSON.stringify(report)}`;
    const copied = await navigator.clipboard.writeText(text).then(() => true, () => false);
    document.getElementById("copied").textContent = copied
      ? "Copied. Paste them to Claude."
      : "Could not copy. Take a screenshot of this page and send it to Claude.";
  });
}

navigator.serviceWorker?.register("sw.js");
startScreen();
