import { useState } from 'react';
import { ArrowRightLeft, CheckCircle2, RefreshCw, Search, Send, XCircle, ClipboardCheck, Pencil } from 'lucide-react';
import { api } from '../../api/client.js';
import { Button, Card, Field, Modal, Notice, Spinner, StatusBadge, Table, formatDate, inputStyle } from '../ui.jsx';
import { useResource } from './useResource.js';
import ReviewModal from './ReviewModal.jsx';

export default function TransfersPanel({ user }) {
  const [version, setVersion] = useState(0);
  const [parcelId, setParcelId] = useState('');
  const [fromOwnerId, setFromOwnerId] = useState('');
  const [currentOwners, setCurrentOwners] = useState([]);
  const [email, setEmail] = useState('');
  const [reason, setReason] = useState('');
  const [recipient, setRecipient] = useState(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [review, setReview] = useState(null);
  const [edit, setEdit] = useState(null);
  const [editEmail, setEditEmail] = useState('');
  const [editRecipient, setEditRecipient] = useState(null);
  const [editReason, setEditReason] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState('');

  const canCreateAsRegistry = ['registrar', 'administrator', 'system_administrator', 'super_administrator'].includes(user?.role);
  const canCreate = canCreateAsRegistry
    || (user?.role === 'user' && ['seller', 'buyer_seller', 'investor', 'broker'].includes(user?.accountType));
  const canReview = ['registrar', 'administrator', 'system_administrator', 'super_administrator'].includes(user?.role);

  const transfersResource = useResource(
    () => api.listTransfers(),
    `${user?.id}:${version}`,
    { enabled: Boolean(user) }
  );
  const parcelsResource = useResource(
    () => api.listParcels({ limit: 100 }),
    `${user?.id}:parcels`,
    { enabled: Boolean(user) }
  );

  const transfers = transfersResource.data?.data || [];
  const parcels = parcelsResource.data?.data || [];
  const selectedParcel = parcels.find((row) => String(row.id) === String(parcelId));

  const refresh = async () => {
    setVersion((value) => value + 1);
    await transfersResource.reload();
  };

  const lookup = async (event) => {
    event.preventDefault();
    const query = email.trim().toLowerCase();
    if (!query) return;
    setLookupBusy(true);
    setError(null);
    setRecipient(null);
    try {
      const { data } = await api.lookupUser(query);
      setRecipient(data);
    } catch (err) {
      setError(err.message || 'Recipient not found.');
    } finally {
      setLookupBusy(false);
    }
  };

  const createTransfer = async (event) => {
    event.preventDefault();
    if (!selectedParcel || !recipient || (canCreateAsRegistry && (!fromOwnerId || reason.trim().length < 10))) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.createTransfer({
        parcelId: selectedParcel.id,
        toOwnerId: recipient.id,
        ...(canCreateAsRegistry ? { fromOwnerId: Number(fromOwnerId), notes: reason.trim() } : {}),
      });
      setNotice(canCreateAsRegistry
        ? `Transfer record opened for registrar examination. The current owner and proposed recipient have been notified.`
        : `Transfer request sent to ${recipient.fullName}. A registrar must review it.`);
      setParcelId('');
      setFromOwnerId('');
      setCurrentOwners([]);
      setEmail('');
      setReason('');
      setRecipient(null);
      await refresh();
    } catch (err) {
      setError(err.message || 'Unable to create transfer.');
    } finally {
      setBusy(false);
    }
  };

  const submitReview = async ({ decision, notes }) => {
    await api.reviewTransfer(review.id, { decision, notes });
    await refresh();
  };

  const lookupEditRecipient = async (event) => {
    event.preventDefault();
    setEditError('');
    setEditRecipient(null);
    try {
      const { data } = await api.lookupUser(editEmail.trim().toLowerCase());
      setEditRecipient(data);
    } catch (err) {
      setEditError(err.message || 'Recipient not found.');
    }
  };

  const saveTransferCorrection = async (event) => {
    event.preventDefault();
    if (!edit || editReason.trim().length < 10) return;
    const changedEmail = editEmail.trim().toLowerCase() !== String(edit.toOwner?.email || '').toLowerCase();
    if (changedEmail && !editRecipient) {
      setEditError('Find and confirm the replacement recipient before saving this correction.');
      return;
    }
    setEditBusy(true);
    setEditError('');
    try {
      await api.updateTransfer(edit.id, {
        ...(editRecipient ? { toOwnerId: editRecipient.id } : {}),
        notes: editReason.trim(),
      });
      setEdit(null);
      setEditRecipient(null);
      setEditEmail('');
      setEditReason('');
      await refresh();
    } catch (err) {
      setEditError(err.message || 'Unable to update transfer record.');
    } finally {
      setEditBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <Card title="Kenya land sale preparation" subtitle="A practical checklist for buyer, seller, and the professionals involved. Exact requirements depend on the title, tenure, county, and transaction.">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '0.75rem', color: '#cbd5e1', fontSize: '0.88rem' }}>
          {[
            ['Buyer and seller', 'Agree written sale terms, confirm identities, and use advocates for conveyancing and execution.'],
            ['Witnesses', 'Have the required parties and witnesses execute the transfer documents as advised by the conveyancing advocate. Witness details and signatures are not collected or verified by this app.'],
            ['Conveyancing team', 'The parties’ advocates handle the sale agreement, transfer instrument, execution, and lodgement. A registered valuer prepares the valuation; a licensed surveyor may be needed for boundary or survey issues.'],
            ['Official land search', 'Buyer should obtain an official search to confirm the registered proprietor and recorded interests, charges, or cautions.'],
            ['Land Control Board', 'For a controlled transaction involving agricultural land, obtain the required LCB consent. It is not a blanket requirement for every sale.'],
            ['Transfer documents', 'Prepare the executed transfer and collect applicable consents, valuation, rent/rates clearances, stamp duty proof, original title, IDs and KRA PIN documents.'],
            ['Registration', 'Submit the complete transfer through the relevant land registry and verify the updated register after registration.'],
          ].map(([title, description]) => <div key={title} style={{ display: 'flex', gap: '9px', padding: '12px', background: 'rgba(2,6,23,.45)', borderRadius: '9px' }}><ClipboardCheck size={17} color="#38bdf8" style={{ flexShrink: 0 }} /><div><strong style={{ color: '#f8fafc' }}>{title}</strong><div style={{ marginTop: '4px' }}>{description}</div></div></div>)}
        </div>
        <p style={{ margin: '12px 0 0', color: '#94a3b8', fontSize: '0.78rem' }}>This platform is not Ardhisasa or a government registry and does not grant consent or replace legal advice. Confirm current requirements with the relevant land registry or a Kenyan conveyancing advocate.</p>
      </Card>
      {canCreate && (
        <Card title={canCreateAsRegistry ? 'Open a transfer examination record' : 'Initiate a transfer'} subtitle={canCreateAsRegistry ? 'Select a parcel and its current registered owner, then identify the proposed recipient. Add the reason and supporting documents. This creates a pending record; it does not approve or change title.' : 'Seller accounts that are current parcel owners can initiate a transfer. The buyer must have an active account. A registrar must review it before ownership changes.'}>
          <form onSubmit={createTransfer} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.8rem' }}>
            <Field label="Parcel *" hint={parcels.length === 0 ? 'No parcels are visible to your account.' : undefined}>
              <select style={inputStyle} required value={parcelId} onChange={async (event) => {
                const nextId = event.target.value;
                setParcelId(nextId);
                setCurrentOwners([]);
                setFromOwnerId('');
                if (canCreateAsRegistry && nextId) {
                  try {
                    const { data } = await api.parcelOwnerships(nextId);
                    const owners = (data || []).filter((row) => row.isCurrent);
                    setCurrentOwners(owners);
                    if (owners.length === 1) setFromOwnerId(String(owners[0].ownerId));
                  } catch (err) {
                    setError(err.message || 'Unable to load the current proprietor.');
                  }
                }
              }}>
                <option value="">Select a parcel</option>
                {parcels.map((parcel) => (
                  <option key={parcel.id} value={parcel.id}>{parcel.parcelNumber} ({parcel.status})</option>
                ))}
              </select>
            </Field>
            {canCreateAsRegistry && <>
              <Field label="Current registered owner *">
                <select style={inputStyle} required value={fromOwnerId} onChange={(event) => setFromOwnerId(event.target.value)} disabled={!currentOwners.length}>
                  <option value="">{currentOwners.length ? 'Select the current owner' : 'Choose a parcel with a recorded current owner'}</option>
                  {currentOwners.map((owner) => <option key={owner.id} value={owner.ownerId}>{owner.owner?.fullName || `Account ${owner.ownerId}`} · {owner.owner?.email || 'email unavailable'}</option>)}
                </select>
              </Field>
              <Field label="Registrar reason *" hint="At least 10 characters; saved in the audit trail."><input style={inputStyle} required minLength={10} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Why is this transfer record being opened?" /></Field>
            </>}
            <Field label="Recipient email *">
              <div style={{ display: 'flex', gap: '6px' }}>
                <input style={inputStyle} type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="recipient@example.test" />
                <Button type="button" variant="secondary" onClick={lookup} disabled={lookupBusy}><Search size={14} /></Button>
              </div>
            </Field>
            <div style={{ display: 'flex', alignItems: 'flex-end' }}>
              <Button type="submit" disabled={busy || !selectedParcel || !recipient || (canCreateAsRegistry && (!fromOwnerId || reason.trim().length < 10))}><Send size={14} /> {busy ? 'Sending…' : canCreateAsRegistry ? 'Open review record' : 'Request transfer'}</Button>
            </div>
          </form>
          {recipient && (
            <Notice tone="success" style={{ marginTop: '0.8rem' }}>
              Recipient: <strong>{recipient.fullName}</strong> ({recipient.email})
            </Notice>
          )}
          {selectedParcel && ['frozen', 'disputed', 'archived'].includes(selectedParcel.status) && (
            <Notice tone="warning" style={{ marginTop: '0.8rem' }}>This parcel is {selectedParcel.status}; the server will reject a transfer request until it is active.</Notice>
          )}
          {error && <Notice tone="error" style={{ marginTop: '0.8rem' }}>{error}</Notice>}
          {notice && <Notice tone="success" style={{ marginTop: '0.8rem' }}>{notice}</Notice>}
        </Card>
      )}
      {!canCreate && user?.accountType === 'buyer' && (
        <Card title="Buyer account" subtitle="You can receive a transfer request from a seller. Ask the seller to register your account email as the recipient; a registrar must review the request before the registry ownership record changes." />
      )}

      <Card
        title="Ownership transfers"
        subtitle={canReview ? 'Review the submitted transfer documents and ownership facts. Approval updates the application record and queues blockchain anchoring; it does not replace official registration.' : 'Transfers you initiated or received.'}
        actions={<Button variant="secondary" onClick={refresh}><RefreshCw size={14} /> Refresh</Button>}
      >
        {transfersResource.loading ? <Spinner label="Loading transfers…" /> : transfersResource.error ? <Notice tone="error">{transfersResource.error}</Notice> : (
          <Table
            columns={['Parcel', 'From', 'To', 'Status', 'Created', 'Actions']}
            rows={transfers}
            empty="No transfer requests yet."
            renderRow={(row) => (
              <tr key={row.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
                <td style={{ padding: '11px 14px', fontWeight: 700, color: '#38bdf8' }}>{row.parcel?.parcelNumber || `#${row.parcelId}`}</td>
                <td style={{ padding: '11px 14px', color: '#cbd5e1' }}>{row.fromOwner?.fullName || `User #${row.fromOwnerId}`}</td>
                <td style={{ padding: '11px 14px', color: '#cbd5e1' }}>{row.toOwner?.fullName || `User #${row.toOwnerId}`}<div style={{ color: '#94a3b8', fontSize: '0.78rem' }}>{row.toOwner?.email}</div></td>
                <td style={{ padding: '11px 14px' }}><StatusBadge status={row.status} /></td>
                <td style={{ padding: '11px 14px', color: '#94a3b8', fontSize: '0.8rem' }}>{formatDate(row.createdAt)}</td>
                <td style={{ padding: '11px 14px' }}>
                  {canReview && row.status === 'pending' ? (
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {canCreateAsRegistry && <Button variant="secondary" onClick={() => { setEdit(row); setEditEmail(row.toOwner?.email || ''); setEditRecipient(null); setEditReason(''); setEditError(''); }}><Pencil size={13} /> Correct</Button>}
                      <Button variant="success" onClick={() => setReview({ id: row.id, decision: 'approve', title: `Approve transfer of ${row.parcel?.parcelNumber || `#${row.parcelId}`}` })}><CheckCircle2 size={13} /> Approve</Button>
                      <Button variant="danger" onClick={() => setReview({ id: row.id, decision: 'reject', title: `Reject transfer of ${row.parcel?.parcelNumber || `#${row.parcelId}`}` })}><XCircle size={13} /> Reject</Button>
                    </div>
                  ) : (
                    <span style={{ color: '#94a3b8', fontSize: '0.8rem' }}>{row.notes || '—'}</span>
                  )}
                </td>
              </tr>
            )}
          />
        )}
        {transfers.length === 0 && !transfersResource.loading && (
          <div style={{ marginTop: '0.8rem', display: 'flex', alignItems: 'center', gap: '8px', color: '#94a3b8', fontSize: '0.85rem' }}>
            <ArrowRightLeft size={15} /> Transfers appear here after an owner initiates one.
          </div>
        )}
      </Card>

      <ReviewModal
        open={Boolean(review)}
        title={review?.title || 'Review transfer'}
        decision={review?.decision}
        onClose={() => setReview(null)}
        onSubmit={submitReview}
      />
      <Modal open={Boolean(edit)} title="Correct pending transfer record" onClose={() => !editBusy && setEdit(null)}>
        {edit && <form onSubmit={saveTransferCorrection} style={{ display: 'grid', gap: 12 }}>
          <Notice tone="info">Corrections apply only while a transfer is pending. The change and its reason are added to the audit trail, and both parties are notified.</Notice>
          <Field label="Current parcel">{edit.parcel?.parcelNumber || `Parcel #${edit.parcelId}`}</Field>
          <Field label="Proposed recipient email" hint="Leave empty to keep the existing recipient. Use Find to resolve a different active account.">
            <div style={{ display: 'flex', gap: 7 }}><input style={inputStyle} type="email" value={editEmail} onChange={(event) => setEditEmail(event.target.value)} /><Button type="button" variant="secondary" onClick={lookupEditRecipient}>Find</Button></div>
          </Field>
          {editRecipient && <Notice tone="success">Replacement recipient: <strong>{editRecipient.fullName}</strong> ({editRecipient.email})</Notice>}
          <Field label="Correction reason *" hint="At least 10 characters; required for the audit record."><textarea rows={4} required minLength={10} value={editReason} onChange={(event) => setEditReason(event.target.value)} style={{ ...inputStyle, resize: 'vertical' }} /></Field>
          {editError && <Notice tone="error">{editError}</Notice>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}><Button variant="ghost" onClick={() => setEdit(null)} disabled={editBusy}>Cancel</Button><Button type="submit" disabled={editBusy || editReason.trim().length < 10}>{editBusy ? 'Saving…' : 'Save audited correction'}</Button></div>
        </form>}
      </Modal>
    </div>
  );
}
