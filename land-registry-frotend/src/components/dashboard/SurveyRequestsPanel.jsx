import { useState } from 'react';
import { Download, FileCheck2, FileUp, RefreshCw, Ruler, Send, ShieldCheck } from 'lucide-react';
import { api } from '../../api/client.js';
import { Badge, Button, Card, EmptyState, Field, Notice, Spinner, StatusBadge, formatDate, inputStyle } from '../ui.jsx';
import { useResource } from './useResource.js';

const REQUEST_TYPES = [
  ['boundary_verification', 'Boundary verification'],
  ['survey_plan', 'Survey plan / report'],
  ['coordinates_verification', 'Coordinate verification'],
  ['subdivision', 'Subdivision proposal'],
  ['amalgamation', 'Amalgamation proposal'],
  ['cadastral_update', 'Cadastral information review'],
];

const ADMIN_ROLES = ['administrator', 'system_administrator', 'super_administrator'];
const label = (value) => REQUEST_TYPES.find(([key]) => key === value)?.[1] || String(value || '').replaceAll('_', ' ');

export default function SurveyRequestsPanel({ user }) {
  const [version, setVersion] = useState(0);
  const [parcelId, setParcelId] = useState('');
  const [requestType, setRequestType] = useState('boundary_verification');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [notice, setNotice] = useState('');
  const [assignments, setAssignments] = useState({});
  const [informationRequests, setInformationRequests] = useState({});
  const [responses, setResponses] = useState({});
  const [decisionNotes, setDecisionNotes] = useState({});
  const [surveyData, setSurveyData] = useState({});
  const [openId, setOpenId] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [documentError, setDocumentError] = useState('');

  const isAdmin = ADMIN_ROLES.includes(user?.role);
  const isSurveyor = user?.role === 'surveyor';
  const canCreate = ['user', 'registrar'].includes(user?.role) || isAdmin;
  const { data, loading, error, reload } = useResource(() => api.listSurveyRequests(), `${user?.id}:${version}`, { enabled: Boolean(user) });
  const { data: parcelData } = useResource(() => api.listParcels({ limit: 100 }), `${user?.id}:survey-parcels`, { enabled: canCreate });
  const { data: userData } = useResource(() => api.listUsers({ limit: 100 }), `${user?.id}:surveyors`, { enabled: isAdmin });
  const rows = data?.data || [];
  const parcels = parcelData?.data || [];
  const surveyors = (userData?.data || []).filter((entry) => entry.role === 'surveyor' && entry.status === 'active' && entry.emailVerifiedAt !== null);

  const refresh = async () => {
    setVersion((current) => current + 1);
    await reload();
  };

  const createRequest = async (event) => {
    event.preventDefault();
    setBusy(true);
    setErrorMessage('');
    setNotice('');
    try {
      await api.createSurveyRequest({ parcelId: Number(parcelId), requestType, details: details.trim() });
      setParcelId('');
      setDetails('');
      setNotice('Survey request submitted. An appointed surveyor will be assigned for review.');
      await refresh();
    } catch (requestError) {
      setErrorMessage(requestError.message || 'Unable to submit the survey request.');
    } finally {
      setBusy(false);
    }
  };

  const assign = async (request) => {
    const surveyorId = Number(assignments[request.id]);
    if (!surveyorId) return;
    setBusy(true);
    setErrorMessage('');
    try {
      await api.assignSurveyRequest(request.id, surveyorId);
      setNotice(`Survey request #${request.id} assigned.`);
      await refresh();
    } catch (requestError) {
      setErrorMessage(requestError.message || 'Unable to assign this survey request.');
    } finally {
      setBusy(false);
    }
  };

  const review = async (request, decision) => {
    setBusy(true);
    setErrorMessage('');
    setNotice('');
    try {
      let input = { decision };
      if (decision === 'request_information') input.informationRequest = informationRequests[request.id] || '';
      if (decision === 'complete' || decision === 'reject') input.decisionNotes = decisionNotes[request.id] || '';
      if (decision === 'complete') {
        try {
          input.surveyData = JSON.parse(surveyData[request.id] || '{}');
        } catch {
          throw new Error('Survey findings must be valid JSON.');
        }
      }
      await api.reviewSurveyRequest(request.id, input);
      setNotice(decision === 'complete' ? 'Survey findings recorded in the survey register.' : 'Survey workflow updated.');
      await refresh();
    } catch (requestError) {
      setErrorMessage(requestError.message || 'Unable to update the survey request.');
    } finally {
      setBusy(false);
    }
  };

  const respond = async (request) => {
    setBusy(true);
    setErrorMessage('');
    try {
      await api.respondToSurveyRequest(request.id, responses[request.id] || '');
      setNotice('Your response was sent to the assigned surveyor.');
      await refresh();
    } catch (requestError) {
      setErrorMessage(requestError.message || 'Unable to send your response.');
    } finally {
      setBusy(false);
    }
  };

  const openDocuments = async (request) => {
    setOpenId((current) => current === request.id ? null : request.id);
    setDocumentError('');
    try {
      const result = await api.listSurveyDocuments(request.id);
      setDocuments(result.data || []);
    } catch (requestError) {
      setDocuments([]);
      setDocumentError(requestError.message || 'Unable to load survey documents.');
    }
  };

  const upload = async (request, file) => {
    if (!file) return;
    setBusy(true);
    setDocumentError('');
    try {
      await api.uploadSurveyDocument(request.id, file, 'survey_plan');
      const result = await api.listSurveyDocuments(request.id);
      setDocuments(result.data || []);
      setNotice('Survey document uploaded and its SHA-256 digest recorded.');
    } catch (requestError) {
      setDocumentError(requestError.message || 'Unable to upload this survey document.');
    } finally {
      setBusy(false);
    }
  };

  const download = async (document) => {
    try {
      const file = await api.downloadDocument(document.id, document.originalName);
      const url = URL.createObjectURL(file.blob);
      const anchor = window.document.createElement('a');
      anchor.href = url;
      anchor.download = file.filename || document.originalName;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setDocumentError(requestError.message || 'Unable to download this document.');
    }
  };

  const downloadReport = async (request) => {
    setBusy(true);
    setDocumentError('');
    try {
      const result = await api.surveyReport(request.id);
      const blob = new Blob([JSON.stringify(result.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement('a');
      anchor.href = url;
      anchor.download = `land-registry-survey-${request.id}-report.json`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (requestError) {
      setDocumentError(requestError.message || 'Unable to generate this survey report.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <Card title={isSurveyor ? 'Surveyor review desk' : 'Survey requests'} subtitle={isSurveyor ? 'Only work assigned to your appointed account appears here. Keep findings in the survey record; registry title and ownership remain separate.' : 'Submit and track parcel survey work separately from title, ownership, and marketplace records.'} actions={<Button variant="secondary" onClick={refresh} disabled={loading}><RefreshCw size={14} /> Refresh</Button>}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
          <Badge tone="info">Registry: title and ownership</Badge>
          <Badge tone="success">Survey: geometry, coordinates, plans</Badge>
          <Badge tone="neutral">Marketplace: listings and offers</Badge>
        </div>
        {isSurveyor && <Notice tone="info">A survey review records professional findings and an auditable platform digest. It is not a statutory approval or a legal digital signature.</Notice>}
        {errorMessage && <Notice tone="error" style={{ marginTop: 12 }}>{errorMessage}</Notice>}
        {notice && <Notice tone="success" style={{ marginTop: 12 }}>{notice}</Notice>}
      </Card>

      {canCreate && <Card title="Request survey work" subtitle="Only current registered parcel owners may submit a request. Supporting survey documents can be added after submission.">
        {parcels.length === 0 ? <EmptyState>No parcels are available on this account. A current registered owner can submit survey work for their parcel.</EmptyState> : (
          <form onSubmit={createRequest} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 12, alignItems: 'end' }}>
            <Field label="Registered parcel *"><select required value={parcelId} onChange={(event) => setParcelId(event.target.value)} style={inputStyle}><option value="">Choose a parcel</option>{parcels.map((parcel) => <option key={parcel.id} value={parcel.id}>{parcel.parcelNumber} · {parcel.county}</option>)}</select></Field>
            <Field label="Work requested *"><select value={requestType} onChange={(event) => setRequestType(event.target.value)} style={inputStyle}>{REQUEST_TYPES.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></Field>
            <Field label="Request details *" style={{ gridColumn: '1 / -1' }}><textarea required minLength={10} maxLength={3000} value={details} onChange={(event) => setDetails(event.target.value)} placeholder="Describe the boundary, plan, coordinate, subdivision, or cadastral question." style={{ ...inputStyle, minHeight: 90, resize: 'vertical' }} /></Field>
            <div><Button type="submit" disabled={busy || !parcelId}><Send size={14} /> {busy ? 'Submitting…' : 'Submit survey request'}</Button></div>
          </form>
        )}
      </Card>}

      <Card title={isSurveyor ? 'Assigned survey queue' : 'Request history'} subtitle={isAdmin ? 'Assign only active, email-verified surveyors already appointed through the privileged account process.' : isSurveyor ? 'Review the parcel scope, attached documents, and requested survey work before recording findings.' : 'Each request has its own status, supporting files, and auditable decisions.'}>
        {loading ? <Spinner label="Loading survey requests…" /> : error ? <Notice tone="error">{error}</Notice> : rows.length === 0 ? <EmptyState>{isSurveyor ? 'There are no survey requests assigned to your account.' : 'No survey requests yet.'}</EmptyState> : (
          <div style={{ display: 'grid', gap: 12 }}>
            {rows.map((request) => {
              const isRequester = String(request.requesterId) === String(user?.id);
              const isAssignee = String(request.assignedSurveyorId) === String(user?.id);
              const canAttach = isRequester || isAssignee || isAdmin;
              const active = !['completed', 'rejected'].includes(request.status);
              return (
                <article key={request.id} style={{ border: '1px solid rgba(148,163,184,.18)', background: 'rgba(2,6,23,.42)', borderRadius: 13, padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}><strong style={{ color: '#f8fafc' }}>#{request.id} · {request.parcel?.parcelNumber || `Parcel ${request.parcelId}`}</strong><StatusBadge status={request.status} /></div>
                      <div style={{ color: '#94a3b8', fontSize: '.82rem', marginTop: 5 }}>{label(request.requestType)} · {request.parcel?.county || 'County not recorded'} · submitted {formatDate(request.createdAt)}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}><Button variant="secondary" disabled={busy} onClick={() => downloadReport(request)}><Download size={14} /> Report</Button><Button variant="secondary" onClick={() => openDocuments(request)}><FileCheck2 size={14} /> {openId === request.id ? 'Hide files' : 'Documents & details'}</Button></div>
                  </div>
                  <p style={{ color: '#d3deed', margin: '10px 0', fontSize: '.88rem' }}>{request.details}</p>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', color: '#a9bad0', fontSize: '.78rem' }}>
                    <span>Requester: {request.requester?.fullName || 'Account'}</span><span>·</span><span>Assigned surveyor: {request.surveyor?.fullName || 'Awaiting assignment'}</span>
                  </div>

                  {isAdmin && active && <div style={{ display: 'flex', alignItems: 'end', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                    <Field label="Assign appointed surveyor"><select value={assignments[request.id] || request.assignedSurveyorId || ''} onChange={(event) => setAssignments((current) => ({ ...current, [request.id]: event.target.value }))} style={{ ...inputStyle, minWidth: 220 }}><option value="">Select active surveyor</option>{surveyors.map((surveyor) => <option key={surveyor.id} value={surveyor.id}>{surveyor.fullName} · {surveyor.email}</option>)}</select></Field>
                    <Button onClick={() => assign(request)} disabled={busy || !assignments[request.id]}><Ruler size={14} /> Assign</Button>
                    {surveyors.length === 0 && <span style={{ color: '#fbbf24', fontSize: '.78rem' }}>No active verified Surveyor accounts are available.</span>}
                  </div>}

                  {isSurveyor && isAssignee && active && <div style={{ display: 'grid', gap: 10, marginTop: 14, paddingTop: 12, borderTop: '1px solid rgba(148,163,184,.16)' }}>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {['assigned', 'information_provided'].includes(request.status) && <Button variant="secondary" onClick={() => review(request, 'start_review')} disabled={busy}><FileCheck2 size={14} /> Start examination</Button>}
                      {request.status === 'in_review' && <Button variant="danger" onClick={() => review(request, 'reject')} disabled={busy}><ShieldCheck size={14} /> Reject with reason</Button>}
                    </div>
                    {request.status === 'in_review' && <Field label="Additional information requested"><textarea value={informationRequests[request.id] || ''} onChange={(event) => setInformationRequests((current) => ({ ...current, [request.id]: event.target.value }))} placeholder="Explain exactly what the requester needs to provide." style={{ ...inputStyle, minHeight: 72 }} /><div style={{ marginTop: 7 }}><Button variant="secondary" onClick={() => review(request, 'request_information')} disabled={busy || (informationRequests[request.id] || '').trim().length < 10}>Request information</Button></div></Field>}
                    {request.status === 'in_review' && <Field label="Recorded review reason *"><textarea value={decisionNotes[request.id] || ''} onChange={(event) => setDecisionNotes((current) => ({ ...current, [request.id]: event.target.value }))} placeholder="Summarize the examination and basis for recording these findings." style={{ ...inputStyle, minHeight: 72 }} /></Field>}
                    {request.status === 'in_review' && <Field label="Survey findings JSON *" hint="Keep survey data separate from title and ownership. Add measured area, coordinates, plan reference, control points, and a GeoJSON boundary. Use [longitude, latitude] and close polygon rings."><textarea value={surveyData[request.id] || ''} onChange={(event) => setSurveyData((current) => ({ ...current, [request.id]: event.target.value }))} placeholder="Enter only findings verified from survey sources, as JSON." style={{ ...inputStyle, minHeight: 128, fontFamily: 'monospace', fontSize: '.78rem' }} /></Field>}
                    {request.status === 'in_review' && <div><Button variant="success" onClick={() => review(request, 'complete')} disabled={busy || (decisionNotes[request.id] || '').trim().length < 10 || !(surveyData[request.id] || '').trim()}><ShieldCheck size={14} /> Record completed survey review</Button></div>}
                  </div>}

                  {isRequester && request.status === 'information_requested' && <div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap', marginTop: 12 }}><Field label={`Surveyor requested: ${request.informationRequest}`} style={{ flex: '1 1 300px' }}><textarea value={responses[request.id] || ''} onChange={(event) => setResponses((current) => ({ ...current, [request.id]: event.target.value }))} placeholder="Enter your response or refer to an attached file." style={{ ...inputStyle, minHeight: 70 }} /></Field><Button onClick={() => respond(request)} disabled={busy || (responses[request.id] || '').trim().length < 10}><Send size={14} /> Send response</Button></div>}

                  {openId === request.id && <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid rgba(148,163,184,.16)' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,220px),1fr))', gap: 10, color: '#cbd5e1', fontSize: '.82rem' }}>
                      <div><span style={{ color: '#94a3b8' }}>Cadastral reference</span><br />{request.parcel?.cadastralReference || 'Not recorded'}</div>
                      <div><span style={{ color: '#94a3b8' }}>Registry area</span><br />{request.parcel?.areaHectares ?? 'Not recorded'} ha</div>
                      <div><span style={{ color: '#94a3b8' }}>Registry point</span><br />{request.parcel?.latitude && request.parcel?.longitude ? `${request.parcel.latitude}, ${request.parcel.longitude}` : 'Not recorded'}</div>
                      <div><span style={{ color: '#94a3b8' }}>Survey review date</span><br />{formatDate(request.reviewedAt)}</div>
                    </div>
                    {request.informationRequest && <Notice tone="warning" style={{ marginTop: 10 }}>Information requested: {request.informationRequest}</Notice>}
                    {request.requesterResponse && <Notice tone="info" style={{ marginTop: 10 }}>Requester response: {request.requesterResponse}</Notice>}
                    {request.decisionNotes && <Notice tone={request.status === 'rejected' ? 'warning' : 'success'} style={{ marginTop: 10 }}>Review notes: {request.decisionNotes}</Notice>}
                    {request.surveyData && <div style={{ marginTop: 10 }}><div style={{ color: '#7dd3fc', fontWeight: 700, marginBottom: 5 }}>Survey register findings</div><pre style={{ color: '#cbd5e1', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', background: 'rgba(15,23,42,.75)', padding: 10, borderRadius: 8, fontSize: '.75rem' }}>{JSON.stringify(request.surveyData, null, 2)}</pre></div>}
                    {request.attestation && <Notice tone="info" style={{ marginTop: 10 }}>Platform audit attestation · SHA-256 {request.attestation.digest}. This digest records the submitted finding snapshot; it is not a digital signature.</Notice>}
                    <div style={{ display: 'flex', alignItems: 'end', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
                      {canAttach && active && <Field label="Add survey plan, map, or supporting report"><input type="file" accept=".pdf,.jpg,.jpeg,.png,.tif,.tiff,application/pdf,image/jpeg,image/png,image/tiff" onChange={(event) => { void upload(request, event.target.files?.[0]); event.target.value = ''; }} style={{ ...inputStyle, maxWidth: 400 }} /></Field>}
                      {documentError && <Notice tone="error">{documentError}</Notice>}
                    </div>
                    {documents.length ? <ul style={{ paddingLeft: 20, color: '#cbd5e1', fontSize: '.82rem' }}>{documents.map((document) => <li key={document.id} style={{ margin: '6px 0' }}><button type="button" onClick={() => download(document)} style={{ padding: 0, border: 0, background: 'transparent', color: '#7dd3fc', cursor: 'pointer', textDecoration: 'underline' }}>{document.originalName}</button> · SHA-256 {document.sha256}</li>)}</ul> : <p style={{ color: '#94a3b8', fontSize: '.82rem' }}>No survey files attached yet.</p>}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, color: '#94a3b8', fontSize: '.75rem' }}><FileUp size={14} /> Document contents are stored separately; each uploaded file has a recorded SHA-256 digest.</div>
                  </div>}
                </article>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
