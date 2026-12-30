"use strict";

// The picture of one game for the group text, drawn on the viewer's own phone.
const PICTURE = { width: 1080, height: 1350 };

async function drawGame(game, colorOf, record) {
  await Promise.all(['116px "Press Start 2P"', '800 34px "DM Sans"', '700 34px "DM Sans"'].map((font) => document.fonts.load(font)));
  const canvas = Object.assign(document.createElement("canvas"), PICTURE);
  const c = canvas.getContext("2d");
  const [INK, PAPER] = ["#17131a", "#fff8ea"];
  const pixel = (size) => `${size}px "Press Start 2P", monospace`;
  const plain = (size, weight = 700) => `${weight} ${size}px "DM Sans", system-ui, sans-serif`;
  // Writes one line, smaller if it wouldn't fit.
  const write = (text, x, y, { font, size, color, align = "left", most = Infinity }) => {
    c.font = font(size);
    const wide = c.measureText(text).width;
    if (wide > most) c.font = font(Math.floor((size * most) / wide));
    Object.assign(c, { fillStyle: color, textAlign: align, textBaseline: "middle" });
    c.fillText(text, x, y);
  };
  const order = game.players.map((player, i) => ({ ...player, i })).sort((a, b) => (b.i === game.winner) - (a.i === game.winner) || b.cards - a.cards || a.name.localeCompare(b.name));
  const winner = game.winner === null ? null : order[0]; // Everyone but one player left.

  c.fillStyle = "#dcab55";
  c.fillRect(0, 0, PICTURE.width, PICTURE.height);
  write("Hitfinity", 60, 70, { font: (s) => plain(s, 800), size: 34, color: INK });
  write(`${record.day}, first to ${game.target}`, 1020, 70, { font: (s) => plain(s, 800), size: 34, color: INK, align: "right" });
  write(winner ? `${winner.name.toUpperCase()} WINS` : "NO WINNER", 60, 190, { font: pixel, size: 116, color: INK, most: 960 });

  // The race, as on the game's own screen: one groove for each player, and a full turn is the winning number.
  const [X, Y, R] = [360, 582, 298];
  const gap = Math.min(30, 212 / order.length);
  const disc = (radius, color) => { c.beginPath(); c.arc(X, Y, radius, 0, Math.PI * 2); c.fillStyle = color; c.fill(); };
  disc(R, INK);
  order.forEach((player, row) => {
    const radius = 273 - row * gap;
    const end = -Math.PI / 2 + Math.PI * 2 * Math.min(0.9999, player.cards / game.target);
    Object.assign(c, { lineCap: "butt", lineWidth: 2, strokeStyle: "#352c3a" });
    c.beginPath(); c.arc(X, Y, radius, 0, Math.PI * 2); c.stroke();
    Object.assign(c, { lineCap: "round", lineWidth: gap * 0.74, strokeStyle: colorOf(player) });
    c.beginPath(); c.arc(X, Y, radius, -Math.PI / 2, end); c.stroke();
  });
  c.fillStyle = "#fff";
  c.fillRect(X - 5, Y - R + 4, 10, order.length * gap + 14);
  disc(48, winner ? colorOf(winner) : "#fff8ea");
  disc(8, INK);

  let y = 370;
  for (const [value, ...lines] of record.facts) {
    write(value, 700, y, { font: pixel, size: 60, color: INK, most: 330 });
    lines.forEach((line, i) => write(line, 700, y + 68 + i * 42, { font: plain, size: 34, color: INK, most: 330 }));
    y += 210;
  }

  c.fillStyle = INK;
  c.fillRect(0, 920, PICTURE.width, 430);
  const step = Math.min(57, 390 / order.length);
  order.forEach((player, row) => {
    const at = 1135 + (row - (order.length - 1) / 2) * step;
    const size = Math.min(32, step * 0.6);
    write(player.name.toUpperCase(), 60, at, { font: pixel, size, color: colorOf(player), most: 340 });
    write(`${player.cards} ${player.cards === 1 ? "card" : "cards"}${player.left ? ", left early" : ""}`, 440, at, { font: plain, size, color: PAPER });
    write(record.tallies[player.i], 1020, at, { font: plain, size, color: PAPER, align: "right" });
  });
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}
