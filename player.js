"use strict";

// Plays one clip through YouTube's own player. Nothing from YouTube is requested until the DJ taps play.

const STOP_EARLY_MS = 300; // The stop command goes out this long before the clip's end, so the sound ends inside it.
const TICK_MS = 50;
const SECOND_TAP_HINT_MS = 3000;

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

// Shows the player, plays one clip, stops it, removes the player, then calls onEnd.
// The player has a screen of its own, or goes inside `host`, an element of the screen that is showing.
async function playClip(videoId, { start, end }, onEnd, { stopEarlyMs = STOP_EARLY_MS, host = null } = {}) {
  wakeAudio();
  hush();
  letSpeakerSleep(); // The music keeps it awake now.

  const stopAfterMs = (end - start) * 1000 - stopEarlyMs;
  const clip = { started: false, playedMs: 0, error: null, completed: false };

  const playerBox = '<div id="player-box"><div id="player"></div></div>';
  if (host) host.innerHTML = playerBox;
  else show("player", `${playerBox}<div id="player-text"><p id="note">Starting...</p><button id="stop">Stop early</button></div>`);
  const note = document.getElementById("note") ?? {};
  const onHide = () => { if (document.hidden) finish("screen closed"); };
  const onOffline = () => {
    clip.error = "the connection dropped";
    finish("error");
  };
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("offline", onOffline);

  let player = null;
  let timer = null;
  let finished = false;

  async function finish(endedBy) {
    if (finished) return;
    finished = true;
    // A clip counts once the song was heard, unless something outside the table cut it off.
    clip.completed = clip.started && ["time", "stop button", "video ended"].includes(endedBy);
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("offline", onOffline);
    if (player?.stopVideo) {
      player.stopVideo();
      // Stop first, then remove. Wait briefly for YouTube to confirm.
      for (let i = 0; i < 10 && player.getPlayerState() === 1; i++) {
        await new Promise((r) => setTimeout(r, 25));
      }
      player.destroy();
    }
    document.getElementById("player-box")?.remove();
    onEnd(clip);
  }
  if (document.getElementById("stop")) on("stop", () => finish("stop button"));

  try {
    await loadYouTube();
  } catch {
    clip.error = "could not reach YouTube";
    return finish("error");
  }
  if (finished) return;
  if (host && !host.isConnected) return finish("left");

  player = new YT.Player("player", {
    width: "100%",
    height: "100%",
    videoId,
    playerVars: { playsinline: 1, origin: location.origin },
    events: {
      onReady: () => {
        if (finished) return;
        // This starts playing by itself, and takes fractions of a second.
        player.loadVideoById({ videoId, startSeconds: start });
        setTimeout(() => {
          if (!finished && !clip.started && player.getPlayerState() !== 1) askForSecondTap();
        }, SECOND_TAP_HINT_MS);
      },
      onStateChange: (event) => {
        if (event.data === 0) finish("video ended");
      },
      onAutoplayBlocked: () => askForSecondTap(),
      onError: (event) => {
        clip.error = `YouTube error ${event.data}`;
        finish("error");
      },
    },
  });

  function askForSecondTap() {
    if (!clip.started) note.textContent = "If it isn't playing, tap YouTube's own play button.";
  }

  // The clock runs only while the song itself moves forward, so ads and buffering don't use up the clip.
  let last = performance.now();
  let first = null;
  timer = setInterval(() => {
    if (host && !host.isConnected) return finish("left"); // Someone went on to another screen, which took the player away.
    const now = performance.now();
    const elapsed = now - last;
    last = now;
    if (!player?.getPlayerState || player.getPlayerState() !== 1) return;
    const position = player.getCurrentTime();
    const inClip = position >= start - 3 && position <= end + 5;
    if (!clip.started) {
      if (inClip && first && position > first.position) {
        // Work back from this reading to the moment the song began to move.
        clip.playedMs = Math.min((position - first.position) * 1000, now - first.at);
        clip.started = true;
        note.textContent = "Playing";
      } else if (inClip && !first) {
        first = { position, at: now };
      }
      return;
    }
    if (inClip) clip.playedMs += elapsed;
    if (clip.playedMs >= stopAfterMs || position >= end) finish("time");
  }, TICK_MS);
}
