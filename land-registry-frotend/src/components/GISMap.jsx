import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './GISMap.css';

function safePopup(parcel, label) {
  const content = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = parcel.parcelNumber || 'Parcel record';
  const detail = document.createElement('div');
  detail.textContent = label;
  content.append(title, detail);
  return content;
}

function validPoint(point) {
  if (point?.latitude == null || point?.longitude == null || String(point.latitude).trim() === '' || String(point.longitude).trim() === '') return null;
  const latitude = Number(point?.latitude);
  const longitude = Number(point?.longitude);
  return Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
    && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180
    ? [latitude, longitude]
    : null;
}

export default function GISMap({ parcels, selectedId, onSelect, layers }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current) return undefined;
    const map = L.map(containerRef.current, { scrollWheelZoom: true }).setView([-0.8, 37.7], 6);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
    }).addTo(map);
    const recordsLayer = L.layerGroup().addTo(map);
    mapRef.current = { map, recordsLayer };
    const resize = () => map.invalidateSize();
    window.addEventListener('resize', resize);
    window.setTimeout(resize, 0);
    return () => {
      window.removeEventListener('resize', resize);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const current = mapRef.current;
    if (!current) return;
    const { map, recordsLayer } = current;
    recordsLayer.clearLayers();
    const visibleItems = [];

    parcels.forEach((parcel) => {
      const isSelected = String(parcel.id) === String(selectedId);
      if (layers.official && parcel.officialCadastralGeometry) {
        const officialLayer = L.geoJSON(parcel.officialCadastralGeometry, {
          style: { color: '#34d399', weight: isSelected ? 4 : 2, fillColor: '#10b981', fillOpacity: isSelected ? 0.28 : 0.16 },
          onEachFeature: (_feature, featureLayer) => featureLayer.bindPopup(safePopup(parcel, 'Official cadastral geometry · source recorded')),
        }).addTo(recordsLayer);
        officialLayer.eachLayer((item) => {
          item.on('click', () => onSelect(parcel.id));
          if (isSelected) visibleItems.push(item);
        });
      }

      if (layers.survey && parcel.surveyGeometry) {
        const surveyLayer = L.geoJSON(parcel.surveyGeometry, {
          style: { color: '#22d3ee', weight: isSelected ? 4 : 2, dashArray: '7 5', fillColor: '#06b6d4', fillOpacity: 0.12 },
          onEachFeature: (_feature, featureLayer) => featureLayer.bindPopup(safePopup(parcel, 'Completed survey submission · separate from registry title')),
        }).addTo(recordsLayer);
        surveyLayer.eachLayer((item) => {
          item.on('click', () => onSelect(parcel.id));
          if (isSelected) visibleItems.push(item);
        });
      }

      if (layers.approximate) {
        const point = validPoint({ latitude: parcel.latitude, longitude: parcel.longitude });
        if (point) {
          const verifiedOfficial = parcel.locationSource === 'official_cadastral';
          const userSubmitted = parcel.locationSource === 'user_submitted';
          const color = verifiedOfficial ? '#34d399' : userSubmitted ? '#fbbf24' : '#cbd5e1';
          const marker = L.circleMarker(point, {
            radius: isSelected ? 9 : 6,
            color,
            weight: 2,
            fillColor: color,
            fillOpacity: 0.85,
          }).addTo(recordsLayer);
          marker.bindPopup(safePopup(parcel, verifiedOfficial ? 'Official cadastral point · cited source' : userSubmitted ? 'User-submitted location · not cadastral' : parcel.locationSource === 'source_unverified' ? 'Source not verified · approximate point' : 'Approximate map point · not cadastral'));
          marker.on('click', () => onSelect(parcel.id));
          if (isSelected) visibleItems.push(marker);
        }
      }

      if (layers.survey) {
        const point = validPoint(parcel.surveyPoint);
        if (point) {
          const marker = L.circleMarker(point, { radius: isSelected ? 8 : 5, color: '#38bdf8', weight: 2, fillColor: '#0ea5e9', fillOpacity: 0.95 })
            .addTo(recordsLayer)
            .bindPopup(safePopup(parcel, 'Completed survey point · professional survey record'));
          marker.on('click', () => onSelect(parcel.id));
          if (isSelected) visibleItems.push(marker);
        }
      }
    });

    if (!visibleItems.length && parcels.length) {
      const selected = parcels.find((parcel) => String(parcel.id) === String(selectedId));
      const point = validPoint({ latitude: selected?.latitude, longitude: selected?.longitude }) || validPoint(selected?.surveyPoint);
      if (point) map.setView(point, 15);
      else if (selected?.officialCadastralGeometry || selected?.surveyGeometry) {
        const geometry = selected.officialCadastralGeometry || selected.surveyGeometry;
        const bounds = L.geoJSON(geometry).getBounds();
        if (bounds.isValid()) map.fitBounds(bounds, { padding: [32, 32], maxZoom: 15 });
      }
      return;
    }
    if (visibleItems.length) {
      const bounds = L.latLngBounds([]);
      visibleItems.forEach((item) => {
        if (typeof item.getBounds === 'function') bounds.extend(item.getBounds());
        else if (typeof item.getLatLng === 'function') bounds.extend(item.getLatLng());
      });
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
    } else if (parcels.length) {
      const points = parcels.flatMap((parcel) => [validPoint({ latitude: parcel.latitude, longitude: parcel.longitude }), validPoint(parcel.surveyPoint)].filter(Boolean));
      if (points.length) map.fitBounds(L.latLngBounds(points), { padding: [30, 30], maxZoom: 12 });
    }
    window.setTimeout(() => map.invalidateSize(), 0);
  }, [parcels, selectedId, onSelect, layers]);

  return <div ref={containerRef} className="gis-map" role="application" aria-label="Interactive map of georeferenced land parcel records" />;
}
