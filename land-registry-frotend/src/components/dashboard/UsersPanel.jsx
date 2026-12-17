import { useState } from 'react';
import { RefreshCw, Users, UserRoundX, X } from 'lucide-react';
import { api } from '../../api/client.js';
import { Badge, Button, Card, Notice, Spinner, StatusBadge, Table, formatDate, inputStyle, shortHash } from '../ui.jsx';
import { useResource } from './useResource.js';

export default function UsersPanel({ user }) {
  const [version, setVersion] = useState(0);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const { data, loading, error: loadError, reload } = useResource(
    () => api.listUsers({ page: 1, limit: 100 }),
    `${user?.id}:${version}`,
    { enabled: Boolean(user) }
  );
  const rows = data?.data || [];
  const canManageSuperAdmins = user?.role === 'super_administrator';
  const canAssignAuthority = canManageSuperAdmins;
  const deletionResource = useResource(
    () => api.listAccountDeletionRequests(),
    `${user?.id}:${version}:deletion-requests`,
    { enabled: Boolean(user && ['administrator', 'system_administrator', 'super_administrator'].includes(user.role)) }
  );
  const deletionRequests = deletionResource.data?.data || [];

  const refresh = async () => {
    setVersion((value) => value + 1);
    await reload();
  };

  const changeStatus = async (target, status) => {
    setBusyId(target.id);
    setError(null);
    setNotice(null);
    try {
      await api.updateUserStatus(target.id, status);
      setNotice(`${target.fullName || target.email} is now ${status}.`);
      await refresh();
    } catch (err) {
      setError(err.message || 'Unable to update user status.');
    } finally {
      setBusyId(null);
    }
  };

  const changeRole = async (target, role) => {
    let appointmentReference;
    let authorityIssuer;
    let endsAt;
    let reason;
    if (role !== 'user') {
      appointmentReference = window.prompt(`Enter the verified appointment, invitation, or evidence reference for ${role}:`);
      if (!appointmentReference?.trim()) {
        await refresh();
        return;
      }
      authorityIssuer = window.prompt('Enter the appointing authority or issuing office:');
      if (!authorityIssuer?.trim()) { await refresh(); return; }
      endsAt = window.prompt('Enter the appointment end date (YYYY-MM-DD), or leave blank if no end date is recorded:') || null;
    }
    if (target.role !== 'user' && role !== target.role) {
      reason = window.prompt(`Reason for revoking/replacing the existing ${target.role} appointment:`);
      if (!reason?.trim()) { await refresh(); return; }
    }
    if (!window.confirm(`Assign ${role.replaceAll('_', ' ')} to ${target.fullName || target.email}? Confirm that the appointment evidence and authority were independently reviewed.`)) {
      await refresh();
      return;
    }
    setBusyId(target.id);
    setError(null);
    setNotice(null);
    try {
      await api.updateUserRole(target.id, { role, ...(appointmentReference ? { appointmentReference: appointmentReference.trim(), authorityIssuer: authorityIssuer.trim(), startsAt: new Date().toISOString().slice(0, 10), endsAt } : {}), ...(reason ? { reason: reason.trim() } : {}) });
      setNotice(`${target.fullName || target.email} is now ${role}.`);
      await refresh();
    } catch (err) {
      setError(err.message || 'Unable to update user role.');
    } finally {
      setBusyId(null);
    }
  };

  const reviewDeletion = async (request, decision) => {
    const action = decision === 'approved' ? 'approve deletion and disable this account' : 'decline this deletion request';
    if (!window.confirm(`Are you sure you want to ${action} for ${request.account?.email}?`)) return;
    const reviewNotes = window.prompt('Add a short review note (required):');
    if (!reviewNotes?.trim()) return;
    setBusyId(`deletion-${request.id}`);
    setError(null);
    setNotice(null);
    try {
      await api.reviewAccountDeletionRequest(request.id, { decision, reviewNotes: reviewNotes.trim() });
      setNotice(decision === 'approved' ? 'Account profile anonymized and disabled. Registry/audit links remain.' : 'Deletion request declined.');
      await refresh();
    } catch (err) {
      setError(err.message || 'Unable to review the deletion request.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
    <Card
      title="User administration"
      subtitle="Standard accounts can register only as buyer/seller modes. Assign professional roles only after independently checking appointment evidence; a role assignment does not itself prove statutory authority. Only the Administrator can appoint system administrators."
      actions={<Button variant="secondary" onClick={refresh}><RefreshCw size={14} /> Refresh</Button>}
    >
      {error && <Notice tone="error" style={{ marginBottom: '0.8rem' }}>{error}</Notice>}
      {notice && <Notice tone="success" style={{ marginBottom: '0.8rem' }}>{notice}</Notice>}
      {loading ? <Spinner label="Loading users…" /> : loadError ? <Notice tone="error">{loadError}</Notice> : (
        <Table
          columns={['User', 'Role', 'Status', 'Wallet', 'Joined', 'Account access']}
          rows={rows}
          empty="No users found."
          renderRow={(row) => (
            <tr key={row.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
              <td style={{ padding: '11px 14px' }}>
                <div style={{ color: '#f8fafc', fontWeight: 600 }}>{row.fullName}</div>
                <div style={{ color: '#94a3b8', fontSize: '0.78rem' }}>{row.email}</div>
              </td>
              <td style={{ padding: '11px 14px' }}><Badge tone="info">{row.role === 'super_administrator' ? 'Administrator' : row.role === 'system_administrator' ? 'System administrator' : row.role}</Badge></td>
              <td style={{ padding: '11px 14px' }}><StatusBadge status={row.status} /></td>
              <td style={{ padding: '11px 14px', color: row.walletAddress ? '#4ade80' : '#94a3b8', fontFamily: 'monospace', fontSize: '0.78rem' }} title={row.walletAddress || ''}>{row.walletAddress ? shortHash(row.walletAddress, 6) : 'Not linked'}</td>
              <td style={{ padding: '11px 14px', color: '#94a3b8', fontSize: '0.78rem' }}>{formatDate(row.createdAt)}</td>
              <td style={{ padding: '11px 14px' }}>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <Users size={14} color="#94a3b8" />
                    {canAssignAuthority ? <select
                    aria-label={`Change role for ${row.fullName || row.email}`}
                    style={{ ...inputStyle, width: 'auto', padding: '6px 8px', fontSize: '0.8rem' }}
                    value={row.role}
                      disabled={busyId === row.id || String(row.id) === String(user?.id) || row.role === 'land_control_board_member'}
                    onChange={(event) => changeRole(row, event.target.value)}
                  >
                    {['user', 'registrar', 'surveyor', 'registered_valuer', 'investigator', 'auditor', 'system_administrator', 'super_administrator'].map((role) => (
                      <option key={role} value={role}>
                        {({ user: 'Standard user', registrar: 'Registrar', surveyor: 'Surveyor', registered_valuer: 'Registered valuer', land_control_board_member: 'Land Control Board member', investigator: 'Investigator', auditor: 'Auditor', system_administrator: 'System administrator', super_administrator: 'Administrator' })[role]}
                      </option>
                    ))}
                  </select> : <span style={{ color: '#94a3b8', fontSize: '.74rem' }}>Role assignment: Administrator</span>}
                  <select
                    aria-label={`Change account status for ${row.fullName || row.email}`}
                    style={{ ...inputStyle, width: 'auto', padding: '6px 8px', fontSize: '0.8rem' }}
                    value={row.status}
                    disabled={busyId === row.id || String(row.id) === String(user?.id) || (['system_administrator', 'super_administrator', 'administrator', 'registrar', 'surveyor', 'registered_valuer', 'land_control_board_member', 'investigator', 'auditor'].includes(row.role) && !canManageSuperAdmins)}
                    onChange={(event) => changeStatus(row, event.target.value)}
                  >
                    <option value="active">active</option>
                    <option value="suspended">suspended</option>
                    <option value="disabled">disabled</option>
                  </select>
                  {busyId === row.id && <span style={{ color: '#94a3b8', fontSize: '0.75rem' }}>Saving…</span>}
                </div>
              </td>
            </tr>
          )}
        />
      )}
    </Card>
    <Card title="Account deletion reviews" subtitle="Approving disables sign-in and replaces profile identifiers. Registry and audit history remain linked to a de-identified account where retention is required." actions={<Button variant="secondary" onClick={refresh}><RefreshCw size={14} /> Refresh</Button>}>
      {deletionResource.loading ? <Spinner label="Loading deletion requests…" /> : deletionResource.error ? <Notice tone="error">{deletionResource.error}</Notice> : deletionRequests.length === 0 ? <p>No deletion requests are waiting for review.</p> : (
        <div style={{ display: 'grid', gap: '0.75rem' }}>
          {deletionRequests.map((request) => <div key={request.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', padding: '0.9rem', border: '1px solid rgba(148,163,184,.2)', borderRadius: '12px' }}>
            <div><strong>{request.account?.fullName}</strong><div style={{ color: '#94a3b8', fontSize: '.82rem' }}>{request.account?.email} · Requested {formatDate(request.createdAt)}</div>{request.reason && <p>{request.reason}</p>}</div>
            <div style={{ display: 'flex', gap: '.5rem' }}>
              <Button variant="danger" disabled={busyId === `deletion-${request.id}`} onClick={() => reviewDeletion(request, 'approved')}><UserRoundX size={14} /> Approve & disable</Button>
              <Button variant="secondary" disabled={busyId === `deletion-${request.id}`} onClick={() => reviewDeletion(request, 'rejected')}><X size={14} /> Decline</Button>
            </div>
          </div>)}
        </div>
      )}
    </Card>
    </div>
  );
}
