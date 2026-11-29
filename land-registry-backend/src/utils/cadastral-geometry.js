function validPosition(position) {
  return Array.isArray(position) && position.length >= 2
    && typeof position[0] === 'number' && Number.isFinite(position[0]) && position[0] >= -180 && position[0] <= 180
    && typeof position[1] === 'number' && Number.isFinite(position[1]) && position[1] >= -90 && position[1] <= 90;
}

function validRing(ring) {
  return Array.isArray(ring) && ring.length >= 4 && ring.every(validPosition)
    && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1];
}

export function isValidCadastralGeometry(geometry) {
  if (!geometry || !['Polygon', 'MultiPolygon'].includes(geometry.type) || !Array.isArray(geometry.coordinates)) return false;
  const rings = geometry.type === 'Polygon'
    ? geometry.coordinates
    : geometry.coordinates.flatMap((polygon) => Array.isArray(polygon) ? polygon : [null]);
  if (!rings.length || rings.length > 1000 || !rings.every(validRing)) return false;
  const positionCount = rings.reduce((sum, ring) => sum + ring.length, 0);
  return positionCount <= 20000;
}
