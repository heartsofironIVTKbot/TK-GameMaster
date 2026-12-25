// Cuts the small icons inside texts out of their pictures and puts them
// together in one. Only in a browser's background worker.
import { sizeOfIcon, type CutIcon } from "../focusTrees/finishTree.ts";
import type { PictureTools } from "../customMaps/makeTrees.ts";
import { convertPicture } from "./convertPicture.ts";
import { readPicture } from "./pictures.ts";

interface DrawnIcon extends CutIcon {
  image: ImageBitmap;
}

async function open(bytes: Uint8Array): Promise<ImageBitmap | null> {
  const picture = readPicture(bytes);
  if (!picture) return null;
  return createImageBitmap(
    picture.kind === "ready"
      ? new Blob([new Uint8Array(bytes)], { type: picture.type })
      : new ImageData(picture.pixels.data, picture.pixels.width, picture.pixels.height),
  );
}

function canvasOf(width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This browser can't draw pictures in the background.");
  context.imageSmoothingQuality = "high";
  return { canvas, context };
}

export const browserPictures: PictureTools = {
  convert: (bytes) => convertPicture(bytes, { compressAll: true }),
  async cut(bytes, count, frame, id): Promise<DrawnIcon | null> {
    const strip = await open(bytes);
    if (!strip) return null;
    const width = Math.floor(strip.width / count);
    if (width === 0) return null;
    const { canvas, context } = canvasOf(width, strip.height);
    context.drawImage(strip, (frame - 1) * width, 0, width, strip.height, 0, 0, width, strip.height);
    strip.close();
    const { data } = context.getImageData(0, 0, width, canvas.height);
    const isEmpty = !data.some((value, index) => index % 4 === 3 && value > 0);
    return { ...sizeOfIcon(id, width, canvas.height, isEmpty), image: canvas.transferToImageBitmap() };
  },
  async sheet([width, height], spots) {
    const { canvas, context } = canvasOf(width, height);
    for (const { icon, left, top } of spots) {
      const { image } = icon as DrawnIcon;
      context.drawImage(image, left, top, icon.width, icon.height);
      image.close();
    }
    return canvas.convertToBlob({ type: "image/webp", quality: 0.9 });
  },
};
