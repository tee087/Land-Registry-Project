import { useState } from 'react';
import { CalendarDays, Check, ClipboardList, Download, FileText, Scale, Send, ShieldCheck, Vote, X } from 'lucide-react';
import { api } from '../../api/client.js';
import { Badge, Button, Card, EmptyState, Field, Notice, Spinner, formatDate, inputStyle } from '../ui.jsx';
import { useResource } from './useResource.js';

const dateTimeValue = (date) => {
  const value = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return value.toISOString().slice(0, 16);
};

export default function BoardDashboard({ user }) {
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [transferId, setTransferId] = useState('');
  const [boardId, setBoardId] = useState('');
  const [basis, setBasis] = useState('');
  const [meetingDraft, setMeetingDraft] = useState(null);
  const isRegistrar = user?.role === 'registrar';
  const appResource = useResource(() => api.boardApplications(), `${user?.id}:board-apps:${version}`, { enabled: Boolean(user) });
  const appointmentResource = useResource(() => api.myBoardAppointments(), `${user?.id}:board-appointments:${version}`, { enabled: user?.role === 'land_control_board_member' });
  const transferResource = useResource(() => api.listTransfers({ status: 'pending' }), `${user?.id}:board-pending-transfers:${version}`, { enabled: isRegistrar });
  const boardsResource = useResource(() => api.listLandControlBoards(), `${user?.id}:board-list:${version}`, { enabled: isRegistrar });
  const applications = appResource.data?.data || [];
  const appointments = appointmentResource.data?.data || [];
  const transfers = (transferResource.data?.data || []).filter((row) => !row.boardConsentRequired);
  const boards = boardsResource.data?.data || [];

  const refresh = async () => {
    setVersion((value) => value + 1);
    await appResource.reload();
  };
  const runAction = async (action, success) => {
    setBusy(true); setError(''); setNotice('');
    try { await action(); setNotice(success); await refresh(); }
    catch (err) { setError(err.message || 'The Board action could not be completed.'); }
    finally { setBusy(false); }
  };
  const referTransfer = (event) => {
    event.preventDefault();
    if (!transferId || !boardId) return;
    void runAction(() => api.referTransferToBoard(transferId, { boardId: Number(boardId), applicabilityBasis: basis }), 'Transfer referred. The Board and affected parties can now follow the case record.');
    setTransferId(''); setBoardId(''); setBasis('');
  };

  const currentAppointmentFor = (application) => appointments.find((row) => String(row.boardId) === String(application.boardId));
  const openDocument = async (document) => {
    setBusy(true); setError('');
    try {
      const file = await api.downloadDocument(document.id, document.originalName);
      const url = URL.createObjectURL(file.blob);
      const anchor = window.document.createElement('a');
      anchor.href = url;
      anchor.download = file.filename || document.originalName;
      anchor.rel = 'noopener';
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) { setError(err.message || 'Unable to open this supporting document.'); }
    finally { setBusy(false); }
  };
  const scheduleMeeting = (application) => {
    const now = new Date(Date.now() + 60 * 60 * 1000);
    setMeetingDraft({ application, reference: `LRC-${application.id}-${Date.now().toString().slice(-5)}`, scheduledAt: dateTimeValue(now), venue: '', agenda: `Deliberate on consent request ${application.id}.`, quorumRequired: application.board?.decisionQuorum || 1 });
  };
  const saveMeeting = (event) => {
    event.preventDefault();
    const draft = meetingDraft;
    if (!draft) return;
    void runAction(() => api.scheduleBoardMeeting(draft.application.id, {
      reference: draft.reference, scheduledAt: new Date(draft.scheduledAt).toISOString(), venue: draft.venue || null,
      agenda: draft.agenda, quorumRequired: Number(draft.quorumRequired),
    }), 'Board meeting scheduled.');
    setMeetingDraft(null);
  };

  const downloadReport = async (application) => {
    setBusy(true); setError('');
    try {
      const result = await api.boardApplicationReport(application.id);
      const blob = new Blob([JSON.stringify(result.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement('a');
      anchor.href = url;
      anchor.download = `land-registry-board-${application.id}-report.json`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) { setError(err.message || 'Unable to generate this Board report.'); }
    finally { setBusy(false); }
  };

  return <div style={{ display: 'grid', gap: '1rem' }}>
    {error && <Notice tone="error">{error}</Notice>}
    {notice && <Notice tone="success">{notice}</Notice>}

    {isRegistrar && <Card title="Refer a transfer for Board consent" subtitle="Record the case-specific reason consent applies. The platform does not infer legal applicability, and ordinary transfers remain outside the Board workflow.">
      {transferResource.loading || boardsResource.loading ? <Spinner label="Loading pending transfers and Boards…" /> : transferResource.error || boardsResource.error ? <Notice tone="error">{transferResource.error || boardsResource.error}</Notice> : transfers.length === 0 ? <EmptyState title="No un-referred pending transfers" description="A pending transfer appears here only when it is not already awaiting Board consent." /> : (
        <form onSubmit={referTransfer} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', alignItems: 'end', gap: '.8rem' }}>
          <Field label="Pending transfer"><select required value={transferId} onChange={(event) => setTransferId(event.target.value)} style={inputStyle}><option value="">Choose transfer</option>{transfers.map((row) => <option key={row.id} value={row.id}>#{row.id} · {row.parcel?.parcelNumber || `Parcel ${row.parcelId}`}</option>)}</select></Field>
          <Field label="Land Control Board"><select required value={boardId} onChange={(event) => setBoardId(event.target.value)} style={inputStyle}><option value="">Choose Board</option>{boards.map((row) => <option key={row.id} value={row.id}>{row.name} · {row.landControlArea?.name}</option>)}</select></Field>
          <Field label="Applicability basis"><input required minLength={10} maxLength={3000} value={basis} onChange={(event) => setBasis(event.target.value)} placeholder="Record the case-specific legal basis" style={inputStyle} /></Field>
          <Button type="submit" disabled={busy || !transferId || !boardId || basis.trim().length < 10}><Send size={15} /> Submit referral</Button>
        </form>
      )}</Card>}

    {user?.role === 'land_control_board_member' && <Card title="Your Board appointments" subtitle="Access is limited to appointment dates and the jurisdiction assigned by the Administratoristrator.">
      {appointmentResource.loading ? <Spinner label="Loading appointments…" /> : appointmentResource.error ? <Notice tone="error">{appointmentResource.error}</Notice> : appointments.length === 0 ? <EmptyState title="No active appointment" description="Ask the authorized Administratoristrator to check your appointment record and dates." /> : <div style={{ display: 'grid', gap: '.65rem' }}>{appointments.map((row) => <div key={row.id} style={{ padding: '.85rem 1rem', border: '1px solid rgba(56,189,248,.2)', borderRadius: 12, background: 'rgba(8,20,37,.65)' }}><strong>{row.board?.name}</strong><div style={{ color: '#a7b7ca', fontSize: '.84rem', marginTop: 4 }}>{row.board?.landControlArea?.subCounty?.county?.name} · {row.board?.landControlArea?.subCounty?.name} · {row.board?.landControlArea?.name}</div><div style={{ color: '#94a3b8', fontSize: '.78rem', marginTop: 4 }}>{row.authorityRole} · appointment {row.authorityReference} · {row.startsAt}{row.endsAt ? ` to ${row.endsAt}` : ' onward'}</div></div>)}</div>}
    </Card>}

    {appResource.loading ? <Spinner label="Loading Board cases…" /> : appResource.error ? <Notice tone="error">{appResource.error}</Notice> : applications.length === 0 ? <Card title="Board consent cases"><EmptyState title="No cases to review" description={isRegistrar ? 'Submit a referral only when Board consent is applicable to the specific transfer.' : 'Cases for your appointed Board jurisdiction will appear here when referred.'} /></Card> : applications.map((application) => {
      const appointment = currentAppointmentFor(application);
      const voted = appointment && (application.deliberations || []).some((row) => String(row.memberAppointmentId) === String(appointment.id));
      const voteCount = (application.deliberations || []).length;
      const meeting = application.meeting;
      const canAct = user?.role === 'land_control_board_member' && appointment;
      return <Card key={application.id} title={`Consent application #${application.id}`} subtitle={`${application.board?.name || 'Board'} · ${application.board?.landControlArea?.name || 'Area not available'}`} actions={<div style={{ display: 'flex', gap: 7, alignItems: 'center', flexWrap: 'wrap' }}><Badge tone={application.status === 'consented' ? 'success' : application.status === 'rejected' ? 'danger' : 'info'}>{application.status.replaceAll('_', ' ')}</Badge><Button variant="secondary" disabled={busy} onClick={() => downloadReport(application)}><Download size={14} /> Report</Button></div>}>
        <div style={{ display: 'grid', gap: '.75rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: '.6rem', color: '#cbd5e1', fontSize: '.88rem' }}>
            <span><strong>Parcel:</strong> {application.parcel?.parcelNumber} · {application.parcel?.county}</span>
            <span><strong>Transfer:</strong> #{application.transferId} · {application.transfer?.status}</span>
            <span><strong>Seller:</strong> {application.transfer?.fromOwner?.fullName || '—'}</span>
            <span><strong>Proposed buyer:</strong> {application.transfer?.toOwner?.fullName || '—'}</span>
            <span><strong>Size:</strong> {application.parcel?.sizeValue || application.parcel?.areaHectares || 'Not recorded'} {application.parcel?.sizeUnit || (application.parcel?.areaHectares ? 'hectares' : '')}</span>
            <span><strong>Registry:</strong> {application.parcel?.verificationStatus || 'unverified'} · {application.parcel?.status}</span>
          </div>
          <p style={{ margin: 0, color: '#cbd5e1' }}><strong>Registrar’s applicability basis:</strong> {application.applicabilityBasis}</p>
          {application.informationRequest && <Notice tone="warning">Information requested: {application.informationRequest}{application.applicantResponse ? ` · Response: ${application.applicantResponse}` : ''}</Notice>}
          {application.transfer?.documents?.length > 0 && <div><strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}><FileText size={15} /> Supporting documents</strong><div style={{ marginTop: 5, display: 'grid', gap: 6 }}>{application.transfer.documents.map((doc) => <div key={doc.id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', color: '#a9bad0', fontSize: '.8rem' }}><span>{doc.originalName} · SHA-256 {doc.sha256}</span><Button variant="secondary" disabled={busy} onClick={() => openDocument(doc)}>Open securely</Button></div>)}</div></div>}
          {meeting && <div style={{ padding: '.8rem', border: '1px solid rgba(148,163,184,.2)', borderRadius: 10 }}><strong><CalendarDays size={15} style={{ verticalAlign: 'middle', marginRight: 5 }} />Meeting {meeting.reference}</strong><div style={{ color: '#a7b7ca', marginTop: 4 }}>{formatDate(meeting.scheduledAt)} · {meeting.venue || 'Venue not recorded'} · {meeting.status} · quorum {meeting.quorumRequired}</div><div style={{ color: '#a7b7ca', marginTop: 4 }}>{meeting.agenda}</div><div style={{ color: '#a7b7ca', marginTop: 4 }}>{voteCount} recorded deliberation(s)</div></div>}
          {(application.deliberations || []).map((row) => <div key={row.id} style={{ color: '#a7b7ca', fontSize: '.8rem' }}><Vote size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />{row.appointment?.member?.fullName || 'Appointed member'} · {row.vote}: {row.remarks}</div>)}
          {application.decisionReason && <Notice tone={application.status === 'consented' ? 'success' : 'warning'}><strong>Recorded decision:</strong> {application.decisionReason}<div style={{ marginTop: 4 }}>Authenticated chairperson record · {application.decisionSignedAt ? formatDate(application.decisionSignedAt) : ''} · digest {application.decisionDigest}</div></Notice>}
          {canAct && ['submitted', 'under_review', 'information_required'].includes(application.status) && <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.5rem' }}>
            {application.status === 'submitted' && <Button variant="secondary" disabled={busy} onClick={() => runAction(() => api.reviewBoardApplication(application.id, { action: 'start_review', notes: 'Board review started.' }), 'Review started.')}><ClipboardList size={15} /> Start review</Button>}
            {['submitted', 'under_review'].includes(application.status) && <Button variant="secondary" disabled={busy} onClick={() => { const notes = window.prompt('Describe the additional information required.'); if (notes?.trim()) void runAction(() => api.reviewBoardApplication(application.id, { action: 'request_information', notes: notes.trim() }), 'Information request recorded.'); }}><FileText size={15} /> Request information</Button>}
            {['chairperson', 'secretary'].includes(appointment.authorityRole) && application.status === 'under_review' && !meeting && <Button variant="secondary" disabled={busy} onClick={() => scheduleMeeting(application)}><CalendarDays size={15} /> Schedule meeting</Button>}
            {appointment.authorityRole === 'chairperson' && meeting?.status === 'scheduled' && new Date(meeting.scheduledAt) <= new Date() && <Button variant="secondary" disabled={busy} onClick={() => runAction(() => api.markBoardMeetingHeld(meeting.id), 'Meeting recorded as held.')}><Check size={15} /> Mark meeting held</Button>}
            {meeting?.status === 'held' && !voted && <><Button variant="secondary" disabled={busy} onClick={() => { const remarks = window.prompt('Record your reasons for voting consent.'); if (remarks?.trim()) void runAction(() => api.castBoardVote(application.id, { vote: 'consent', remarks: remarks.trim() }), 'Consent vote recorded.'); }}><Check size={15} /> Vote consent</Button><Button variant="danger" disabled={busy} onClick={() => { const remarks = window.prompt('Record your reasons for rejecting consent.'); if (remarks?.trim()) void runAction(() => api.castBoardVote(application.id, { vote: 'reject', remarks: remarks.trim() }), 'Rejection vote recorded.'); }}><X size={15} /> Vote reject</Button><Button variant="secondary" disabled={busy} onClick={() => { const remarks = window.prompt('Record why you abstain.'); if (remarks?.trim()) void runAction(() => api.castBoardVote(application.id, { vote: 'abstain', remarks: remarks.trim() }), 'Abstention recorded.'); }}>Abstain</Button></>}
            {appointment.authorityRole === 'chairperson' && meeting?.status === 'held' && voteCount >= meeting.quorumRequired && <Button disabled={busy} onClick={() => { const reason = window.prompt('Enter the written reasons for the Board decision.'); if (reason?.trim()) void runAction(() => api.signBoardDecision(application.id, reason.trim()), 'Board decision recorded and integrity digest created.'); }}><ShieldCheck size={15} /> Sign Board decision</Button>}
          </div>}
          {isRegistrar && application.status === 'information_required' && <Button variant="secondary" disabled={busy} onClick={() => { const response = window.prompt('Enter the response from the transaction parties.'); if (response?.trim()) void runAction(() => api.respondBoardApplication(application.id, response.trim()), 'Response added to the Board case.'); }}><Send size={15} /> Record party response</Button>}
          {application.decisionDigest && <div style={{ color: '#92a4bb', fontSize: '.75rem' }}><Scale size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />This is an authenticated platform decision record with a SHA-256 integrity digest, not a statutory digital signature or title instrument.</div>}
        </div>
      </Card>;
    })}

    {meetingDraft && <div role="dialog" aria-modal="true" aria-label="Schedule Board meeting" style={{ position: 'fixed', inset: 0, zIndex: 120, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(2,6,23,.78)' }}><Card title="Schedule Board meeting" subtitle={`Case #${meetingDraft.application.id}`} style={{ width: 'min(640px, 100%)' }}><form onSubmit={saveMeeting} style={{ display: 'grid', gap: '.75rem' }}>
      <Field label="Meeting reference"><input required value={meetingDraft.reference} onChange={(event) => setMeetingDraft({ ...meetingDraft, reference: event.target.value })} style={inputStyle} /></Field>
      <Field label="Date and time"><input required type="datetime-local" value={meetingDraft.scheduledAt} onChange={(event) => setMeetingDraft({ ...meetingDraft, scheduledAt: event.target.value })} style={inputStyle} /></Field>
      <Field label="Venue"><input value={meetingDraft.venue} onChange={(event) => setMeetingDraft({ ...meetingDraft, venue: event.target.value })} style={inputStyle} /></Field>
      <Field label="Agenda"><textarea required minLength={10} value={meetingDraft.agenda} onChange={(event) => setMeetingDraft({ ...meetingDraft, agenda: event.target.value })} style={{ ...inputStyle, minHeight: 90 }} /></Field>
      <Field label="Quorum"><input required type="number" min="1" max="25" value={meetingDraft.quorumRequired} onChange={(event) => setMeetingDraft({ ...meetingDraft, quorumRequired: event.target.value })} style={inputStyle} /></Field>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}><Button type="button" variant="secondary" onClick={() => setMeetingDraft(null)}>Cancel</Button><Button type="submit" disabled={busy}>Save meeting</Button></div>
    </form></Card></div>}
  </div>;
}
