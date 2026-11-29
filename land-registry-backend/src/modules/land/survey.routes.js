import crypto from 'node:crypto';
import { Router } from 'express';
import { Op } from 'sequelize';
import { z } from 'zod';

import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { AppError, sendSuccess } from '../../utils/responseHandler.js';
import { LandParcel, Ownership, SurveyRequest, User } from '../../models/index.js';
import { recordAuditRequired, notify } from '../../services/audit.service.js';

const router = Router();
router.use('/surveys', authenticate);
const ADMIN_ROLES = ['administrator', 'system_administrator', 'super_administrator'];
const REGISTRY_ROLES = [...ADMIN_ROLES, 'registrar'];
const TYPES = ['boundary_verification', 'survey_plan', 'coordinates_verification', 'subdivision', 'amalgamation', 'cadastral_update'];

const createSchema = z.object({
  parcelId: z.number().int().positive(),
  requestType: z.enum(TYPES),
  details: z.string().trim().min(10).max(3000),
}).strict();
const respondSchema = z.object({ response: z.string().trim().min(10).max(3000) }).strict();
const coordinateSchema = z.object({ label: z.string().trim().min(1).max(80), latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).strict();
const isPosition = (point) => Array.isArray(point) && point.length >= 2
  && typeof point[0] === 'number' && point[0] >= -180 && point[0] <= 180
  && typeof point[1] === 'number' && point[1] >= -90 && point[1] <= 90;
const isLine = (line) => Array.isArray(line) && line.length >= 2 && line.every(isPosition);
const isRing = (ring) => Array.isArray(ring) && ring.length >= 4 && ring.every(isPosition)
  && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1];
const geometrySchema = z.object({
  type: z.enum(['Polygon', 'MultiPolygon', 'LineString', 'MultiLineString']),
  coordinates: z.array(z.unknown()).min(1).max(1000),
}).strict().superRefine((geometry, context) => {
  const valid = geometry.type === 'LineString'
    ? isLine(geometry.coordinates)
    : geometry.type === 'MultiLineString'
      ? geometry.coordinates.every(isLine)
      : geometry.type === 'Polygon'
        ? geometry.coordinates.every(isRing)
        : geometry.coordinates.every((polygon) => Array.isArray(polygon) && polygon.length > 0 && polygon.every(isRing));
  if (!valid) context.addIssue({ code: 'custom', path: ['coordinates'], message: 'Enter valid GeoJSON coordinates in longitude, latitude order. Polygon rings must close.' });
});
const surveyDataSchema = z.object({
  surveyPlanReference: z.string().trim().max(160).optional(),
  cadastralReference: z.string().trim().max(160).optional(),
  areaHectares: z.number().positive().max(1_000_000).optional(),
  coordinates: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).strict().optional(),
  controlPoints: z.array(coordinateSchema).max(200).optional(),
  boundaryGeoJson: geometrySchema.optional(),
  subdivisionPlan: z.string().trim().max(5000).optional(),
  amalgamationPlan: z.string().trim().max(5000).optional(),
  reportSummary: z.string().trim().max(5000).optional(),
}).strict();
const reviewSchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('start_review') }).strict(),
  z.object({ decision: z.literal('request_information'), informationRequest: z.string().trim().min(10).max(3000) }).strict(),
  z.object({ decision: z.literal('complete'), decisionNotes: z.string().trim().min(10).max(3000), surveyData: surveyDataSchema }).strict(),
  z.object({ decision: z.literal('reject'), decisionNotes: z.string().trim().min(10).max(3000) }).strict(),
]);
const assignSchema = z.object({ surveyorId: z.number().int().positive() }).strict();

const permissions = (user) => user?.role === 'administrator' || user?.role === 'system_administrator' || user?.role === 'super_administrator';
const parseId = (value) => {
  const id = Number.parseInt(value, 10);
  if (!Number.isInteger(id) || id < 1) throw new AppError('Invalid survey request ID.', 422, 'VALIDATION_ERROR');
  return id;
};
const validated = (schema, body) => {
  const result = schema.safeParse(body);
  if (!result.success) throw new AppError('Request validation failed', 422, 'VALIDATION_ERROR', result.error.issues.map(({ path, message }) => ({ field: path.join('.'), message })));
  return result.data;
};

async function accessibleRequest(req) {
  const request = await SurveyRequest.findByPk(parseId(req.params.id), {
    include: [
      { model: LandParcel, as: 'parcel' },
      { model: User, as: 'requester', attributes: ['id', 'fullName', 'email'] },
      { model: User, as: 'surveyor', attributes: ['id', 'fullName', 'email'] },
    ],
  });
  if (!request) throw new AppError('Survey request not found.', 404, 'SURVEY_REQUEST_NOT_FOUND');
  const isParticipant = [request.requesterId, request.assignedSurveyorId].some((id) => String(id) === String(req.user.id));
  if (!isParticipant && !permissions(req.user) && req.user.role !== 'registrar') throw new AppError('You do not have access to this survey request.', 403, 'FORBIDDEN');
  return request;
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

router.get('/surveys', asyncHandler(async (req, res) => {
  const where = req.user.role === 'surveyor'
    ? { assignedSurveyorId: req.user.id }
    : req.user.role === 'user'
      ? { requesterId: req.user.id }
      : REGISTRY_ROLES.includes(req.user.role)
        ? {}
        : null;
  if (!where) throw new AppError('You do not have permission to view survey requests.', 403, 'FORBIDDEN');
  const rows = await SurveyRequest.findAll({
    where,
    limit: 100,
    order: [['updatedAt', 'DESC']],
    include: [
      { model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county', 'block', 'location', 'areaHectares', 'latitude', 'longitude', 'surveyInformation', 'cadastralReference'] },
      { model: User, as: 'requester', attributes: ['id', 'fullName', 'email'] },
      { model: User, as: 'surveyor', attributes: ['id', 'fullName', 'email'] },
    ],
  });
  return sendSuccess(res, { data: rows, message: 'Survey requests' });
}));

router.post('/surveys', authorize('survey:request'), asyncHandler(async (req, res) => {
  const input = validated(createSchema, req.body);
  const parcel = await LandParcel.findByPk(input.parcelId);
  if (!parcel) throw new AppError('Parcel not found.', 404, 'PARCEL_NOT_FOUND');
  const privileged = REGISTRY_ROLES.includes(req.user.role);
  if (!privileged && !(await Ownership.count({ where: { parcelId: parcel.id, ownerId: req.user.id, isCurrent: true } }))) {
    throw new AppError('Only a current registered owner can request survey work for this parcel.', 403, 'FORBIDDEN');
  }
  let request;
  try {
    request = await SurveyRequest.sequelize.transaction(async (transaction) => {
      const existing = await SurveyRequest.findOne({ where: { parcelId: parcel.id, requesterId: req.user.id, status: { [Op.notIn]: ['completed', 'rejected'] } }, transaction, lock: transaction.LOCK.UPDATE });
      if (existing) throw new AppError(`An open survey request already exists for this parcel (reference ${existing.id}).`, 409, 'SURVEY_REQUEST_ALREADY_OPEN');
      const created = await SurveyRequest.create({ ...input, requesterId: req.user.id }, { transaction });
      await recordAuditRequired(req, { action: 'survey.request.created', entityType: 'survey_request', entityId: created.id, metadata: { parcelId: parcel.id, requestType: created.requestType } }, transaction);
      return created;
    });
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') throw new AppError('An open survey request already exists for this parcel.', 409, 'SURVEY_REQUEST_ALREADY_OPEN');
    throw error;
  }
  const administrators = await User.findAll({ where: { role: { [Op.in]: ADMIN_ROLES }, status: 'active' }, attributes: ['id'] });
  await Promise.all(administrators.map((administrator) => notify(administrator.id, { type: 'survey', title: 'Survey request submitted', body: `Survey request ${request.id} for parcel ${parcel.parcelNumber} is awaiting assignment.` })));
  return sendSuccess(res, { data: request, statusCode: 201, message: 'Survey request submitted.' });
}));

router.get('/surveys/:id', asyncHandler(async (req, res) => {
  const request = await accessibleRequest(req);
  return sendSuccess(res, { data: request, message: 'Survey request' });
}));

router.post('/surveys/:id/assign', asyncHandler(async (req, res) => {
  if (!permissions(req.user)) throw new AppError('Only system administrators can assign survey work.', 403, 'FORBIDDEN');
  const { surveyorId } = validated(assignSchema, req.body);
  const surveyor = await User.findByPk(surveyorId);
  if (!surveyor || surveyor.role !== 'surveyor' || surveyor.status !== 'active' || !surveyor.emailVerifiedAt) {
    throw new AppError('Choose an active, email-verified surveyor appointed by an administrator.', 422, 'INVALID_SURVEYOR');
  }
  const request = await SurveyRequest.sequelize.transaction(async (transaction) => {
    const row = await SurveyRequest.findByPk(parseId(req.params.id), { transaction, lock: transaction.LOCK.UPDATE });
    if (!row) throw new AppError('Survey request not found.', 404, 'SURVEY_REQUEST_NOT_FOUND');
    if (['completed', 'rejected'].includes(row.status)) throw new AppError('Closed survey requests cannot be reassigned.', 409, 'SURVEY_REQUEST_CLOSED');
    row.assignedSurveyorId = surveyor.id;
    row.status = 'assigned';
    await row.save({ transaction });
    await recordAuditRequired(req, { action: 'survey.request.assigned', entityType: 'survey_request', entityId: row.id, metadata: { surveyorId: surveyor.id } }, transaction);
    return row;
  });
  await notify(surveyor.id, { type: 'survey', title: 'Survey work assigned', body: `Survey request ${request.id} for parcel ${request.parcelId} is ready for review.` });
  await notify(request.requesterId, { type: 'survey', title: 'Survey request assigned', body: `Your survey request ${request.id} has been assigned to a surveyor.` });
  return sendSuccess(res, { data: request, message: 'Surveyor assigned.' });
}));

router.post('/surveys/:id/respond', asyncHandler(async (req, res) => {
  const response = validated(respondSchema, req.body).response;
  const request = await SurveyRequest.sequelize.transaction(async (transaction) => {
    const row = await SurveyRequest.findByPk(parseId(req.params.id), { transaction, lock: transaction.LOCK.UPDATE });
    if (!row) throw new AppError('Survey request not found.', 404, 'SURVEY_REQUEST_NOT_FOUND');
    if (String(row.requesterId) !== String(req.user.id)) throw new AppError('Only the requester can respond.', 403, 'FORBIDDEN');
    if (row.status !== 'information_requested') throw new AppError('This request is not waiting for additional information.', 409, 'SURVEY_REQUEST_NOT_WAITING');
    row.requesterResponse = response;
    row.status = 'information_provided';
    await row.save({ transaction });
    await recordAuditRequired(req, { action: 'survey.requester.responded', entityType: 'survey_request', entityId: row.id }, transaction);
    return row;
  });
  if (request.assignedSurveyorId) await notify(request.assignedSurveyorId, { type: 'survey', title: 'Survey information received', body: `The requester replied to survey request ${request.id}.` });
  return sendSuccess(res, { data: request, message: 'Your information was sent to the assigned surveyor.' });
}));

router.post('/surveys/:id/review', authorize('survey:review:assigned'), asyncHandler(async (req, res) => {
  const input = validated(reviewSchema, req.body);
  const request = await SurveyRequest.sequelize.transaction(async (transaction) => {
    const row = await SurveyRequest.findByPk(parseId(req.params.id), { transaction, lock: transaction.LOCK.UPDATE });
    if (!row) throw new AppError('Survey request not found.', 404, 'SURVEY_REQUEST_NOT_FOUND');
    if (String(row.assignedSurveyorId) !== String(req.user.id)) throw new AppError('Only the surveyor assigned to this request can review it.', 403, 'FORBIDDEN');
    if (['completed', 'rejected'].includes(row.status)) throw new AppError('This survey request is already closed.', 409, 'SURVEY_REQUEST_CLOSED');

    if (input.decision === 'start_review') {
      if (!['assigned', 'information_provided'].includes(row.status)) throw new AppError('The request must be assigned or have new information before examination starts.', 409, 'INVALID_SURVEY_TRANSITION');
      row.status = 'in_review';
    } else if (input.decision === 'request_information') {
      if (row.status !== 'in_review') throw new AppError('Start the examination before requesting information.', 409, 'INVALID_SURVEY_TRANSITION');
      row.status = 'information_requested';
      row.informationRequest = input.informationRequest;
    } else if (input.decision === 'reject') {
      if (row.status !== 'in_review') throw new AppError('Start the examination before recording a rejection.', 409, 'INVALID_SURVEY_TRANSITION');
      row.status = 'rejected';
      row.decisionNotes = input.decisionNotes;
      row.reviewedAt = new Date();
    } else {
      if (row.status !== 'in_review') throw new AppError('Start the examination before recording survey findings.', 409, 'INVALID_SURVEY_TRANSITION');
      const surveyData = input.surveyData;
      if (!surveyData.boundaryGeoJson && !surveyData.coordinates && !surveyData.areaHectares && !surveyData.controlPoints?.length && !surveyData.surveyPlanReference && !surveyData.cadastralReference) {
        throw new AppError('Add at least one verified survey result before completing this request.', 422, 'SURVEY_DATA_REQUIRED');
      }
      row.status = 'completed';
      row.surveyData = surveyData;
      row.decisionNotes = input.decisionNotes;
      row.reviewedAt = new Date();
      const signedPayload = { requestId: String(row.id), parcelId: String(row.parcelId), surveyorId: String(req.user.id), reviewedAt: row.reviewedAt.toISOString(), surveyData };
      const digest = crypto.createHash('sha256').update(stableJson(signedPayload)).digest('hex');
      row.attestation = { kind: 'platform-audit-attestation', algorithm: 'SHA-256', digest, surveyorId: String(req.user.id), reviewedAt: row.reviewedAt.toISOString(), note: 'Platform audit evidence; not a legal digital signature or statutory survey approval.' };
      const parcel = await LandParcel.findByPk(row.parcelId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!parcel) throw new AppError('The parcel linked to this survey request no longer exists.', 409, 'PARCEL_NOT_FOUND');
      parcel.surveyInformation = { latestRequestId: String(row.id), requestType: row.requestType, status: 'completed', surveyData, attestation: row.attestation, recordedAt: row.reviewedAt.toISOString() };
      await parcel.save({ transaction });
    }
    await row.save({ transaction });
    await recordAuditRequired(req, {
      action: `survey.review.${input.decision}`,
      entityType: 'survey_request',
      entityId: row.id,
      metadata: { status: row.status, ...(row.attestation ? { parcelId: row.parcelId, attestationDigest: row.attestation.digest } : {}) },
    }, transaction);
    return row;
  });
  const complete = request.status === 'completed';
  await notify(request.requesterId, {
    type: 'survey',
    title: complete ? 'Survey review completed' : 'Survey request updated',
    body: complete
      ? `Survey request ${request.id} was completed. The survey record is available in your workspace.`
      : input.decision === 'request_information'
        ? `The surveyor requested more information for request ${request.id}.`
        : input.decision === 'reject'
          ? `Survey request ${request.id} was declined. Review the decision notes in your workspace.`
          : `Survey request ${request.id} is now under examination.`,
  });
  return sendSuccess(res, { data: request, message: complete ? 'Survey findings recorded and attested to in the platform audit trail.' : 'Survey request updated.' });
}));

export default router;
