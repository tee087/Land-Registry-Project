import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../../api/client.js';
import { Button, Card, EmptyState, Field, Notice, Spinner, inputStyle } from '../ui.jsx';
import { useResource } from './useResource.js';

const money = (value) => value == null ? '—' : new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 }).format(Number(value));

export default function MarketAnalyticsPanel({ user }) {
  const [county, setCounty] = useState('');
  const [landUse, setLandUse] = useState('');
  const [query, setQuery] = useState({});
  const [version, setVersion] = useState(0);
  const resource = useResource(() => api.marketplaceAnalytics(query), `${user?.id}:market-analytics:${version}`, { enabled: Boolean(user) });
  const data = resource.data?.data;
  const candles = data?.candles || [];
  const prices = candles.flatMap((candle) => [Number(candle.highKesPerHectare), Number(candle.lowKesPerHectare)]).filter(Number.isFinite);
  const min = Math.min(...prices, 0);
  const max = Math.max(...prices, 1);
  const y = (price) => 165 - ((price - min) / Math.max(1, max - min)) * 140;
  return <div style={{ display: 'grid', gap: '1rem' }}>
    <Card title="Market observations" subtitle="Completed platform sales only, expressed per hectare and filterable by county and land use. No synthetic prices are inserted." actions={<Button variant="secondary" onClick={() => setVersion((value) => value + 1)}><RefreshCw size={14} /> Refresh</Button>}>
      <form onSubmit={(event) => { event.preventDefault(); setQuery({ county: county.trim() || undefined, landUse: landUse.trim() || undefined }); setVersion((value) => value + 1); }} style={{ display: 'flex', gap: '.6rem', alignItems: 'end', maxWidth: 760, margin: '1rem 0', flexWrap: 'wrap' }}><Field label="Filter by county" style={{ flex: 1, minWidth: 180 }}><input style={inputStyle} value={county} onChange={(event) => setCounty(event.target.value)} placeholder="All counties" /></Field><Field label="Land use" style={{ flex: 1, minWidth: 180 }}><input style={inputStyle} value={landUse} onChange={(event) => setLandUse(event.target.value)} placeholder="Residential, agricultural…" /></Field><Button type="submit">Apply</Button></form>
      {resource.loading ? <Spinner label="Calculating transaction observations…" /> : resource.error ? <Notice tone="error">{resource.error}</Notice> : !data?.sampleCount ? <EmptyState title="No completed sales in this data set" description="Market statistics and candles will appear only after completed transfers are recorded." /> : <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: '.6rem' }}>{[['Transactions with size', data.sampleCount], ['Median / ha', money(data.medianKesPerHectare)], ['Minimum / ha', money(data.minimumKesPerHectare)], ['Maximum / ha', money(data.maximumKesPerHectare)]].map(([label, value]) => <div key={label} style={{ padding: '.8rem', borderRadius: 10, background: 'rgba(15,23,42,.7)' }}><small style={{ color: '#94a3b8' }}>{label}</small><strong style={{ display: 'block', marginTop: '.25rem' }}>{value}</strong></div>)}</div>
        {data.truncated && <Notice tone="info">This view is capped at the most recent 5,000 completed transactions.</Notice>}
        {candles.length > 0 && <div style={{ overflowX: 'auto', marginTop: '1rem' }}><svg viewBox={`0 0 ${Math.max(620, candles.length * 64)} 200`} role="img" aria-label="Monthly completed sale price candlestick chart" style={{ width: '100%', minWidth: 620, maxHeight: 230, border: '1px solid rgba(56,189,248,.15)', borderRadius: 12, background: 'rgba(2,6,23,.35)' }}>
          <line x1="36" y1="20" x2="36" y2="166" stroke="#64748b" /><line x1="36" y1="166" x2={Math.max(600, candles.length * 64)} y2="166" stroke="#64748b" />
          {candles.map((candle, index) => { const x = 64 + index * 64; const color = Number(candle.closeKesPerHectare) >= Number(candle.openKesPerHectare) ? '#4ade80' : '#fb7185'; const top = y(Math.max(Number(candle.openKesPerHectare), Number(candle.closeKesPerHectare))); const bottom = y(Math.min(Number(candle.openKesPerHectare), Number(candle.closeKesPerHectare))); return <g key={candle.period}><line x1={x} y1={y(Number(candle.highKesPerHectare))} x2={x} y2={y(Number(candle.lowKesPerHectare))} stroke={color} strokeWidth="2" /><rect x={x - 9} y={top} width="18" height={Math.max(3, bottom - top)} fill={color} rx="2" /><text x={x} y="186" fill="#94a3b8" textAnchor="middle" fontSize="11">{candle.period}</text><title>{`${candle.period}: open ${money(candle.openKesPerHectare)}/ha, close ${money(candle.closeKesPerHectare)}/ha, high ${money(candle.highKesPerHectare)}/ha, low ${money(candle.lowKesPerHectare)}/ha, ${candle.count} sales`}</title></g>; })}
        </svg></div>}
        <p style={{ color: '#94a3b8', fontSize: '.8rem' }}>{data.disclaimer}</p>
        <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '.82rem' }}><thead><tr>{['Month', 'Open / ha', 'High / ha', 'Low / ha', 'Close / ha', 'Transactions'].map((name) => <th key={name} style={{ textAlign: 'left', padding: '.55rem', borderBottom: '1px solid rgba(255,255,255,.13)' }}>{name}</th>)}</tr></thead><tbody>{candles.map((row) => <tr key={row.period}>{[row.period, money(row.openKesPerHectare), money(row.highKesPerHectare), money(row.lowKesPerHectare), money(row.closeKesPerHectare), row.count].map((value, index) => <td key={`${row.period}-${index}`} style={{ padding: '.55rem', borderBottom: '1px solid rgba(255,255,255,.06)' }}>{value}</td>)}</tr>)}</tbody></table></div>
      </>}
    </Card>
  </div>;
}
