import { Router } from 'express';
import { Op } from 'sequelize';
import { z } from 'zod';

import { authenticate } from '../../middleware/authenticate.js';
import { authorize, ROLE_PERMISSIONS } from '../../middleware/authorize.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { AppError, sendSuccess } from '../../utils/responseHandler.js';
import { User, LandParcel, Ownership, Registration, Transfer, Document, SurveyRequest } from '../../models/index.js';
import { recordAuditRequired, notify } from '../../services/audit.service.js';
import { enqueueBlockchainEvent, computeRegistryRecordReference, EVENT_TYPE } from '../../services/blockchain.service.js';
import { isValidCadastralGeometry } from '../../utils/cadastral-geometry.js';

const router = Router();
router.use(['/parcels', '/registrations', '/transfers'], authenticate);

const hasPermission = (user, permission) => {
  const perms = ROLE_PERMISSIONS[user?.role] || [];
  return perms.includes('*') || perms.includes(permission);
};

const parseId = (value, label = 'id') => {
  const id = Number.parseInt(value, 10);
  if (!Number.isInteger(id) || id <= 0) throw new AppError(`Invalid ${label}`, 422, 'VALIDATION_ERROR');
  return id;
};

const validCoordinatePair = (latitude, longitude) => {
  if (latitude == null || longitude == null || String(latitude).trim() === '' || String(longitude).trim() === '') return false;
  const lat = Number(latitude);
  const lon = Number(longitude);
  return Number.isFinite(lat) && lat >= -90 && lat <= 90 && Number.isFinite(lon) && lon >= -180 && lon <= 180;
};

const REGISTRATION_STAGES = ['document_review', 'ownership_verification', 'parcel_verification', 'interests_review', 'decision'];
const registrationReviewSchema = z.object({
  decision: z.enum(['start_review', 'advance_stage', 'request_information', 'flag', 'clear_flag', 'approve', 'reject']),
  stage: z.enum(REGISTRATION_STAGES).optional(),
  notes: z.string().trim().min(3).max(2000).optional(),
  informationRequest: z.string().trim().min(5).max(3000).optional(),
}).strict();
const registrationResponseSchema = z.object({ response: z.string().trim().min(10).max(3000) }).strict();

function parseRequestBody(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AppError('Request validation failed', 422, 'VALIDATION_ERROR', result.error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    })));
  }
  return result.data;
}

const isOwner = async (userId, parcelId) =>
  (await Ownership.count({ where: { parcelId, ownerId: userId, isCurrent: true } })) > 0;

async function blockchainPayload(parcelId, { entityType, entityId, eventType }, { transaction } = {}) {
  const [parcel, document] = await Promise.all([
    LandParcel.findByPk(parcelId, { transaction, attributes: ['id', 'parcelNumber'] }),
    Document.findOne({
      where: { parcelId, isCurrent: true },
      order: [['version', 'DESC']],
      transaction,
      attributes: ['sha256'],
    }),
  ]);
  // The registry record reference anchors the approved off-chain registry record
  // (registration or transfer). It is NOT a legal owner; the database remains
  // the source of truth for ownership.
  const registryRecordReference = computeRegistryRecordReference(entityType, entityId);
  return {
    parcelId,
    parcelNumber: parcel?.parcelNumber ?? null,
    registryRecordReference,
    eventType,
    documentHash: document?.sha256 ?? null,
  };
}

async function assertCanReadParcel(user, parcelId) {
  if (hasPermission(user, 'land:read')) return;
  if (user.role === 'surveyor' && await SurveyRequest.count({ where: { parcelId, assignedSurveyorId: user.id } })) return;
  if (!(await isOwner(user.id, parcelId))) {
    throw new AppError('You do not have access to this parcel', 403, 'FORBIDDEN');
  }
}

// ---- Parcels ------------------------------------------------------------

router.get(
  '/parcels/search',
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || '').trim().toUpperCase();
    if (!q) throw new AppError('Query parameter "q" is required', 422, 'VALIDATION_ERROR');
    if (q.length > 80) throw new AppError('Parcel number is too long', 422, 'VALIDATION_ERROR');
    const match = await LandParcel.findOne({ where: { parcelNumber: q }, attributes: ['id'] });
    if (!match) return sendSuccess(res, { data: null, message: 'Parcel not found' });
    const buyerCapable = req.user.role === 'user' && ['buyer', 'buyer_seller', 'investor'].includes(req.user.accountType);
    if (buyerCapable && !(await isOwner(req.user.id, match.id))) {
      const summary = await LandParcel.findByPk(match.id, {
        attributes: ['id', 'parcelNumber', 'county', 'location', 'areaHectares', 'block', 'latitude', 'longitude', 'status', 'createdAt', 'updatedAt'],
      });
      return sendSuccess(res, {
        data: { ...summary.get({ plain: true }), ownerships: [], documents: [], limitedBuyerView: true },
        message: 'Limited registry summary. Obtain an official search for verified ownership and document details.',
      });
    }
    await assertCanReadParcel(req.user, match.id);
    if (req.user.role === 'surveyor') {
      const parcel = await LandParcel.findByPk(match.id);
      return sendSuccess(res, { data: parcel, message: 'Parcel survey reference' });
    }
    const parcel = await LandParcel.findOne({
      where: { parcelNumber: q },
      include: [
        {
          model: Ownership,
          as: 'ownerships',
          where: { isCurrent: true },
          required: false,
          include: [{ model: User, as: 'owner', attributes: req.user.role === 'user' ? ['id', 'fullName'] : ['id', 'fullName', 'email'] }],
        },
        {
          model: Document,
          as: 'documents',
          attributes: ['id', 'originalName', 'mimeType', 'sha256', 'version', 'isCurrent', 'createdAt'],
        },
      ],
    });
    return sendSuccess(res, { data: parcel, message: parcel ? 'Parcel found' : 'Parcel not found' });
  })
);

router.get(
  '/parcels',
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const where = {};
    if (req.query.status) where.status = String(req.query.status);
    if (req.query.county) where.county = String(req.query.county);

    if (!hasPermission(req.user, 'land:read')) {
      const owned = await Ownership.findAll({ where: { ownerId: req.user.id, isCurrent: true }, attributes: ['parcelId'] });
      const assignedSurveys = req.user.role === 'surveyor'
        ? await SurveyRequest.findAll({ where: { assignedSurveyorId: req.user.id }, attributes: ['parcelId'] })
        : [];
      const ids = [...new Set([...owned, ...assignedSurveys].map((row) => String(row.parcelId)))];
      if (ids.length === 0) return sendSuccess(res, { data: [], meta: { page, limit, total: 0, totalPages: 0 }, message: 'Parcels' });
      where.id = { [Op.in]: ids };
    }

    const { count, rows } = await LandParcel.findAndCountAll({
      where,
      limit,
      offset: (page - 1) * limit,
      order: [['createdAt', 'DESC']],
    });
    return sendSuccess(res, { data: rows, meta: { page, limit, total: count, totalPages: Math.ceil(count / limit) }, message: 'Parcels' });
  })
);

router.get('/parcels/geospatial', asyncHandler(async (req, res) => {
  const limit = Math.min(300, Math.max(1, Number.parseInt(req.query.limit, 10) || 150));
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const clauses = [{ [Op.or]: [
    { [Op.and]: [{ latitude: { [Op.ne]: null } }, { longitude: { [Op.ne]: null } }] },
    { officialCadastralGeometry: { [Op.ne]: null } },
    { surveyInformation: { [Op.ne]: null } },
  ] }];
  for (const [queryKey, field] of [
    ['county', 'county'], ['subCounty', 'subCounty'], ['locality', 'locality'],
    ['landControlArea', 'landControlArea'], ['landUse', 'landUse'],
  ]) {
    const value = String(req.query[queryKey] || '').trim();
    if (value) clauses.push({ [field]: { [Op.iLike]: `%${value}%` } });
  }
  const search = String(req.query.q || '').trim();
  if (search) {
    if (search.length > 100) throw new AppError('GIS search is too long.', 422, 'VALIDATION_ERROR');
    clauses.push({ [Op.or]: ['parcelNumber', 'cadastralReference', 'block', 'location', 'locality'].map((field) => ({ [field]: { [Op.iLike]: `%${search}%` } })) });
  }

  if (!hasPermission(req.user, 'land:read') && req.user.role === 'surveyor') {
    const assigned = await SurveyRequest.findAll({ where: { assignedSurveyorId: req.user.id }, attributes: ['parcelId'] });
    const parcelIds = [...new Set(assigned.map((row) => String(row.parcelId)))];
    if (!parcelIds.length) return sendSuccess(res, { data: [], meta: { page, limit, total: 0, totalPages: 0 }, message: 'Geospatial parcel records' });
    clauses.push({ id: { [Op.in]: parcelIds } });
  }

  const { count, rows } = await LandParcel.findAndCountAll({
    where: { [Op.and]: clauses },
    attributes: [
      'id', 'parcelNumber', 'county', 'subCounty', 'locality', 'landControlArea', 'block', 'location',
      'areaHectares', 'landUse', 'cadastralReference', 'latitude', 'longitude', 'locationSource',
      'officialCadastralGeometry', 'officialCadastralSource', 'officialCadastralDocumentId', 'surveyInformation', 'status',
    ],
    include: [{ model: Document, as: 'officialCadastralDocument', attributes: ['id', 'parcelId', 'category', 'isCurrent'], required: false }],
    limit,
    offset: (page - 1) * limit,
    order: [['parcelNumber', 'ASC']],
  });
  const data = rows.map((record) => {
    const parcel = record.get({ plain: true });
    const sourceDocument = parcel.officialCadastralDocument;
    const hasCitedOfficialSource = Boolean(
      parcel.officialCadastralSource
      && String(sourceDocument?.parcelId) === String(parcel.id)
      && sourceDocument?.isCurrent
      && sourceDocument.category === 'survey_plan'
    );
    const officialCadastralGeometry = hasCitedOfficialSource && isValidCadastralGeometry(parcel.officialCadastralGeometry)
      ? parcel.officialCadastralGeometry
      : null;
    const survey = parcel.surveyInformation?.status === 'completed' ? parcel.surveyInformation.surveyData : null;
    const surveyGeometry = isValidCadastralGeometry(survey?.boundaryGeoJson) ? survey.boundaryGeoJson : null;
    const hasLocation = validCoordinatePair(parcel.latitude, parcel.longitude);
    const surveyPoint = survey?.coordinates && validCoordinatePair(survey.coordinates.latitude, survey.coordinates.longitude)
      ? { latitude: Number(survey.coordinates.latitude), longitude: Number(survey.coordinates.longitude) }
      : null;
    return {
      id: parcel.id,
      parcelNumber: parcel.parcelNumber,
      county: parcel.county,
      subCounty: parcel.subCounty,
      locality: parcel.locality,
      landControlArea: parcel.landControlArea,
      block: parcel.block,
      location: parcel.location,
      areaHectares: parcel.areaHectares,
      landUse: parcel.landUse,
      cadastralReference: parcel.cadastralReference,
      latitude: hasLocation ? parcel.latitude : null,
      longitude: hasLocation ? parcel.longitude : null,
      locationSource: hasLocation
        ? parcel.locationSource === 'official_cadastral' && !hasCitedOfficialSource ? 'source_unverified' : parcel.locationSource
        : null,
      officialCadastralGeometry,
      officialCadastralSource: (officialCadastralGeometry || (parcel.locationSource === 'official_cadastral' && hasCitedOfficialSource)) ? parcel.officialCadastralSource : null,
      surveyGeometry,
      surveyPoint,
      surveyAreaHectares: survey?.areaHectares ?? null,
      surveyPlanReference: survey?.surveyPlanReference ?? null,
      status: parcel.status,
    };
  }).filter((parcel) => (parcel.latitude != null && parcel.longitude != null) || parcel.officialCadastralGeometry || parcel.surveyGeometry || parcel.surveyPoint);
  return sendSuccess(res, { data, meta: { page, limit, total: count, totalPages: Math.ceil(count / limit) }, message: 'Geospatial parcel records' });
}));

router.get(
  '/parcels/:id',
  asyncHandler(async (req, res) => {
    const parcel = await LandParcel.findByPk(parseId(req.params.id), {
      include: req.user.role === 'surveyor' ? [] : [
        { model: Ownership, as: 'ownerships', where: { isCurrent: true }, required: false, include: [{ model: User, as: 'owner', attributes: ['id', 'fullName', 'email'] }] },
        { model: Document, as: 'documents', attributes: ['id', 'originalName', 'mimeType', 'sha256', 'version', 'isCurrent', 'createdAt'] },
      ],
    });
    if (!parcel) throw new AppError('Parcel not found', 404, 'PARCEL_NOT_FOUND');
    await assertCanReadParcel(req.user, parcel.id);
    return sendSuccess(res, { data: parcel, message: 'Parcel' });
  })
);

router.get(
  '/parcels/:id/ownerships',
  asyncHandler(async (req, res) => {
    const parcelId = parseId(req.params.id);
    if (req.user.role === 'surveyor') throw new AppError('Surveyor accounts do not have access to proprietor details through the survey workspace.', 403, 'FORBIDDEN');
    await assertCanReadParcel(req.user, parcelId);
    const ownerships = await Ownership.findAll({
      where: { parcelId },
      order: [['isCurrent', 'DESC'], ['createdAt', 'DESC']],
      include: [{ model: User, as: 'owner', attributes: ['id', 'fullName', 'email', 'phone'] }],
    });
    return sendSuccess(res, { data: ownerships, message: 'Ownership history' });
  })
);

router.post(
  '/parcels',
  authorize('land:create'),
  asyncHandler(async (req, res) => {
    const { parcelNumber, county, subCounty, locality, landControlArea, block, location, areaHectares, latitude, longitude, locationSource = 'approximate' } = req.body || {};
    if (!parcelNumber || !county) throw new AppError('parcelNumber and county are required', 422, 'VALIDATION_ERROR');
    if (!['approximate', 'user_submitted'].includes(locationSource)) throw new AppError('New parcel map points must be labelled approximate or user submitted until supported by a cited official cadastral source.', 422, 'INVALID_LOCATION_SOURCE');
    if ((latitude != null || longitude != null) && !validCoordinatePair(latitude, longitude)) throw new AppError('Enter both latitude and longitude using valid decimal coordinates.', 422, 'INVALID_COORDINATES');
    const normalized = String(parcelNumber).trim().toUpperCase();
    const parcel = await LandParcel.sequelize.transaction(async (transaction) => {
      if (await LandParcel.findOne({ where: { parcelNumber: normalized }, transaction, lock: transaction.LOCK.UPDATE })) {
        throw new AppError('A parcel with this number already exists', 409, 'PARCEL_EXISTS');
      }
      const created = await LandParcel.create({
        parcelNumber: normalized,
        county: String(county).trim(),
        subCounty: subCounty ? String(subCounty).trim() : null,
        locality: locality ? String(locality).trim() : null,
        landControlArea: landControlArea ? String(landControlArea).trim() : null,
        block: block ? String(block).trim() : null,
        location: location ? String(location).trim() : null,
        areaHectares: areaHectares ?? null,
        latitude: latitude ?? null,
        longitude: longitude ?? null,
        locationSource,
        registeredBy: req.user.id,
      }, { transaction });
      await recordAuditRequired(req, { action: 'parcel.create', entityType: 'land_parcel', entityId: created.id, metadata: { parcelNumber: created.parcelNumber } }, transaction);
      return created;
    });
    return sendSuccess(res, { data: parcel, statusCode: 201, message: 'Parcel created' });
  })
);

router.patch(
  '/parcels/:id',
  authorize('land:update'),
  asyncHandler(async (req, res) => {
    const parcelId = parseId(req.params.id);
    const scalarFields = [
      'county', 'subCounty', 'locality', 'landControlArea', 'block', 'location', 'areaHectares',
      'latitude', 'longitude', 'locationSource', 'officialCadastralSource', 'officialCadastralDocumentId',
      'tenure', 'landUse', 'classification', 'cadastralReference',
    ];
    const jsonObjectFields = ['cadastralInformation', 'surveyInformation'];
    const geometryFields = ['officialCadastralGeometry'];
    const jsonListFields = ['encumbrances', 'restrictions', 'cautions', 'charges', 'consents'];
    const allowed = new Set([...scalarFields, ...jsonObjectFields, ...geometryFields, ...jsonListFields]);
    const suppliedFields = Object.keys(req.body || {});
    if (!suppliedFields.length || suppliedFields.some((field) => !allowed.has(field))) {
      throw new AppError('Only parcel and examination fields can be updated here. Change parcel status through the freeze/release action.', 422, 'INVALID_PARCEL_UPDATE');
    }
    for (const field of scalarFields) {
      if (req.body[field] === undefined) continue;
      if (field === 'county' && (req.body[field] == null || String(req.body[field]).trim() === '')) {
        throw new AppError('County is required.', 422, 'VALIDATION_ERROR');
      }
      if (field === 'officialCadastralDocumentId') {
        if (req.body[field] === null || req.body[field] === '') {
          req.body[field] = null;
          continue;
        }
        const documentId = Number(req.body[field]);
        if (!Number.isSafeInteger(documentId) || documentId <= 0) throw new AppError('Invalid officialCadastralDocumentId value', 422, 'VALIDATION_ERROR');
        req.body[field] = documentId;
        continue;
      }
      if (field === 'locationSource' && !['official_cadastral', 'approximate', 'user_submitted'].includes(req.body[field])) {
        throw new AppError('Invalid locationSource value', 422, 'VALIDATION_ERROR');
      }
      if (req.body[field] === null || req.body[field] === '') {
        req.body[field] = null;
        continue;
      }
      if (['areaHectares', 'latitude', 'longitude'].includes(field)) {
        const number = Number(req.body[field]);
        if (!Number.isFinite(number) || (field === 'areaHectares' && number <= 0)
          || (field === 'latitude' && (number < -90 || number > 90))
          || (field === 'longitude' && (number < -180 || number > 180))) {
          throw new AppError(`Invalid ${field} value`, 422, 'VALIDATION_ERROR');
        }
        req.body[field] = number;
      } else if (typeof req.body[field] !== 'string' || req.body[field].trim().length > ({ county: 80, subCounty: 80, locality: 120, landControlArea: 120, block: 80, location: 160, officialCadastralSource: 255, tenure: 80, landUse: 120, classification: 120, cadastralReference: 160 }[field] || 160)) {
        throw new AppError(`Invalid ${field} value`, 422, 'VALIDATION_ERROR');
      } else {
        req.body[field] = req.body[field].trim();
      }
    }
    for (const field of jsonObjectFields) {
      const value = req.body[field];
      if (value === undefined || value === null) continue;
      if (typeof value !== 'object' || Array.isArray(value) || JSON.stringify(value).length > 12000) {
        throw new AppError(`${field} must be a JSON object no larger than 12 KB`, 422, 'VALIDATION_ERROR');
      }
    }
    for (const field of geometryFields) {
      const value = req.body[field];
      if (value === undefined || value === null) continue;
      if (!isValidCadastralGeometry(value) || JSON.stringify(value).length > 1_000_000) {
        throw new AppError(`${field} must be a valid GeoJSON Polygon or MultiPolygon with longitude/latitude positions.`, 422, 'VALIDATION_ERROR');
      }
    }
    for (const field of jsonListFields) {
      const value = req.body[field];
      if (value === undefined || value === null) continue;
      if (!Array.isArray(value) || value.length > 40 || value.some((entry) => !['string', 'object'].includes(typeof entry) || JSON.stringify(entry).length > 1000)) {
        throw new AppError(`${field} must be a list of up to 40 concise items`, 422, 'VALIDATION_ERROR');
      }
    }

    const parcel = await LandParcel.sequelize.transaction(async (transaction) => {
      const record = await LandParcel.findByPk(parcelId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!record) throw new AppError('Parcel not found', 404, 'PARCEL_NOT_FOUND');
      const finalGeometry = req.body.officialCadastralGeometry === undefined ? record.officialCadastralGeometry : req.body.officialCadastralGeometry;
      const finalLocationSource = req.body.locationSource === undefined ? record.locationSource : req.body.locationSource;
      const finalSource = req.body.officialCadastralSource === undefined ? record.officialCadastralSource : req.body.officialCadastralSource;
      const finalDocumentId = req.body.officialCadastralDocumentId === undefined ? record.officialCadastralDocumentId : req.body.officialCadastralDocumentId;
      if (finalGeometry || finalLocationSource === 'official_cadastral') {
        const finalLatitude = req.body.latitude === undefined ? record.latitude : req.body.latitude;
        const finalLongitude = req.body.longitude === undefined ? record.longitude : req.body.longitude;
        if ((finalGeometry && finalLocationSource !== 'official_cadastral') || !finalSource || !finalDocumentId
          || (!finalGeometry && (finalLatitude == null || finalLongitude == null))) {
          throw new AppError('Official cadastral data needs a source reference and a current survey-plan document attached to this parcel. Add either a recorded official point or a valid boundary geometry.', 422, 'OFFICIAL_CADASTRAL_SOURCE_REQUIRED');
        }
        const sourceDocument = await Document.findOne({
          where: { id: finalDocumentId, parcelId, category: 'survey_plan', isCurrent: true },
          transaction,
        });
        if (!sourceDocument) throw new AppError('Choose a current survey-plan document attached to this parcel before marking geometry official.', 422, 'OFFICIAL_CADASTRAL_SOURCE_REQUIRED');
      }
      const changes = {};
      for (const field of suppliedFields) {
        const before = record[field];
        const after = req.body[field];
        if (JSON.stringify(before ?? null) !== JSON.stringify(after ?? null)) changes[field] = { before: before ?? null, after: after ?? null };
        record[field] = after;
      }
      await record.save({ transaction });
      if (Object.keys(changes).length) {
        await recordAuditRequired(req, { action: 'parcel.examination.update', entityType: 'land_parcel', entityId: record.id, metadata: { changes } }, transaction);
      }
      return record;
    });
    return sendSuccess(res, { data: parcel, message: 'Parcel examination record updated' });
  })
);

router.post(
  '/parcels/:id/freeze',
  authorize('land:update'),
  asyncHandler(async (req, res) => {
    const frozen = req.body?.frozen !== false;
    const targetStatus = frozen ? 'frozen' : 'active';

    const { parcel, changed } = await LandParcel.sequelize.transaction(async (transaction) => {
      const locked = await LandParcel.findByPk(parseId(req.params.id), {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!locked) throw new AppError('Parcel not found', 404, 'PARCEL_NOT_FOUND');
      if (locked.status === targetStatus) return { parcel: locked, changed: false };

      const fromStatus = locked.status;
      locked.status = targetStatus;
      await locked.save({ transaction });
      await enqueueBlockchainEvent({
        entityType: 'parcel',
        entityId: locked.id,
        action: frozen ? 'freeze' : 'unfreeze',
        payload: { parcelId: locked.id, parcelNumber: locked.parcelNumber },
        transaction,
      });
      await recordAuditRequired(req, {
        action: frozen ? 'parcel.freeze' : 'parcel.unfreeze',
        entityType: 'land_parcel',
        entityId: locked.id,
        metadata: { fromStatus, toStatus: targetStatus, reason: req.body?.reason ?? null },
      }, transaction);
      return { parcel: locked, changed: true };
    });
    return sendSuccess(res, {
      data: parcel,
      message: changed
        ? frozen
          ? 'Parcel frozen'
          : 'Parcel unfrozen'
        : `Parcel is already ${targetStatus}`,
    });
  })
);

// ---- Registrations ------------------------------------------------------

router.post(
  '/registrations',
  authorize('registration:create'),
  asyncHandler(async (req, res) => {
    const parcelId = parseId(req.body?.parcelId, 'parcelId');
    const registration = await Registration.sequelize.transaction(async (transaction) => {
      const parcel = await LandParcel.findByPk(parcelId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!parcel) throw new AppError('Parcel not found', 404, 'PARCEL_NOT_FOUND');
      if (parcel.status === 'frozen' || parcel.status === 'archived') throw new AppError('Parcel is not open for registration', 409, 'PARCEL_NOT_OPEN');
      const existing = await Registration.findOne({ where: { parcelId, applicantId: req.user.id, status: { [Op.in]: ['submitted', 'under_review', 'information_requested'] } }, transaction, lock: transaction.LOCK.UPDATE });
      if (existing) throw new AppError('You already have a pending registration for this parcel', 409, 'REGISTRATION_PENDING');
      const created = await Registration.create({ parcelId, applicantId: req.user.id, status: 'submitted' }, { transaction });
      await recordAuditRequired(req, { action: 'registration.submit', entityType: 'registration', entityId: created.id, metadata: { parcelId } }, transaction);
      return created;
    });
    return sendSuccess(res, { data: registration, statusCode: 201, message: 'Registration submitted' });
  })
);

router.get(
  '/registrations',
  asyncHandler(async (req, res) => {
    const where = {};
    if (req.query.status) where.status = String(req.query.status);
    if (!hasPermission(req.user, 'registration:read')) where.applicantId = req.user.id;
    const rows = await Registration.findAll({
      where,
      order: [['createdAt', 'DESC']],
      include: [
        { model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county', 'status'] },
        { model: User, as: 'applicant', attributes: ['id', 'fullName', 'email'] },
        { model: User, as: 'reviewer', attributes: ['id', 'fullName', 'email'] },
      ],
    });
    return sendSuccess(res, { data: rows, message: 'Registrations' });
  })
);

router.get(
  '/registrations/:id',
  asyncHandler(async (req, res) => {
    const registrarView = hasPermission(req.user, 'registration:review');
    const registration = await Registration.findByPk(parseId(req.params.id), {
      include: [
        {
          model: LandParcel,
          as: 'parcel',
          ...(registrarView ? {
            include: [
              { model: Ownership, as: 'ownerships', where: { isCurrent: true }, required: false, include: [{ model: User, as: 'owner', attributes: ['id', 'fullName', 'email'] }] },
              { model: Document, as: 'documents', order: [['createdAt', 'DESC']] },
              { model: Transfer, as: 'transfers', order: [['createdAt', 'DESC']], include: [
                { model: User, as: 'fromOwner', attributes: ['id', 'fullName', 'email'] },
                { model: User, as: 'toOwner', attributes: ['id', 'fullName', 'email'] },
                { model: Document, as: 'documents' },
              ] },
            ],
          } : { attributes: ['id', 'parcelNumber', 'county', 'block', 'location', 'areaHectares', 'latitude', 'longitude', 'status'] }),
        },
        { model: User, as: 'applicant', attributes: ['id', 'fullName', 'email'] },
        { model: User, as: 'reviewer', attributes: ['id', 'fullName', 'email'] },
        { model: Document, as: 'documents', required: false, order: [['createdAt', 'DESC']] },
      ],
    });
    if (!registration) throw new AppError('Registration not found', 404, 'REGISTRATION_NOT_FOUND');
    if (String(registration.applicantId) !== String(req.user.id) && !hasPermission(req.user, 'registration:read')) {
      throw new AppError('You do not have access to this registration', 403, 'FORBIDDEN');
    }
    return sendSuccess(res, { data: registration, message: 'Registration' });
  })
);

router.post(
  '/registrations/:id/respond',
  asyncHandler(async (req, res) => {
    const body = parseRequestBody(registrationResponseSchema, req.body || {});
    const result = await Registration.sequelize.transaction(async (transaction) => {
      const registration = await Registration.findByPk(parseId(req.params.id), { transaction, lock: transaction.LOCK.UPDATE });
      if (!registration) throw new AppError('Registration not found', 404, 'REGISTRATION_NOT_FOUND');
      if (String(registration.applicantId) !== String(req.user.id)) throw new AppError('Only the applicant can provide requested information.', 403, 'FORBIDDEN');
      if (registration.status !== 'information_requested') throw new AppError('This registration is not awaiting additional information.', 409, 'REGISTRATION_NOT_AWAITING_INFORMATION');
      registration.applicantResponse = body.response;
      registration.informationRequest = null;
      registration.status = 'under_review';
      await registration.save({ transaction });
      await recordAuditRequired(req, {
        action: 'registration.additional_information.provided',
        entityType: 'registration',
        entityId: registration.id,
        metadata: { responseLength: body.response.length },
      }, transaction);
      return registration;
    });
    return sendSuccess(res, { data: result, message: 'Additional information submitted for registrar review.' });
  })
);

router.post(
  '/registrations/:id/review',
  authorize('registration:review'),
  asyncHandler(async (req, res) => {
    const body = parseRequestBody(registrationReviewSchema, req.body || {});
    const decision = body.decision;
    if (['advance_stage', 'flag', 'clear_flag', 'approve', 'reject'].includes(decision) && !body.notes) {
      throw new AppError('Add a review note explaining this action.', 422, 'REVIEW_NOTE_REQUIRED');
    }
    if (decision === 'request_information' && !body.informationRequest) {
      throw new AppError('Describe the additional information required.', 422, 'INFORMATION_REQUEST_REQUIRED');
    }
    const result = await LandParcel.sequelize.transaction(async (transaction) => {
      const registration = await Registration.findByPk(parseId(req.params.id), { transaction, lock: transaction.LOCK.UPDATE });
      if (!registration) throw new AppError('Registration not found', 404, 'REGISTRATION_NOT_FOUND');
      if (String(registration.applicantId) === String(req.user.id)) {
        throw new AppError('Applicants cannot review their own registration', 403, 'SELF_REVIEW_FORBIDDEN');
      }
      if (['approved', 'rejected'].includes(registration.status)) throw new AppError('Registration has already been decided.', 409, 'REGISTRATION_CLOSED');
      const fromStatus = registration.status;
      const fromStage = registration.reviewStage;
      let notification = null;
      let auditAction = `registration.review.${decision}`;

      if (decision === 'start_review') {
        if (registration.status !== 'submitted') throw new AppError('Only a submitted application can enter review.', 409, 'REGISTRATION_NOT_SUBMITTED');
        registration.status = 'under_review';
        registration.reviewStage = 'document_review';
      } else if (decision === 'advance_stage') {
        if (registration.status !== 'under_review') throw new AppError('Move the application into review before advancing its stage.', 409, 'REGISTRATION_NOT_IN_REVIEW');
        const expectedStage = REGISTRATION_STAGES[REGISTRATION_STAGES.indexOf(registration.reviewStage) + 1];
        if (!expectedStage || body.stage !== expectedStage) throw new AppError(`The next review stage is ${expectedStage || 'the final decision'}.`, 409, 'INVALID_REVIEW_STAGE');
        registration.reviewStage = expectedStage;
      } else if (decision === 'request_information') {
        if (!['submitted', 'under_review'].includes(registration.status)) throw new AppError('Additional information can only be requested from an active application.', 409, 'REGISTRATION_CLOSED');
        registration.status = 'information_requested';
        registration.informationRequest = body.informationRequest;
        registration.applicantResponse = null;
        notification = { title: 'More information needed', body: body.informationRequest };
      } else if (decision === 'flag') {
        if (!['submitted', 'under_review', 'information_requested'].includes(registration.status)) throw new AppError('This registration cannot be flagged in its current state.', 409, 'REGISTRATION_CLOSED');
        registration.flagged = true;
        registration.flagNotes = body.notes;
        notification = { title: 'Registration requires review', body: 'A registry reviewer has flagged your application. Check its status and contact support if you need clarification.' };
      } else if (decision === 'clear_flag') {
        if (!registration.flagged) throw new AppError('This registration is not flagged.', 409, 'REGISTRATION_NOT_FLAGGED');
        registration.flagged = false;
        registration.flagNotes = null;
      } else {
        if (registration.status !== 'under_review' || registration.reviewStage !== 'decision') {
          throw new AppError('Complete the document, ownership, parcel and interests review stages before deciding this application.', 409, 'REGISTRATION_REVIEW_INCOMPLETE');
        }
        if (registration.flagged) throw new AppError('Clear the suspicious-record flag with a documented resolution before deciding.', 409, 'REGISTRATION_FLAGGED');
        registration.status = decision === 'approve' ? 'approved' : 'rejected';
        registration.reviewedBy = req.user.id;
        registration.reviewedAt = new Date();
        registration.decisionNotes = body.notes;
        notification = { title: `Registration ${registration.status}`, body: body.notes };
      }

      registration.reviewedBy = req.user.id;
      registration.reviewedAt = new Date();

      if (decision === 'approve') {
        const parcel = await LandParcel.findByPk(registration.parcelId, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!parcel) throw new AppError('Parcel not found', 404, 'PARCEL_NOT_FOUND');
        if (parcel.status === 'frozen' || parcel.status === 'archived') {
          throw new AppError('Parcel is not open for registration approval', 409, 'PARCEL_NOT_OPEN');
        }
        const applicant = await User.findByPk(registration.applicantId, { transaction });
        if (!applicant || applicant.status !== 'active') {
          throw new AppError('Applicant account is not active', 409, 'APPLICANT_INACTIVE');
        }

        // This workflow settles 100% ownership. Refuse to create a second
        // current owner for a parcel that is already held by somebody else.
        const currentOwnerships = await Ownership.findAll({
          where: { parcelId: registration.parcelId, isCurrent: true },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (currentOwnerships.some((row) => row.ownerId !== registration.applicantId)) {
          throw new AppError('Parcel already has a different current owner', 409, 'PARCEL_ALREADY_OWNED');
        }
        if (currentOwnerships.length === 0) {
          await Ownership.create(
            { parcelId: registration.parcelId, ownerId: registration.applicantId, sharePercent: 100, isCurrent: true, acquiredAt: new Date() },
            { transaction }
          );
        }

        parcel.status = 'active';
        await parcel.save({ transaction });
        const onChain = await blockchainPayload(registration.parcelId, {
          entityType: 'registration',
          entityId: registration.id,
          eventType: EVENT_TYPE.RegistrationApproved,
        }, { transaction });
        await enqueueBlockchainEvent({
          entityType: 'registration',
          entityId: registration.id,
          action: 'approve',
          payload: { ...onChain },
          transaction,
        });
      }
      await registration.save({ transaction });
      await recordAuditRequired(req, {
        action: auditAction,
        entityType: 'registration',
        entityId: registration.id,
        metadata: { decision, fromStatus, toStatus: registration.status, fromStage, toStage: registration.reviewStage, notes: body.notes || null, informationRequest: body.informationRequest || null, flagged: registration.flagged },
      }, transaction);
      return { registration, notification };
    });
    const { registration, notification } = result;
    if (notification) await notify(registration.applicantId, { type: 'registration', ...notification });
    return sendSuccess(res, { data: registration, message: decision === 'request_information' ? 'Additional information requested.' : decision === 'advance_stage' ? `Review moved to ${registration.reviewStage.replaceAll('_', ' ')}.` : decision === 'start_review' ? 'Registration review started.' : decision === 'flag' ? 'Registration flagged for additional scrutiny.' : decision === 'clear_flag' ? 'Suspicious-record flag cleared.' : `Registration ${registration.status}.` });
  })
);

// ---- Transfers ----------------------------------------------------------

router.post(
  '/transfers',
  authorize('transfer:create'),
  asyncHandler(async (req, res) => {
    const registrarInitiated = ['registrar', 'administrator', 'system_administrator', 'super_administrator'].includes(req.user.role);
    if (!registrarInitiated && req.user.accountType === 'buyer') {
      throw new AppError('Buyer accounts cannot initiate a sale transfer. The current owner must submit it.', 403, 'SELLER_ACCOUNT_REQUIRED');
    }
    const parcelId = parseId(req.body?.parcelId, 'parcelId');
    const toOwnerId = parseId(req.body?.toOwnerId, 'toOwnerId');
    const fromOwnerId = registrarInitiated ? parseId(req.body?.fromOwnerId, 'fromOwnerId') : req.user.id;
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    if (registrarInitiated && notes.length < 10) {
      throw new AppError('Add a reason of at least 10 characters when a registrar creates a transfer record.', 422, 'TRANSFER_REASON_REQUIRED');
    }
    if (toOwnerId === fromOwnerId) throw new AppError('Sender and recipient must be different accounts.', 422, 'VALIDATION_ERROR');
    const transfer = await LandParcel.sequelize.transaction(async (transaction) => {
      const parcel = await LandParcel.findByPk(parcelId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!parcel) throw new AppError('Parcel not found', 404, 'PARCEL_NOT_FOUND');
      if (['frozen', 'disputed', 'archived'].includes(parcel.status)) throw new AppError('Parcel is not transferable in its current status.', 409, 'PARCEL_LOCKED');
      const owner = await Ownership.findOne({ where: { parcelId, ownerId: fromOwnerId, isCurrent: true }, transaction, lock: transaction.LOCK.UPDATE });
      if (!owner) throw new AppError('The selected sender is not a current registered owner of this parcel.', 409, 'NOT_CURRENT_OWNER');
      const recipient = await User.findByPk(toOwnerId, { transaction });
      if (!recipient || recipient.status !== 'active') throw new AppError('Recipient not found or inactive', 422, 'INVALID_RECIPIENT');
      const pending = await Transfer.findOne({ where: { parcelId, status: 'pending' }, transaction, lock: transaction.LOCK.UPDATE });
      if (pending) throw new AppError('A transfer for this parcel is already pending review', 409, 'TRANSFER_PENDING');
      const created = await Transfer.create({ parcelId, fromOwnerId, toOwnerId, initiatedBy: req.user.id, status: 'pending', notes: notes || null }, { transaction });
      await recordAuditRequired(req, {
        action: registrarInitiated ? 'transfer.registrar_initiate' : 'transfer.initiate',
        entityType: 'transfer',
        entityId: created.id,
        metadata: { parcelId, fromOwnerId, toOwnerId, reason: notes || null },
      }, transaction);
      return created;
    });
    await notify(transfer.fromOwnerId, { type: 'transfer', title: 'Transfer record opened', body: registrarInitiated ? `A registrar opened a transfer record for parcel #${parcelId}. Reason: ${notes}` : 'A transfer request was submitted for registrar review.' });
    await notify(transfer.toOwnerId, { type: 'transfer', title: 'Transfer record opened', body: 'A transfer request involving your account is awaiting registrar review.' });
    return sendSuccess(res, { data: transfer, statusCode: 201, message: 'Transfer requested' });
  })
);

router.patch(
  '/transfers/:id',
  authorize('transfer:review'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      toOwnerId: z.coerce.number().int().positive().optional(),
      notes: z.string().trim().min(10).max(2000),
    }).strict();
    const body = parseRequestBody(schema, req.body || {});
    const result = await Transfer.sequelize.transaction(async (transaction) => {
      const transfer = await Transfer.findByPk(parseId(req.params.id), { transaction, lock: transaction.LOCK.UPDATE });
      if (!transfer) throw new AppError('Transfer not found', 404, 'TRANSFER_NOT_FOUND');
      if (transfer.status !== 'pending') throw new AppError('Only pending transfer records can be corrected.', 409, 'TRANSFER_CLOSED');
      const before = { toOwnerId: transfer.toOwnerId, notes: transfer.notes };
      if (body.toOwnerId !== undefined) {
        if (String(body.toOwnerId) === String(transfer.fromOwnerId)) throw new AppError('Sender and recipient must be different accounts.', 422, 'VALIDATION_ERROR');
        const recipient = await User.findByPk(body.toOwnerId, { transaction });
        if (!recipient || recipient.status !== 'active') throw new AppError('Recipient not found or inactive.', 422, 'INVALID_RECIPIENT');
        const existingOwnership = await Ownership.findOne({ where: { parcelId: transfer.parcelId, ownerId: body.toOwnerId, isCurrent: true }, transaction });
        if (existingOwnership) throw new AppError('The recipient already holds this parcel.', 409, 'RECIPIENT_ALREADY_OWNER');
        transfer.toOwnerId = body.toOwnerId;
      }
      transfer.notes = body.notes;
      await transfer.save({ transaction });
      await recordAuditRequired(req, {
        action: 'transfer.registrar_update',
        entityType: 'transfer',
        entityId: transfer.id,
        metadata: { before, after: { toOwnerId: transfer.toOwnerId, notes: transfer.notes } },
      }, transaction);
      return transfer;
    });
    await notify(result.fromOwnerId, { type: 'transfer', title: 'Transfer record updated', body: `A registrar updated the pending transfer record. Reason: ${result.notes}` });
    await notify(result.toOwnerId, { type: 'transfer', title: 'Transfer record updated', body: `A registrar updated the pending transfer record. Reason: ${result.notes}` });
    return sendSuccess(res, { data: result, message: 'Pending transfer record updated.' });
  })
);

router.get(
  '/transfers',
  asyncHandler(async (req, res) => {
    const where = {};
    if (req.query.status) where.status = String(req.query.status);
    if (!hasPermission(req.user, 'transfer:read')) {
      where[Op.or] = [{ fromOwnerId: req.user.id }, { toOwnerId: req.user.id }, { initiatedBy: req.user.id }];
    }
    const rows = await Transfer.findAll({
      where,
      order: [['createdAt', 'DESC']],
      include: [
        { model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county', 'status'] },
        { model: User, as: 'fromOwner', attributes: ['id', 'fullName', 'email', 'walletAddress'] },
        { model: User, as: 'toOwner', attributes: ['id', 'fullName', 'email', 'walletAddress'] },
        { model: User, as: 'initiator', attributes: ['id', 'fullName', 'email'] },
        { model: User, as: 'reviewer', attributes: ['id', 'fullName', 'email'] },
      ],
    });
    return sendSuccess(res, { data: rows, message: 'Transfers' });
  })
);

router.get(
  '/transfers/:id',
  asyncHandler(async (req, res) => {
    const transfer = await Transfer.findByPk(parseId(req.params.id), {
      include: [
        { model: LandParcel, as: 'parcel' },
        { model: User, as: 'fromOwner', attributes: ['id', 'fullName', 'email', 'walletAddress'] },
        { model: User, as: 'toOwner', attributes: ['id', 'fullName', 'email', 'walletAddress'] },
        { model: User, as: 'initiator', attributes: ['id', 'fullName', 'email'] },
        { model: User, as: 'reviewer', attributes: ['id', 'fullName', 'email'] },
      ],
    });
    if (!transfer) throw new AppError('Transfer not found', 404, 'TRANSFER_NOT_FOUND');
    const participant = [transfer.fromOwnerId, transfer.toOwnerId, transfer.initiatedBy].includes(req.user.id);
    if (!participant && !hasPermission(req.user, 'transfer:read')) {
      throw new AppError('You do not have access to this transfer', 403, 'FORBIDDEN');
    }
    return sendSuccess(res, { data: transfer, message: 'Transfer' });
  })
);

router.post(
  '/transfers/:id/review',
  authorize('transfer:review'),
  asyncHandler(async (req, res) => {
    const body = parseRequestBody(z.object({ decision: z.enum(['approve', 'reject']), notes: z.string().trim().min(3).max(2000) }).strict(), req.body || {});
    const { decision } = body;
    const result = await LandParcel.sequelize.transaction(async (transaction) => {
      const transfer = await Transfer.findByPk(parseId(req.params.id), { transaction, lock: transaction.LOCK.UPDATE });
      if (!transfer) throw new AppError('Transfer not found', 404, 'TRANSFER_NOT_FOUND');
      if ([transfer.fromOwnerId, transfer.toOwnerId, transfer.initiatedBy].some((id) => String(id) === String(req.user.id))) {
        throw new AppError('Transfer participants cannot review their own transfer', 403, 'SELF_REVIEW_FORBIDDEN');
      }
      if (transfer.status !== 'pending') throw new AppError('Transfer has already been reviewed', 409, 'TRANSFER_CLOSED');
      transfer.status = decision === 'approve' ? 'approved' : 'rejected';
      transfer.reviewedBy = req.user.id;
      transfer.reviewedAt = new Date();
      transfer.notes = body.notes;
      await transfer.save({ transaction });

      if (decision === 'approve') {
        const parcel = await LandParcel.findByPk(transfer.parcelId, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!parcel) throw new AppError('Parcel not found', 404, 'PARCEL_NOT_FOUND');
        if (['frozen', 'disputed', 'archived'].includes(parcel.status)) {
          throw new AppError('Parcel is not transferable in its current status', 409, 'PARCEL_LOCKED');
        }

        const fromOwnership = await Ownership.findOne({
          where: { parcelId: transfer.parcelId, ownerId: transfer.fromOwnerId, isCurrent: true },
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (!fromOwnership) {
          throw new AppError('Sender is no longer the current owner', 409, 'NOT_CURRENT_OWNER');
        }
        const recipientOwnership = await Ownership.findOne({
          where: { parcelId: transfer.parcelId, ownerId: transfer.toOwnerId, isCurrent: true },
          transaction,
        });
        if (recipientOwnership) {
          throw new AppError('Recipient already holds a current ownership record for this parcel', 409, 'RECIPIENT_ALREADY_OWNER');
        }
        const recipient = await User.findByPk(transfer.toOwnerId, { transaction });
        if (!recipient || recipient.status !== 'active') {
          throw new AppError('Recipient account is not active', 409, 'INVALID_RECIPIENT');
        }

        const now = new Date();
        await Ownership.update(
          { isCurrent: false, endedAt: now },
          { where: { parcelId: transfer.parcelId, ownerId: transfer.fromOwnerId, isCurrent: true }, transaction }
        );
        await Ownership.create(
          { parcelId: transfer.parcelId, ownerId: transfer.toOwnerId, sharePercent: 100, isCurrent: true, acquiredAt: now },
          { transaction }
        );
        const onChain = await blockchainPayload(transfer.parcelId, {
          entityType: 'transfer',
          entityId: transfer.id,
          eventType: EVENT_TYPE.TransferApproved,
        }, { transaction });
        await enqueueBlockchainEvent({
          entityType: 'transfer',
          entityId: transfer.id,
          action: 'approve',
          // The payload anchors the approved off-chain transfer record. It does
          // not carry wallet addresses; legal title is set by the database.
          payload: { ...onChain },
          transaction,
        });
      }
      await recordAuditRequired(req, {
        action: `transfer.review.${decision}`,
        entityType: 'transfer',
        entityId: transfer.id,
        metadata: { fromStatus: 'pending', toStatus: transfer.status, notes: body.notes, parcelId: transfer.parcelId, fromOwnerId: transfer.fromOwnerId, toOwnerId: transfer.toOwnerId },
      }, transaction);
      return transfer;
    });

    await notify(result.fromOwnerId, { type: 'transfer', title: `Transfer ${result.status}`, body: result.notes || null });
    await notify(result.toOwnerId, { type: 'transfer', title: `Transfer ${result.status}`, body: result.notes || null });
    return sendSuccess(res, { data: result, message: `Transfer ${result.status}` });
  })
);

export default router;
