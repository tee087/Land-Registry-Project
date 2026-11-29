import { useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { api } from '../../api/client.js';
import { Button, Card, EmptyState, Notice, Spinner, StatusBadge } from '../ui.jsx';
import { useResource } from './useResource.js';

const kes = (value) => value == null ? 'Not recorded' : new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 }).format(Number(value));

export default function LandWalletPanel({ user }) {
  const [version, setVersion] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const resource = useResource(() => api.landWallet(), `${user?.id}:land-wallet:${version}`, { enabled: Boolean(user) });
  const wallet = resource.data?.data;
  const download = async () => {
    setBusy(true); setError('');
    try {
      const result = await api.downloadLandWalletReport();
      const url = URL.createObjectURL(result.blob);
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = result.filename || 'land-portfolio.csv'; anchor.click();
      URL.revokeObjectURL(url);
    } catch (err) { setError(err.message || 'Unable to export your portfolio.'); }
    finally { setBusy(false); }
  };
  if (resource.loading) return <Card title="Land Wallet"><Spinner label="Loading registry portfolio…" /></Card>;
  if (resource.error) return <Card title="Land Wallet"><Notice tone="error">{resource.error}</Notice></Card>;
  const summary = wallet?.summary || {};
  return <div style={{ display: 'grid', gap: '1rem' }}>
    <Card title="Land Wallet" subtitle="A private portfolio view derived from registry ownership, recorded acquisition prices, and reviewed valuations. This is not a title certificate or payment wallet." actions={<><Button variant="secondary" onClick={() => setVersion((value) => value + 1)}><RefreshCw size={14} /> Refresh</Button><Button onClick={download} disabled={busy}><Download size={14} /> Export CSV</Button></>}>
      {error && <Notice tone="error">{error}</Notice>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: '.7rem', margin: '1rem 0' }}>
        {[
          ['Parcels held', summary.parcelsHeld ?? 0],
          ['Known acquisition cost', kes(summary.knownAcquisitionCostKes)],
          ['Latest approved valuations', kes(summary.currentApprovedValueKes)],
          ['Unrealized change (known only)', kes(summary.unrealizedValueChangeKes)],
          ['Without reviewed valuation', summary.parcelsWithoutApprovedValuation ?? 0],
          ['Known realized change', kes(summary.realizedChangeKnownKes)],
        ].map(([label, value]) => <div key={label} style={{ padding: '.9rem', border: '1px solid rgba(56,189,248,.18)', borderRadius: 12, background: 'rgba(2,6,23,.42)' }}><div style={{ color: '#94a3b8', fontSize: '.78rem' }}>{label}</div><strong style={{ display: 'block', marginTop: '.35rem' }}>{value}</strong></div>)}
      </div>
      <p style={{ color: '#94a3b8', fontSize: '.8rem' }}>{summary.note}</p>
    </Card>
    <Card title="My registered parcels" subtitle="Ownership and registry status shown here come from the registry records.">
      {!wallet?.holdings?.length ? <EmptyState title="No current holdings found" description="Parcels appear after an approved registration or ownership transfer." /> : <div style={{ display: 'grid', gap: '.65rem' }}>{wallet.holdings.map((holding) => <article key={holding.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '.8rem', flexWrap: 'wrap', padding: '.85rem', border: '1px solid rgba(255,255,255,.1)', borderRadius: 11 }}><div><strong>{holding.parcel?.parcelNumber}</strong><div style={{ color: '#94a3b8', fontSize: '.82rem' }}>{[holding.parcel?.county, holding.parcel?.subCounty].filter(Boolean).join(', ')} · {holding.parcel?.areaHectares ? `${holding.parcel.areaHectares} ha` : 'Area not recorded'}</div><div style={{ color: '#94a3b8', fontSize: '.78rem' }}>Acquisition price: {kes(holding.acquisitionPriceKes)} · Reviewed value: {kes(holding.latestApprovedValueKes)}</div></div><div style={{ display: 'flex', gap: '.4rem', flexWrap: 'wrap' }}><StatusBadge status={holding.parcel?.verificationStatus || 'unverified'} /><StatusBadge status={holding.parcel?.status || 'unknown'} /></div></article>)}</div>}
    </Card>
    <Card title="Sale history" subtitle="Completed proceeds and known basis only. Unknown acquisition values are left blank instead of estimated.">
      {!summary.realizedSales?.length ? <EmptyState title="No completed marketplace sale history" description="An accepted offer is not recorded as a realized sale until the registrar approves the transfer." /> : summary.realizedSales.map((sale) => <div key={sale.saleCaseId} style={{ display: 'flex', justifyContent: 'space-between', gap: '.7rem', padding: '.7rem 0', borderBottom: '1px solid rgba(255,255,255,.08)' }}><span>{sale.parcelNumber || `Sale #${sale.saleCaseId}`}</span><span>{kes(sale.salePriceKes)} · Change {kes(sale.realizedChangeKes)}</span></div>)}
    </Card>
  </div>;
}
