import { Router } from 'express';
import { Op } from 'sequelize';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate.js';
import { authorizeRoles } from '../../middleware/authorize.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { AppError, sendSuccess } from '../../utils/responseHandler.js';
import {
  BoardApplication, Document, LandParcel, MarketplaceListing, MarketplaceOffer, MarketplaceOfferEvent,
  MarketplaceSaleCase, MarketplaceSaleCaseEvent, Ownership, ParcelValuation, Transfer, User,
} from '../../models/index.js';
import { notify, recordAuditRequired } from '../../services/audit.service.js';

const router = Router();
const STAFF_REVIEWERS = ['registrar', 'system_administrator', 'super_administrator'];
const idSchema = z.coerce.number().int().positive();
const parse = (schema, input) => {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError(result.error.issues[0]?.message || 'Invalid request.', 422, 'VALIDATION_ERROR');
  return result.data;
};
const event = (offerId, actorId, action, extra = {}, transaction) => MarketplaceOfferEvent.create({
  offerId, actorId, action, createdAt: new Date(), ...extra,
}, transaction ? { transaction } : undefined);
const saleEvent = (saleCaseId, actorId, action, fromStatus, toStatus, note, transaction) => MarketplaceSaleCaseEvent.create({
  saleCaseId, actorId, action, fromStatus, toStatus, note: note || null, createdAt: new Date(),
}, { transaction });
const isStaff = (role) => STAFF_REVIEWERS.includes(role);
const isParty = (saleCase, userId) => [saleCase.buyerId, saleCase.sellerId].some((id) => String(id) === String(userId));
const latestOfferEvent = (offerId, transaction) => MarketplaceOfferEvent.findOne({ where: { offerId }, order: [['createdAt', 'DESC'], ['id', 'DESC']], ...(transaction ? { transaction } : {}) });
const safeText = (value, max = 2000) => typeof value === 'string' ? value.trim().slice(0, max) : '';

// Public pages expose only parcels that passed registry verification and listing review.
router.get('/listings', asyncHandler(async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 12));
  const listingWhere = { status: { [Op.in]: ['published', 'under_offer'] } };
  const parcelWhere = { verificationStatus: 'verified', status: 'active' };
  const query = safeText(req.query.q, 100);
  if (query) parcelWhere[Op.or] = [
    { parcelNumber: { [Op.iLike]: `%${query}%` } },
    { county: { [Op.iLike]: `%${query}%` } },
    { subCounty: { [Op.iLike]: `%${query}%` } },
    { locality: { [Op.iLike]: `%${query}%` } },
    { landUse: { [Op.iLike]: `%${query}%` } },
  ];
  if (req.query.county) parcelWhere.county = { [Op.iLike]: safeText(req.query.county, 80) };
  if (req.query.tenure) parcelWhere.tenure = { [Op.iLike]: safeText(req.query.tenure, 80) };
  if (req.query.landUse) parcelWhere.landUse = { [Op.iLike]: `%${safeText(req.query.landUse, 100)}%` };
  const price = {};
  if (Number.isFinite(Number(req.query.minPrice))) price[Op.gte] = Number(req.query.minPrice);
  if (Number.isFinite(Number(req.query.maxPrice))) price[Op.lte] = Number(req.query.maxPrice);
  if (Reflect.ownKeys(price).length) listingWhere.askingPriceKes = price;
  const size = {};
  if (Number.isFinite(Number(req.query.minSize))) size[Op.gte] = Number(req.query.minSize);
  if (Number.isFinite(Number(req.query.maxSize))) size[Op.lte] = Number(req.query.maxSize);
  if (Reflect.ownKeys(size).length) parcelWhere.areaHectares = size;
  const sortField = req.query.sort === 'price_low' || req.query.sort === 'price_high' ? 'askingPriceKes' : 'createdAt';
  const sortDirection = req.query.sort === 'price_low' ? 'ASC' : req.query.sort === 'price_high' ? 'DESC' : 'DESC';
  const { rows, count } = await MarketplaceListing.findAndCountAll({
    where: listingWhere,
    include: [
      { model: LandParcel, as: 'parcel', required: true, where: parcelWhere, attributes: ['id', 'parcelNumber', 'county', 'subCounty', 'locality', 'location', 'areaHectares', 'sizeValue', 'sizeUnit', 'tenure', 'landUse', 'classification', 'locationSource', 'latitude', 'longitude', 'status', 'verificationStatus'] },
    ],
    limit, offset: (page - 1) * limit, order: [[sortField, sortDirection]], distinct: true,
  });
  return sendSuccess(res, { data: rows, meta: { page, limit, total: count, totalPages: Math.ceil(count / limit) }, message: 'Verified marketplace listings' });
}));

router.get('/listings/:id', asyncHandler(async (req, res) => {
  const listing = await MarketplaceListing.findOne({
    where: { id: idSchema.parse(req.params.id), status: { [Op.in]: ['published', 'under_offer'] } },
    include: [
      { model: LandParcel, as: 'parcel', required: true, where: { verificationStatus: 'verified', status: 'active' }, attributes: ['id', 'parcelNumber', 'county', 'subCounty', 'locality', 'location', 'areaHectares', 'sizeValue', 'sizeUnit', 'tenure', 'landUse', 'classification', 'cadastralReference', 'locationSource', 'latitude', 'longitude', 'verificationStatus'] },
    ],
  });
  if (!listing) throw new AppError('This verified listing is not available.', 404, 'LISTING_NOT_FOUND');
  return sendSuccess(res, { data: listing, message: 'Marketplace listing' });
}));

router.get('/analytics/market', asyncHandler(async (req, res) => {
  const county = safeText(req.query.county, 80);
  const landUse = safeText(req.query.landUse, 100);
  const size = {};
  if (Number.isFinite(Number(req.query.minSize))) size[Op.gte] = Number(req.query.minSize);
  if (Number.isFinite(Number(req.query.maxSize))) size[Op.lte] = Number(req.query.maxSize);
  const parcelWhere = { verificationStatus: 'verified', ...(county ? { county: { [Op.iLike]: county } } : {}), ...(landUse ? { landUse: { [Op.iLike]: `%${landUse}%` } } : {}), ...(Reflect.ownKeys(size).length ? { areaHectares: size } : {}) };
  const where = { status: 'completed', updatedAt: { [Op.gte]: new Date(Date.now() - 5 * 365 * 24 * 60 * 60 * 1000) } };
  const saleCases = await MarketplaceSaleCase.findAll({
    where, limit: 5000, order: [['updatedAt', 'DESC']], attributes: ['agreedPriceKes', 'updatedAt'],
    include: [{ model: MarketplaceListing, as: 'listing', required: true, include: [{ model: LandParcel, as: 'parcel', required: true, where: parcelWhere, attributes: ['county', 'landUse', 'areaHectares'] }] }],
  });
  const observations = saleCases.map((row) => ({ priceKesPerHectare: Number(row.agreedPriceKes) / Number(row.listing.parcel.areaHectares), date: row.updatedAt, county: row.listing.parcel.county, landUse: row.listing.parcel.landUse })).filter((row) => Number.isFinite(row.priceKesPerHectare) && row.priceKesPerHectare > 0).reverse();
  const groups = new Map();
  for (const row of observations) {
    const month = new Date(row.date).toISOString().slice(0, 7);
    const values = groups.get(month) || [];
    values.push(row.priceKesPerHectare);
    groups.set(month, values);
  }
  const candles = [...groups.entries()].map(([month, values]) => ({
    period: month, openKesPerHectare: values[0], closeKesPerHectare: values[values.length - 1], highKesPerHectare: Math.max(...values), lowKesPerHectare: Math.min(...values), count: values.length,
  }));
  const sorted = observations.map((row) => row.priceKesPerHectare).sort((a, b) => a - b);
  const median = sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) : null;
  return sendSuccess(res, { data: { county: county || null, landUse: landUse || null, minSizeHectares: size[Op.gte] ?? null, maxSizeHectares: size[Op.lte] ?? null, sampleCount: sorted.length, truncated: saleCases.length === 5000, medianKesPerHectare: median, minimumKesPerHectare: sorted[0] ?? null, maximumKesPerHectare: sorted.at(-1) ?? null, candles, source: 'completed marketplace transfers of registry-verified parcels with recorded parcel size; price standardized per hectare', disclaimer: 'Historical platform transaction observations only. No synthetic data is added. This is not an official market index or appraisal. Compare like land use, county and size; small samples may not represent the wider market.' }, message: 'Market observations' });
}));

router.use(authenticate);

router.get('/review/listings', authorizeRoles(...STAFF_REVIEWERS), asyncHandler(async (req, res) => {
  const rows = await MarketplaceListing.findAll({ where: { status: 'pending_review' }, include: [
    { model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county', 'subCounty', 'locality', 'areaHectares', 'tenure', 'landUse', 'verificationStatus', 'status'] },
    { model: User, as: 'seller', attributes: ['id', 'fullName'] },
  ], order: [['createdAt', 'ASC']], limit: 100 });
  return sendSuccess(res, { data: rows, message: 'Marketplace listing review queue' });
}));

router.post('/listings', asyncHandler(async (req, res) => {
  const body = parse(z.object({ parcelId: idSchema, askingPriceKes: z.coerce.number().positive().max(1000000000000), description: z.string().trim().max(4000).optional().default('') }).strict(), req.body);
  if (req.user.role !== 'user' || !['seller', 'buyer_seller', 'investor', 'broker'].includes(req.user.accountType)) throw new AppError('Use an approved seller or broker account to submit a property listing.', 403, 'SELLER_ACCOUNT_REQUIRED');
  const created = await MarketplaceListing.sequelize.transaction(async (transaction) => {
    const parcel = await LandParcel.findByPk(body.parcelId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!parcel) throw new AppError('Parcel not found.', 404, 'PARCEL_NOT_FOUND');
    if (parcel.verificationStatus !== 'verified') throw new AppError('Only registry-verified parcels may be listed.', 409, 'PARCEL_NOT_VERIFIED');
    if (['frozen', 'disputed', 'archived'].includes(parcel.status)) throw new AppError('This parcel cannot be listed while its registry status is restricted.', 409, 'PARCEL_RESTRICTED');
    const ownership = await Ownership.findOne({ where: { parcelId: parcel.id, ownerId: req.user.id, isCurrent: true }, transaction, lock: transaction.LOCK.UPDATE });
    if (!ownership || Number(ownership.sharePercent) < 100) throw new AppError('Only a registered sole proprietor can publish a listing. Joint ownership must be represented and authorized before sale.', 409, 'CURRENT_OWNERSHIP_REQUIRED');
    const duplicate = await MarketplaceListing.findOne({ where: { parcelId: parcel.id, status: { [Op.notIn]: ['withdrawn', 'rejected', 'sold'] } }, transaction, lock: transaction.LOCK.UPDATE });
    if (duplicate) throw new AppError('This parcel already has an active listing.', 409, 'LISTING_EXISTS');
    const listing = await MarketplaceListing.create({ parcelId: parcel.id, sellerId: req.user.id, askingPriceKes: body.askingPriceKes, description: body.description || null, status: 'pending_review' }, { transaction });
    parcel.marketplaceStatus = 'pending_review';
    await parcel.save({ transaction });
    await recordAuditRequired(req, { action: 'marketplace.listing.submit', entityType: 'marketplace_listing', entityId: listing.id, metadata: { parcelId: parcel.id, askingPriceKes: listing.askingPriceKes } }, transaction);
    return listing;
  });
  return sendSuccess(res, { data: created, statusCode: 201, message: 'Listing submitted for review.' });
}));

router.get('/mine/listings', asyncHandler(async (req, res) => {
  const rows = await MarketplaceListing.findAll({ where: { sellerId: req.user.id }, include: [{ model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county', 'areaHectares', 'verificationStatus'] }], order: [['createdAt', 'DESC']] });
  return sendSuccess(res, { data: rows, message: 'Your listings' });
}));

router.post('/listings/:id/review', authorizeRoles(...STAFF_REVIEWERS), asyncHandler(async (req, res) => {
  const body = parse(z.object({ decision: z.enum(['publish', 'reject', 'suspend']), notes: z.string().trim().min(10).max(2000) }).strict(), req.body);
  const listing = await MarketplaceListing.sequelize.transaction(async (transaction) => {
    const row = await MarketplaceListing.findByPk(idSchema.parse(req.params.id), { transaction, lock: transaction.LOCK.UPDATE, include: [{ model: LandParcel, as: 'parcel', transaction }] });
    if (!row) throw new AppError('Listing not found.', 404, 'LISTING_NOT_FOUND');
    if (row.status !== 'pending_review' && !(body.decision === 'suspend' && row.status === 'published')) throw new AppError('This listing is not awaiting that review action.', 409, 'LISTING_NOT_REVIEWABLE');
    if (body.decision === 'publish') {
      const owner = await Ownership.findOne({ where: { parcelId: row.parcelId, ownerId: row.sellerId, isCurrent: true }, transaction });
      if (row.parcel?.verificationStatus !== 'verified' || row.parcel?.status !== 'active' || !owner || Number(owner.sharePercent) < 100) throw new AppError('The parcel no longer meets the verified ownership requirements.', 409, 'LISTING_OWNERSHIP_RECHECK_FAILED');
    }
    row.status = body.decision === 'publish' ? 'published' : body.decision === 'reject' ? 'rejected' : 'suspended';
    row.reviewedBy = req.user.id;
    row.reviewedAt = new Date();
    row.reviewNotes = body.notes;
    await row.save({ transaction });
    if (row.parcel) { row.parcel.marketplaceStatus = row.status === 'published' ? 'published' : row.status === 'suspended' ? 'suspended' : 'rejected'; await row.parcel.save({ transaction }); }
    await recordAuditRequired(req, { action: `marketplace.listing.${body.decision}`, entityType: 'marketplace_listing', entityId: row.id, metadata: { notes: body.notes } }, transaction);
    return row;
  });
  await notify(listing.sellerId, { type: 'marketplace', title: `Listing ${listing.status.replaceAll('_', ' ')}`, body: listing.reviewNotes });
  return sendSuccess(res, { data: listing, message: `Listing ${listing.status}.` });
}));

router.post('/listings/:id/withdraw', asyncHandler(async (req, res) => {
  const listing = await MarketplaceListing.sequelize.transaction(async (transaction) => {
    const row = await MarketplaceListing.findByPk(idSchema.parse(req.params.id), { transaction, lock: transaction.LOCK.UPDATE });
    if (!row) throw new AppError('Listing not found.', 404, 'LISTING_NOT_FOUND');
    if (String(row.sellerId) !== String(req.user.id)) throw new AppError('Only the listing owner can withdraw it.', 403, 'FORBIDDEN');
    if (!['pending_review', 'published', 'rejected'].includes(row.status)) throw new AppError('This listing cannot be withdrawn at its current stage.', 409, 'LISTING_NOT_WITHDRAWABLE');
    const before = row.status;
    row.status = 'withdrawn';
    await row.save({ transaction });
    await LandParcel.update({ marketplaceStatus: 'withdrawn' }, { where: { id: row.parcelId }, transaction });
    await recordAuditRequired(req, { action: 'marketplace.listing.withdraw', entityType: 'marketplace_listing', entityId: row.id, metadata: { fromStatus: before } }, transaction);
    return row;
  });
  return sendSuccess(res, { data: listing, message: 'Listing withdrawn.' });
}));

router.post('/listings/:id/offers', asyncHandler(async (req, res) => {
  const body = parse(z.object({ amountKes: z.coerce.number().positive().max(1000000000000), message: z.string().trim().max(1000).optional().default(''), expiresAt: z.string().datetime().optional() }).strict(), req.body);
  if (req.user.role !== 'user' || !['buyer', 'buyer_seller', 'investor', 'broker'].includes(req.user.accountType)) throw new AppError('A buyer or broker account is required to make an offer.', 403, 'BUYER_ACCOUNT_REQUIRED');
  const created = await MarketplaceOffer.sequelize.transaction(async (transaction) => {
    const listing = await MarketplaceListing.findByPk(idSchema.parse(req.params.id), { transaction, lock: transaction.LOCK.UPDATE });
    if (!listing || listing.status !== 'published') throw new AppError('This listing is not accepting offers.', 409, 'LISTING_NOT_OPEN');
    if (String(listing.sellerId) === String(req.user.id)) throw new AppError('You cannot make an offer on your own listing.', 403, 'SELF_OFFER_FORBIDDEN');
    if (body.expiresAt && new Date(body.expiresAt) <= new Date()) throw new AppError('Offer expiry must be in the future.', 422, 'INVALID_EXPIRY');
    const offer = await MarketplaceOffer.create({ listingId: listing.id, buyerId: req.user.id, sellerId: listing.sellerId, proposerId: req.user.id, recipientId: listing.sellerId, amountKes: body.amountKes, message: body.message || null, expiresAt: body.expiresAt || null }, { transaction });
    await event(offer.id, req.user.id, 'submitted', {}, transaction);
    await recordAuditRequired(req, { action: 'marketplace.offer.submit', entityType: 'marketplace_offer', entityId: offer.id, metadata: { listingId: listing.id, amountKes: offer.amountKes } }, transaction);
    return offer;
  });
  await notify(created.sellerId, { type: 'marketplace', title: 'New purchase offer', body: 'A buyer submitted an offer. Review it in Marketplace.' });
  return sendSuccess(res, { data: created, statusCode: 201, message: 'Offer submitted.' });
}));

router.get('/offers/inbox', asyncHandler(async (req, res) => {
  const rows = await MarketplaceOffer.findAll({
    where: { [Op.or]: [{ proposerId: req.user.id }, { recipientId: req.user.id }] },
    include: [
      { model: MarketplaceListing, as: 'listing', include: [{ model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county'] }] },
      { model: MarketplaceOfferEvent, as: 'events', include: [{ model: User, as: 'actor', attributes: ['id', 'fullName'] }] },
      { model: User, as: 'proposer', attributes: ['id', 'fullName'] },
      { model: User, as: 'recipient', attributes: ['id', 'fullName'] },
    ], order: [['createdAt', 'DESC']], limit: 100,
  });
  return sendSuccess(res, { data: rows, message: 'Offer history' });
}));

router.post('/offers/:id/respond', asyncHandler(async (req, res) => {
  const body = parse(z.object({ action: z.enum(['accept', 'reject', 'counter', 'withdraw']), amountKes: z.coerce.number().positive().max(1000000000000).optional(), message: z.string().trim().max(1000).optional().default('') }).strict(), req.body);
  if (body.action === 'counter' && !body.amountKes) throw new AppError('Enter the counter-offer amount.', 422, 'COUNTER_AMOUNT_REQUIRED');
  const offerId = idSchema.parse(req.params.id);
  const requestedOffer = await MarketplaceOffer.findByPk(offerId, { attributes: ['id', 'listingId'] });
  if (!requestedOffer) throw new AppError('Offer not found.', 404, 'OFFER_NOT_FOUND');
  const result = await MarketplaceOffer.sequelize.transaction(async (transaction) => {
    // Every offer response locks the listing before the offer. This serializes
    // competing offers and avoids a listing/offer lock-order deadlock.
    const listing = await MarketplaceListing.findByPk(requestedOffer.listingId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!listing) throw new AppError('Listing not found.', 404, 'LISTING_NOT_FOUND');
    const offer = await MarketplaceOffer.findByPk(offerId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!offer || String(offer.listingId) !== String(listing.id)) throw new AppError('Offer not found.', 404, 'OFFER_NOT_FOUND');
    const latest = await latestOfferEvent(offer.id, transaction);
    if (!latest || latest.action !== 'submitted') throw new AppError('This offer has already been answered or withdrawn.', 409, 'OFFER_CLOSED');
    if (offer.expiresAt && new Date(offer.expiresAt) <= new Date()) {
      await event(offer.id, req.user.id, 'expired', { note: 'Offer expired before a response was recorded.' }, transaction);
      await recordAuditRequired(req, { action: 'marketplace.offer.expire', entityType: 'marketplace_offer', entityId: offer.id, metadata: { expiresAt: offer.expiresAt } }, transaction);
      return { expired: true, offer };
    }
    const recipientAction = ['accept', 'reject', 'counter'].includes(body.action);
    if (recipientAction && String(offer.recipientId) !== String(req.user.id)) throw new AppError('Only the person receiving this offer can respond.', 403, 'FORBIDDEN');
    if (body.action === 'withdraw' && String(offer.proposerId) !== String(req.user.id)) throw new AppError('Only the person who made this offer can withdraw it.', 403, 'FORBIDDEN');
    if (body.action === 'counter') {
      const counter = await MarketplaceOffer.create({ listingId: offer.listingId, buyerId: offer.buyerId, sellerId: offer.sellerId, proposerId: req.user.id, recipientId: String(req.user.id) === String(offer.buyerId) ? offer.sellerId : offer.buyerId, previousOfferId: offer.id, amountKes: body.amountKes, message: body.message || null, expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) }, { transaction });
      await event(offer.id, req.user.id, 'countered', { counterOfferId: counter.id, note: body.message || null }, transaction);
      await event(counter.id, req.user.id, 'submitted', {}, transaction);
      await recordAuditRequired(req, { action: 'marketplace.offer.counter', entityType: 'marketplace_offer', entityId: counter.id, metadata: { previousOfferId: offer.id, amountKes: counter.amountKes } }, transaction);
      return { offer: counter, notifyUserId: counter.recipientId, accepted: false };
    }
    if (body.action === 'accept') {
      if (listing.status !== 'published') throw new AppError('This listing is no longer available for acceptance.', 409, 'LISTING_NOT_OPEN');
      const existingTransfer = await Transfer.findOne({ where: { parcelId: listing.parcelId, status: 'pending' }, transaction, lock: transaction.LOCK.UPDATE });
      if (existingTransfer) throw new AppError('A registry transfer is already pending for this parcel.', 409, 'TRANSFER_PENDING');
      await event(offer.id, req.user.id, 'accepted', { note: body.message || null }, transaction);
      const transfer = await Transfer.create({ parcelId: listing.parcelId, fromOwnerId: offer.sellerId, toOwnerId: offer.buyerId, initiatedBy: req.user.id, status: 'pending', notes: `Marketplace offer ${offer.id} accepted. Registrar review and all statutory checks remain required.`, salePriceKes: offer.amountKes }, { transaction });
      const sale = await MarketplaceSaleCase.create({ listingId: listing.id, acceptedOfferId: offer.id, transferId: transfer.id, buyerId: offer.buyerId, sellerId: offer.sellerId, agreedPriceKes: offer.amountKes, status: 'agreement' }, { transaction });
      await saleEvent(sale.id, req.user.id, 'offer_accepted', null, sale.status, body.message, transaction);
      listing.status = 'under_offer';
      await listing.save({ transaction });
      const otherOffers = await MarketplaceOffer.findAll({ where: { listingId: listing.id, id: { [Op.ne]: offer.id } }, transaction, lock: transaction.LOCK.UPDATE, limit: 500 });
      for (const otherOffer of otherOffers) {
        const otherLatest = await latestOfferEvent(otherOffer.id, transaction);
        if (otherLatest?.action === 'submitted') await event(otherOffer.id, req.user.id, 'rejected', { note: 'Another offer was accepted and this listing is now under offer.' }, transaction);
      }
      await event(offer.id, req.user.id, 'deal_created', {}, transaction);
      await recordAuditRequired(req, { action: 'marketplace.offer.accept', entityType: 'marketplace_sale_case', entityId: sale.id, metadata: { offerId: offer.id, transferId: transfer.id, amountKes: offer.amountKes } }, transaction);
      return { offer, sale, notifyUserId: offer.proposerId, accepted: true };
    }
    await event(offer.id, req.user.id, body.action === 'reject' ? 'rejected' : 'withdrawn', { note: body.message || null }, transaction);
    await recordAuditRequired(req, { action: `marketplace.offer.${body.action}`, entityType: 'marketplace_offer', entityId: offer.id, metadata: { note: body.message || null } }, transaction);
    return { offer, notifyUserId: body.action === 'reject' ? offer.proposerId : offer.recipientId, accepted: false };
  });
  if (result.expired) throw new AppError('This offer has expired and is now closed.', 409, 'OFFER_EXPIRED');
  if (result.notifyUserId) await notify(result.notifyUserId, { type: 'marketplace', title: result.accepted ? 'Offer accepted' : 'Offer updated', body: result.accepted ? 'The parties can continue the documented due-diligence and registry process.' : `Your offer received a ${body.action} response.` });
  return sendSuccess(res, { data: result.accepted ? result.sale : result.offer, statusCode: result.accepted ? 201 : 200, message: result.accepted ? 'Offer accepted. A sale case and registry transfer were opened; ownership has not changed.' : `Offer ${body.action === 'counter' ? 'countered' : body.action === 'reject' ? 'rejected' : 'withdrawn'}.` });
}));

router.get('/sales', asyncHandler(async (req, res) => {
  const where = isStaff(req.user.role) ? {} : { [Op.or]: [{ buyerId: req.user.id }, { sellerId: req.user.id }] };
  const rows = await MarketplaceSaleCase.findAll({ where, include: [
    { model: MarketplaceListing, as: 'listing', include: [{ model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county', 'subCounty', 'areaHectares', 'tenure', 'landUse'] }] },
    { model: Transfer, as: 'transfer', attributes: ['id', 'status', 'boardConsentRequired', 'boardConsentStatus', 'salePriceKes'] },
    { model: MarketplaceSaleCaseEvent, as: 'events' },
  ], order: [['updatedAt', 'DESC']], limit: 100 });
  return sendSuccess(res, { data: rows, message: 'Marketplace sale cases' });
}));

router.post('/sales/:id/action', asyncHandler(async (req, res) => {
  const body = parse(z.object({ action: z.enum(['start_due_diligence', 'finish_due_diligence', 'documents_ready', 'assess_consent', 'file_transfer', 'dispute', 'request_cancellation', 'confirm_cancellation', 'decline_cancellation', 'resolve_dispute']), decision: z.enum(['required', 'not_required']).optional(), resolution: z.enum(['resume', 'cancel']).optional(), note: z.string().trim().min(10).max(2000).optional() }).strict(), req.body);
  const sale = await MarketplaceSaleCase.sequelize.transaction(async (transaction) => {
    const row = await MarketplaceSaleCase.findByPk(idSchema.parse(req.params.id), { transaction, lock: transaction.LOCK.UPDATE, include: [{ model: Transfer, as: 'transfer' }] });
    if (!row) throw new AppError('Sale case not found.', 404, 'SALE_CASE_NOT_FOUND');
    if (!isParty(row, req.user.id) && !isStaff(req.user.role)) throw new AppError('Only a sale participant or authorized registry reviewer can access this case.', 403, 'FORBIDDEN');
    const from = row.status;
    let action = body.action;
    if (body.action === 'start_due_diligence') {
      if (!isParty(row, req.user.id) || from !== 'agreement') throw new AppError('Only a party can start due diligence on an agreed sale.', 409, 'SALE_STAGE_INVALID');
      row.status = 'due_diligence';
    } else if (body.action === 'finish_due_diligence') {
      if (!isParty(row, req.user.id) || from !== 'due_diligence' || (body.note || '').length < 30) throw new AppError('Add a meaningful due-diligence note before proceeding.', 409, 'DUE_DILIGENCE_NOTE_REQUIRED');
      row.status = 'documents';
    } else if (body.action === 'documents_ready') {
      if (!isParty(row, req.user.id) || from !== 'documents') throw new AppError('The sale is not at the document stage.', 409, 'SALE_STAGE_INVALID');
      const categories = await Document.findAll({ where: { transferId: row.transferId, isCurrent: true }, attributes: ['category'], transaction });
      const present = new Set(categories.map((doc) => doc.category));
      const missing = ['title', 'sale_agreement', 'transfer_instrument'].filter((category) => !present.has(category));
      if (missing.length) throw new AppError(`Upload current documents for: ${missing.join(', ')}.`, 409, 'SALE_DOCUMENTS_INCOMPLETE');
      row.status = 'consent_check';
    } else if (body.action === 'assess_consent') {
      if (!isStaff(req.user.role) || from !== 'consent_check' || !body.decision || (body.note || '').length < 20) throw new AppError('A registrar must record whether consent applies and cite the basis.', 409, 'CONSENT_ASSESSMENT_REQUIRED');
      row.consentApplicability = body.decision;
      row.consentReason = body.note;
      row.status = body.decision === 'required' ? 'consent_pending' : 'consent_not_required';
      action = 'consent_applicability_recorded';
    } else if (body.action === 'file_transfer') {
      if (!isParty(row, req.user.id) || !['consent_not_required', 'consent_approved'].includes(from)) throw new AppError('The sale cannot be filed until required consent is recorded.', 409, 'CONSENT_NOT_COMPLETE');
      if (!row.transferId || row.transfer?.status !== 'pending') throw new AppError('The linked registry transfer is unavailable.', 409, 'TRANSFER_NOT_PENDING');
      if (row.consentApplicability === 'required' && row.transfer.boardConsentStatus !== 'granted') throw new AppError('The applicable Land Control Board has not recorded consent yet.', 409, 'BOARD_CONSENT_REQUIRED');
      row.status = 'transfer_filed';
    } else if (body.action === 'dispute') {
      if (!isParty(row, req.user.id) || ['completed', 'cancelled'].includes(from) || (body.note || '').length < 20) throw new AppError('Describe the concern before raising a dispute.', 409, 'DISPUTE_REASON_REQUIRED');
      row.status = 'disputed';
    } else if (body.action === 'request_cancellation') {
      if (!isParty(row, req.user.id) || ['completed', 'cancelled', 'transfer_filed', 'registry_review', 'disputed'].includes(from) || (body.note || '').length < 20) throw new AppError('Cancellation requires a reason and is unavailable after filing the registry transfer.', 409, 'SALE_NOT_CANCELLABLE');
      const latest = await MarketplaceSaleCaseEvent.findOne({ where: { saleCaseId: row.id, action: { [Op.in]: ['cancellation_requested', 'cancellation_declined', 'cancellation_confirmed'] } }, order: [['createdAt', 'DESC'], ['id', 'DESC']], transaction });
      if (latest?.action === 'cancellation_requested') throw new AppError(String(latest.actorId) === String(req.user.id) ? 'The other party must confirm or decline your cancellation request.' : 'Respond to the other party’s pending cancellation request first.', 409, 'CANCELLATION_ALREADY_REQUESTED');
      await saleEvent(row.id, req.user.id, 'cancellation_requested', from, from, body.note, transaction);
      await recordAuditRequired(req, { action: 'marketplace.sale.cancellation_request', entityType: 'marketplace_sale_case', entityId: row.id, metadata: { reason: body.note } }, transaction);
    } else if (body.action === 'confirm_cancellation') {
      if (!isParty(row, req.user.id) || ['completed', 'cancelled', 'transfer_filed', 'registry_review', 'disputed'].includes(from)) throw new AppError('This sale can no longer be cancelled by the parties.', 409, 'SALE_NOT_CANCELLABLE');
      const request = await MarketplaceSaleCaseEvent.findOne({ where: { saleCaseId: row.id, action: { [Op.in]: ['cancellation_requested', 'cancellation_declined', 'cancellation_confirmed'] } }, order: [['createdAt', 'DESC'], ['id', 'DESC']], transaction });
      if (!request || request.action !== 'cancellation_requested' || String(request.actorId) === String(req.user.id)) throw new AppError('A pending cancellation request from the other party is required.', 409, 'OTHER_PARTY_CONFIRMATION_REQUIRED');
      if (!row.transfer || row.transfer.status !== 'pending') throw new AppError('The linked registry transfer is no longer pending.', 409, 'TRANSFER_CLOSED');
      row.status = 'cancelled';
      row.transfer.status = 'cancelled';
      row.transfer.notes = `Sale cancelled by mutual agreement. ${body.note || ''}`.trim();
      await row.transfer.save({ transaction });
      await row.save({ transaction });
      await MarketplaceListing.update({ status: 'published' }, { where: { id: row.listingId }, transaction });
      await LandParcel.update({ marketplaceStatus: 'published' }, { where: { id: row.transfer.parcelId, verificationStatus: 'verified', status: 'active' }, transaction });
      const application = await BoardApplication.findOne({ where: { transferId: row.transferId, status: { [Op.in]: ['submitted', 'under_review', 'information_required'] } }, transaction, lock: transaction.LOCK.UPDATE });
      if (application) {
        application.status = 'withdrawn';
        application.decisionReason = 'Marketplace sale mutually cancelled.';
        await application.save({ transaction });
        await recordAuditRequired(req, { action: 'land_control_board.application.withdrawn', entityType: 'board_application', entityId: application.id, metadata: { saleCaseId: row.id } }, transaction);
      }
      await saleEvent(row.id, req.user.id, 'cancellation_confirmed', from, row.status, body.note, transaction);
      await recordAuditRequired(req, { action: 'marketplace.sale.cancelled', entityType: 'marketplace_sale_case', entityId: row.id, metadata: { confirmedBy: req.user.id, requestedBy: request.actorId } }, transaction);
    } else if (body.action === 'decline_cancellation') {
      if (!isParty(row, req.user.id) || ['completed', 'cancelled', 'transfer_filed', 'registry_review', 'disputed'].includes(from)) throw new AppError('This sale no longer accepts party cancellation decisions.', 409, 'SALE_NOT_CANCELLABLE');
      const request = await MarketplaceSaleCaseEvent.findOne({ where: { saleCaseId: row.id, action: { [Op.in]: ['cancellation_requested', 'cancellation_declined', 'cancellation_confirmed'] } }, order: [['createdAt', 'DESC'], ['id', 'DESC']], transaction });
      if (!request || request.action !== 'cancellation_requested' || String(request.actorId) === String(req.user.id) || (body.note || '').length < 10) throw new AppError('A pending request from the other party and a short reason are required.', 409, 'OTHER_PARTY_CONFIRMATION_REQUIRED');
      action = 'cancellation_declined';
    } else if (body.action === 'resolve_dispute') {
      if (!isStaff(req.user.role) || from !== 'disputed' || !body.resolution || (body.note || '').length < 20) throw new AppError('A registry reviewer must record a reason and choose whether to resume or cancel the case.', 409, 'DISPUTE_RESOLUTION_REQUIRED');
      const dispute = await MarketplaceSaleCaseEvent.findOne({ where: { saleCaseId: row.id, action: 'dispute' }, order: [['createdAt', 'DESC'], ['id', 'DESC']], transaction });
      if (body.resolution === 'resume') {
        if (!dispute?.fromStatus || ['completed', 'cancelled', 'disputed'].includes(dispute.fromStatus)) throw new AppError('The previous workflow stage is unavailable for resumption.', 409, 'DISPUTE_STAGE_UNAVAILABLE');
        row.status = dispute.fromStatus;
      } else {
        if (row.transfer && row.transfer.status !== 'pending') throw new AppError('The registry transfer is no longer pending and cannot be cancelled by this workflow.', 409, 'TRANSFER_CLOSED');
        if (row.transfer) { row.transfer.status = 'cancelled'; row.transfer.notes = `Sale case cancelled after review: ${body.note}`; await row.transfer.save({ transaction }); }
        row.status = 'cancelled';
        await MarketplaceListing.update({ status: 'published' }, { where: { id: row.listingId }, transaction });
        if (row.transfer) await LandParcel.update({ marketplaceStatus: 'published' }, { where: { id: row.transfer.parcelId, verificationStatus: 'verified', status: 'active' }, transaction });
        const application = await BoardApplication.findOne({ where: { transferId: row.transferId, status: { [Op.in]: ['submitted', 'under_review', 'information_required'] } }, transaction, lock: transaction.LOCK.UPDATE });
        if (application) {
          application.status = 'withdrawn';
          application.decisionReason = `Marketplace sale cancelled after dispute review: ${body.note}`;
          await application.save({ transaction });
          await recordAuditRequired(req, { action: 'land_control_board.application.withdrawn', entityType: 'board_application', entityId: application.id, metadata: { saleCaseId: row.id, reason: body.note } }, transaction);
        }
      }
      action = `dispute_resolved_${body.resolution}`;
    }
    if (!['request_cancellation', 'confirm_cancellation'].includes(body.action)) {
      await row.save({ transaction });
      await saleEvent(row.id, req.user.id, action, from, row.status, body.note, transaction);
      await recordAuditRequired(req, { action: `marketplace.sale.${action}`, entityType: 'marketplace_sale_case', entityId: row.id, metadata: { fromStatus: from, toStatus: row.status, note: body.note || null, consentApplicability: row.consentApplicability } }, transaction);
    }
    return row;
  });
  await Promise.all([sale.buyerId, sale.sellerId].map((userId) => notify(userId, { type: 'marketplace', title: 'Sale case updated', body: `Sale case #${sale.id} moved to ${sale.status.replaceAll('_', ' ')}.` })));
  return sendSuccess(res, { data: sale, message: `Sale case moved to ${sale.status.replaceAll('_', ' ')}.` });
}));

router.get('/valuations', asyncHandler(async (req, res) => {
  const parcelId = req.query.parcelId ? idSchema.parse(req.query.parcelId) : null;
  const parcel = parcelId ? await LandParcel.findByPk(parcelId) : null;
  if (parcelId && !parcel) throw new AppError('Parcel not found.', 404, 'PARCEL_NOT_FOUND');
  const owner = parcelId && await Ownership.findOne({ where: { parcelId, ownerId: req.user.id, isCurrent: true } });
  const allowed = isStaff(req.user.role) || req.user.role === 'registered_valuer' || Boolean(owner);
  if (!allowed) throw new AppError('You do not have access to valuation records for this parcel.', 403, 'FORBIDDEN');
  const ownedIds = !parcelId && !isStaff(req.user.role) && req.user.role !== 'registered_valuer'
    ? (await Ownership.findAll({ where: { ownerId: req.user.id, isCurrent: true }, attributes: ['parcelId'] })).map((row) => row.parcelId)
    : null;
  const rows = await ParcelValuation.findAll({ where: { ...(parcelId ? { parcelId } : ownedIds ? { parcelId: { [Op.in]: ownedIds } } : {}), ...(req.user.role === 'registered_valuer' ? { submittedBy: req.user.id } : {}) }, include: [{ model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county', 'areaHectares'] }], order: [['effectiveDate', 'DESC']], limit: 100 });
  return sendSuccess(res, { data: rows, message: 'Parcel valuations' });
}));

router.post('/valuations', asyncHandler(async (req, res) => {
  const body = parse(z.object({ parcelId: idSchema, valueKes: z.coerce.number().positive().max(1000000000000), method: z.enum(['registered_appraisal', 'comparable_sales', 'administrative', 'owner_estimate']), source: z.string().trim().min(5).max(255), valuerReference: z.string().trim().min(3).max(160).optional(), confidence: z.enum(['low', 'medium', 'high']).default('medium'), effectiveDate: z.string().date(), notes: z.string().trim().max(2000).optional(), reportDocumentId: idSchema.optional() }).strict(), req.body);
  const owner = await Ownership.findOne({ where: { parcelId: body.parcelId, ownerId: req.user.id, isCurrent: true } });
  if (body.method === 'owner_estimate' && !owner) throw new AppError('Only a current owner may submit an owner estimate.', 403, 'OWNER_REQUIRED');
  if (body.method === 'registered_appraisal' && (req.user.role !== 'registered_valuer' || !body.valuerReference)) throw new AppError('A recorded registered valuer appointment and professional reference are required.', 403, 'REGISTERED_VALUER_REQUIRED');
  if (body.method === 'comparable_sales' && !['registered_valuer', 'registrar'].includes(req.user.role)) throw new AppError('Comparable-sales valuations must be prepared by an appointed valuer or registrar.', 403, 'VALUER_REQUIRED');
  if (body.method === 'administrative' && !['registrar', 'super_administrator'].includes(req.user.role)) throw new AppError('Administrative valuation records require registry authority.', 403, 'REGISTRAR_REQUIRED');
  const created = await ParcelValuation.sequelize.transaction(async (transaction) => {
    const parcel = await LandParcel.findByPk(body.parcelId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!parcel || parcel.verificationStatus !== 'verified') throw new AppError('Valuation records require a registry-verified parcel.', 409, 'PARCEL_NOT_VERIFIED');
    if (body.reportDocumentId) {
      const doc = await Document.findOne({ where: { id: body.reportDocumentId, parcelId: parcel.id, isCurrent: true }, transaction });
      if (!doc) throw new AppError('The appraisal report must be a current document attached to this parcel.', 422, 'VALUATION_REPORT_INVALID');
    }
    const row = await ParcelValuation.create({ ...body, submittedBy: req.user.id, status: 'submitted' }, { transaction });
    await recordAuditRequired(req, { action: 'valuation.submit', entityType: 'parcel_valuation', entityId: row.id, metadata: { parcelId: parcel.id, method: row.method, valueKes: row.valueKes, source: row.source } }, transaction);
    return row;
  });
  return sendSuccess(res, { data: created, statusCode: 201, message: 'Valuation submitted for review. It is not treated as official until approved by registry review.' });
}));

router.post('/valuations/:id/review', authorizeRoles(...STAFF_REVIEWERS), asyncHandler(async (req, res) => {
  const body = parse(z.object({ decision: z.enum(['approve', 'reject']), notes: z.string().trim().min(10).max(2000) }).strict(), req.body);
  const row = await ParcelValuation.sequelize.transaction(async (transaction) => {
    const valuation = await ParcelValuation.findByPk(idSchema.parse(req.params.id), { transaction, lock: transaction.LOCK.UPDATE });
    if (!valuation || valuation.status !== 'submitted') throw new AppError('Valuation is not awaiting review.', 409, 'VALUATION_NOT_REVIEWABLE');
    if (String(valuation.submittedBy) === String(req.user.id)) throw new AppError('A reviewer cannot approve their own valuation.', 403, 'SELF_REVIEW_FORBIDDEN');
    if (valuation.method === 'owner_estimate' && body.decision === 'approve') throw new AppError('Owner-submitted estimates are not accepted as reviewed appraisals.', 409, 'OWNER_ESTIMATE_NOT_APPROVABLE');
    valuation.status = body.decision === 'approve' ? 'approved' : 'rejected';
    valuation.reviewedBy = req.user.id;
    valuation.notes = [valuation.notes, `Review ${body.decision}: ${body.notes}`].filter(Boolean).join('\n');
    if (body.decision === 'approve') await ParcelValuation.update({ status: 'superseded' }, { where: { parcelId: valuation.parcelId, status: 'approved', id: { [Op.ne]: valuation.id } }, transaction });
    await valuation.save({ transaction });
    await recordAuditRequired(req, { action: `valuation.${body.decision}`, entityType: 'parcel_valuation', entityId: valuation.id, metadata: { parcelId: valuation.parcelId, reviewNotes: body.notes } }, transaction);
    return valuation;
  });
  return sendSuccess(res, { data: row, message: `Valuation ${row.status}.` });
}));

router.get('/wallet', asyncHandler(async (req, res) => {
  const holdings = await Ownership.findAll({ where: { ownerId: req.user.id, isCurrent: true }, include: [{ model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county', 'subCounty', 'areaHectares', 'sizeValue', 'sizeUnit', 'tenure', 'verificationStatus', 'status', 'marketplaceStatus'], include: [{ model: ParcelValuation, as: 'valuations', required: false, where: { status: 'approved' }, limit: 1, order: [['effectiveDate', 'DESC']] }] }], order: [['acquiredAt', 'DESC']] });
  const sales = await MarketplaceSaleCase.findAll({ where: { [Op.or]: [{ buyerId: req.user.id }, { sellerId: req.user.id }] }, include: [{ model: MarketplaceListing, as: 'listing', include: [{ model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county'] }] }], order: [['updatedAt', 'DESC']], limit: 100 });
  const valuationFor = (parcel) => parcel?.valuations?.[0] ? Number(parcel.valuations[0].valueKes) : null;
  const knownCost = holdings.filter((row) => row.acquisitionPriceKes != null).reduce((sum, row) => sum + Number(row.acquisitionPriceKes), 0);
  const knownValue = holdings.map((row) => valuationFor(row.parcel)).filter((value) => value != null).reduce((sum, value) => sum + value, 0);
  const unknownValueCount = holdings.filter((row) => valuationFor(row.parcel) == null).length;
  const realizedSales = sales.filter((row) => String(row.sellerId) === String(req.user.id) && row.status === 'completed');
  const historical = realizedSales.length ? await Ownership.findAll({ where: { ownerId: req.user.id, isCurrent: false, parcelId: { [Op.in]: realizedSales.map((sale) => sale.listing?.parcel?.id).filter(Boolean) } }, order: [['endedAt', 'DESC']] }) : [];
  const gains = realizedSales.map((sale) => {
    const acquisition = historical.find((row) => String(row.parcelId) === String(sale.listing?.parcel?.id));
    const cost = acquisition?.acquisitionPriceKes == null ? null : Number(acquisition.acquisitionPriceKes);
    return { saleCaseId: sale.id, parcelNumber: sale.listing?.parcel?.parcelNumber, salePriceKes: Number(sale.agreedPriceKes), acquisitionCostKes: cost, realizedChangeKes: cost == null ? null : Number(sale.agreedPriceKes) - cost };
  });
  const unrealizedKnown = holdings.filter((row) => row.acquisitionPriceKes != null && valuationFor(row.parcel) != null);
  const realizedKnown = gains.filter((row) => row.realizedChangeKes != null);
  return sendSuccess(res, { data: { holdings: holdings.map((row) => ({ ...row.toJSON(), latestApprovedValueKes: valuationFor(row.parcel) })), saleCases: sales, summary: { parcelsHeld: holdings.length, knownAcquisitionCostKes: knownCost, currentApprovedValueKes: knownValue, unrealizedValueChangeKes: unrealizedKnown.length ? unrealizedKnown.reduce((sum, row) => sum + valuationFor(row.parcel) - Number(row.acquisitionPriceKes), 0) : null, parcelsWithoutApprovedValuation: unknownValueCount, realizedSales: gains, realizedChangeKnownKes: realizedKnown.reduce((sum, row) => sum + row.realizedChangeKes, 0), salesWithoutKnownCost: gains.length - realizedKnown.length, note: 'Values use only recorded acquisition prices and approved valuations. Unvalued holdings are excluded; this portfolio is not a title certificate or investment advice.' } }, message: 'Land portfolio' });
}));

router.get('/wallet/report.csv', asyncHandler(async (req, res) => {
  const holdings = await Ownership.findAll({ where: { ownerId: req.user.id, isCurrent: true }, include: [{ model: LandParcel, as: 'parcel', attributes: ['parcelNumber', 'county', 'areaHectares', 'tenure', 'verificationStatus'] }], order: [['acquiredAt', 'DESC']] });
  const csvCell = (value) => `"${String(value ?? '').replaceAll('"', '""').replace(/^([=+@-])/, "'$1")}"`;
  const rows = [['Parcel reference', 'County', 'Area hectares', 'Tenure', 'Verification', 'Acquisition price KES', 'Acquired at'], ...holdings.map((item) => [item.parcel?.parcelNumber, item.parcel?.county, item.parcel?.areaHectares, item.parcel?.tenure, item.parcel?.verificationStatus, item.acquisitionPriceKes, item.acquiredAt].map(csvCell))];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="land-portfolio.csv"');
  return res.send(`\uFEFF${rows.map((row) => row.map((cell) => typeof cell === 'string' ? cell : csvCell(cell)).join(',')).join('\r\n')}`);
}));

export default router;
