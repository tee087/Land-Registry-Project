import { useCallback } from 'react';
import { ArrowRight, ArrowRightLeft, ClipboardCheck, Download, FileClock, FileWarning, LandPlot, RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '../../api/client.js';
import { Button, Card, EmptyState, Notice, Spinner, StatusBadge, formatDate } from '../ui.jsx';
import { useResource } from './useResource.js';

const STAGE_LABELS = {
  document_review: 'Document review',
  ownership_verification: 'Ownership verification',
  parcel_verification: 'Parcel / cadastral verification',
  interests_review: 'Interests and consents',
  decision: 'Registrar decision',
};

function Stat({ icon: Icon, label, value, tone = '#38bdf8' }) {
  return (
    <div style={{ minWidth: 150, flex: '1 1 150px', borderRadius: 13, padding: '15px 16px', background: 'rgba(2, 6, 23, .55)', border: '1px solid rgba(148, 163, 184, .16)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 9, color: '#9fb0c7', fontSize: '.76rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em' }}><Icon size={16} color={tone} />{label}</div>
      <div style={{ color: '#f8fafc', fontSize: '1.7rem', fontWeight: 800, marginTop: 9 }}>{value}</div>
    </div>
  );
}

function downloadReport(rows) {
  const fields = ['reference', 'parcel', 'county', 'applicant', 'status', 'reviewStage', 'flagged', 'submittedAt', 'reviewedAt', 'decisionNotes'];
  const escapeCell = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const lines = [fields.join(','), ...rows.map((row) => [
    row.id,
    row.parcel?.parcelNumber || row.parcelId,
    row.parcel?.county,
    row.applicant?.fullName,
    row.status,
    row.reviewStage,
    row.flagged ? 'yes' : 'no',
    row.createdAt,
    row.reviewedAt,
    row.decisionNotes,
  ].map(escapeCell).join(','))];
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
  link.download = `land-registry-review-report-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export default function RegistrarDashboard({ user, onNavigate }) {
  const load = useCallback(async () => {
    const [registrations, transfers, parcels] = await Promise.all([
      api.listRegistrations(),
      api.listTransfers(),
      api.listParcels({ limit: 100 }),
    ]);
    return {
      registrations: registrations.data || [],
      transfers: transfers.data || [],
      parcels: parcels.data || [],
    };
  }, []);
  const { data, loading, error, reload } = useResource(load, user?.id, { enabled: Boolean(user) });

  if (loading) return <Card title="Registrar dashboard"><Spinner label="Loading registry review work…" /></Card>;
  if (error) return <Card title="Registrar dashboard"><Notice tone="error">{error}</Notice><div style={{ marginTop: 12 }}><Button variant="secondary" onClick={reload}><RefreshCw size={14} /> Try again</Button></div></Card>;

  const registrations = data?.registrations || [];
  const transfers = data?.transfers || [];
  const parcels = data?.parcels || [];
  const active = registrations.filter((row) => ['submitted', 'under_review', 'information_requested'].includes(row.status));
  const pendingTransfers = transfers.filter((row) => row.status === 'pending');
  const flagged = active.filter((row) => row.flagged);
  const awaitingApplicant = active.filter((row) => row.status === 'information_requested');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <section className="lrc-overview-hero">
        <div className="lrc-overview-hero-copy">
          <span className="lrc-overview-eyebrow">REGISTRY OPERATIONS · EXAMINATION WORKSPACE</span>
          <h2>Registrar review desk</h2>
          <p>Review submitted evidence and registry interests, document each examination step, and record a reasoned decision.</p>
          <div className="lrc-overview-hero-actions">
            <Button onClick={() => onNavigate('registrations')}><ClipboardCheck size={15} /> Open registration queue</Button>
            <Button variant="secondary" onClick={() => onNavigate('transfers')}><ArrowRightLeft size={15} /> Review transfers</Button>
            <Button variant="ghost" onClick={() => onNavigate('parcels')}><LandPlot size={15} /> Parcel register</Button>
          </div>
        </div>
      </section>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.75rem' }}>
        <Stat icon={FileClock} label="Active applications" value={active.length} />
        <Stat icon={ArrowRightLeft} label="Transfers awaiting review" value={pendingTransfers.length} tone="#a78bfa" />
        <Stat icon={FileWarning} label="Flagged for examination" value={flagged.length} tone="#fb7185" />
        <Stat icon={ShieldCheck} label="Parcels in registry" value={parcels.length} tone="#4ade80" />
      </div>

      <Card title="Registration examination path" subtitle="Record the review stage and reason for each action. A final decision is enabled only after the required examination stages are complete.">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: '.6rem' }}>
          {Object.entries(STAGE_LABELS).map(([key, label], index) => (
            <div key={key} style={{ border: '1px solid rgba(56,189,248,.22)', background: 'rgba(8,47,73,.24)', borderRadius: 11, padding: '12px' }}>
              <div style={{ color: '#38bdf8', fontSize: '.72rem', fontWeight: 800 }}>STEP {index + 1}</div>
              <div style={{ color: '#e2e8f0', fontSize: '.84rem', marginTop: 5 }}>{label}</div>
            </div>
          ))}
        </div>
      </Card>

      <Card
        title="Applications needing attention"
        subtitle={`${awaitingApplicant.length} waiting on an applicant response · ${active.length} active overall`}
        actions={<><Button variant="secondary" onClick={reload}><RefreshCw size={14} /> Refresh</Button><Button variant="secondary" onClick={() => downloadReport(registrations)}><Download size={14} /> Export report</Button></>}
      >
        {active.length === 0 ? <EmptyState>No active registration applications are awaiting examination.</EmptyState> : (
          <div style={{ overflowX: 'auto', border: '1px solid rgba(148,163,184,.15)', borderRadius: 12 }}>
            <table style={{ width: '100%', minWidth: 760, borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead><tr style={{ color: '#7dd3fc', background: 'rgba(2,6,23,.75)', fontSize: '.72rem', textTransform: 'uppercase' }}>{['Parcel', 'Applicant', 'Stage', 'Status', 'Updated', 'Review'].map((label) => <th key={label} style={{ padding: '11px 13px' }}>{label}</th>)}</tr></thead>
              <tbody>{active.slice(0, 8).map((row) => (
                <tr key={row.id} style={{ borderTop: '1px solid rgba(148,163,184,.12)', color: '#e2e8f0' }}>
                  <td style={{ padding: '11px 13px', fontWeight: 700 }}>{row.parcel?.parcelNumber || `#${row.parcelId}`}</td>
                  <td style={{ padding: '11px 13px' }}>{row.applicant?.fullName || 'Applicant'}<div style={{ color: '#94a3b8', fontSize: '.76rem' }}>{row.applicant?.email}</div></td>
                  <td style={{ padding: '11px 13px' }}>{STAGE_LABELS[row.reviewStage] || 'Document review'}</td>
                  <td style={{ padding: '11px 13px' }}><StatusBadge status={row.status} />{row.flagged && <div style={{ color: '#fda4af', fontSize: '.72rem', marginTop: 4 }}>Flagged</div>}</td>
                  <td style={{ padding: '11px 13px', color: '#94a3b8', fontSize: '.8rem' }}>{formatDate(row.updatedAt || row.createdAt)}</td>
                  <td style={{ padding: '11px 13px' }}><Button variant="secondary" onClick={() => onNavigate('registrations')}>Open <ArrowRight size={13} /></Button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {active.length > 8 && <div style={{ marginTop: 12, textAlign: 'right' }}><Button variant="ghost" onClick={() => onNavigate('registrations')}>View all {active.length} applications <ArrowRight size={14} /></Button></div>}
      </Card>

      <Notice tone="info">This workspace records platform examination and decisions. It does not replace statutory searches, approvals, consents, or registration actions in the relevant Kenyan land registry.</Notice>
    </div>
  );
}
