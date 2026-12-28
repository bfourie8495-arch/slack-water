import { CONFIG } from '../config';

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Converts between the map (tiles) and the screen (CSS pixels). */
export class Camera {
  /** The map point at the centre of the screen. */
  x: number = CONFIG.map.width / 2;
  y: number = CONFIG.map.height / 2;
  zoom: number = CONFIG.camera.startZoom;
  width = 1;
  height = 1;

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.keepOnMap();
  }

  toScreenX(worldX: number): number {
    return (worldX - this.x) * this.zoom + this.width / 2;
  }
  toScreenY(worldY: number): number {
    return (worldY - this.y) * this.zoom + this.height / 2;
  }
  toWorldX(screenX: number): number {
    return (screenX - this.width / 2) / this.zoom + this.x;
  }
  toWorldY(screenY: number): number {
    return (screenY - this.height / 2) / this.zoom + this.y;
  }

  /** Is any part of a circle on the map visible? */
  sees(worldX: number, worldY: number, radius: number): boolean {
    const x = this.toScreenX(worldX);
    const y = this.toScreenY(worldY);
    const reach = radius * this.zoom;
    return x > -reach && y > -reach && x < this.width + reach && y < this.height + reach;
  }

  centreOn(worldX: number, worldY: number): void {
    this.x = worldX;
    this.y = worldY;
    this.keepOnMap();
  }

  /** Move the map with the finger. */
  pan(dxPx: number, dyPx: number): void {
    this.x -= dxPx / this.zoom;
    this.y -= dyPx / this.zoom;
    this.keepOnMap();
  }

  /** Zoom while keeping the map point under (screenX, screenY) where it is. */
  zoomAt(screenX: number, screenY: number, factor: number): void {
    const worldX = this.toWorldX(screenX);
    const worldY = this.toWorldY(screenY);
    this.zoom = clamp(this.zoom * factor, CONFIG.camera.minZoom, CONFIG.camera.maxZoom);
    this.x = worldX - (screenX - this.width / 2) / this.zoom;
    this.y = worldY - (screenY - this.height / 2) / this.zoom;
    this.keepOnMap();
  }

  private keepOnMap(): void {
    this.x = this.limit(this.x, this.width, CONFIG.map.width);
    this.y = this.limit(this.y, this.height, CONFIG.map.height);
  }

  private limit(centre: number, screenPx: number, mapTiles: number): number {
    const inset = (screenPx * (0.5 - CONFIG.camera.overscroll)) / this.zoom;
    // Zoomed out so far that the whole map fits: hold it in the middle.
    if (inset * 2 >= mapTiles) return mapTiles / 2;
    return clamp(centre, inset, mapTiles - inset);
  }
}
