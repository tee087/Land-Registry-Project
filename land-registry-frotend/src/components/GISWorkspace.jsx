import { useCallback, useEffect, useMemo, useState } from 'react';
import { MapPin, RefreshCw, Search } from 'lucide-react';
import { api } from '../api/client.js';
import GISMap from './GISMap.jsx';
import './GISWorkspace.css';

const emptyFilters = { q: '', county: '', subCounty: '', locality: '', landControlArea: '', landUse: '' };

function pointForDistance(parcel) {
  if (parcel.latitude != null && parcel.longitude != null && String(parcel.latitude).trim() !== '' && String(parcel.longitude).trim() !== '') {
  const latitude = Number(parcel.latitude);
  const longitude = Number(parcel.longitude);
  if (Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180) {
    return { latitude, longitude };
  }
  }
  if (parcel.surveyPoint?.latitude == null || parcel.surveyPoint?.longitude == null
    || String(parcel.surveyPoint.latitude).trim() === '' || String(parcel.surveyPoint.longitude).trim() === '') return null;
  const surveyLatitude = Number(parcel.surveyPoint?.latitude);
  const surveyLongitude = Number(parcel.surveyPoint?.longitude);
  if (Number.isFinite(surveyLatitude) && surveyLatitude >= -90 && surveyLatitude <= 90 && Number.isFinite(surveyLongitude) && surveyLongitude >= -180 && surveyLongitude <= 180) {
    return { latitude: surveyLatitude, longitude: surveyLongitude };
  }
  return null;
}

function distanceKm(first, second) {
  const radians = (value) => (value * Math.PI) / 180;
  const deltaLatitude = radians(second.latitude - first.latitude);
  const deltaLongitude = radians(second.longitude - first.longitude);
  const a = Math.sin(deltaLatitude / 2) ** 2
    + Math.cos(radians(first.latitude)) * Math.cos(radians(second.latitude)) * Math.sin(deltaLongitude / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function locationLabel(parcel) {
  if (parcel.latitude == null || parcel.longitude == null) return 'No parcel point recorded';
  if (parcel.locationSource === 'official_cadastral') return 'Official cadastral point · source cited';
  if (parcel.locationSource === 'user_submitted') return 'User-submitted point · not cadastral';
  if (parcel.locationSource === 'source_unverified') return 'Source not verified · approximate point';
  return 'Approximate map point · not cadastral';
}

export default function GISWorkspace({ user }) {
  const [filters, setFilters] = useState(emptyFilters);
  const [appliedFilters, setAppliedFilters] = useState(emptyFilters);
  const [parcels, setParcels] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [layers, setLayers] = useState({ official: true, survey: true, approximate: true });

  const loadParcels = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      const query = Object.fromEntries(Object.entries(appliedFilters).filter(([, value]) => value.trim()));
      const { data } = await api.listGisParcels({ ...query, limit: 300 });
      const rows = data || [];
      setParcels(rows);
      setSelectedId((previous) => rows.some((row) => String(row.id) === String(previous)) ? previous : rows[0]?.id ?? null);
    } catch (requestError) {
      setError(requestError.message || 'Unable to load geospatial parcel records.');
      setParcels([]);
    } finally {
      setLoading(false);
    }
  }, [appliedFilters, user]);

  useEffect(() => { Promise.resolve().then(loadParcels); }, [loadParcels]);

  const selectedParcel = parcels.find((parcel) => String(parcel.id) === String(selectedId)) || null;
  const nearby = useMemo(() => {
    if (!selectedParcel) return [];
    const origin = pointForDistance(selectedParcel);
    if (!origin) return [];
    return parcels
      .filter((parcel) => String(parcel.id) !== String(selectedParcel.id))
      .map((parcel) => ({ parcel, point: pointForDistance(parcel) }))
      .filter((entry) => entry.point)
      .map(({ parcel, point }) => ({ parcel, distance: distanceKm(origin, point) }))
      .filter((entry) => entry.distance <= 10)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 5);
  }, [parcels, selectedParcel]);

  const toggleLayer = (name) => setLayers((current) => ({ ...current, [name]: !current[name] }));

  if (!user) {
    return <section className="gis-workspace"><div className="gis-empty"><MapPin size={28} /><h2>GIS parcel explorer</h2><p>Sign in to search mapped parcel records and source information.</p></div></section>;
  }

  return (
    <main className="gis-workspace">
      <header className="gis-heading">
        <div><span className="gis-eyebrow">SPATIAL LAND RECORDS</span><h1>GIS parcel explorer</h1><p>Search recorded parcel locations, survey submissions, and cited cadastral boundaries.</p></div>
        <button type="button" className="gis-refresh" onClick={loadParcels} disabled={loading}><RefreshCw size={16} className={loading ? 'gis-spin' : ''} /> Refresh</button>
      </header>

      <form className="gis-filters" onSubmit={(event) => { event.preventDefault(); setAppliedFilters(filters); }}>
        <label className="gis-search"><Search size={18} /><input value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} placeholder="Search parcel, LR or cadastral reference" aria-label="Search parcel records" /></label>
        {[
          ['county', 'County'], ['subCounty', 'Sub-county'], ['locality', 'Locality'],
          ['landControlArea', 'Land control area'], ['landUse', 'Land use'],
        ].map(([key, label]) => <input key={key} value={filters[key]} onChange={(event) => setFilters({ ...filters, [key]: event.target.value })} placeholder={label} aria-label={label} />)}
        <button className="gis-search-button" type="submit" disabled={loading}><Search size={16} /> Search map</button>
      </form>

      {error && <div className="gis-error" role="alert">{error}</div>}
      <div className="gis-layout">
        <section className="gis-map-card" aria-label="Parcel map">
          <div className="gis-map-toolbar">
            <span>{loading ? 'Loading parcel layers…' : `${parcels.length} mapped record${parcels.length === 1 ? '' : 's'}`}</span>
            <div className="gis-layer-toggles" aria-label="Map layers">
              <label><input type="checkbox" checked={layers.official} onChange={() => toggleLayer('official')} /> Official boundaries</label>
              <label><input type="checkbox" checked={layers.survey} onChange={() => toggleLayer('survey')} /> Survey submissions</label>
              <label><input type="checkbox" checked={layers.approximate} onChange={() => toggleLayer('approximate')} /> Map points</label>
            </div>
          </div>
          <GISMap parcels={parcels} selectedId={selectedId} onSelect={setSelectedId} layers={layers} />
          <p className="gis-map-note">Map points show locations only. They do not establish parcel boundaries or ownership. Map tiles © OpenStreetMap contributors.</p>
        </section>

        <aside className="gis-record-card">
          <label className="gis-record-select">Select a parcel
            <select value={selectedId ?? ''} onChange={(event) => setSelectedId(event.target.value)}>
              {parcels.length === 0 && <option value="">No mapped records found</option>}
              {parcels.map((parcel) => <option key={parcel.id} value={parcel.id}>{parcel.parcelNumber} · {parcel.county}</option>)}
            </select>
          </label>
          {!selectedParcel ? <div className="gis-empty compact"><MapPin size={24} /><p>{loading ? 'Loading records…' : 'No georeferenced records match this search.'}</p></div> : <>
            <h2>{selectedParcel.parcelNumber}</h2>
            <dl className="gis-details">
              <div><dt>County</dt><dd>{selectedParcel.county || 'Not recorded'}</dd></div>
              <div><dt>Sub-county</dt><dd>{selectedParcel.subCounty || 'Not recorded'}</dd></div>
              <div><dt>Locality</dt><dd>{selectedParcel.locality || selectedParcel.location || 'Not recorded'}</dd></div>
              <div><dt>Land control area</dt><dd>{selectedParcel.landControlArea || 'Not recorded'}</dd></div>
              <div><dt>Parcel / block</dt><dd>{selectedParcel.parcelNumber}{selectedParcel.block ? ` · ${selectedParcel.block}` : ''}</dd></div>
              <div><dt>Parcel size</dt><dd>{selectedParcel.areaHectares ? `${selectedParcel.areaHectares} ha` : 'Not recorded'}</dd></div>
              <div><dt>Land use</dt><dd>{selectedParcel.landUse || 'Not recorded'}</dd></div>
              <div><dt>Cadastral reference</dt><dd>{selectedParcel.cadastralReference || 'Not recorded'}</dd></div>
            </dl>

            <section className="gis-source official">
              <strong>Official cadastral information</strong>
              {selectedParcel.officialCadastralGeometry ? <><p>Boundary geometry is linked to a current survey-plan document.</p><small>Source: {selectedParcel.officialCadastralSource || 'Source reference not recorded'}</small></> : <p>No cited official cadastral boundary is available for this parcel.</p>}
            </section>
            <section className="gis-source survey">
              <strong>Survey record</strong>
              {selectedParcel.surveyGeometry || selectedParcel.surveyPoint ? <><p>Completed survey submission · separate from registry title information.</p><small>{selectedParcel.surveyPlanReference ? `Plan: ${selectedParcel.surveyPlanReference}` : 'Survey plan reference not recorded'}{selectedParcel.surveyAreaHectares ? ` · measured area ${selectedParcel.surveyAreaHectares} ha` : ''}</small></> : <p>No completed survey geometry or point is recorded.</p>}
            </section>
            <section className="gis-source approximate">
              <strong>Approximate / user-submitted location</strong>
              <p>{locationLabel(selectedParcel)}</p>
              {selectedParcel.latitude != null && selectedParcel.longitude != null && <small>{selectedParcel.latitude}, {selectedParcel.longitude}</small>}
            </section>
            <section className="gis-nearby">
              <strong>Nearby mapped records</strong>
              <p>Distance between recorded points only; this does not confirm adjoining boundaries.</p>
              {nearby.length ? nearby.map(({ parcel, distance }) => <button key={parcel.id} type="button" onClick={() => setSelectedId(parcel.id)}><span>{parcel.parcelNumber}</span><small>{distance.toFixed(2)} km</small></button>) : <small>No nearby point records found in this result set.</small>}
            </section>
          </>}
        </aside>
      </div>
      <p className="gis-disclaimer">Official boundaries are displayed only when a valid polygon is connected to a current survey-plan document attached to the parcel. No cadastral coordinates or boundaries are generated from approximate locations.</p>
    </main>
  );
}
