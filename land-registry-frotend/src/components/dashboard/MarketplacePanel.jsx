import { useMemo, useState } from 'react';
import { ArrowRight, Check, Clock3, FileText, RefreshCw, Search, X } from 'lucide-react';
import { api } from '../../api/client.js';
import { Badge, Button, Card, EmptyState, Field, Notice, Spinner, inputStyle } from '../ui.jsx';
import { useResource } from './useResource.js';

const money = (value) => new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 }).format(Number(value || 0));
const stateLabel = (value) => String(value || '').replaceAll('_', ' ');

export default function MarketplacePanel({ user }) {
  const [version, setVersion] = useState(0);
  const [filters, setFilters] = useState({ q: '', county: '', minPrice: '', maxPrice: '', minSize: '', maxSize: '', sort: 'newest' });
  const [listingForm, setListingForm] = useState({ parcelId: '', askingPriceKes: '', description: '' });
  const [offerAmounts, setOfferAmounts] = useState({});
  const [consentDecisions, setConsentDecisions] = useState({});
  const [disputeResolutions, setDisputeResolutions] = useState({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const buyer = user?.role === 'user' && ['buyer', 'buyer_seller', 'investor', 'broker'].includes(user?.accountType);
  const seller = user?.role === 'user' && ['seller', 'buyer_seller', 'investor', 'broker'].includes(user?.accountType);
  const isStaff = ['registrar', 'system_administrator', 'super_administrator'].includes(user?.role);
  const listingsResource = useResource(() => api.marketplaceListings({ ...filters, limit: 18 }), `${user?.id}:market:${version}`, { enabled: Boolean(user) });
  const mineResource = useResource(() => api.myMarketplaceListings(), `${user?.id}:market-mine:${version}`, { enabled: Boolean(user) });
  const offersResource = useResource(() => api.marketplaceOfferInbox(), `${user?.id}:offers:${version}`, { enabled: Boolean(user) });
  const salesResource = useResource(() => api.marketplaceSales(), `${user?.id}:sale-cases:${version}`, { enabled: Boolean(user) });
  const queueResource = useResource(() => api.marketplaceListingReviewQueue(), `${user?.id}:listing-review:${version}`, { enabled: isStaff });
  const parcelResource = useResource(() => api.listParcels({ limit: 100 }), `${user?.id}:listing-parcels`, { enabled: seller });
  const listings = listingsResource.data?.data || [];
  const myListings = mineResource.data?.data || [];
  const offers = offersResource.data?.data || [];
  const sales = salesResource.data?.data || [];
  const queue = queueResource.data?.data || [];
  const verifiedParcels = useMemo(() => (parcelResource.data?.data || []).filter((parcel) => parcel.verificationStatus === 'verified' && parcel.status === 'active'), [parcelResource.data]);

  const refresh = async () => {
    setVersion((value) => value + 1);
    await Promise.allSettled([listingsResource.reload(), mineResource.reload(), offersResource.reload(), salesResource.reload(), isStaff ? queueResource.reload() : Promise.resolve()]);
  };
  const run = async (key, action, success) => {
    setBusy(key); setError(''); setNotice('');
    try { await action(); setNotice(success); await refresh(); }
    catch (err) { setError(err.message || 'The marketplace action could not be completed.'); }
    finally { setBusy(''); }
  };
  const submitListing = (event) => {
    event.preventDefault();
    void run('listing', () => api.createMarketplaceListing({ parcelId: Number(listingForm.parcelId), askingPriceKes: Number(listingForm.askingPriceKes), description: listingForm.description }), 'Listing submitted for registry review.');
  };
  const submitOffer = (listing) => void run(`offer-${listing.id}`, () => api.createMarketplaceOffer(listing.id, { amountKes: Number(offerAmounts[listing.id]) }), 'Offer submitted. Its terms are recorded in the offer history.');
  const review = (listing, decision) => {
    const notes = window.prompt(`Reason for ${decision} (at least 10 characters):`);
    if (!notes || notes.trim().length < 10) return;
    void run(`review-${listing.id}`, () => api.reviewMarketplaceListing(listing.id, { decision, notes: notes.trim() }), `Listing ${decision === 'publish' ? 'published' : decision === 'reject' ? 'rejected' : 'suspended'}.`);
  };
  const respond = (offer, action) => {
    const input = action === 'counter' ? window.prompt('Enter the counter-offer amount in KES:') : '';
    if (action === 'counter' && (!input || !Number.isFinite(Number(input)) || Number(input) <= 0)) return;
    void run(`offer-response-${offer.id}`, () => api.respondMarketplaceOffer(offer.id, { action, ...(action === 'counter' ? { amountKes: Number(input) } : {}) }), `Offer ${action} recorded.`);
  };
  const saleAction = (sale, action, extra = {}) => {
    let note = '';
    let decision = extra.decision;
    let resolution = extra.resolution;
    if (action === 'finish_due_diligence') note = window.prompt('Summarize the checks completed (at least 30 characters):') || '';
    if (action === 'assess_consent') {
      decision = consentDecisions[sale.id];
      if (!decision) { setError('Select whether Land Control Board consent is required before recording the assessment.'); return; }
      note = window.prompt('Record the legal or registry basis for this decision (at least 20 characters):') || '';
    }
    if (action === 'resolve_dispute') {
      resolution = disputeResolutions[sale.id];
      if (!resolution) { setError('Choose whether the review will resume or cancel the sale workflow.'); return; }
      note = window.prompt('Record the review reason (at least 20 characters):') || '';
    }
    if (['dispute', 'request_cancellation', 'decline_cancellation'].includes(action)) note = window.prompt(action === 'dispute' ? 'Describe the concern (at least 20 characters):' : 'Record the reason (at least 20 characters):') || '';
    if (['finish_due_diligence', 'assess_consent'].includes(action) && note.trim().length < (action === 'finish_due_diligence' ? 30 : 20)) return;
    if (['dispute', 'request_cancellation'].includes(action) && note.trim().length < 20) return;
    if (action === 'decline_cancellation' && note.trim().length < 10) return;
    if (action === 'resolve_dispute' && note.trim().length < 20) return;
    void run(`sale-${sale.id}`, () => api.marketplaceSaleAction(sale.id, { action, ...(decision ? { decision } : {}), ...(resolution ? { resolution } : {}), ...(note ? { note } : {}) }), 'Sale workflow updated. Registry approval is still required before ownership changes.');
  };

  const printSaleReport = async (sale) => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) { setError('Allow pop-ups for this site to print the sale report.'); return; }
    try {
      const { data: report } = await api.marketplaceSaleReport(sale.id);
      const record = report.saleCase;
      const escape = (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escape(report.reportId)}</title><style>body{font:14px Arial,sans-serif;margin:32px;color:#172033}table{width:100%;border-collapse:collapse;margin:12px 0}th,td{border:1px solid #ccd4df;padding:8px;text-align:left}th{background:#eef3f8}.hash{font:11px monospace;word-break:break-all}.note{background:#f5f7fa;padding:12px}</style></head><body><h1>Marketplace sale workflow report</h1><p>${escape(report.reportId)} · generated ${escape(report.generatedAt)}</p><p>${escape(report.authority)}</p><table><tbody><tr><th>Sale case</th><td>${escape(record.id)}</td></tr><tr><th>Parcel</th><td>${escape(record.listing?.parcel?.parcelNumber)}</td></tr><tr><th>County / locality</th><td>${escape([record.listing?.parcel?.county, record.listing?.parcel?.subCounty, record.listing?.parcel?.locality].filter(Boolean).join(', '))}</td></tr><tr><th>Agreed price (KES)</th><td>${escape(record.agreedPriceKes)}</td></tr><tr><th>Workflow status</th><td>${escape(record.status)}</td></tr><tr><th>Consent assessment</th><td>${escape(record.consentApplicability)} · ${escape(record.consentReason)}</td></tr><tr><th>Linked transfer</th><td>${escape(record.transfer?.id)} · ${escape(record.transfer?.status)}</td></tr></tbody></table><div class="note">Ownership changes only after the appropriate registry registration process. Report SHA-256: <span class="hash">${escape(report.sha256)}</span></div></body></html>`;
      printWindow.document.open(); printWindow.document.write(html); printWindow.document.close();
    } catch (err) { printWindow.close(); setError(err.message || 'Unable to prepare the sale report.'); }
  };

  return <div style={{ display: 'grid', gap: '1rem' }}>
    <Card title="Land marketplace" subtitle="Browse registry-verified listings. A listing or offer is not proof of title, a sale agreement, or a transfer of ownership." actions={<Button variant="secondary" onClick={() => void refresh()} disabled={Boolean(busy)}><RefreshCw size={14} /> Refresh</Button>}>
      {error && <Notice tone="error">{error}</Notice>}{notice && <Notice tone="success">{notice}</Notice>}
      <form onSubmit={(event) => { event.preventDefault(); setVersion((value) => value + 1); }} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(135px,1fr))', gap: '.6rem', margin: '1rem 0' }}>
        <Field label="Search parcel or area"><input style={inputStyle} value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} placeholder="Parcel number, county, land use" /></Field>
        <Field label="County"><input style={inputStyle} value={filters.county} onChange={(event) => setFilters({ ...filters, county: event.target.value })} placeholder="Any county" /></Field>
        <Field label="Minimum price (KES)"><input type="number" min="0" style={inputStyle} value={filters.minPrice} onChange={(event) => setFilters({ ...filters, minPrice: event.target.value })} /></Field>
        <Field label="Maximum price (KES)"><input type="number" min="0" style={inputStyle} value={filters.maxPrice} onChange={(event) => setFilters({ ...filters, maxPrice: event.target.value })} /></Field>
        <Field label="Minimum size (ha)"><input type="number" min="0" step="0.01" style={inputStyle} value={filters.minSize} onChange={(event) => setFilters({ ...filters, minSize: event.target.value })} /></Field>
        <Field label="Sort"><select style={inputStyle} value={filters.sort} onChange={(event) => setFilters({ ...filters, sort: event.target.value })}><option value="newest">Newest</option><option value="price_low">Price: low to high</option><option value="price_high">Price: high to low</option></select></Field>
        <div style={{ alignSelf: 'end' }}><Button type="submit"><Search size={14} /> Search listings</Button></div>
      </form>
      {listingsResource.loading ? <Spinner label="Loading verified listings…" /> : listingsResource.error ? <Notice tone="error">{listingsResource.error}</Notice> : listings.length === 0 ? <EmptyState title="No matching listings" description="Try a wider search or check back after a seller submits a listing for review." /> : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,280px),1fr))', gap: '.8rem' }}>
        {listings.map((listing) => <article key={listing.id} style={{ padding: '1rem', border: '1px solid rgba(56,189,248,.22)', borderRadius: 14, background: 'rgba(2,6,23,.45)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '.5rem' }}><strong>{listing.parcel?.parcelNumber}</strong><Badge tone={listing.status === 'published' ? 'success' : 'warning'}>{stateLabel(listing.status)}</Badge></div>
          <p style={{ margin: '.45rem 0', color: '#94a3b8' }}>{[listing.parcel?.locality, listing.parcel?.subCounty, listing.parcel?.county].filter(Boolean).join(', ')}</p>
          <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#e2e8f0' }}>{money(listing.askingPriceKes)}</div>
          <p style={{ color: '#cbd5e1', fontSize: '.84rem' }}>{listing.parcel?.areaHectares ? `${listing.parcel.areaHectares} ha` : 'Size not recorded'} · {listing.parcel?.tenure || 'Tenure not recorded'} · {listing.parcel?.landUse || 'Land use not recorded'}</p>
          {listing.description && <p>{listing.description}</p>}
          <p style={{ color: '#94a3b8', fontSize: '.78rem' }}>Seller: {listing.seller?.fullName || 'Verified account'} · Registry verification: {listing.parcel?.verificationStatus}</p>
          {buyer && listing.status === 'published' && String(listing.sellerId) !== String(user.id) && <div style={{ display: 'flex', gap: '.5rem', marginTop: '.75rem' }}><input aria-label={`Offer amount for ${listing.parcel?.parcelNumber}`} type="number" min="1" style={inputStyle} placeholder="Offer in KES" value={offerAmounts[listing.id] || ''} onChange={(event) => setOfferAmounts({ ...offerAmounts, [listing.id]: event.target.value })} /><Button disabled={busy === `offer-${listing.id}` || !Number(offerAmounts[listing.id])} onClick={() => submitOffer(listing)}>Offer</Button></div>}
        </article>)}
      </div>}
    </Card>

    {seller && <Card title="Submit a parcel for sale" subtitle="Only verified parcels with a current registered ownership record can be submitted. A reviewer must approve the listing before it is public.">
      {parcelResource.error && <Notice tone="error">{parcelResource.error}</Notice>}
      <form onSubmit={submitListing} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: '.75rem', alignItems: 'end' }}>
        <Field label="Verified parcel"><select required style={inputStyle} value={listingForm.parcelId} onChange={(event) => setListingForm({ ...listingForm, parcelId: event.target.value })}><option value="">Select parcel</option>{verifiedParcels.map((parcel) => <option key={parcel.id} value={parcel.id}>{parcel.parcelNumber} · {parcel.county}</option>)}</select></Field>
        <Field label="Asking price (KES)"><input required type="number" min="1" style={inputStyle} value={listingForm.askingPriceKes} onChange={(event) => setListingForm({ ...listingForm, askingPriceKes: event.target.value })} /></Field>
        <Field label="Listing description"><input style={inputStyle} maxLength="4000" value={listingForm.description} onChange={(event) => setListingForm({ ...listingForm, description: event.target.value })} placeholder="Accurate, non-sensitive description" /></Field>
        <Button type="submit" disabled={busy === 'listing' || !verifiedParcels.length}><FileText size={14} /> Submit for review</Button>
      </form>
      {!verifiedParcels.length && <p style={{ color: '#94a3b8' }}>No verified, active parcels are currently available for listing.</p>}
      {myListings.length > 0 && <div style={{ marginTop: '1rem' }}><strong>Your listings</strong>{myListings.map((listing) => <div key={listing.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '.5rem', padding: '.7rem 0', borderBottom: '1px solid rgba(255,255,255,.08)' }}><span>{listing.parcel?.parcelNumber} · {money(listing.askingPriceKes)}</span><span>{stateLabel(listing.status)} {['pending_review', 'published', 'rejected'].includes(listing.status) && <Button variant="ghost" onClick={() => void run(`withdraw-${listing.id}`, () => api.withdrawMarketplaceListing(listing.id), 'Listing withdrawn.')}>Withdraw</Button>}</span></div>)}</div>}
    </Card>}

    {isStaff && <Card title="Listing review queue" subtitle="Verify parcel status and current ownership before publication.">
      {queueResource.error && <Notice tone="error">{queueResource.error}</Notice>}{queue.length === 0 ? <EmptyState title="No listings to review" description="New seller submissions will appear here." /> : queue.map((listing) => <div key={listing.id} style={{ padding: '.85rem 0', borderBottom: '1px solid rgba(255,255,255,.1)' }}><strong>{listing.parcel?.parcelNumber} · {money(listing.askingPriceKes)}</strong><p style={{ color: '#94a3b8' }}>Seller {listing.seller?.fullName} · {listing.parcel?.county} · {listing.parcel?.verificationStatus}</p><div style={{ display: 'flex', gap: '.5rem' }}><Button variant="success" disabled={Boolean(busy)} onClick={() => review(listing, 'publish')}><Check size={14} /> Publish</Button><Button variant="danger" disabled={Boolean(busy)} onClick={() => review(listing, 'reject')}><X size={14} /> Reject</Button></div></div>)}</Card>}

    <Card title="Offers and sale progress" subtitle="Offer amounts remain in an append-only history. Accepting an offer opens a sale case; it never changes parcel ownership by itself.">
      {offersResource.error && <Notice tone="error">{offersResource.error}</Notice>}
      {offers.length > 0 && <div style={{ display: 'grid', gap: '.6rem', marginBottom: '1rem' }}>{offers.map((offer) => {
        const latest = [...(offer.events || [])].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
        const recipient = String(offer.recipientId) === String(user.id);
        return <div key={offer.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.6rem', padding: '.8rem', borderRadius: 10, background: 'rgba(15,23,42,.65)' }}><div><strong>{offer.listing?.parcel?.parcelNumber} · {money(offer.amountKes)}</strong><div style={{ color: '#94a3b8', fontSize: '.8rem' }}>From {offer.proposer?.fullName} to {offer.recipient?.fullName} · {stateLabel(latest?.action)}</div></div>{latest?.action === 'submitted' && <div style={{ display: 'flex', gap: '.4rem' }}>{recipient && <><Button variant="success" disabled={Boolean(busy)} onClick={() => respond(offer, 'accept')}>Accept</Button><Button variant="secondary" disabled={Boolean(busy)} onClick={() => respond(offer, 'counter')}>Counter</Button><Button variant="danger" disabled={Boolean(busy)} onClick={() => respond(offer, 'reject')}>Reject</Button></>}{!recipient && <Button variant="ghost" disabled={Boolean(busy)} onClick={() => respond(offer, 'withdraw')}>Withdraw</Button>}</div>}</div>;
      })}</div>}
      {salesResource.error && <Notice tone="error">{salesResource.error}</Notice>}
      {sales.length === 0 ? <EmptyState title="No sale cases yet" description="Accepted offers appear here with their due-diligence and registry review stages." /> : sales.map((sale) => {
        const canAct = [sale.buyerId, sale.sellerId].some((id) => String(id) === String(user.id));
        const actions = sale.status === 'agreement' ? ['start_due_diligence'] : sale.status === 'due_diligence' ? ['finish_due_diligence'] : sale.status === 'documents' ? ['documents_ready'] : ['consent_not_required', 'consent_approved'].includes(sale.status) ? ['file_transfer'] : [];
        const latestCancellation = [...(sale.events || [])].filter((entry) => ['cancellation_requested', 'cancellation_declined', 'cancellation_confirmed'].includes(entry.action)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
        const pendingCancellationFromOther = latestCancellation?.action === 'cancellation_requested' && String(latestCancellation.actorId) !== String(user.id);
        const pendingCancellationFromMe = latestCancellation?.action === 'cancellation_requested' && String(latestCancellation.actorId) === String(user.id);
        const cancellable = canAct && !['completed', 'cancelled', 'transfer_filed', 'registry_review', 'disputed'].includes(sale.status);
        return <div key={sale.id} style={{ marginTop: '.7rem', padding: '.9rem', border: '1px solid rgba(56,189,248,.18)', borderRadius: 12 }}><div style={{ display: 'flex', justifyContent: 'space-between', gap: '.5rem', flexWrap: 'wrap' }}><strong>Sale #{sale.id} · {sale.listing?.parcel?.parcelNumber} · {money(sale.agreedPriceKes)}</strong><Badge tone={sale.status === 'completed' ? 'success' : 'warning'}>{stateLabel(sale.status)}</Badge></div><p style={{ color: '#94a3b8', fontSize: '.82rem' }}>Transfer #{sale.transferId || 'not linked'} · Consent: {stateLabel(sale.consentApplicability)} · Title changes only after registrar approval.</p>
          {canAct && actions.map((action) => <Button key={action} variant="secondary" disabled={Boolean(busy)} onClick={() => saleAction(sale, action)}><ArrowRight size={14} /> {stateLabel(action)}</Button>)}
          {sale.status === 'consent_check' && isStaff && <div style={{ display: 'flex', alignItems: 'end', gap: '.5rem', flexWrap: 'wrap', margin: '.5rem 0' }}><Field label="Does consent apply?" hint="Assess based on the applicable land and transaction circumstances."><select style={inputStyle} value={consentDecisions[sale.id] || ''} onChange={(event) => setConsentDecisions({ ...consentDecisions, [sale.id]: event.target.value })}><option value="">Select assessment</option><option value="required">Required</option><option value="not_required">Not required</option></select></Field><Button variant="secondary" disabled={Boolean(busy) || !consentDecisions[sale.id]} onClick={() => saleAction(sale, 'assess_consent')}><Check size={14} /> Record consent assessment</Button></div>}
          {canAct && cancellable && <Button variant="ghost" disabled={Boolean(busy)} onClick={() => saleAction(sale, 'request_cancellation')}><X size={14} /> Request cancellation</Button>}
          {canAct && !['completed', 'cancelled'].includes(sale.status) && <Button variant="danger" disabled={Boolean(busy)} onClick={() => saleAction(sale, 'dispute')}><X size={14} /> Raise dispute</Button>}
          {pendingCancellationFromOther && <div style={{ marginTop: '.5rem' }}><p>The other party requested cancellation. Review the reason in the event history before deciding.</p><Button variant="success" disabled={Boolean(busy)} onClick={() => saleAction(sale, 'confirm_cancellation')}><Check size={14} /> Confirm cancellation</Button><Button variant="danger" disabled={Boolean(busy)} onClick={() => saleAction(sale, 'decline_cancellation')}>Decline</Button></div>}
          {pendingCancellationFromMe && <p style={{ color: '#fbbf24' }}>Your cancellation request is waiting for the other party.</p>}
          {sale.status === 'disputed' && isStaff && <div style={{ display: 'flex', alignItems: 'end', gap: '.5rem', flexWrap: 'wrap', marginTop: '.5rem' }}><Field label="Review outcome"><select style={inputStyle} value={disputeResolutions[sale.id] || ''} onChange={(event) => setDisputeResolutions({ ...disputeResolutions, [sale.id]: event.target.value })}><option value="">Choose outcome</option><option value="resume">Resume prior stage</option><option value="cancel">Cancel sale workflow</option></select></Field><Button variant="secondary" disabled={Boolean(busy) || !disputeResolutions[sale.id]} onClick={() => saleAction(sale, 'resolve_dispute')}><Check size={14} /> Record resolution</Button></div>}
          <Button variant="ghost" onClick={() => void printSaleReport(sale)}><FileText size={14} /> Print sale report</Button>
        </div>;
      })}
    </Card>
    <p style={{ color: '#94a3b8', fontSize: '.75rem', textAlign: 'center' }}><Clock3 size={12} style={{ verticalAlign: 'middle' }} /> Prices and listing details are user submissions until reviewed. Verify original title documents, encumbrances, boundaries and applicable legal requirements independently.</p>
  </div>;
}
