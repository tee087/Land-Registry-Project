import { useState } from 'react';
import { Check, RefreshCw, X } from 'lucide-react';
import { api } from '../../api/client.js';
import { Button, Card, EmptyState, Field, Notice, Spinner, inputStyle } from '../ui.jsx';
import { useResource } from './useResource.js';

const kes = (value) => new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 }).format(Number(value || 0));
const today = new Date().toISOString().slice(0, 10);

export default function ValuationsPanel({ user }) {
  const [version, setVersion] = useState(0);
  const [form, setForm] = useState({ parcelId: '', valueKes: '', method: user?.role === 'registered_valuer' ? 'registered_appraisal' : user?.role === 'registrar' ? 'administrative' : 'owner_estimate', source: '', valuerReference: '', effectiveDate: today, confidence: 'medium', notes: '' });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const isReviewer = ['registrar', 'system_administrator', 'super_administrator'].includes(user?.role);
  const resource = useResource(() => api.listValuations(), `${user?.id}:valuations:${version}`, { enabled: Boolean(user) });
  const parcelResource = useResource(() => api.listParcels({ limit: 100 }), `${user?.id}:valuation-parcels`, { enabled: Boolean(user) });
  const rows = resource.data?.data || [];
  const parcels = (parcelResource.data?.data || []).filter((row) => row.verificationStatus === 'verified');
  const create = async (event) => {
    event.preventDefault(); setBusy('create'); setError(''); setNotice('');
    try { await api.createValuation({ ...form, parcelId: Number(form.parcelId), valueKes: Number(form.valueKes) }); setNotice('Valuation submitted. It is not treated as an approved value until a reviewer accepts it.'); setVersion((value) => value + 1); }
    catch (err) { setError(err.message || 'Unable to submit valuation.'); }
    finally { setBusy(''); }
  };
  const review = async (row, decision) => {
    const notes = window.prompt(`Reviewer reason for ${decision} (at least 10 characters):`);
    if (!notes || notes.trim().length < 10) return;
    setBusy(`review-${row.id}`); setError(''); setNotice('');
    try { await api.reviewValuation(row.id, { decision, notes: notes.trim() }); setNotice(`Valuation ${decision}d.`); setVersion((value) => value + 1); }
    catch (err) { setError(err.message || 'Unable to review valuation.'); }
    finally { setBusy(''); }
  };
  return <div style={{ display: 'grid', gap: '1rem' }}>
    <Card title="Parcel valuation records" subtitle="Every value must identify its source, method, effective date and professional reference when applicable. Owner estimates are visibly unapproved and are never counted as reviewed appraisals." actions={<Button variant="secondary" onClick={() => setVersion((value) => value + 1)}><RefreshCw size={14} /> Refresh</Button>}>
      {error && <Notice tone="error">{error}</Notice>}{notice && <Notice tone="success">{notice}</Notice>}
      {resource.loading ? <Spinner label="Loading valuation records…" /> : resource.error ? <Notice tone="error">{resource.error}</Notice> : rows.length === 0 ? <EmptyState title="No valuations recorded" description="Approved values will appear here with the source and review status." /> : <div style={{ display: 'grid', gap: '.6rem', marginBottom: '1rem' }}>{rows.map((row) => <article key={row.id} style={{ padding: '.8rem', border: '1px solid rgba(255,255,255,.1)', borderRadius: 11, display: 'flex', justifyContent: 'space-between', gap: '.8rem', alignItems: 'center', flexWrap: 'wrap' }}><div><strong>{row.parcel?.parcelNumber} · {kes(row.valueKes)}</strong><div style={{ color: '#94a3b8', fontSize: '.8rem' }}>{row.method.replaceAll('_', ' ')} · {row.source} · effective {row.effectiveDate}{row.valuerReference ? ` · ${row.valuerReference}` : ''}</div><div style={{ color: '#94a3b8', fontSize: '.78rem' }}>{row.notes}</div></div><div style={{ display: 'flex', gap: '.5rem', alignItems: 'center' }}><span style={{ textTransform: 'capitalize', color: row.status === 'approved' ? '#4ade80' : '#fbbf24' }}>{row.status}</span>{isReviewer && row.status === 'submitted' && <><Button variant="success" disabled={Boolean(busy)} onClick={() => review(row, 'approve')}><Check size={14} /> Approve</Button><Button variant="danger" disabled={Boolean(busy)} onClick={() => review(row, 'reject')}><X size={14} /> Reject</Button></>}</div></article>)}</div>}
    </Card>
    <Card title={user?.role === 'registered_valuer' ? 'Submit professional appraisal' : user?.role === 'registrar' ? 'Record administrative valuation' : 'Submit an owner estimate'} subtitle="The system does not invent land values. Submitted values remain unapproved until separately reviewed.">
      <form onSubmit={create} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(185px,1fr))', gap: '.75rem', alignItems: 'end' }}>
        <Field label="Verified parcel"><select required style={inputStyle} value={form.parcelId} onChange={(event) => setForm({ ...form, parcelId: event.target.value })}><option value="">Select parcel</option>{parcels.map((parcel) => <option key={parcel.id} value={parcel.id}>{parcel.parcelNumber} · {parcel.county}</option>)}</select></Field>
        <Field label="Value (KES)"><input required type="number" min="1" style={inputStyle} value={form.valueKes} onChange={(event) => setForm({ ...form, valueKes: event.target.value })} /></Field>
        <Field label="Method"><select style={inputStyle} value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value })}>{user?.role === 'registered_valuer' && <option value="registered_appraisal">Registered appraisal</option>}{['registrar', 'super_administrator'].includes(user?.role) && <><option value="administrative">Administrative record</option><option value="comparable_sales">Comparable sales</option></>}{user?.role === 'user' && <option value="owner_estimate">Owner estimate</option>}</select></Field>
        <Field label="Source"><input required minLength={5} maxLength={255} style={inputStyle} value={form.source} onChange={(event) => setForm({ ...form, source: event.target.value })} placeholder="Report or source reference" /></Field>
        {form.method === 'registered_appraisal' && <Field label="Valuer credential/reference"><input required style={inputStyle} value={form.valuerReference} onChange={(event) => setForm({ ...form, valuerReference: event.target.value })} /></Field>}
        <Field label="Effective date"><input required type="date" style={inputStyle} value={form.effectiveDate} onChange={(event) => setForm({ ...form, effectiveDate: event.target.value })} /></Field>
        <Field label="Confidence"><select style={inputStyle} value={form.confidence} onChange={(event) => setForm({ ...form, confidence: event.target.value })}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></Field>
        <Field label="Notes"><input maxLength="2000" style={inputStyle} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></Field>
        <Button type="submit" disabled={busy === 'create' || !parcels.length}>Submit valuation</Button>
      </form>
      {!parcels.length && <p style={{ color: '#94a3b8' }}>A verified parcel is required to create a valuation record.</p>}
    </Card>
  </div>;
}
