import { useState } from 'react';
import { FilePlus2, RefreshCw, Search, Upload } from 'lucide-react';
import { api } from '../../api/client.js';
import { Button, Card, Notice, Spinner, StatusBadge, Table, formatDate, inputStyle } from '../ui.jsx';
import { useResource } from './useResource.js';
import RegistrationReviewModal from './RegistrationReviewModal.jsx';

export default function RegistrationsPanel({ user }) {
  const [version, setVersion] = useState(0);
  const [parcelQuery, setParcelQuery] = useState('');
  const [parcel, setParcel] = useState(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState(null);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [review, setReview] = useState(null);
  const [ownershipDeclaration, setOwnershipDeclaration] = useState(false);
  const [newParcel, setNewParcel] = useState({ parcelNumber: '', county: '', subCounty: '', locality: '', landControlArea: '', block: '', location: '', sizeValue: '', sizeUnit: 'hectares', tenure: '', landUse: '', classification: '', cadastralReference: '' });
  const [newSubmission, setNewSubmission] = useState(null);
  const [supportingFile, setSupportingFile] = useState(null);
  const [documentCategory, setDocumentCategory] = useState('title');
  const [uploadBusy, setUploadBusy] = useState(false);

  const canCreate = ['user', 'administrator', 'system_administrator', 'super_administrator'].includes(user?.role);
  const canReview = ['registrar', 'super_administrator'].includes(user?.role);

  const { data, loading, error, reload } = useResource(
    () => api.listRegistrations(),
    `${user?.id}:${version}`,
    { enabled: Boolean(user) }
  );
  const rows = data?.data || [];

  const refresh = async () => {
    setVersion((value) => value + 1);
    await reload();
  };

  const lookupParcel = async (event) => {
    event.preventDefault();
    const query = parcelQuery.trim().toUpperCase();
    if (!query) return;
    setLookupBusy(true);
    setLookupError(null);
    setParcel(null);
    try {
      const { data: found } = await api.searchParcel(query);
      if (!found) setLookupError('No parcel with that exact parcel number was found.');
      else setParcel(found);
    } catch (err) {
      setLookupError(err.message || 'Unable to look up the parcel.');
    } finally {
      setLookupBusy(false);
    }
  };

  const submitRegistration = async () => {
    if (!parcel) return;
    if (!ownershipDeclaration) {
      setActionError('Confirm the ownership declaration before submitting this claim.');
      return;
    }
    setSubmitBusy(true);
    setActionError(null);
    try {
      await api.createRegistration({ parcelId: parcel.id, ownershipDeclaration: true });
      setParcel(null);
      setParcelQuery('');
      setOwnershipDeclaration(false);
      await refresh();
    } catch (err) {
      setActionError(err.message || 'Unable to submit registration.');
    } finally {
      setSubmitBusy(false);
    }
  };

  const submitNewParcel = async (event) => {
    event.preventDefault();
    if (!ownershipDeclaration) {
      setActionError('Confirm the ownership declaration before submitting this claim.');
      return;
    }
    setSubmitBusy(true);
    setActionError(null);
    try {
      const payload = { ...newParcel, sizeValue: newParcel.sizeValue === '' ? undefined : Number(newParcel.sizeValue) };
      const result = await api.createRegistration({ parcel: payload, ownershipDeclaration: true });
      setNewSubmission(result.data);
      setOwnershipDeclaration(false);
      setNewParcel({ parcelNumber: '', county: '', subCounty: '', locality: '', landControlArea: '', block: '', location: '', sizeValue: '', sizeUnit: 'hectares', tenure: '', landUse: '', classification: '', cadastralReference: '' });
      await refresh();
    } catch (err) {
      setActionError(err.message || 'Unable to submit the property for verification.');
    } finally {
      setSubmitBusy(false);
    }
  };

  const uploadSupportingDocument = async (event) => {
    event.preventDefault();
    if (!newSubmission?.id || !supportingFile) return;
    setUploadBusy(true);
    setActionError(null);
    try {
      await api.uploadDocumentToRegistration(newSubmission.id, supportingFile, documentCategory);
      setSupportingFile(null);
      await refresh();
    } catch (err) {
      setActionError(err.message || 'Unable to upload the supporting document.');
    } finally {
      setUploadBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {canCreate && (
        <Card title="Submit land for verification" subtitle="A submission stays unverified and off the marketplace until Registrar review. A registry claim does not itself grant ownership.">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '.6rem', marginBottom: '.9rem', padding: '.8rem', borderRadius: 8, background: 'rgba(2,6,23,.45)' }}>
            <strong style={{ gridColumn: '1 / -1', color: '#7dd3fc', fontSize: '.82rem' }}>Applicant identity (autofilled from your account)</strong>
            {[['Name', user?.fullName], ['National ID', user?.nationalId], ['KRA PIN', user?.kraPin], ['Phone', user?.phone], ['Residential address', user?.residentialAddress]].map(([label, value]) => <div key={label} style={{ color: '#cbd5e1', fontSize: '.82rem' }}><span style={{ color: '#94a3b8' }}>{label}: </span>{value || <span style={{ color: '#fca5a5' }}>Add this in your profile before you submit</span>}</div>)}
          </div>
          <form onSubmit={lookupParcel} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input
              style={{ ...inputStyle, flex: '1 1 240px' }}
              value={parcelQuery}
              onChange={(event) => setParcelQuery(event.target.value)}
              placeholder="Parcel number"
              aria-label="Parcel number"
            />
            <Button type="submit" variant="secondary" disabled={lookupBusy}><Search size={14} /> {lookupBusy ? 'Looking up…' : 'Find parcel'}</Button>
          </form>
          {lookupError && <Notice tone="error" style={{ marginTop: '0.8rem' }}>{lookupError}</Notice>}
          {parcel && (
            <div style={{ marginTop: '0.8rem', background: 'rgba(2,6,23,0.5)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '10px', padding: '12px', display: 'flex', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
              <div>
                <div style={{ color: '#38bdf8', fontWeight: 700 }}>{parcel.parcelNumber}</div>
                <div style={{ color: '#cbd5e1', fontSize: '0.85rem' }}>{parcel.county}{parcel.location ? ` · ${parcel.location}` : ''}</div>
                <div style={{ color: '#94a3b8', fontSize: '0.8rem', marginTop: '3px' }}>Current owner: {(parcel.ownerships || [])[0]?.owner?.fullName || 'Not assigned'}</div>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <StatusBadge status={parcel.status} />
                <Button onClick={submitRegistration} disabled={submitBusy}><FilePlus2 size={14} /> {submitBusy ? 'Submitting…' : 'Submit request'}</Button>
              </div>
            </div>
          )}
          {parcel && <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', color: '#cbd5e1', fontSize: '.84rem', marginTop: '.7rem' }}><input type="checkbox" checked={ownershipDeclaration} onChange={(event) => setOwnershipDeclaration(event.target.checked)} /> I confirm that I am authorized to submit this ownership claim and that the information I provide is accurate to the best of my knowledge.</label>}
          <details style={{ marginTop: '1rem', borderTop: '1px solid rgba(148,163,184,.18)', paddingTop: '.8rem' }}>
            <summary style={{ cursor: 'pointer', color: '#7dd3fc', fontWeight: 700 }}>Submit a parcel not yet in this registry</summary>
            <form onSubmit={submitNewParcel} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '.7rem', marginTop: '.8rem' }}>
              {[
                ['parcelNumber', 'LR / parcel number', true], ['county', 'County', true], ['subCounty', 'Sub-county', false],
                ['locality', 'Locality', false], ['landControlArea', 'Land Control Area', false], ['block', 'Block', false],
                ['location', 'Location description', false], ['sizeValue', 'Parcel size', false], ['tenure', 'Tenure', false],
                ['landUse', 'Land use', false], ['classification', 'Classification', false], ['cadastralReference', 'Cadastral reference', false],
              ].map(([key, label, required]) => <label key={key} style={{ display: 'grid', gap: 5, color: '#a9b9cc', fontSize: '.8rem' }}>{label}<input style={inputStyle} required={required} type={key === 'sizeValue' ? 'number' : 'text'} min={key === 'sizeValue' ? '0.0001' : undefined} step={key === 'sizeValue' ? 'any' : undefined} value={newParcel[key]} onChange={(event) => setNewParcel({ ...newParcel, [key]: event.target.value })} /></label>)}
              <label style={{ display: 'grid', gap: 5, color: '#a9b9cc', fontSize: '.8rem' }}>Size unit<select style={inputStyle} value={newParcel.sizeUnit} onChange={(event) => setNewParcel({ ...newParcel, sizeUnit: event.target.value })}><option value="hectares">Hectares</option><option value="acres">Acres</option><option value="square_metres">Square metres</option></select></label>
              <div style={{ gridColumn: '1 / -1', color: '#94a3b8', fontSize: '.78rem' }}>Do not enter guessed coordinates. Location descriptions remain user-submitted until checked against an official cadastral source.</div>
              <label style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, alignItems: 'flex-start', color: '#cbd5e1', fontSize: '.84rem' }}><input type="checkbox" checked={ownershipDeclaration} onChange={(event) => setOwnershipDeclaration(event.target.checked)} /> I confirm that I am authorized to submit this ownership claim and that the information I provide is accurate to the best of my knowledge.</label>
              <div style={{ gridColumn: '1 / -1' }}><Button type="submit" disabled={submitBusy || !ownershipDeclaration}><FilePlus2 size={14} /> {submitBusy ? 'Submitting…' : 'Submit for Registrar review'}</Button></div>
            </form>
          </details>
          {newSubmission && <div style={{ marginTop: '.8rem', padding: '.8rem', border: '1px solid rgba(56,189,248,.28)', borderRadius: 10, background: 'rgba(8,47,73,.22)' }}>
            <strong style={{ color: '#7dd3fc' }}>Claim submitted for review</strong><div style={{ color: '#a9b9cc', fontSize: '.82rem', marginTop: 4 }}>Application #{newSubmission.id}. The parcel remains unverified and is not listed for sale. Add a title or ownership document below.</div>
            <form onSubmit={uploadSupportingDocument} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginTop: '.7rem' }}>
              <label style={{ display: 'grid', gap: 5, color: '#a9b9cc', fontSize: '.8rem' }}>Document type<select style={inputStyle} value={documentCategory} onChange={(event) => setDocumentCategory(event.target.value)}><option value="title">Title document</option><option value="identity">Identity document</option><option value="survey_plan">Survey plan</option><option value="official_search">Official search</option><option value="supporting">Other supporting document</option></select></label>
              <label style={{ display: 'grid', gap: 5, color: '#a9b9cc', fontSize: '.8rem' }}>File<input required type="file" accept="application/pdf,image/jpeg,image/png,image/tiff" onChange={(event) => setSupportingFile(event.target.files?.[0] || null)} /></label>
              <Button type="submit" disabled={uploadBusy || !supportingFile}><Upload size={14} /> {uploadBusy ? 'Uploading…' : 'Upload document'}</Button>
            </form>
          </div>}
          {actionError && <Notice tone="error" style={{ marginTop: '0.8rem' }}>{actionError}</Notice>}
        </Card>
      )}

      <Card
        title="Registrations"
        subtitle={canReview ? 'Open an application to examine its documents, title and parcel facts, ownership, cadastral information, recorded interests and transaction history.' : 'Your registration requests, review notes and any additional information requests.'}
        actions={<Button variant="secondary" onClick={refresh}><RefreshCw size={14} /> Refresh</Button>}
      >
        {loading ? <Spinner label="Loading registrations…" /> : error ? <Notice tone="error">{error}</Notice> : (
          <Table
            columns={['Parcel', 'Applicant', 'Status', 'Review stage', 'Submitted', 'Actions']}
            rows={rows}
            empty="No registration requests yet."
            renderRow={(row) => (
              <tr key={row.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
                <td style={{ padding: '11px 14px', fontWeight: 700, color: '#38bdf8' }}>{row.parcel?.parcelNumber || `#${row.parcelId}`}</td>
                <td style={{ padding: '11px 14px', color: '#cbd5e1' }}>{row.applicant?.fullName || `User #${row.applicantId}`}<div style={{ color: '#94a3b8', fontSize: '0.78rem' }}>{row.applicant?.email}</div></td>
                <td style={{ padding: '11px 14px' }}><StatusBadge status={row.status} /></td>
                <td style={{ padding: '11px 14px', color: '#cbd5e1', fontSize: '0.82rem' }}>{String(row.reviewStage || 'document_review').replaceAll('_', ' ')}{row.flagged && <div style={{ color: '#fda4af', fontSize: '.72rem' }}>Flagged: {row.flagNotes || 'Requires further examination'}</div>}{row.informationRequest && <div style={{ color: '#fde68a', fontSize: '.72rem' }}>Information requested</div>}</td>
                <td style={{ padding: '11px 14px', color: '#94a3b8', fontSize: '0.8rem' }}>{formatDate(row.createdAt)}</td>
                <td style={{ padding: '11px 14px' }}>
                  <Button variant="secondary" onClick={() => setReview({ id: row.id })}>{canReview ? 'Examine' : row.status === 'information_requested' ? 'Respond' : 'Details'}</Button>
                </td>
              </tr>
            )}
          />
        )}
      </Card>

      <RegistrationReviewModal
        key={review?.id || 'closed'}
        registrationId={review?.id}
        user={user}
        onClose={() => setReview(null)}
        onUpdated={refresh}
      />
    </div>
  );
}
