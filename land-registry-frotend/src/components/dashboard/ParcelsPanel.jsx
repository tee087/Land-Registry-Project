import { useState } from 'react';
import { LandPlot, Lock, MapPin, Plus, RefreshCw, Search, Unlock, X } from 'lucide-react';
import { api } from '../../api/client.js';
import { Badge, Button, Card, EmptyState, Field, Modal, Notice, Spinner, StatusBadge, Table, formatDate, inputStyle } from '../ui.jsx';
import { useResource } from './useResource.js';

const emptyForm = {
  parcelNumber: '',
  county: '',
  subCounty: '',
  locality: '',
  landControlArea: '',
  block: '',
  location: '',
  areaHectares: '',
  latitude: '',
  longitude: '',
};

export default function ParcelsPanel({ user }) {
  const [version, setVersion] = useState(0);
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState(null);
  const [searchError, setSearchError] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [examParcel, setExamParcel] = useState(null);
  const [examForm, setExamForm] = useState(null);
  const [examDocuments, setExamDocuments] = useState([]);
  const [examBusy, setExamBusy] = useState(false);
  const [examError, setExamError] = useState('');
  const [examNotice, setExamNotice] = useState('');

  const canManage = ['registrar', 'administrator', 'system_administrator', 'super_administrator'].includes(user?.role);
  const { data, loading, error, reload } = useResource(
    () => api.listParcels({ limit: 100 }),
    `${user?.id}:${version}`,
    { enabled: Boolean(user) }
  );
  const parcels = data?.data || [];

  const refresh = async () => {
    setVersion((value) => value + 1);
    await reload();
  };

  const runSearch = async (event) => {
    event.preventDefault();
    const query = search.trim().toUpperCase();
    if (!query) return;
    setSearching(true);
    setSearchError(null);
    setSearchResult(null);
    try {
      const { data: parcel } = await api.searchParcel(query);
      if (!parcel) setSearchError('No parcel with that exact parcel number was found.');
      else setSearchResult(parcel);
    } catch (err) {
      setSearchError(err.message || 'Unable to search the registry.');
    } finally {
      setSearching(false);
    }
  };

  const openDetail = async (id) => {
    setDetail({ id });
    setDetailLoading(true);
    setActionError(null);
    try {
      const [parcel, ownerships] = await Promise.all([api.getParcel(id), api.parcelOwnerships(id)]);
      setDetail({ ...parcel.data, ownerships: ownerships.data || [] });
    } catch (err) {
      setActionError(err.message || 'Unable to load parcel details.');
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const createParcel = async (event) => {
    event.preventDefault();
    setBusy(true);
    setActionError(null);
    try {
      await api.createParcel({
        parcelNumber: form.parcelNumber,
        county: form.county,
        subCounty: form.subCounty || undefined,
        locality: form.locality || undefined,
        landControlArea: form.landControlArea || undefined,
        block: form.block || undefined,
        location: form.location || undefined,
        areaHectares: form.areaHectares ? Number(form.areaHectares) : undefined,
        latitude: form.latitude ? Number(form.latitude) : undefined,
        longitude: form.longitude ? Number(form.longitude) : undefined,
      });
      setForm(emptyForm);
      setShowCreate(false);
      await refresh();
    } catch (err) {
      setActionError(err.message || 'Unable to create parcel.');
    } finally {
      setBusy(false);
    }
  };

  const toggleFreeze = async (parcel) => {
    setBusy(true);
    setActionError(null);
    try {
      await api.freezeParcel(parcel.id, !['frozen', 'disputed', 'archived'].includes(parcel.status));
      await refresh();
      if (detail?.id === parcel.id) await openDetail(parcel.id);
    } catch (err) {
      setActionError(err.message || 'Unable to update parcel status.');
    } finally {
      setBusy(false);
    }
  };

  const openExamination = async (parcel) => {
    setExamParcel(parcel);
    setExamError('');
    setExamNotice('');
    try {
      const { data: documents } = await api.parcelDocuments(parcel.id);
      setExamDocuments(documents || []);
    } catch {
      setExamDocuments([]);
    }
    setExamForm({
      county: parcel.county || '',
      subCounty: parcel.subCounty || '',
      locality: parcel.locality || '',
      landControlArea: parcel.landControlArea || '',
      block: parcel.block || '',
      location: parcel.location || '',
      areaHectares: parcel.areaHectares ?? '',
      latitude: parcel.latitude ?? '',
      longitude: parcel.longitude ?? '',
      tenure: parcel.tenure || '',
      landUse: parcel.landUse || '',
      classification: parcel.classification || '',
      cadastralReference: parcel.cadastralReference || '',
      locationSource: parcel.locationSource || 'approximate',
      officialCadastralSource: parcel.officialCadastralSource || '',
      officialCadastralDocumentId: parcel.officialCadastralDocumentId || '',
      officialCadastralGeometry: parcel.officialCadastralGeometry ? JSON.stringify(parcel.officialCadastralGeometry, null, 2) : '',
      cadastralInformation: JSON.stringify(parcel.cadastralInformation ?? {}, null, 2),
      surveyInformation: JSON.stringify(parcel.surveyInformation ?? {}, null, 2),
      encumbrances: JSON.stringify(parcel.encumbrances ?? [], null, 2),
      restrictions: JSON.stringify(parcel.restrictions ?? [], null, 2),
      cautions: JSON.stringify(parcel.cautions ?? [], null, 2),
      charges: JSON.stringify(parcel.charges ?? [], null, 2),
      consents: JSON.stringify(parcel.consents ?? [], null, 2),
    });
  };

  const saveExamination = async (event) => {
    event.preventDefault();
    if (!examParcel || !examForm) return;
    setExamBusy(true);
    setExamError('');
    setExamNotice('');
    try {
      const payload = {
        county: examForm.county.trim(),
        subCounty: examForm.subCounty.trim() || null,
        locality: examForm.locality.trim() || null,
        landControlArea: examForm.landControlArea.trim() || null,
        block: examForm.block.trim() || null,
        location: examForm.location.trim() || null,
        areaHectares: examForm.areaHectares === '' ? null : Number(examForm.areaHectares),
        latitude: examForm.latitude === '' ? null : Number(examForm.latitude),
        longitude: examForm.longitude === '' ? null : Number(examForm.longitude),
        tenure: examForm.tenure.trim() || null,
        landUse: examForm.landUse.trim() || null,
        classification: examForm.classification.trim() || null,
        cadastralReference: examForm.cadastralReference.trim() || null,
        locationSource: examForm.locationSource,
        officialCadastralSource: examForm.officialCadastralSource.trim() || null,
        officialCadastralDocumentId: examForm.officialCadastralDocumentId || null,
      };
      const geometryText = examForm.officialCadastralGeometry.trim();
      payload.officialCadastralGeometry = geometryText ? JSON.parse(geometryText) : null;
      for (const key of ['cadastralInformation', 'surveyInformation', 'encumbrances', 'restrictions', 'cautions', 'charges', 'consents']) {
        const parsed = JSON.parse(examForm[key] || (['cadastralInformation', 'surveyInformation'].includes(key) ? '{}' : '[]'));
        if (['cadastralInformation', 'surveyInformation'].includes(key) && (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))) {
          throw new Error(`${key} must be a JSON object.`);
        }
        if (!['cadastralInformation', 'surveyInformation'].includes(key) && !Array.isArray(parsed)) {
          throw new Error(`${key} must be a JSON list.`);
        }
        payload[key] = parsed;
      }
      await api.updateParcel(examParcel.id, payload);
      setExamNotice('Examination record saved and added to the audit trail.');
      await refresh();
      if (detail?.id === examParcel.id) await openDetail(examParcel.id);
    } catch (err) {
      setExamError(err instanceof SyntaxError ? 'Check the JSON fields for missing commas, quotes, or brackets.' : err.message || 'Unable to save examination data.');
    } finally {
      setExamBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <Card
        title="Parcel registry"
        subtitle={canManage ? 'Create parcels, inspect ownership, and freeze or unfreeze titles.' : 'Parcels visible to your account.'}
        actions={
          <>
            <Button variant="secondary" onClick={refresh}><RefreshCw size={14} /> Refresh</Button>
            {canManage && <Button onClick={() => setShowCreate((value) => !value)}><Plus size={14} /> New parcel</Button>}
          </>
        }
      >
        <form onSubmit={runSearch} style={{ display: 'flex', gap: '8px', marginBottom: '1rem', flexWrap: 'wrap' }}>
          <input
            style={{ ...inputStyle, flex: '1 1 240px' }}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Exact parcel number, e.g. NAIROBI/BLOCK103/45"
            aria-label="Parcel number"
          />
          <Button type="submit" disabled={searching}><Search size={14} /> {searching ? 'Searching…' : 'Search'}</Button>
        </form>

        {searchError && <Notice tone="error" style={{ marginBottom: '0.8rem' }}>{searchError}</Notice>}
        {searchResult && (
          <div style={{ background: 'rgba(56, 189, 248, 0.08)', border: '1px solid rgba(56,189,248,0.35)', borderRadius: '10px', padding: '12px', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
            <div>
              <div style={{ color: '#38bdf8', fontWeight: 700 }}>{searchResult.parcelNumber}</div>
              <div style={{ color: '#cbd5e1', fontSize: '0.85rem' }}>{searchResult.county}{searchResult.location ? ` · ${searchResult.location}` : ''}</div>
              <div style={{ color: '#94a3b8', fontSize: '0.8rem', marginTop: '4px' }}>
                Owner: {(searchResult.ownerships || [])[0]?.owner?.fullName || 'Not assigned'} · Documents: {(searchResult.documents || []).length}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <StatusBadge status={searchResult.status} />
              <Button variant="secondary" onClick={() => openDetail(searchResult.id)}>Open</Button>
            </div>
          </div>
        )}

        {showCreate && canManage && (
          <form onSubmit={createParcel} style={{ background: 'rgba(2,6,23,0.5)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '12px', padding: '1rem', marginBottom: '1rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
            <Field label="Parcel number *"><input style={inputStyle} required value={form.parcelNumber} onChange={(event) => setForm({ ...form, parcelNumber: event.target.value })} /></Field>
            <Field label="County *"><input style={inputStyle} required value={form.county} onChange={(event) => setForm({ ...form, county: event.target.value })} /></Field>
            <Field label="Sub-county"><input style={inputStyle} value={form.subCounty} onChange={(event) => setForm({ ...form, subCounty: event.target.value })} /></Field>
            <Field label="Locality"><input style={inputStyle} value={form.locality} onChange={(event) => setForm({ ...form, locality: event.target.value })} /></Field>
            <Field label="Land control area"><input style={inputStyle} value={form.landControlArea} onChange={(event) => setForm({ ...form, landControlArea: event.target.value })} /></Field>
            <Field label="Block"><input style={inputStyle} value={form.block} onChange={(event) => setForm({ ...form, block: event.target.value })} /></Field>
            <Field label="Location"><input style={inputStyle} value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} /></Field>
            <Field label="Area (hectares)"><input style={inputStyle} type="number" step="0.0001" min="0" value={form.areaHectares} onChange={(event) => setForm({ ...form, areaHectares: event.target.value })} /></Field>
            <Field label="Latitude"><input style={inputStyle} type="number" step="0.0000001" value={form.latitude} onChange={(event) => setForm({ ...form, latitude: event.target.value })} /></Field>
            <Field label="Longitude"><input style={inputStyle} type="number" step="0.0000001" value={form.longitude} onChange={(event) => setForm({ ...form, longitude: event.target.value })} /></Field>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '8px' }}>
              <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Create parcel'}</Button>
              <Button variant="ghost" onClick={() => setShowCreate(false)} disabled={busy}><X size={14} /> Cancel</Button>
            </div>
          </form>
        )}

        {actionError && <Notice tone="error" style={{ marginBottom: '0.8rem' }}>{actionError}</Notice>}
        {loading ? <Spinner label="Loading parcels…" /> : error ? <Notice tone="error">{error}</Notice> : (
          <Table
            columns={['Parcel', 'County', 'Status', 'Area', 'Updated', 'Actions']}
            rows={parcels}
            empty="No parcels are visible to your account yet."
            renderRow={(parcel) => (
              <tr key={parcel.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
                <td style={{ padding: '11px 14px', fontWeight: 700, color: '#38bdf8' }}>{parcel.parcelNumber}</td>
                <td style={{ padding: '11px 14px', color: '#cbd5e1' }}>{parcel.county}{parcel.block ? ` · ${parcel.block}` : ''}</td>
                <td style={{ padding: '11px 14px' }}><StatusBadge status={parcel.status} /></td>
                <td style={{ padding: '11px 14px', color: '#cbd5e1' }}>{parcel.areaHectares ? `${parcel.areaHectares} ha` : '—'}</td>
                <td style={{ padding: '11px 14px', color: '#94a3b8', fontSize: '0.8rem' }}>{formatDate(parcel.updatedAt)}</td>
                <td style={{ padding: '11px 14px' }}>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    <Button variant="secondary" onClick={() => openDetail(parcel.id)}>View</Button>
                    {canManage && <Button variant="ghost" onClick={() => openExamination(parcel)}>Examine</Button>}
                    {canManage && (
                      <Button variant={['frozen', 'disputed', 'archived'].includes(parcel.status) ? 'success' : 'danger'} onClick={() => toggleFreeze(parcel)} disabled={busy}>
                        {['frozen', 'disputed', 'archived'].includes(parcel.status) ? <><Unlock size={13} /> Unfreeze</> : <><Lock size={13} /> Freeze</>}
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            )}
          />
        )}
      </Card>

      <Modal open={Boolean(detail)} title={detail?.parcelNumber || 'Parcel details'} onClose={() => setDetail(null)} maxWidth="720px">
        {detailLoading ? <Spinner label="Loading parcel details…" /> : detail && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <StatusBadge status={detail.status} />
              <Badge tone="neutral"><MapPin size={12} /> {detail.county}{detail.location ? ` · ${detail.location}` : ''}</Badge>
              <Badge tone="neutral"><LandPlot size={12} /> {detail.areaHectares ? `${detail.areaHectares} ha` : 'Area not recorded'}</Badge>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8, color: '#cbd5e1', fontSize: '.82rem' }}>
              <span>Sub-county: {detail.subCounty || 'Not recorded'}</span>
              <span>Locality: {detail.locality || 'Not recorded'}</span>
              <span>Land control area: {detail.landControlArea || 'Not recorded'}</span>
              <span>Land use: {detail.landUse || 'Not recorded'}</span>
              <span>Map source: {detail.locationSource === 'official_cadastral' ? 'Official cadastral (cited)' : detail.locationSource === 'user_submitted' ? 'User submitted' : 'Approximate / not cadastral'}</span>
            </div>
            <div>
              <h4 style={{ margin: '0 0 6px 0', color: '#e2e8f0' }}>Current ownership</h4>
              {(detail.ownerships || []).length === 0 ? <EmptyState>No ownership record has been created for this parcel.</EmptyState> : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {detail.ownerships.map((row) => (
                    <div key={row.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', background: 'rgba(2,6,23,0.5)', borderRadius: '8px', padding: '8px 10px' }}>
                      <span style={{ color: '#f8fafc' }}>{row.owner?.fullName || `User #${row.ownerId}`} <span style={{ color: '#94a3b8', fontSize: '0.8rem' }}>({row.owner?.email || '—'})</span></span>
                      <span style={{ color: row.isCurrent ? '#4ade80' : '#94a3b8', fontSize: '0.8rem' }}>{row.isCurrent ? 'Current' : `Ended ${formatDate(row.endedAt)}`} · {row.sharePercent}%</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div>
              <h4 style={{ margin: '0 0 6px 0', color: '#e2e8f0' }}>Documents</h4>
              {(detail.documents || []).length === 0 ? <EmptyState>No documents uploaded for this parcel.</EmptyState> : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {detail.documents.map((doc) => (
                    <div key={doc.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', background: 'rgba(2,6,23,0.5)', borderRadius: '8px', padding: '8px 10px' }}>
                      <span style={{ color: '#f8fafc' }}>{doc.originalName} <span style={{ color: '#94a3b8', fontSize: '0.8rem' }}>v{doc.version}</span></span>
                      <span style={{ color: doc.isCurrent ? '#4ade80' : '#94a3b8', fontSize: '0.8rem' }}>{doc.isCurrent ? 'Current' : 'Superseded'}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={Boolean(examParcel)} title={`Parcel examination · ${examParcel?.parcelNumber || ''}`} onClose={() => !examBusy && setExamParcel(null)} maxWidth="900px">
        {examForm && <form onSubmit={saveExamination} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Notice tone="info">Enter information from reviewed source records. Changes are written to the parcel register and audit trail; keep the supporting source document in the parcel file.</Notice>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
            <Field label="County *"><input required maxLength={80} style={inputStyle} value={examForm.county} onChange={(event) => setExamForm({ ...examForm, county: event.target.value })} /></Field>
            <Field label="Sub-county"><input maxLength={80} style={inputStyle} value={examForm.subCounty} onChange={(event) => setExamForm({ ...examForm, subCounty: event.target.value })} /></Field>
            <Field label="Locality"><input maxLength={120} style={inputStyle} value={examForm.locality} onChange={(event) => setExamForm({ ...examForm, locality: event.target.value })} /></Field>
            <Field label="Land control area"><input maxLength={120} style={inputStyle} value={examForm.landControlArea} onChange={(event) => setExamForm({ ...examForm, landControlArea: event.target.value })} /></Field>
            <Field label="Block"><input maxLength={80} style={inputStyle} value={examForm.block} onChange={(event) => setExamForm({ ...examForm, block: event.target.value })} /></Field>
            <Field label="Location"><input maxLength={160} style={inputStyle} value={examForm.location} onChange={(event) => setExamForm({ ...examForm, location: event.target.value })} /></Field>
            <Field label="Area (hectares)"><input type="number" min="0" step="0.0001" style={inputStyle} value={examForm.areaHectares} onChange={(event) => setExamForm({ ...examForm, areaHectares: event.target.value })} /></Field>
            <Field label="Tenure"><input maxLength={80} style={inputStyle} value={examForm.tenure} onChange={(event) => setExamForm({ ...examForm, tenure: event.target.value })} placeholder="Freehold / leasehold / other" /></Field>
            <Field label="Land use"><input maxLength={120} style={inputStyle} value={examForm.landUse} onChange={(event) => setExamForm({ ...examForm, landUse: event.target.value })} /></Field>
            <Field label="Classification"><input maxLength={120} style={inputStyle} value={examForm.classification} onChange={(event) => setExamForm({ ...examForm, classification: event.target.value })} /></Field>
            <Field label="Cadastral reference"><input maxLength={160} style={inputStyle} value={examForm.cadastralReference} onChange={(event) => setExamForm({ ...examForm, cadastralReference: event.target.value })} /></Field>
            <Field label="Latitude"><input type="number" min="-90" max="90" step="0.0000001" style={inputStyle} value={examForm.latitude} onChange={(event) => setExamForm({ ...examForm, latitude: event.target.value })} /></Field>
            <Field label="Longitude"><input type="number" min="-180" max="180" step="0.0000001" style={inputStyle} value={examForm.longitude} onChange={(event) => setExamForm({ ...examForm, longitude: event.target.value })} /></Field>
            <Field label="Location source"><select style={inputStyle} value={examForm.locationSource} onChange={(event) => setExamForm({ ...examForm, locationSource: event.target.value })}><option value="approximate">Approximate</option><option value="user_submitted">User submitted</option><option value="official_cadastral">Official cadastral (requires source)</option></select></Field>
            <Field label="Official source reference"><input maxLength={255} style={inputStyle} value={examForm.officialCadastralSource} onChange={(event) => setExamForm({ ...examForm, officialCadastralSource: event.target.value })} placeholder="Plan number, registry reference, or citation" /></Field>
            <Field label="Cited current survey plan"><select style={inputStyle} value={examForm.officialCadastralDocumentId} onChange={(event) => setExamForm({ ...examForm, officialCadastralDocumentId: event.target.value })}><option value="">Select a parcel survey plan</option>{examDocuments.filter((doc) => doc.category === 'survey_plan' && doc.isCurrent).map((doc) => <option key={doc.id} value={doc.id}>#{doc.id} · {doc.originalName}</option>)}</select></Field>
            <Field label="Official boundary GeoJSON (Polygon / MultiPolygon)" hint="Use coordinates from a verified plan only, in [longitude, latitude] order. Leave blank if only a source-backed point is available."><textarea rows={5} style={{ ...inputStyle, resize: 'vertical', fontFamily: 'monospace', fontSize: '.78rem' }} value={examForm.officialCadastralGeometry} onChange={(event) => setExamForm({ ...examForm, officialCadastralGeometry: event.target.value })} placeholder='{"type":"Polygon","coordinates":[...]}' /></Field>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
            {[
              ['cadastralInformation', 'Cadastral information (JSON object)'], ['surveyInformation', 'Survey information (JSON object)'],
              ['encumbrances', 'Encumbrances (JSON list)'], ['restrictions', 'Restrictions (JSON list)'], ['cautions', 'Cautions (JSON list)'],
              ['charges', 'Charges (JSON list)'], ['consents', 'Consents (JSON list)'],
            ].map(([key, label]) => <Field key={key} label={label}><textarea rows={4} style={{ ...inputStyle, resize: 'vertical', fontFamily: 'monospace', fontSize: '.78rem' }} value={examForm[key]} onChange={(event) => setExamForm({ ...examForm, [key]: event.target.value })} /></Field>)}
          </div>
          {examError && <Notice tone="error">{examError}</Notice>}
          {examNotice && <Notice tone="success">{examNotice}</Notice>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}><Button variant="ghost" onClick={() => setExamParcel(null)} disabled={examBusy}>Close</Button><Button type="submit" disabled={examBusy}>{examBusy ? 'Saving…' : 'Save examination record'}</Button></div>
        </form>}
      </Modal>
    </div>
  );
}
