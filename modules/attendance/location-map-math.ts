export type MapPoint = { lat: number; lng: number };
export const MAP_LAT_LIMIT = 85.05112878;
export function mapPoint(lat: number, lng: number): MapPoint {
  return { lat: Math.max(-MAP_LAT_LIMIT, Math.min(MAP_LAT_LIMIT, lat)), lng: ((lng + 180) % 360 + 360) % 360 - 180 };
}
export function project(point: MapPoint, zoom: number) {
  const p = mapPoint(point.lat, point.lng), scale = 256 * 2 ** zoom;
  const sin = Math.sin(p.lat * Math.PI / 180);
  return { x: (p.lng + 180) / 360 * scale, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale };
}
export function unproject(x: number, y: number, zoom: number): MapPoint {
  const scale = 256 * 2 ** zoom;
  return mapPoint(Math.atan(Math.sinh(Math.PI * (1 - 2 * y / scale))) * 180 / Math.PI, x / scale * 360 - 180);
}
export function radiusPixels(radius: number, latitude: number, zoom: number) {
  return radius * 256 * 2 ** zoom / (40075016.686 * Math.cos(latitude * Math.PI / 180));
}
