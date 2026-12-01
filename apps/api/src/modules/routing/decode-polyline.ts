/**
 * Decodes a Google encoded polyline into GeoJSON positions `[longitude, latitude]`.
 * Precision is 1e5, which is what Routes API returns by default.
 */
export function decodeEncodedPolyline(
  encoded: string,
): Array<[number, number]> {
  const coordinates: Array<[number, number]> = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;

  while (index < encoded.length) {
    const nextLatitude = readDelta(encoded, index);
    if (!nextLatitude) {
      break;
    }
    latitude += nextLatitude.delta;
    index = nextLatitude.index;

    const nextLongitude = readDelta(encoded, index);
    if (!nextLongitude) {
      break;
    }
    longitude += nextLongitude.delta;
    index = nextLongitude.index;
    coordinates.push([longitude / 1e5, latitude / 1e5]);
  }

  return coordinates;
}

function readDelta(
  encoded: string,
  start: number,
): { delta: number; index: number } | null {
  let result = 0;
  let shift = 0;
  let index = start;
  let byte = 0;

  do {
    if (index >= encoded.length) {
      return null;
    }
    byte = encoded.charCodeAt(index) - 63;
    index += 1;
    result |= (byte & 0x1f) << shift;
    shift += 5;
  } while (byte >= 0x20);

  const delta = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
  return { delta, index };
}
