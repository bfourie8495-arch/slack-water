const SIZE_STEP = 1.25;
const sprites = new Map<string, HTMLCanvasElement>();

/**
 * A square canvas for a picture that's drawn once and kept. A phone can wipe its graphics memory at any moment, and
 * a picture kept there would stay blank. Asking for `willReadFrequently` keeps this one in ordinary memory instead.
 */
export function keptCanvas(px: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  return canvas.getContext('2d', { willReadFrequently: true })!;
}

/**
 * Everything on the map is drawn once per size and then stamped: curves are slow to paint, copying an image is not.
 * Sizes go up in 25% steps and are only ever shrunk to fit, so they stay sharp and the cache stays small.
 *
 * `unitPx` is how many real pixels make one unit of the space `paint` draws in, and `reach` is how far from
 * the middle it draws. Returns the image and the size to stamp it at, in the caller's pixels.
 */
export function sprite(
  key: string,
  unitPx: number,
  reach: number,
  paint: (ctx: CanvasRenderingContext2D, unitPx: number) => void,
): { image: HTMLCanvasElement; shrink: number } {
  const step = Math.ceil(Math.log(unitPx) / Math.log(SIZE_STEP));
  const drawnAt = SIZE_STEP ** step;
  const id = `${key}:${step}`;
  let image = sprites.get(id);
  if (!image) {
    const ctx = keptCanvas(Math.ceil(drawnAt * reach * 2));
    image = ctx.canvas;
    ctx.translate(image.width / 2, image.height / 2);
    ctx.scale(drawnAt, drawnAt);
    ctx.lineJoin = 'round';
    paint(ctx, drawnAt);
    sprites.set(id, image);
  }
  return { image, shrink: unitPx / drawnAt };
}
