// Decodes the game's own picture files (DDS and TGA), which browsers cannot
// show. PNG, JPEG and WebP pass through untouched.

export interface Pixels {
  width: number;
  height: number;
  /** Red, green, blue, alpha per pixel, row by row from the top. */
  data: Uint8ClampedArray<ArrayBuffer>;
}

export type Picture = { kind: "pixels"; pixels: Pixels } | { kind: "ready"; type: string };

const MAX_SIDE = 4096;
/** Animated pictures have all their frames side by side. */
const MAX_STRIP = 32768;

/** What a browser can already show, judged by content: mods often rename a
 * PNG to .dds and the game does not mind. */
function readyType(bytes: Uint8Array): string | null {
  const starts = (...expected: number[]) => expected.every((value, index) => bytes[index] === value);
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45) return "image/webp";
  if (starts(0x42, 0x4d)) return "image/bmp";
  return null;
}

/** Null when the file is damaged or in a format no mod was seen using. An
 * animated picture is a film strip of `frames`: only the first one is kept,
 * except of a ready picture, which is left as it is. */
export function readPicture(bytes: Uint8Array, frames = 1): Picture | null {
  const type = readyType(bytes);
  if (type) return { kind: "ready", type };
  try {
    const isDds = bytes[0] === 0x44 && bytes[1] === 0x44 && bytes[2] === 0x53 && bytes[3] === 0x20;
    const pixels = isDds ? readDds(bytes) : readTga(bytes);
    return pixels && { kind: "pixels", pixels: firstFrame(pixels, frames) };
  } catch (error) {
    // Reading past the end of a cut-off file.
    if (error instanceof RangeError) return null;
    throw error;
  }
}

function firstFrame(pixels: Pixels, frames: number): Pixels {
  const width = Math.floor(pixels.width / frames);
  if (frames <= 1 || width < 1) return pixels;
  const { height } = pixels;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) data.set(pixels.data.subarray(y * pixels.width * 4, (y * pixels.width + width) * 4), y * width * 4);
  return { width, height, data };
}

function blank(width: number, height: number): Pixels | null {
  if (width <= 0 || height <= 0 || width > MAX_STRIP || height > MAX_SIDE || width * height > MAX_SIDE ** 2) return null;
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

function readDds(bytes: Uint8Array): Pixels | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const pixels = blank(view.getUint32(16, true), view.getUint32(12, true));
  if (!pixels) return null;
  const flags = view.getUint32(80, true);
  if (flags & 0x4) {
    let code = String.fromCharCode(...bytes.subarray(84, 88));
    let start = 128;
    if (code === "DX10") {
      const format = view.getUint32(128, true);
      start = 148;
      if (format === 87 || format === 91) return readRaw(view, pixels, start, 32, [0xff0000, 0xff00, 0xff, 0xff000000]);
      if (format === 28 || format === 29) return readRaw(view, pixels, start, 32, [0xff, 0xff00, 0xff0000, 0xff000000]);
      code = format >= 70 && format <= 72 ? "DXT1" : format >= 73 && format <= 75 ? "DXT3" : format >= 76 && format <= 78 ? "DXT5" : "";
    }
    return code === "DXT1" || code === "DXT3" || code === "DXT5" ? readBlocks(view, pixels, start, code) : null;
  }
  const masks = [92, 96, 100, 104].map((offset) => view.getUint32(offset, true));
  // Without the alpha flag the fourth mask means nothing.
  if (!(flags & 0x1)) masks[3] = 0;
  return readRaw(view, pixels, 128, view.getUint32(88, true), masks);
}

/** Uncompressed pixels, each color found with its own bit mask. */
function readRaw(view: DataView, pixels: Pixels, start: number, bits: number, masks: readonly number[]): Pixels | null {
  if (bits !== 16 && bits !== 24 && bits !== 32) return null;
  const shifts = masks.map((mask) => (mask === 0 ? 0 : 31 - Math.clz32(mask & -mask)));
  const highest = masks.map((mask, index) => mask >>> shifts[index]);
  const step = bits / 8;
  const { data } = pixels;
  for (let i = 0, at = start; i < data.length; i += 4, at += step) {
    const value =
      bits === 32 ? view.getUint32(at, true)
      : bits === 16 ? view.getUint16(at, true)
      : view.getUint16(at, true) | (view.getUint8(at + 2) << 16);
    for (let channel = 0; channel < 4; channel++) {
      data[i + channel] =
        masks[channel] === 0 ? (channel === 3 ? 255 : 0)
        : (((value & masks[channel]) >>> shifts[channel]) * 255) / highest[channel];
    }
  }
  return pixels;
}

/** DXT1, DXT3 and DXT5: 4 × 4 pixel blocks with two colors to blend. */
function readBlocks(view: DataView, pixels: Pixels, start: number, code: "DXT1" | "DXT3" | "DXT5"): Pixels {
  const { width, height, data } = pixels;
  const colors = new Uint8Array(16);
  const alphas = new Uint8Array(8);
  const size = code === "DXT1" ? 8 : 16;
  let at = start;
  for (let top = 0; top < height; top += 4) {
    for (let left = 0; left < width; left += 4, at += size) {
      const colorAt = code === "DXT1" ? at : at + 8;
      const [first, second] = [view.getUint16(colorAt, true), view.getUint16(colorAt + 2, true)];
      for (const [index, color] of [first, second].entries()) {
        const [r, g, b] = [color >> 11, (color >> 5) & 63, color & 31];
        colors[index * 4] = (r << 3) | (r >> 2);
        colors[index * 4 + 1] = (g << 2) | (g >> 4);
        colors[index * 4 + 2] = (b << 3) | (b >> 2);
        colors[index * 4 + 3] = 255;
      }
      const seeThrough = code === "DXT1" && first <= second;
      for (let channel = 0; channel < 3; channel++) {
        const [a, b] = [colors[channel], colors[4 + channel]];
        colors[8 + channel] = seeThrough ? (a + b) / 2 : (2 * a + b) / 3;
        colors[12 + channel] = seeThrough ? 0 : (a + 2 * b) / 3;
      }
      colors[11] = 255;
      colors[15] = seeThrough ? 0 : 255;
      if (code === "DXT5") {
        const [a, b] = [view.getUint8(at), view.getUint8(at + 1)];
        alphas[0] = a;
        alphas[1] = b;
        const steps = a > b ? 7 : 5;
        for (let i = 1; i < steps; i++) alphas[i + 1] = ((steps - i) * a + i * b) / steps;
        if (a <= b) {
          alphas[6] = 0;
          alphas[7] = 255;
        }
      }
      const picks = view.getUint32(colorAt + 4, true);
      for (let i = 0; i < 16; i++) {
        const x = left + (i & 3);
        const y = top + (i >> 2);
        if (x >= width || y >= height) continue;
        const to = (y * width + x) * 4;
        const from = ((picks >>> (i * 2)) & 3) * 4;
        data[to] = colors[from];
        data[to + 1] = colors[from + 1];
        data[to + 2] = colors[from + 2];
        if (code === "DXT1") data[to + 3] = colors[from + 3];
        else if (code === "DXT3") data[to + 3] = ((view.getUint8(at + (i >> 1)) >> ((i & 1) * 4)) & 15) * 17;
        else {
          // Sixteen 3-bit numbers, split over two groups of three bytes.
          const group = at + 2 + (i >> 3) * 3;
          const word = view.getUint8(group) | (view.getUint8(group + 1) << 8) | (view.getUint8(group + 2) << 16);
          data[to + 3] = alphas[(word >> ((i & 7) * 3)) & 7];
        }
      }
    }
  }
  return pixels;
}

function readTga(bytes: Uint8Array): Pixels | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 18) return null;
  const type = bytes[2];
  const bits = bytes[16];
  const packed = type >= 9;
  const gray = (type & 7) === 3;
  if (((type & 7) !== 2 && !gray) || (gray ? bits !== 8 : bits !== 16 && bits !== 24 && bits !== 32)) return null;
  const pixels = blank(view.getUint16(12, true), view.getUint16(14, true));
  if (!pixels) return null;
  const { width, height, data } = pixels;
  const colorMap = bytes[1] === 1 ? view.getUint16(5, true) * Math.ceil(bytes[7] / 8) : 0;
  const step = bits / 8;
  const fromTop = (bytes[17] & 0x20) !== 0;
  const fromRight = (bytes[17] & 0x10) !== 0;
  let at = 18 + bytes[0] + colorMap;
  // In packed files a counter says how many pixels follow or repeat.
  let left = 0;
  let repeat = false;
  for (let i = 0; i < width * height; i++) {
    if (packed && left === 0) {
      const counter = view.getUint8(at++);
      left = (counter & 127) + 1;
      repeat = counter > 127;
    }
    const row = Math.floor(i / width);
    const column = i % width;
    const to = ((fromTop ? row : height - 1 - row) * width + (fromRight ? width - 1 - column : column)) * 4;
    if (gray) {
      data[to] = data[to + 1] = data[to + 2] = view.getUint8(at);
      data[to + 3] = 255;
    } else if (bits === 16) {
      const value = view.getUint16(at, true);
      for (let channel = 0; channel < 3; channel++) data[to + channel] = (((value >> (10 - channel * 5)) & 31) * 255) / 31;
      data[to + 3] = 255;
    } else {
      data[to] = view.getUint8(at + 2);
      data[to + 1] = view.getUint8(at + 1);
      data[to + 2] = view.getUint8(at);
      data[to + 3] = bits === 32 ? view.getUint8(at + 3) : 255;
    }
    if (packed) left--;
    if (!packed || !repeat || left === 0) at += step;
  }
  return pixels;
}
