// Small WebP copies of game pictures, made inside a background worker.
import { readPicture } from "./pictures.ts";

/** Flags and icons are tiny and look bad compressed; portraits do not. */
const LOSSLESS_UP_TO = 128;
const LARGEST_PICTURE = 512;

interface Easel {
  canvas: OffscreenCanvas;
  context: OffscreenCanvasRenderingContext2D;
}

/** Canvases waiting for the next picture. A new one per picture is ten times
 * slower, and thousands of them crash the tab. */
const free: Easel[] = [];

function takeEasel(width: number, height: number): Easel | null {
  const easel = free.pop();
  if (easel) {
    // Setting the size also wipes the last picture.
    easel.canvas.width = width;
    easel.canvas.height = height;
    return easel;
  }
  const canvas = new OffscreenCanvas(width, height);
  // Kept out of the graphics card: these are only drawn to be read back.
  const context = canvas.getContext("2d", { willReadFrequently: true });
  return context && { canvas, context };
}

interface Conversion {
  /** Enlarges small flags smoothly. */
  width?: number;
  /** Of an animated picture only the first is kept. */
  frames?: number;
  /** Small pictures too: focus icons come by the thousand, and look the same
   * at less than half the size. */
  compressAll?: boolean;
  /** Small pictures side by side, to be cut later: at full size, unharmed. */
  strip?: boolean;
}

/** Null when the picture is damaged. */
export async function convertPicture(bytes: Uint8Array, { width, frames = 1, compressAll = false, strip = false }: Conversion = {}): Promise<Blob | null> {
  const picture = readPicture(bytes, frames);
  if (!picture) return null;
  let image: ImageData | ImageBitmap;
  if (picture.kind === "ready") {
    const file = new Blob([new Uint8Array(bytes)], { type: picture.type });
    // Library pictures were converted when the mod was added.
    if (picture.type === "image/webp" && !width && frames === 1) return file;
    image = await createImageBitmap(file);
    if (frames > 1) image = await createImageBitmap(image, 0, 0, Math.max(1, Math.floor(image.width / frames)), image.height);
  } else {
    image = new ImageData(picture.pixels.data, picture.pixels.width, picture.pixels.height);
  }
  const longest = Math.max(image.width, image.height);
  const scale = width && image.width < width ? width / image.width : strip ? 1 : Math.min(1, LARGEST_PICTURE / longest);
  if (scale !== 1 && image instanceof ImageData) image = await createImageBitmap(image);

  const easel = takeEasel(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
  if (!easel) return null;
  const { canvas, context } = easel;
  try {
    if (image instanceof ImageData) context.putImageData(image, 0, 0);
    else {
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      image.close();
    }
    return await canvas.convertToBlob({ type: "image/webp", quality: strip || (longest <= LOSSLESS_UP_TO && !width && !compressAll) ? 1 : 0.9 });
  } finally {
    free.push(easel);
  }
}
