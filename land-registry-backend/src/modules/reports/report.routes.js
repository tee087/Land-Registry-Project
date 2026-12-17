import crypto from 'node:crypto';
import { Router } from 'express';
import { Op } from 'sequelize';

import { authenticate } from '../../middleware/authenticate.js';
import { ROLE_PERMISSIONS } from '../../middleware/authorize.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { AppError, sendSuccess } from '../../utils/responseHandler.js';
import {
  AuditLog, BoardApplication, BoardDeliberation, BoardMemberAppointment, BoardMeeting,
  Document, LandParcel, MarketplaceListing, MarketplaceSaleCase, Ownership,
  Registration, SurveyRequest, Transfer, User,
} from '../../models/index.js';
import { recordAuditRequired } from '../../services/audit.service.js';

const router = Router();
router.use(authenticate);
const canReadAllLand = (user) => {
  const permissions = ROLE_PERMISSIONS[user?.role] || [];
  return permissions.includes('*') || permissions.includes('land:read');
};
const parseId = (value, label) => {
  const id = Number.parseInt(value, 10);
  if (!Number.isInteger(id) || id <= 0) throw new AppError(`Invalid ${label}.`, 422, 'VALIDATION_ERROR');
  return id;
};
const digestReport = (report) => crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex');
const reportAudit = (entityType, entityId) => AuditLog.findAll({
  where: { entityType, entityId },
  attributes: ['id', 'actorId', 'action', 'metadata', 'requestId', 'createdAt'],
  include: [{ model: User, as: 'actor', attributes: ['id', 'fullName', 'role'] }],
  order: [['createdAt', 'ASC'], ['id', 'ASC']],
  limit: 1000,
});

router.get('/parcels/:id', asyncHandler(async (req, res) => {
  const parcelId = parseId(req.params.id, 'parcel id');
  const parcel = await LandParcel.findByPk(parcelId, {
    attributes: { exclude: ['createdAt', 'updatedAt'] },
    include: [
      { model: Ownership, as: 'ownerships', where: canReadAllLand(req.user) ? {} : { ownerId: req.user.id }, required: false, include: [{ model: User, as: 'owner', attributes: ['id', 'fullName', 'role'] }] },
      { model: Document, as: 'documents', attributes: ['id', 'category', 'sha256', 'version', 'isCurrent', 'createdAt'], required: false },
      { model: Transfer, as: 'transfers', attributes: ['id', 'status', 'boardConsentRequired', 'boardConsentStatus', 'salePriceKes', 'createdAt', 'reviewedAt'], required: false },
    ],
    order: [[{ model: Ownership, as: 'ownerships' }, 'acquiredAt', 'ASC'], [{ model: Document, as: 'documents' }, 'createdAt', 'ASC'], [{ model: Transfer, as: 'transfers' }, 'createdAt', 'ASC']],
  });
  if (!parcel) throw new AppError('Parcel not found.', 404, 'PARCEL_NOT_FOUND');
  const privileged = canReadAllLand(req.user);
  const currentOwner = parcel.ownerships?.some((row) => row.isCurrent && String(row.ownerId) === String(req.user.id));
  const transferParticipant = await Transfer.count({ where: { parcelId, [Op.or]: [{ fromOwnerId: req.user.id }, { toOwnerId: req.user.id }, { initiatedBy: req.user.id }] } });
  if (!privileged && !currentOwner && !transferParticipant) throw new AppError('You do not have access to a report for this parcel.', 403, 'FORBIDDEN');

  const report = {
    reportId: `LRC-PR-${crypto.randomUUID()}`,
    generatedAt: new Date().toISOString(),
    generatedBy: { userId: req.user.id, role: req.user.role },
    authority: 'LandRegistryChain project record; not an official Government of Kenya title or search certificate.',
    parcel: parcel.toJSON(),
    dataScope: privileged ? 'Registry staff view.' : 'Owner or transfer-party view; ownership entries are scoped to the requesting user.',
    limitations: ['Registry status, verification status, marketplace status, and blockchain integrity are separate records.', 'A document hash only indicates byte integrity; it does not verify legal title or document authenticity.', 'Approximate or user-submitted map coordinates are not official cadastral boundaries.'],
  };
  if (!privileged) report.parcel.ownerships = report.parcel.ownerships.filter((row) => String(row.ownerId) === String(req.user.id));
  report.sha256 = digestReport(report);
  await recordAuditRequired(req, { action: 'report.parcel.generate', entityType: 'land_parcel', entityId: parcel.id, metadata: { reportId: report.reportId, reportSha256: report.sha256 } });
  return sendSuccess(res, { data: report, message: 'Parcel report' });
}));

router.get('/marketplace-sales/:id', asyncHandler(async (req, res) => {
  const sale = await MarketplaceSaleCase.findByPk(parseId(req.params.id, 'sale case id'), {
    include: [
      { model: MarketplaceListing, as: 'listing', include: [{ model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county', 'subCounty', 'locality', 'areaHectares', 'tenure', 'landUse', 'verificationStatus', 'status'] }] },
      { model: Transfer, as: 'transfer', attributes: ['id', 'status', 'boardConsentRequired', 'boardConsentStatus', 'salePriceKes', 'createdAt', 'reviewedAt'] },
    ],
  });
  if (!sale) throw new AppError('Sale case not found.', 404, 'SALE_CASE_NOT_FOUND');
  const staff = canReadAllLand(req.user) || (ROLE_PERMISSIONS[req.user.role] || []).includes('transfer:read');
  if (!staff && ![sale.buyerId, sale.sellerId].some((id) => String(id) === String(req.user.id))) throw new AppError('You do not have access to this transaction report.', 403, 'FORBIDDEN');
  const report = {
    reportId: `LRC-TR-${crypto.randomUUID()}`,
    generatedAt: new Date().toISOString(),
    generatedBy: { userId: req.user.id, role: req.user.role },
    authority: 'Project workflow report; not a registered transfer instrument or title certificate.',
    saleCase: sale.toJSON(),
  };
  report.sha256 = digestReport(report);
  await recordAuditRequired(req, { action: 'report.marketplace_sale.generate', entityType: 'marketplace_sale_case', entityId: sale.id, metadata: { reportId: report.reportId, reportSha256: report.sha256 } });
  return sendSuccess(res, { data: report, message: 'Sale workflow report' });
}));

router.get('/registrations/:id', asyncHandler(async (req, res) => {
  const registration = await Registration.findByPk(parseId(req.params.id, 'registration id'), {
    include: [
      { model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county', 'subCounty', 'locality', 'location', 'areaHectares', 'sizeValue', 'sizeUnit', 'tenure', 'landUse', 'classification', 'locationSource', 'verificationStatus', 'status'] },
      { model: User, as: 'applicant', attributes: ['id', 'fullName'] },
      { model: User, as: 'reviewer', attributes: ['id', 'fullName', 'role'] },
      { model: Document, as: 'documents', attributes: ['id', 'category', 'originalName', 'mimeType', 'sizeBytes', 'sha256', 'version', 'isCurrent', 'createdAt'] },
    ],
  });
  if (!registration) throw new AppError('Registration not found.', 404, 'REGISTRATION_NOT_FOUND');
  const staff = (ROLE_PERMISSIONS[req.user.role] || []).some((permission) => ['*', 'registration:read', 'registration:review'].includes(permission));
  if (!staff && String(registration.applicantId) !== String(req.user.id)) throw new AppError('You do not have access to this verification report.', 403, 'FORBIDDEN');
  const report = {
    reportId: `LRC-VR-${crypto.randomUUID()}`,
    generatedAt: new Date().toISOString(),
    generatedBy: { userId: req.user.id, role: req.user.role },
    authority: 'LandRegistryChain project verification record; not an official Government of Kenya title or search certificate.',
    registration: registration.toJSON(),
    auditTrail: staff ? await reportAudit('registration', registration.id) : [],
    limitations: ['A submitted claim is not proof of legal ownership.', 'A document digest checks file integrity only; it does not establish authenticity or title.', 'User-submitted location details remain unverified until recorded by an authorized review.'],
  };
  report.sha256 = digestReport(report);
  await recordAuditRequired(req, { action: 'report.registration.generate', entityType: 'registration', entityId: registration.id, metadata: { reportId: report.reportId, reportSha256: report.sha256 } });
  return sendSuccess(res, { data: report, message: 'Verification workflow report' });
}));

router.get('/surveys/:id', asyncHandler(async (req, res) => {
  const survey = await SurveyRequest.findByPk(parseId(req.params.id, 'survey request id'), {
    include: [
      { model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county', 'subCounty', 'locality', 'areaHectares', 'cadastralReference', 'locationSource', 'verificationStatus'] },
      { model: User, as: 'requester', attributes: ['id', 'fullName', 'role'] },
      { model: User, as: 'surveyor', attributes: ['id', 'fullName', 'role'] },
      { model: Document, as: 'documents', attributes: ['id', 'category', 'originalName', 'mimeType', 'sizeBytes', 'sha256', 'version', 'isCurrent', 'createdAt'] },
    ],
  });
  if (!survey) throw new AppError('Survey request not found.', 404, 'SURVEY_REQUEST_NOT_FOUND');
  const staff = ['registrar', 'system_administrator', 'super_administrator'].includes(req.user.role);
  const participant = [survey.requesterId, survey.assignedSurveyorId].some((id) => String(id) === String(req.user.id));
  if (!staff && !participant) throw new AppError('You do not have access to this survey report.', 403, 'FORBIDDEN');
  const report = {
    reportId: `LRC-SR-${crypto.randomUUID()}`,
    generatedAt: new Date().toISOString(),
    generatedBy: { userId: req.user.id, role: req.user.role },
    authority: 'Survey workflow report. Survey findings are separate from registry ownership and do not constitute a statutory survey approval or legal digital signature.',
    survey: survey.toJSON(),
    auditTrail: await reportAudit('survey_request', survey.id),
    limitations: ['Survey information is presented separately from title and ownership records.', 'Coordinates or boundaries are official only when independently sourced and recorded as official cadastral data.'],
  };
  report.sha256 = digestReport(report);
  await recordAuditRequired(req, { action: 'report.survey.generate', entityType: 'survey_request', entityId: survey.id, metadata: { reportId: report.reportId, reportSha256: report.sha256 } });
  return sendSuccess(res, { data: report, message: 'Survey workflow report' });
}));

router.get('/board-applications/:id', asyncHandler(async (req, res) => {
  const application = await BoardApplication.findByPk(parseId(req.params.id, 'Board application id'), {
    include: [
      { model: BoardMeeting, as: 'meeting' },
      { model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county', 'subCounty', 'landControlArea', 'areaHectares', 'tenure', 'landUse', 'verificationStatus', 'status'] },
      { model: Transfer, as: 'transfer', attributes: ['id', 'fromOwnerId', 'toOwnerId', 'status', 'boardConsentRequired', 'boardConsentStatus', 'reviewedAt'], include: [{ model: User, as: 'fromOwner', attributes: ['id', 'fullName'] }, { model: User, as: 'toOwner', attributes: ['id', 'fullName'] }, { model: Document, as: 'documents', attributes: ['id', 'category', 'originalName', 'sha256', 'isCurrent', 'createdAt'] }] },
      { model: BoardDeliberation, as: 'deliberations', include: [{ model: BoardMemberAppointment, as: 'appointment', attributes: ['id', 'authorityRole', 'authorityReference'], include: [{ model: User, as: 'member', attributes: ['id', 'fullName'] }] }] },
    ],
  });
  if (!application) throw new AppError('Board application not found.', 404, 'BOARD_APPLICATION_NOT_FOUND');
  const staff = ['registrar', 'super_administrator'].includes(req.user.role);
  if (req.user.role === 'land_control_board_member') {
    const today = new Date().toISOString().slice(0, 10);
    const appointment = await BoardMemberAppointment.findOne({ where: {
      boardId: application.boardId, userId: req.user.id, appointmentStatus: 'active',
      startsAt: { [Op.lte]: today }, [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gte]: today } }],
    } });
    if (!appointment) throw new AppError('An active appointment for this Board is required.', 403, 'BOARD_APPOINTMENT_REQUIRED');
  } else if (!staff) throw new AppError('You do not have access to this Board report.', 403, 'FORBIDDEN');
  const report = {
    reportId: `LRC-LCB-${crypto.randomUUID()}`,
    generatedAt: new Date().toISOString(),
    generatedBy: { userId: req.user.id, role: req.user.role },
    authority: 'Land Control Board workflow record; it does not replace a statutory consent certificate or registered transfer instrument.',
    application: application.toJSON(),
    auditTrail: await reportAudit('board_application', application.id),
    limitations: ['Board consent is recorded only when referred as applicable by an authorized Registrar.', 'The Registrar must still complete the registry transfer process before ownership changes.'],
  };
  report.sha256 = digestReport(report);
  await recordAuditRequired(req, { action: 'report.board_application.generate', entityType: 'board_application', entityId: application.id, metadata: { reportId: report.reportId, reportSha256: report.sha256 } });
  return sendSuccess(res, { data: report, message: 'Land Control Board decision report' });
}));

export default router;
