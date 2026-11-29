# LandRegistryChain implementation roadmap

This roadmap describes the intended product workflow. The platform is an independent
project and does not replace the Government of Kenya registry, official searches,
statutory approvals, or conveyancing advice. Sample/demo records must be labeled as
such. A database record or blockchain hash is not proof of legal title by itself.

## 1. Complete the registry foundation

- Define the jurisdiction, authority, evidence standards, correction process, appeals,
  and separation of duties with qualified legal and land professionals.
- Expand parcel records to distinguish county, subcounty, land-control area, tenure,
  use, survey references, boundary geometry, restrictions, cautions, and charges.
- Keep independent states for registry review, ownership verification, and marketplace
  publication; a submitted parcel must not become a verified listing automatically.
- Make audit evidence durable and append-only for privileged changes, and alert when
  required audit writes fail.
- Keep private documents off-chain. Store checksums and opaque event references only.

## 2. Add professional roles and scoped authority

- Add an appointed **Registrar** workflow for registry decisions and title-record
  changes. Registrars do not negotiate marketplace prices.
- Add a **Surveyor** workflow for survey evidence, parcel geometry, boundary corrections,
  and professional review. A surveyor is not a buyer or bidder by virtue of that role.
- Add a **Board / Land Control Board (LCB)** review only when the transaction and
  jurisdiction require statutory consent. Capture the area, authority, appointment
  evidence, decision, reasons, and review history. Board membership is appointed and
  scoped; applicants cannot grant themselves board authority.
- Keep platform administrators separate from statutory reviewers. Do not imply that
  a platform committee is a legally constituted county board.

## 3. Build the verified marketplace and transaction workflow

- Let an owner submit a parcel for review. Require identity, ownership, parcel, survey,
  and supporting document checks before marketplace publication.
- Add listing status, asking price, fees, location filters, map search, and a clear
  verified/pending/disputed state with evidence and timestamps.
- Add visible, timestamped offers and bids. Let sellers accept, reject, or counter;
  preserve the negotiation history and notify both sides.
- Track required parties and evidence for each transaction: current owner/seller,
  buyer, witnesses where required, surveyor/valuation evidence where applicable, and
  statutory LCB consent when required. Requirements must be jurisdiction-aware.
- Model agreement, payment evidence, consent, transfer application, registrar review,
  and registration as separate stages. Payment or a signed marketplace agreement must
  never directly change the registered owner.
- Change registry ownership only after the designated registrar completes the required
  legal registration workflow. Record the decision and enqueue the audit/blockchain
  reference atomically with that registry change.

## 4. Add broker participation (requested)

- Support **Broker** as a marketplace participant who can source opportunities,
  coordinate listings, and buy/resell for profit as the product's approved legal model
  allows. A broker account is not a registry role or proof of parcel ownership.
- Before a broker can act for an owner, capture and verify the owner's documented
  mandate or other legally valid authority, its scope, expiry, and revocation. Attribute
  every listing, bid, counteroffer, and message to the person who actually submitted it.
- If a broker buys and later resells, represent each purchase/resale as its own proposed
  transaction and require the normal consents and registrar-approved title transfer.
  Do not treat a broker's marketplace activity, payment, possession, or profit intent
  as an ownership change. Do not add the parcel to the broker's owner portfolio until
  the registry transfer is approved and recorded.
- Have Kenyan conveyancing counsel confirm whether the intended broker model is an
  agency/mandate, a contractual resale/assignment, or another arrangement, and define
  disclosure, commission, conflicts, licensing, tax, and consumer-protection controls
  before implementing automated broker authority.

## 5. Improve role workspaces, GIS, and property portfolio

- Give buyer, seller/owner, broker, surveyor, registrar, and board reviewers role-scoped
  actions and queues; enforce the same permissions in backend APIs.
- Make the GIS show only supported data, label approximate points accurately, and show
  surveyed boundaries only when verified geometry and its source are available.
- Use **Land Wallet** as a property/records portfolio, not a cash or crypto wallet.
  Show parcels and verified registry status; add valuation only when there is a clear
  source, date, and methodology.
- Offer printable search/transaction reports with source, verification date, status,
  and a clear notice that only the competent registry can issue an official search or
  title document.

## 6. Operate and verify the service

- Run the blockchain worker/listener as monitored background processes, reconcile the
  event outbox, and show transaction references and confirmation status in the UI.
  Blockchain anchoring remains optional and does not establish title.
- Verify migrations, role permissions, search, listing review, bid/counteroffer history,
  transaction stages, email delivery, document checksums, GIS behavior, and responsive
  accessibility in CI and a separate preview environment.
- Complete backup/restore exercises, incident response, privacy and security reviews,
  penetration testing, accessibility review, and legal approval before real records.

## Current implementation gap

The repository currently has basic registration/transfer review, parcel search, document
storage/checksums, role-based API authorization, audit/outbox records, and optional
blockchain anchoring. It does not yet have marketplace listings/bids, broker mandates,
surveyor workflows, jurisdiction-scoped board appointments, or the complete staged sale
and registration workflow above. Implement these as versioned schema/API/UI changes;
do not simulate the missing approvals in the interface.
