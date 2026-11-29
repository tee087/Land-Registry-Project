import { useState } from 'react';
import { Download, FileCheck2, Flag, ShieldCheck, Upload } from 'lucide-react';
import { api } from '../../api/client.js';
import { Badge, Button, Card, EmptyState, Field, Modal, Notice, Spinner, StatusBadge, formatDate, inputStyle, shortHash } from '../ui.jsx';
import { useResource } from './useResource.js';

const STAGES = [
  ['document_review', 'Document review'],
  ['ownership_verification', 'Ownership verification'],
  ['parcel_verification', 'Parcel / cadastral verification'],
  ['interests_review', 'Encumbrances, restrictions and consents'],
  ['decision', 'Registrar decision'],
];

const INTEREST_FIELDS = [
  ['encumbrances', 'Encumbrances'],
  ['restrictions', 'Restrictions'],
  ['cautions', 'Cautions'],
  ['charges', 'Charges'],
  ['consents', 'Consents'],
];

function Value({ value }) {
  if (value === null || value === undefined || value === '') return <span style={{ color: '#64748b' }}>Not recorded</span>;
  return <span>{typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value)}</span>;
}

function DataGrid({ items }) {
  return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 9 }}>
    {items.map(([label, value]) => <div key={label} style={{ minWidth: 0, padding: '10px 12px', borderRadius: 9, background: 'rgba(2,6,23,.55)', border: '1px solid rgba(148,163,184,.12)' }}>
      <div style={{ color: '#7dd3fc', fontSize: '.7rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: 4 }}>{label}</div>
      <div style={{ color: '#e2e8f0', fontSize: '.83rem', overflowWrap: 'anywhere', whiteSpace: typeof value === 'object' ? 'pre-wrap' : undefined }}><Value value={value} /></div>
    </div>)}
  </div>;
}

export default function RegistrationReviewModal({ registrationId, user, onClose, onUpdated }) {
  const [version, setVersion] = useState(0);
  const [action, setAction] = useState('');
  const [notes, setNotes] = useState('');
  const [informationRequest, setInformationRequest] = useState('');
  const [applicantResponse, setApplicantResponse] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [docChecks, setDocChecks] = useState({});
  const [documentFile, setDocumentFile] = useState(null);
  const [documentCategory, setDocumentCategory] = useState('title');

  const resource = useResource(() => api.getRegistration(registrationId), `${registrationId}:${version}`, { enabled: Boolean(registrationId) });
  const registration = resource.data?.data;
  const parcel = registration?.parcel;
  const canReview = ['registrar', 'super_administrator'].includes(user?.role);
  const isApplicant = String(registration?.applicantId) === String(user?.id);
  const stageIndex = STAGES.findIndex(([key]) => key === registration?.reviewStage);
  const nextStage = STAGES[stageIndex + 1];

  const startAction = (nextAction) => {
    setAction(nextAction);
    setNotes('');
    setInformationRequest('');
    setError('');
    setNotice('');
  };

  const runAction = async (decision = action) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        decision,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(decision === 'request_information' ? { informationRequest: informationRequest.trim() } : {}),
        ...(decision === 'advance_stage' && nextStage ? { stage: nextStage[0] } : {}),
      };
      await api.reviewRegistration(registrationId, payload);
      setAction('');
      setNotes('');
      setInformationRequest('');
      setNotice('Review record saved. The action and reason are in the audit trail.');
      setVersion((value) => value + 1);
      await onUpdated?.();
    } catch (err) {
      setError(err.message || 'Unable to save the review action.');
    } finally {
      setBusy(false);
    }
  };

  const sendResponse = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api.respondToRegistration(registrationId, applicantResponse.trim());
      setApplicantResponse('');
      setNotice('Your response has been sent back for registrar review.');
      setVersion((value) => value + 1);
      await onUpdated?.();
    } catch (err) {
      setError(err.message || 'Unable to send your response.');
    } finally {
      setBusy(false);
    }
  };

  const downloadReport = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await api.registrationReport(registrationId);
      const blob = new Blob([JSON.stringify(result.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `land-registry-verification-${registrationId}-report.json`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err.message || 'Unable to generate this verification report.');
    } finally {
      setBusy(false);
    }
  };

  const verifyDocument = async (doc) => {
    setDocChecks((current) => ({ ...current, [doc.id]: { loading: true } }));
    try {
      const { data } = await api.verifyDocument(doc.id);
      setDocChecks((current) => ({ ...current, [doc.id]: { loading: false, result: data } }));
    } catch (err) {
      setDocChecks((current) => ({ ...current, [doc.id]: { loading: false, error: err.message || 'Verification failed.' } }));
    }
  };

  const download = async (doc) => {
    try {
      const file = await api.downloadDocument(doc.id, doc.originalName);
      const url = URL.createObjectURL(file.blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = file.filename || doc.originalName;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err.message || 'Unable to download this document.');
    }
  };

  const uploadSupportingDocument = async (event) => {
    event.preventDefault();
    if (!documentFile) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.uploadDocumentToRegistration(registrationId, documentFile, documentCategory);
      setNotice(result.message || 'Supporting document uploaded.');
      setDocumentFile(null);
      setVersion((value) => value + 1);
      onUpdated?.();
    } catch (err) {
      setError(err.message || 'Unable to upload this document.');
    } finally {
      setBusy(false);
    }
  };

  if (!registrationId) return null;

  const documents = [...(registration?.documents || []), ...(parcel?.documents || []), ...(parcel?.transfers || []).flatMap((transfer) => transfer.documents || [])]
    .filter((doc, index, all) => doc?.id && all.findIndex((other) => String(other.id) === String(doc.id)) === index);

  const actionLabels = {
    advance_stage: nextStage ? `Advance to ${nextStage[1]}` : 'Advance review stage',
    approve: 'Approve registration',
    reject: 'Reject registration',
    request_information: 'Request additional information',
    flag: 'Flag suspicious record',
    clear_flag: 'Resolve suspicious-record flag',
  };
  const needsNotes = ['advance_stage', 'approve', 'reject', 'flag', 'clear_flag'].includes(action);
  const actionDisabled = busy || (needsNotes && notes.trim().length < 3) || (action === 'request_information' && informationRequest.trim().length < 5);

  return (
    <Modal open title={`Registration review · ${parcel?.parcelNumber || `#${registrationId}`}`} onClose={onClose} maxWidth="1040px">
      {resource.loading ? <Spinner label="Loading examination record…" /> : resource.error ? <Notice tone="error">{resource.error}</Notice> : registration && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {error && <Notice tone="error">{error}</Notice>}
          {notice && <Notice tone="success">{notice}</Notice>}

          <Card title="Application record" subtitle={`Reference #${registration.id} · submitted ${formatDate(registration.createdAt)}`} actions={<Button variant="secondary" disabled={busy} onClick={downloadReport}><Download size={14} /> Report</Button>}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              <StatusBadge status={registration.status} />
              <Badge tone="info">{STAGES.find(([key]) => key === registration.reviewStage)?.[1] || 'Document review'}</Badge>
              {registration.flagged && <Badge tone="danger"><Flag size={12} /> Flagged for further examination</Badge>}
            </div>
            <DataGrid items={[
              ['Applicant', registration.applicant?.fullName], ['Applicant email', registration.applicant?.email],
              ['Last reviewer', registration.reviewer?.fullName], ['Last review activity', formatDate(registration.reviewedAt)],
              ['Decision reason', registration.decisionNotes], ['Additional information requested', registration.informationRequest],
              ['Applicant response', registration.applicantResponse], ['Flag notes', registration.flagNotes],
            ]} />
          </Card>

          <Card title="Parcel, title and cadastral examination" subtitle="Review the recorded registry facts against the submitted source documents and applicable official records.">
            <DataGrid items={[
              ['Parcel / LR number', parcel?.parcelNumber], ['County', parcel?.county], ['Location', parcel?.location],
              ['Area (hectares)', parcel?.areaHectares], ['Tenure', parcel?.tenure], ['Land use', parcel?.landUse],
              ['Classification', parcel?.classification], ['Cadastral reference', parcel?.cadastralReference],
              ['Cadastral information', parcel?.cadastralInformation], ['Survey information', parcel?.surveyInformation],
              ['Parcel status', parcel?.status], ['Registry block', parcel?.block],
            ]} />
            <div style={{ marginTop: 12 }}>
              <h4 style={{ color: '#e2e8f0', margin: '0 0 8px' }}>Current proprietors</h4>
              {(parcel?.ownerships || []).length ? <div style={{ display: 'grid', gap: 7 }}>{parcel.ownerships.map((ownership) => <div key={ownership.id} style={{ padding: '9px 11px', background: 'rgba(2,6,23,.5)', borderRadius: 8, color: '#cbd5e1' }}>{ownership.owner?.fullName || `Account ${ownership.ownerId}`} · {ownership.owner?.email || 'email unavailable'} · {ownership.sharePercent}%</div>)}</div> : <EmptyState>No proprietor record exists for this parcel.</EmptyState>}
            </div>
            <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 9 }}>
              {INTEREST_FIELDS.map(([key, label]) => <div key={key} style={{ padding: '10px 12px', borderRadius: 9, background: 'rgba(2,6,23,.55)', border: '1px solid rgba(148,163,184,.12)' }}><div style={{ color: '#7dd3fc', fontSize: '.7rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: 4 }}>{label}</div><div style={{ color: '#cbd5e1', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '.82rem' }}><Value value={parcel?.[key]} /></div></div>)}
            </div>
          </Card>

          <Card title="Supporting documents" subtitle="File digests are SHA-256 integrity references. A matching digest does not independently establish legal authenticity.">
            {isApplicant && !['approved', 'rejected'].includes(registration.status) && <form onSubmit={uploadSupportingDocument} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', marginBottom: 12 }}>
              <Field label="Document type"><select style={inputStyle} value={documentCategory} onChange={(event) => setDocumentCategory(event.target.value)}><option value="title">Title document</option><option value="identity">Identity document</option><option value="survey_plan">Survey plan</option><option value="official_search">Official search</option><option value="consent">Consent</option><option value="supporting">Other supporting document</option></select></Field>
              <Field label="PDF, JPEG, PNG or TIFF"><input type="file" accept="application/pdf,image/jpeg,image/png,image/tiff" onChange={(event) => setDocumentFile(event.target.files?.[0] || null)} /></Field>
              <Button type="submit" disabled={busy || !documentFile}><Upload size={14} /> Upload</Button>
            </form>}
            {!documents.length ? <EmptyState>No documents are attached to this registration, parcel, or recorded transfer.</EmptyState> : (
              <div style={{ display: 'grid', gap: 8 }}>
                {documents.map((doc) => {
                  const check = docChecks[doc.id];
                  return <div key={doc.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, border: '1px solid rgba(148,163,184,.14)', background: 'rgba(2,6,23,.5)', padding: '10px 12px', borderRadius: 10 }}>
                    <div style={{ minWidth: 220, flex: '1 1 300px' }}><strong style={{ color: '#f8fafc' }}>{doc.originalName}</strong><div style={{ color: '#94a3b8', fontSize: '.77rem', marginTop: 3 }}>{doc.category?.replaceAll('_', ' ') || 'supporting'} · v{doc.version} · {formatDate(doc.createdAt)} · SHA-256 {shortHash(doc.sha256, 12)}</div>{check?.result && <div style={{ color: check.result.matches ? '#86efac' : '#fca5a5', fontSize: '.76rem', marginTop: 3 }}>{check.result.matches ? 'SHA-256 digest matches the stored file.' : 'SHA-256 digest mismatch. Treat this file as requiring further investigation.'}</div>}{check?.error && <div style={{ color: '#fca5a5', fontSize: '.76rem' }}>{check.error}</div>}</div>
                    <div style={{ display: 'flex', gap: 7 }}><Button variant="secondary" onClick={() => download(doc)}><Download size={13} /> Download</Button>{canReview && <Button variant="ghost" onClick={() => verifyDocument(doc)} disabled={check?.loading}><ShieldCheck size={13} /> {check?.loading ? 'Checking…' : 'Verify digest'}</Button>}</div>
                  </div>;
                })}
              </div>
            )}
          </Card>

          {canReview && <Card title="Transaction history" subtitle="Previously recorded transfers associated with this parcel.">
            {(parcel?.transfers || []).length ? <div style={{ display: 'grid', gap: 8 }}>{parcel.transfers.map((transfer) => <div key={transfer.id} style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, padding: '10px 12px', background: 'rgba(2,6,23,.5)', borderRadius: 9 }}><div style={{ color: '#e2e8f0' }}>{transfer.fromOwner?.fullName || `Account ${transfer.fromOwnerId}`} → {transfer.toOwner?.fullName || `Account ${transfer.toOwnerId}`}<div style={{ color: '#94a3b8', fontSize: '.78rem' }}>{transfer.notes || 'No notes'} · {formatDate(transfer.createdAt)}</div></div><StatusBadge status={transfer.status} /></div>)}</div> : <EmptyState>No transfer history is recorded for this parcel.</EmptyState>}
          </Card>}

          {canReview && !['approved', 'rejected'].includes(registration.status) && <Card title="Registrar actions" subtitle="Every action that changes the workflow is recorded with the actor, reason, request reference, and before/after state.">
            {registration.status === 'submitted' && <Button onClick={() => runAction('start_review')} disabled={busy}><FileCheck2 size={14} /> {busy ? 'Saving…' : 'Start examination'}</Button>}
            {registration.status === 'under_review' && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              {nextStage && <Button variant="secondary" onClick={() => startAction('advance_stage')}>Advance to {nextStage[1]}</Button>}
              {registration.reviewStage === 'decision' && <><Button variant="success" onClick={() => startAction('approve')}>Approve</Button><Button variant="danger" onClick={() => startAction('reject')}>Reject</Button></>}
              <Button variant="ghost" onClick={() => startAction('request_information')}>Request more information</Button>
            </div>}
            {registration.flagged ? <Button variant="success" onClick={() => startAction('clear_flag')}><ShieldCheck size={14} /> Resolve flag</Button> : <Button variant="danger" onClick={() => startAction('flag')}><Flag size={14} /> Flag suspicious record</Button>}
            {registration.applicantResponse && <Notice tone="info" style={{ marginTop: 10 }}>Applicant response received: {registration.applicantResponse}</Notice>}
            {action && <div style={{ display: 'grid', gap: 9, marginTop: 12, padding: 12, border: '1px solid rgba(56,189,248,.24)', borderRadius: 10, background: 'rgba(8,47,73,.18)' }}>
              <strong style={{ color: '#e0f2fe' }}>{actionLabels[action]}</strong>
              {action === 'request_information' && <Field label="Information required *"><textarea rows={3} value={informationRequest} onChange={(event) => setInformationRequest(event.target.value)} style={{ ...inputStyle, resize: 'vertical' }} placeholder="State which document or clarification the applicant must provide." /></Field>}
              <Field label={needsNotes ? 'Reason / examination note *' : 'Examination note (optional)'}><textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} style={{ ...inputStyle, resize: 'vertical' }} placeholder="Record the factual basis for this action." /></Field>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}><Button variant="ghost" onClick={() => setAction('')} disabled={busy}>Cancel</Button><Button variant={action === 'reject' || action === 'flag' ? 'danger' : action === 'approve' ? 'success' : 'primary'} onClick={() => runAction()} disabled={actionDisabled}>{busy ? 'Saving…' : 'Save audited action'}</Button></div>
            </div>}
          </Card>}

          {isApplicant && registration.status === 'information_requested' && <Card title="Additional information requested" subtitle="Provide the requested clarification or upload the requested file under Documents, then submit your response.">
            <Notice tone="warning">{registration.informationRequest}</Notice>
            <Field label="Your response *" style={{ marginTop: 10 }}><textarea rows={4} value={applicantResponse} onChange={(event) => setApplicantResponse(event.target.value)} style={{ ...inputStyle, resize: 'vertical' }} placeholder="Describe the information you are providing (at least 10 characters)." /></Field>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 9 }}><Button onClick={sendResponse} disabled={busy || applicantResponse.trim().length < 10}>{busy ? 'Sending…' : 'Submit response'}</Button></div>
          </Card>}
        </div>
      )}
    </Modal>
  );
}
