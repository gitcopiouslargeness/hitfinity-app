"use strict";

// Draws a link as a QR code, on this phone alone. It holds a key, so no website may draw it for us.
// Only what a link needs: bytes, middle error correction (level M), up to version 15. tests/qr.test.js compares it with segno.
const Qr = (() => {
  // For each version: error correction bytes in a block, and how many blocks.
  const LEVEL_M = [[10, 1], [16, 1], [26, 1], [18, 2], [24, 2], [16, 4], [18, 4], [22, 4], [22, 5], [26, 5], [30, 5], [22, 8], [22, 9], [24, 9], [24, 10]];
  const MASKS = [(r, c) => (r + c) % 2, (r) => r % 2, (r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2,
    (r, c) => ((r * c) % 2) + ((r * c) % 3), (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2];

  const alignmentAt = (version) => {
    if (version === 1) return [];
    const count = Math.floor(version / 7) + 2;
    const step = Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
    return [6, ...Array.from({ length: count - 1 }, (_, i) => version * 4 + 10 - step * (count - 2 - i))];
  };

  // Multiplies in the field of 256 numbers that QR codes count in.
  function times(a, b) {
    let product = 0;
    for (let i = 7; i >= 0; i--) product = (product << 1) ^ ((product >> 7) * 0x11d) ^ (((b >> i) & 1) * a);
    return product;
  }

  function correction(data, length) {
    const divisor = Array(length).fill(0);
    divisor[length - 1] = 1;
    for (let i = 0, root = 1; i < length; i++, root = times(root, 2)) {
      for (let j = 0; j < length; j++) divisor[j] = times(divisor[j], root) ^ (divisor[j + 1] ?? 0);
    }
    const rest = Array(length).fill(0);
    for (const byte of data) {
      const factor = byte ^ rest.shift();
      rest.push(0);
      divisor.forEach((d, i) => { rest[i] ^= times(d, factor); });
    }
    return rest;
  }

  // The rows and columns with their fixed parts. null is a place for data.
  function frame(version) {
    const size = version * 4 + 17;
    const grid = Array.from({ length: size }, () => Array(size).fill(null));
    const square = (row, col, reach, dark) => {
      for (let r = -reach; r <= reach; r++) for (let c = -reach; c <= reach; c++) if (grid[row + r]?.[col + c] !== undefined) grid[row + r][col + c] = dark(Math.max(Math.abs(r), Math.abs(c)));
    };
    for (let i = 0; i < size; i++) grid[6][i] = grid[i][6] = i % 2 === 0;
    for (const [row, col] of [[3, 3], [3, size - 4], [size - 4, 3]]) square(row, col, 4, (ring) => ring !== 2 && ring !== 4);
    const spots = alignmentAt(version);
    for (const row of spots) for (const col of spots) if (![[6, 6], [6, size - 7], [size - 7, 6]].some(([r, c]) => r === row && c === col)) square(row, col, 2, (ring) => ring !== 1);
    writeFormat(grid, 0); // Keeps its places free.
    if (version >= 7) {
      let rest = version;
      for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >> 11) * 0x1f25);
      for (let i = 0; i < 18; i++) {
        const dark = Boolean((((version << 12) | rest) >> i) & 1);
        grid[Math.floor(i / 3)][size - 11 + (i % 3)] = grid[size - 11 + (i % 3)][Math.floor(i / 3)] = dark;
      }
    }
    return grid;
  }

  function writeFormat(grid, mask) {
    const size = grid.length;
    let rest = mask; // Level M is 00, so the mask is all there is to say.
    for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >> 9) * 0x537);
    const bits = ((mask << 10) | rest) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      const dark = Boolean((bits >> i) & 1);
      grid[i < 6 ? i : i < 8 ? i + 1 : size - 15 + i][8] = dark;
      grid[8][i < 8 ? size - 1 - i : i === 8 ? 7 : 14 - i] = dark;
    }
    grid[size - 8][8] = true;
  }

  // How hard a pattern is to read. The mask with the lowest number wins.
  function penalty(grid) {
    const size = grid.length;
    const lines = [...grid, ...grid.map((_, c) => grid.map((row) => row[c]))].map((line) => line.map(Number).join(""));
    let points = 0;
    for (const line of lines) {
      for (const [run] of line.matchAll(/0{5,}|1{5,}/g)) points += run.length - 2;
      for (const pattern of ["10111010000", "00001011101"]) for (let at = line.indexOf(pattern); at >= 0; at = line.indexOf(pattern, at + 1)) points += 40;
    }
    for (let r = 1; r < size; r++) for (let c = 1; c < size; c++) if (grid[r][c] === grid[r - 1][c] && grid[r][c] === grid[r][c - 1] && grid[r][c] === grid[r - 1][c - 1]) points += 3;
    const dark = grid.flat().filter(Boolean).length;
    return points + Math.floor(Math.abs((dark * 100) / size ** 2 - 50) / 5) * 10;
  }

  function make(text, onlyMask = null) {
    const bytes = [...new TextEncoder().encode(text)];
    for (let version = 1; version <= LEVEL_M.length; version++) {
      const [perBlock, blocks] = LEVEL_M[version - 1];
      const empty = frame(version);
      const all = Math.floor(empty.flat().filter((cell) => cell === null).length / 8);
      const room = all - perBlock * blocks;
      const counter = version < 10 ? 8 : 16;
      if (bytes.length > room - (4 + counter) / 8) continue;

      const bits = `0100${bytes.length.toString(2).padStart(counter, "0")}${bytes.map((b) => b.toString(2).padStart(8, "0")).join("")}0000`;
      const data = bits.match(/.{1,8}/g).map((b) => parseInt(b.padEnd(8, "0"), 2)).slice(0, room);
      for (let i = 0; data.length < room; i++) data.push(i % 2 ? 0x11 : 0xec);

      const short = Math.floor(room / blocks);
      const parts = Array.from({ length: blocks }, (_, i) => data.splice(0, short + (i >= blocks - (room % blocks) ? 1 : 0)));
      const checks = parts.map((part) => correction(part, perBlock));
      const mixed = [parts, checks].flatMap((lists) => Array.from({ length: Math.max(...lists.map((l) => l.length)) }, (_, i) => lists.map((l) => l[i])).flat()).filter((byte) => byte !== undefined);
      const stream = mixed.map((b) => b.toString(2).padStart(8, "0")).join("");

      const masked = (mask) => {
        const grid = empty.map((row) => [...row]);
        const size = grid.length;
        let next = 0;
        for (let right = size - 1, up = true; right > 0; right -= 2, up = !up) {
          if (right === 6) right = 5; // The column with the dots isn't used.
          for (let i = 0; i < size; i++) {
            const row = up ? size - 1 - i : i;
            for (const col of [right, right - 1]) if (grid[row][col] === null) grid[row][col] = (stream[next++] === "1") !== (MASKS[mask](row, col) === 0);
          }
        }
        writeFormat(grid, mask);
        return grid;
      };
      if (onlyMask !== null) return masked(onlyMask);
      return MASKS.map((_, mask) => masked(mask)).map((grid) => [penalty(grid), grid]).reduce((best, one) => (one[0] < best[0] ? one : best))[1];
    }
    throw new Error("The link is too long for a code.");
  }

  // With the empty edge that cameras need.
  function svg(text, label) {
    const grid = make(text);
    const size = grid.length + 8;
    const path = grid.flatMap((row, r) => row.map((dark, c) => (dark ? `M${c + 4} ${r + 4}h1v1h-1z` : ""))).join("");
    return `<svg class="qr" viewBox="0 0 ${size} ${size}" role="img" aria-label="${label}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path d="${path}"/></svg>`;
  }

  return { make, svg };
})();

if (typeof module !== "undefined") module.exports = Qr;
