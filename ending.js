"use strict";

// The winner's screen, drawn like the ending of a late 1980s console game: big square pixels, few colors, everything
// moving in steps. All of the art is made here. Every player is a small record with a face, in their own color.
// A song line plays inside the pixel television. The television is drawn around YouTube's player, never over it.

const FRAME_MS = 90;
const LEAST_PLAYER = 200; // YouTube asks for at least 200 x 200 on the real screen.
const FLOOR = 122; // Where the dance floor starts, in art pixels.
const PIX = { ink: "#0c0a1e", night: "#141150", dusk: "#3b1c78", rose: "#8f2a7c", glow: "#e0567a", sun: "#f8a05c", white: "#fcf8e8", gold: "#f8c030", amber: "#c07818", grey: "#4a4460", wood: "#8c4a28", bark: "#5c2c1c" };
const ending = { timer: null, began: 0, game: null };

// Where everything is. ART is the picture: its size in its own pixels, how large one is on the stage (cell), and how far the
// town and the dance floor are moved down (drop). TV is the player, on the stage. The winner and the crowd are in art pixels.
const WIDE = {
  ART: { w: 272, h: 224, left: -118, top: -48, cell: 4, drop: 0 }, // Wider than the stage, so the sky also fills the edges of the screen.
  TV: { x: 48, y: 172, w: 424, h: 240 }, winner: [197, 125], crowd: { left: 37, width: 795 / 4, ground: 152 },
};
let { ART, TV, winner: WINNER, crowd: CROWD } = WIDE;
const CONTROLS = 170; // The lowest part of a tall screen: the credits and the buttons.

// On an ordinary phone the winner stands under the television. A short screen gets a smaller television, and then the line
// plays on a screen of its own (playWinningLine).
function tallEnding() {
  const cell = 3;
  const [w, h] = [Math.ceil(screenFit.width / cell), Math.ceil(screenFit.height / cell)];
  const crowd = Math.floor((screenFit.height - CONTROLS) / cell) - 5;
  const winner = [Math.round(w / 2), crowd - 14];
  const top = 36; // Below the winner's name.
  const wanted = Math.ceil((LEAST_PLAYER + 1) / Number(document.documentElement.style.getPropertyValue("--tall-scale")) / cell);
  const tvHeight = Math.max(42, Math.min(wanted, winner[1] - 66 - 4 - top)); // The crown may touch the wood, never the player.
  const tvWidth = Math.max(100, wanted);
  return {
    ART: { w, h, left: 0, top: 0, cell, drop: winner[1] - 50 - FLOOR },
    TV: { x: Math.round((w - tvWidth) / 2) * cell, y: top * cell, w: tvWidth * cell, h: tvHeight * cell }, winner, crowd: { left: 2, width: w - 4, ground: crowd },
  };
}

const at = (x, y) => [Math.round((x - ART.left) / ART.cell), Math.round((y - ART.top) / ART.cell)]; // From the stage to the art.

function pen(context) {
  const rect = (x, y, w, h, color) => { context.fillStyle = color; context.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
  const oval = (x, y, rx, ry, color) => {
    for (let row = -ry; row <= ry; row++) {
      const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - (row / (ry + 0.4)) ** 2)));
      rect(x - half, y + row, half * 2 + 1, 1, color);
    }
  };
  const line = (x1, y1, x2, y2, width, color) => {
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1);
    for (let i = 0; i <= steps; i++) rect(x1 + ((x2 - x1) * i) / steps - (width - 1) / 2, y1 + ((y2 - y1) * i) / steps - (width - 1) / 2, width, width, color);
  };
  // Rows of letters, one for each pixel. A dot is empty.
  const sprite = (x, y, rows, colors) => rows.forEach((row, j) => [...row].forEach((c, i) => { if (c !== ".") rect(x + i, y + j, 1, 1, colors[c]); }));
  return { rect, oval, line, sprite };
}

const CROWN = ["G...G...G", "GG.GGG.GG", "GGGGGGGGG", "GRGGWGGRG", "AAAAAAAAA"];
const CUP = ["GGGGGGGGGGG", "G.GWGGGGA.G", "G.GWGGGGA.G", "GGGWGGGGAGG", "...GGGGA...", "....GGA....", ".....G.....", ".....G.....", "...GGGGA...", "...AAAAA..."];
const GEMS = { G: PIX.gold, A: PIX.amber, W: PIX.white, R: "#d83040" };

// A player: a record with arms, legs and a face on its label. `up` lifts the arms, `step` moves the feet.
function drawRecord(p, x, y, r, color, { up = false, step = 0, wink = false, big = false } = {}) {
  const limb = big ? 3 : 1;
  const leg = big ? 9 : 3;
  for (const side of [-1, 1]) {
    const foot = x + side * Math.round(r * 0.42);
    const lifted = step === side ? (big ? 3 : 1) : 0;
    p.line(foot, y + r - 1, foot, y + r + leg - lifted, limb, PIX.white);
    p.rect(foot - (side < 0 ? limb + 2 : 1), y + r + leg - lifted, limb + 3, big ? 4 : 2, color);
    const hand = [x + side * (r + (big ? 11 : 4)), y + (up ? -r * 0.75 : r * 0.1)];
    p.line(x + side * r * 0.9, y + 1, ...hand, limb, PIX.white);
    p.oval(...hand, big ? 3 : 1, big ? 3 : 1, PIX.white);
  }
  p.oval(x, y, r + 1, r + 1, PIX.white);
  p.oval(x, y, r, r, PIX.ink);
  if (big) for (const ring of [r - 3, r - 7]) { p.oval(x, y, ring, ring, PIX.grey); p.oval(x, y, ring - 1, ring - 1, PIX.ink); }
  p.line(x - r * 0.72, y - r * 0.5, x - r * 0.5, y - r * 0.72, big ? 3 : 1, "#8c86a8");
  const label = Math.round(r * 0.6);
  p.oval(x, y, label, label, color);
  const eye = big ? 5 : 2;
  for (const side of [-1, 1]) {
    if (!big) p.rect(x + side * eye, y - 2, 1, 2, PIX.ink);
    else if (wink) p.rect(x + side * eye - 2, y - 3, 5, 2, PIX.ink);
    else { p.rect(x + side * eye - 2, y - 7, 5, 8, PIX.white); p.rect(x + side * eye - 1, y - 5, 3, 5, PIX.ink); p.rect(x + side * eye - 1, y - 5, 1, 1, PIX.white); }
  }
  if (big) { p.rect(x - 6, y + 4, 13, 2, PIX.ink); p.rect(x - 5, y + 6, 11, 3, PIX.ink); p.rect(x - 2, y + 7, 5, 2, "#d83040"); }
  else p.rect(x - 1, y + 1, 3, 1, PIX.ink);
}

function drawSky(p, frame) {
  p.rect(0, 0, ART.w, ART.h, PIX.night);
  // Bands with a checkered row between them, because there are too few colors for a smooth sky.
  [[52, PIX.dusk], [82, PIX.rose], [102, PIX.glow], [114, PIX.sun]].forEach(([y, color]) => {
    p.rect(0, y, ART.w, FLOOR - y, color);
    for (let x = 0; x < ART.w; x += 2) { p.rect(x, y - 2, 1, 1, color); p.rect(x + 1, y - 1, 1, 1, color); p.rect(x, y - 4, 1, 1, color); }
  });
  for (let i = 0; i < 46; i++) {
    if ((frame + i * 5) % 23 < 3) continue;
    p.rect((i * 89 + 17) % ART.w, (i * 37 + 5) % 74, 1, 1, i % 3 ? PIX.white : PIX.gold);
  }
  for (let i = 0, x = 0; x < ART.w; i++) { // The town.
    const w = 9 + ((i * 7) % 8);
    const h = 12 + ((i * 13) % 22);
    p.rect(x, FLOOR - h, w, h, PIX.ink);
    for (let wy = FLOOR - h + 3; wy < FLOOR - 2; wy += 4) for (let wx = x + 2; wx < x + w - 2; wx += 3) if ((wx * 3 + wy * 5 + ((frame >> 4) % 7)) % 4 === 0) p.rect(wx, wy, 1, 2, PIX.gold);
    x += w + 1;
  }
}

function drawFloor(p, frame) {
  const colors = ["#d83068", "#3058d8", "#18a090", "#c89020"];
  const middle = ART.w / 2;
  let y = FLOOR;
  for (let row = 0; y < ART.h - ART.drop; row++) {
    const h = 5 + row * 3;
    const w = 16 + row * 7;
    for (let col = -10; col < 10; col++) {
      const lit = (row + col + 20) % 2 === (frame >> 3) % 2;
      p.rect(middle + col * w, y, w, h, lit ? colors[(row * 3 + col + 20 + (frame >> 3)) % 4] : "#201848");
      p.rect(middle + col * w, y, 1, h, PIX.ink);
    }
    p.rect(0, y, ART.w, 1, PIX.ink);
    y += h;
  }
}

// Each burst has its own place and time, always above the crowd.
function drawFireworks(p, frame) {
  const colors = [PIX.gold, "#f87098", "#58d8c0", PIX.white, "#88a8f8"];
  [[34, 30], [226, 34], [130, 16], [60, 14], [196, 14], [244, 60], [150, 46]].forEach(([wideX, y], i) => {
    const x = (wideX * ART.w) / WIDE.ART.w;
    const age = (frame + i * 11) % 44;
    if (age > 14) return;
    const color = colors[(i + Math.floor((frame + i * 11) / 44)) % 5];
    for (let spoke = 0; spoke < 12; spoke++) {
      const angle = (spoke * Math.PI) / 6;
      for (const reach of [age, age - 3]) {
        if (reach < 1 || (age > 9 && (spoke + age) % 2)) continue;
        p.rect(x + Math.cos(angle) * reach * 1.4, y + Math.sin(angle) * reach * 1.4 + age * age * 0.03, age < 6 ? 2 : 1, age < 6 ? 2 : 1, color);
      }
    }
  });
}

function drawTelevision(p, frame) {
  const [x, y] = at(TV.x, TV.y);
  const [w, h] = [TV.w / ART.cell, TV.h / ART.cell];
  for (const side of [6, w - 10]) p.line(x + side, y + h + 14, x + side + (side < 20 ? -4 : 4), y + h + 22, 3, PIX.bark);
  p.rect(x - 6, y - 5, w + 12, h + 21, PIX.ink);
  p.rect(x - 5, y - 4, w + 10, h + 19, PIX.wood);
  p.rect(x - 5, y - 4, w + 10, 1, "#c07848");
  for (let i = 0; i < 6; i++) p.rect(x - 5, y + h + 2 + i * 2, w + 10, 1, PIX.bark);
  p.rect(x - 2, y - 2, w + 4, h + 4, PIX.ink);
  p.rect(x + 4, y + h + 5, 50, 7, PIX.ink); // The speaker.
  for (let i = 0; i < 24; i++) p.rect(x + 5 + i * 2, y + h + 6, 1, 5, PIX.amber);
  for (const [i, knob] of [w - 24, w - 14].entries()) {
    p.oval(x + knob, y + h + 8, 3, 3, PIX.gold);
    p.rect(x + knob, y + h + 6 + (i && frame % 16 < 8 ? 2 : 0), 1, 3, PIX.ink);
  }
}

function drawWinner(p, frame, t, color) {
  const [x, ground] = WINNER;
  p.rect(x - 38, ground + 1, 77, 14, PIX.ink); // A turntable to stand on.
  p.rect(x - 37, ground + 1, 75, 11, PIX.wood);
  p.rect(x - 37, ground + 1, 75, 1, "#c07848");
  p.rect(x + 25, ground + 5, 6, 3, frame % 8 < 4 ? "#f84040" : "#701820");
  p.oval(x, ground, 34, 7, PIX.white);
  p.oval(x, ground, 33, 6, PIX.ink);
  p.oval(x, ground, 24, 4, PIX.grey);
  p.oval(x, ground, 23, 3, PIX.ink);
  p.oval(x, ground, 11, 2, color);
  const spin = (frame * Math.PI) / 8;
  p.rect(x + Math.cos(spin) * 28 - 2, ground + Math.sin(spin) * 5, 4, 1, PIX.white);

  const fall = Math.min(1, t / 700); // The winner drops in, lands, then dances.
  const beat = frame % 8;
  const hop = fall < 1 ? 0 : [0, 2, 4, 5, 4, 2, 0, 0][beat];
  const y = Math.round(ground - 35 - hop - (1 - fall ** 2) * 130);
  drawRecord(p, x, y, 22, color, { big: true, up: true, step: fall < 1 ? 0 : (frame >> 3) % 2 ? 1 : -1, wink: frame % 40 > 36 });
  p.sprite(x - 4, y - 28, CROWN, GEMS);
  p.sprite(x + 28, y - 28, CUP, GEMS);
  if (frame % 12 < 3) for (const [dx, dy] of [[0, -2], [0, 2], [-2, 0], [2, 0], [0, 0]]) p.rect(x + 41 + dx, y - 27 + dy, 1, 1, PIX.white);
}

function drawCrowd(p, frame, colors) {
  const { left, width, ground } = CROWD;
  colors.forEach((color, i) => {
    const x = Math.round(left + (width * (i + 0.5)) / colors.length);
    const beat = (frame + i * 3) % 8;
    drawRecord(p, x, ground - 11 - (beat < 4 ? [1, 3, 3, 1][beat] : 0), 7, color, { up: beat < 4, step: beat < 4 ? 0 : beat < 6 ? 1 : -1 });
  });
}

function drawConfetti(p, frame, t) {
  if (t < 700) return;
  const colors = [PIX.gold, "#f87098", "#58d8c0", PIX.white];
  for (let i = 0; i < 40; i++) {
    const y = (i * 53 + frame * (1 + (i % 3) * 0.5)) % (ART.h + 10);
    p.rect((i * 61 + Math.round(Math.sin((frame + i * 9) / 6) * 3)) % ART.w, y, (frame + i) % 6 < 3 ? 2 : 1, 1, colors[i % 4]);
  }
}

// The whole picture at one moment, so that any moment can be painted alone.
function drawEnding(context, t, winner, others) {
  const p = pen(context);
  const frame = Math.floor(t / FRAME_MS);
  p.rect(0, 0, ART.w, ART.h, PIX.night);
  context.save();
  context.translate(0, ART.drop);
  drawSky(p, frame);
  drawFireworks(p, frame);
  drawFloor(p, frame);
  context.restore();
  drawTelevision(p, frame);
  drawWinner(p, frame, t, winner);
  drawConfetti(p, frame, t);
  drawCrowd(p, frame, others);
}

function winScreen(message = "") {
  const { name } = game.players[game.winner];
  const line = winningLine();
  const lanes = game.players.map((player, i) => ({ name: esc(player.name.slice(0, count() > 6 ? 8 : 10)), cards: player.cards.length, color: player.left ? GONE : COLORS[i], left: Boolean(player.left) })).sort((a, b) => a.left - b.left || b.cards - a.cards);
  const { tall } = screenFit;
  ({ ART, TV, winner: WINNER, crowd: CROWD } = tall ? tallEnding() : WIDE);
  const columns = tall ? (lanes.length <= 6 ? 2 : 3) : lanes.length <= 5 ? lanes.length : Math.ceil(lanes.length / 2);
  const longest = Math.max(...lanes.map((lane) => lane.name.length + String(lane.cards).length + 1));
  const size = Math.min(tall ? 13 : 20, Math.floor((tall ? 340 : 755) / columns / (longest + 0.8)));
  const words = `${name} is the champion!`;
  if (ending.game !== game) Object.assign(ending, { game, began: performance.now() }); // Coming back from the table doesn't start it over.
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const under = (fromBottom) => screenFit.height - fromBottom;

  stage("win", `<canvas id="ending" width="${ART.w}" height="${ART.h}" aria-hidden="true" style="${box(ART.left, ART.top, ART.w * ART.cell, ART.h * ART.cell)}"></canvas>
    <p id="congratulations" class="px" style="${tall ? `${box(0, 22, screenFit.width, 24)}font-size:19px` : `${box(28, 22, 795, 40)}font-size:32px`}">Congratulations!</p>
    <h1 id="champion-name" class="px" style="${tall ? `${box(0, 50, screenFit.width, 46)}line-height:46px;font-size:${Math.min(40, Math.floor(370 / name.length))}px` : `${box(8, 66, 835, 80)}font-size:72px`}">${esc(name)}</h1>
    <div id="tv" style="${box(TV.x, TV.y, TV.w, TV.h)}">${line
      ? `<button id="win-line" class="px"><b>Push start</b><small>${message ? esc(message) : "Play a victory line"}</small></button>`
      : '<div id="the-end" class="px">The end</div>'}</div>
    <div id="credits" class="px" style="${tall ? box(14, under(CONTROLS - 6), screenFit.width - 28, 102) : box(28, 572, 795, 122)}"><p id="credits-line" ${tall ? `style="font-size:${Math.min(13, Math.floor(345 / words.length))}px"` : ""} aria-label="${esc(words)}"></p>
      <p id="credits-target" class="small">First to ${game.target}${game.extra ? `, after ${plural(game.extra, "extra inning")}` : ""}</p>
      <div id="scores" style="grid-template-columns:repeat(${columns},auto);font-size:${size}px">${lanes.map((lane) => `<span style="color:${lane.color}">${lane.name} ${lane.cards}</span>`).join("")}</div></div>
    <button id="table" class="px menu" style="${tall ? box(14, under(56), 88, 46) : box(28, 706, 210, 76)}">Table</button>
    <button id="new" class="px menu" style="${tall ? `${box(112, under(56), screenFit.width - 224, 46)}font-size:16px` : `${box(252, 706, 347, 76)}font-size:26px`}">New game</button>
    ${game.test || inGroup() ? "" : `<button id="label-songs" class="px menu" style="${tall ? box(screenFit.width - 102, under(56), 88, 46) : box(613, 706, 210, 76)}">Label<br>songs</button>`}`, () => winScreen(message));

  const canvas = document.getElementById("ending");
  const typed = document.getElementById("credits-line");
  const context = canvas.getContext("2d");
  const others = game.players.flatMap((player, i) => (i === game.winner || player.left ? [] : [COLORS[i]]));
  const paint = () => {
    const t = still ? 1e4 : performance.now() - ending.began;
    drawEnding(context, t, COLORS[game.winner], others);
    typed.textContent = words.slice(0, Math.max(0, Math.floor((t - 700) / 55)));
  };
  clearInterval(ending.timer);
  paint();
  if (!still) ending.timer = setInterval(() => { if (canvas.isConnected) paint(); else clearInterval(ending.timer); }, FRAME_MS);

  if (line) on("win-line", () => playWinningLine(line, winScreen));
  on("table", () => tableScreen(() => winScreen()));
  if (!game.test && !inGroup()) on("label-songs", () => labelsScreen(() => winScreen()));
  on("new", endGame);
}
