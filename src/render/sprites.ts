const SIZE_STEP = 1.25;
const sprites = new Map<string, HTMLCanvasElement>();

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
    image = document.createElement('canvas');
    image.width = image.height = Math.ceil(drawnAt * reach * 2);
    const ctx = image.getContext('2d')!;
    ctx.translate(image.width / 2, image.height / 2);
    ctx.scale(drawnAt, drawnAt);
    ctx.lineJoin = 'round';
    paint(ctx, drawnAt);
    sprites.set(id, image);
  }
  return { image, shrink: unitPx / drawnAt };
}
