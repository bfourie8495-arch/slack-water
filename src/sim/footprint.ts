import type { Point } from './world';

/** A rectangle of whole tiles: a building or a wreck. */
export interface Footprint {
  left: number;
  top: number;
  width: number;
  height: number;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export const middleOf = (place: Footprint): Point => ({
  x: place.left + place.width / 2,
  y: place.top + place.height / 2,
});

/** The closest part of the rectangle to a point. For a point inside, that's the point itself. */
export const nearestPart = (place: Footprint, { x, y }: Point): Point => ({
  x: clamp(x, place.left, place.left + place.width),
  y: clamp(y, place.top, place.top + place.height),
});

export function gapTo(place: Footprint, point: Point): number {
  const near = nearestPart(place, point);
  return Math.hypot(point.x - near.x, point.y - near.y);
}

/** Places to stand round something: evenly spaced, and just clear of the wall. */
export function berths(place: Footprint, radius: number): Point[] {
  const away = radius + 0.1;
  const spots: Point[] = [];
  const along = (length: number) => {
    const count = Math.max(1, Math.floor(length / (radius * 2 + 0.1)));
    return Array.from({ length: count }, (_, i) => ((i + 0.5) * length) / count);
  };
  for (const step of along(place.width + away * 2)) {
    spots.push({ x: place.left - away + step, y: place.top - away });
    spots.push({ x: place.left - away + step, y: place.top + place.height + away });
  }
  for (const step of along(place.height)) {
    spots.push({ x: place.left - away, y: place.top + step });
    spots.push({ x: place.left + place.width + away, y: place.top + step });
  }
  return spots;
}
