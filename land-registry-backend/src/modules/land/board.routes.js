import crypto from 'node:crypto';
import { Router } from 'express';
import { Op } from 'sequelize';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate.js';
import { authorizeRoles } from '../../middleware/authorize.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { AppError, sendSuccess } from '../../utils/responseHandler.js';
import {
  BoardApplication, BoardDeliberation, BoardMeeting, BoardMemberAppointment,
  County, Document, LandControlArea, LandControlBoard, LandParcel, SubCounty,
  Transfer, User, MarketplaceSaleCase, MarketplaceSaleCaseEvent,
} from '../../models/index.js';
import { notify, recordAuditRequired } from '../../services/audit.service.js';

const router = Router();
router.use(authenticate);
const parseId = (value, label = 'id') => {
  const id = Number.parseInt(value, 10);
  if (!Number.isInteger(id) || id <= 0) throw new AppError(`Invalid ${label}.`, 422, 'VALIDATION_ERROR');
  return id;
};
const today = () => new Date().toISOString().slice(0, 10);
const configRoles = ['super_administrator'];
const staffRoles = ['registrar', 'super_administrator'];

const countySchema = z.object({ name: z.string().trim().min(2).max(80), code: z.string().trim().max(20).optional().nullable() }).strict();
const subCountySchema = z.object({ countyId: z.coerce.number().int().positive(), name: z.string().trim().min(2).max(80), code: z.string().trim().max(24).optional().nullable() }).strict();
const areaSchema = z.object({ subCountyId: z.coerce.number().int().positive(), name: z.string().trim().min(2).max(120), code: z.string().trim().max(40).optional().nullable() }).strict();
const boardSchema = z.object({ landControlAreaId: z.coerce.number().int().positive(), name: z.string().trim().min(2).max(160), reference: z.string().trim().min(3).max(60), decisionQuorum: z.coerce.number().int().min(1).max(25).default(1) }).strict();
const appointmentSchema = z.object({ boardId: z.coerce.number().int().positive(), userId: z.coerce.number().int().positive(), authorityRole: z.enum(['chairperson', 'secretary', 'member']).default('member'), authorityReference: z.string().trim().min(3).max(160), authorityIssuer: z.string().trim().min(2).max(160), startsAt: z.string().date(), endsAt: z.string().date().nullable().optional() }).strict();
const transferApplicationSchema = z.object({ boardId: z.coerce.number().int().positive(), applicabilityBasis: z.string().trim().min(10).max(3000) }).strict();
const reviewSchema = z.object({ action: z.enum(['start_review', 'request_information']), notes: z.string().trim().min(5).max(3000) }).strict();
const responseSchema = z.object({ response: z.string().trim().min(10).max(3000) }).strict();
const meetingSchema = z.object({ reference: z.string().trim().min(3).max(80), scheduledAt: z.string().datetime(), venue: z.string().trim().max(180).optional().nullable(), agenda: z.string().trim().min(10).max(3000), quorumRequired: z.coerce.number().int().min(1).max(25) }).strict();
const voteSchema = z.object({ vote: z.enum(['consent', 'reject', 'abstain']), remarks: z.string().trim().min(5).max(2000) }).strict();
const decisionSchema = z.object({ reason: z.string().trim().min(10).max(3000) }).strict();

router.get('/jurisdictions', asyncHandler(async (_req, res) => {
  const data = await County.findAll({
    where: { status: 'active' }, order: [['name', 'ASC']],
    include: [{ model: SubCounty, as: 'subCounties', where: { status: 'active' }, required: false, include: [{ model: LandControlArea, as: 'landControlAreas', where: { status: 'active' }, required: false }] }],
  });
  return sendSuccess(res, { data, message: 'Active parcel jurisdictions' });
}));

async function activeAppointments(userId, { boardId, transaction } = {}) {
  return BoardMemberAppointment.findAll({
    where: {
      userId,
      appointmentStatus: 'active',
      startsAt: { [Op.lte]: today() },
      [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gte]: today() } }],
      ...(boardId ? { boardId } : {}),
    },
    include: [{ model: LandControlBoard, as: 'board', include: [{ model: LandControlArea, as: 'landControlArea', include: [{ model: SubCounty, as: 'subCounty', include: [{ model: County, as: 'county' }] }] }] }],
    ...(transaction ? { transaction } : {}),
  });
}

async function appointmentFor(userId, boardId, transaction) {
  const appointment = await BoardMemberAppointment.findOne({
    where: {
      userId, boardId, appointmentStatus: 'active', startsAt: { [Op.lte]: today() },
      [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gte]: today() } }],
    },
    ...(transaction ? { transaction, lock: transaction.LOCK.UPDATE } : {}),
  });
  if (!appointment) throw new AppError('An active appointment for this Board is required.', 403, 'BOARD_APPOINTMENT_REQUIRED');
  return appointment;
}

async function applicationForBoardMember(id, userId, transaction) {
  const application = await BoardApplication.findByPk(id, {
    ...(transaction ? { transaction, lock: transaction.LOCK.UPDATE } : {}),
  });
  if (!application) throw new AppError('Board application not found.', 404, 'BOARD_APPLICATION_NOT_FOUND');
  const appointment = await appointmentFor(userId, application.boardId, transaction);
  return { application, appointment };
}

const applicationIncludes = [
  { model: LandControlBoard, as: 'board', include: [{ model: LandControlArea, as: 'landControlArea', include: [{ model: SubCounty, as: 'subCounty', include: [{ model: County, as: 'county' }] }] }] },
  { model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county', 'subCounty', 'landControlArea', 'areaHectares', 'sizeValue', 'sizeUnit', 'tenure', 'landUse', 'classification', 'cadastralReference', 'location', 'verificationStatus', 'status'] },
  { model: Transfer, as: 'transfer', include: [
    { model: User, as: 'fromOwner', attributes: ['id', 'fullName', 'email'] },
    { model: User, as: 'toOwner', attributes: ['id', 'fullName', 'email'] },
    { model: Document, as: 'documents', attributes: ['id', 'originalName', 'category', 'sha256', 'createdAt'] },
  ] },
  { model: BoardMeeting, as: 'meeting' },
  { model: BoardDeliberation, as: 'deliberations', include: [{ model: BoardMemberAppointment, as: 'appointment', attributes: ['id', 'authorityRole'], include: [{ model: User, as: 'member', attributes: ['id', 'fullName'] }] }] },
];

// Jurisdiction and Board configuration is exclusively a Administrator function.
router.get('/config', authorizeRoles(...configRoles), asyncHandler(async (req, res) => {
  const counties = await County.findAll({
    order: [['name', 'ASC']],
    include: [{ model: SubCounty, as: 'subCounties', include: [{ model: LandControlArea, as: 'landControlAreas', include: [{ model: LandControlBoard, as: 'board', include: [{ model: BoardMemberAppointment, as: 'appointments', where: { appointmentStatus: { [Op.in]: ['active', 'suspended'] } }, required: false, include: [{ model: User, as: 'member', attributes: ['id', 'fullName', 'email', 'status', 'emailVerifiedAt'] }] }] }] }] }],
  });
  return sendSuccess(res, { data: counties, message: 'Authority jurisdictions and appointments' });
}));

router.post('/config/counties', authorizeRoles(...configRoles), asyncHandler(async (req, res) => {
  const input = countySchema.parse(req.body);
  const existing = await County.findOne({ where: { name: { [Op.iLike]: input.name } } });
  if (existing) throw new AppError('That county is already configured.', 409, 'COUNTY_EXISTS');
  const row = await County.sequelize.transaction(async (transaction) => {
    const created = await County.create(input, { transaction });
    await recordAuditRequired(req, { action: 'jurisdiction.county.create', entityType: 'county', entityId: created.id, metadata: { name: created.name, code: created.code } }, transaction);
    return created;
  });
  return sendSuccess(res, { data: row, statusCode: 201, message: 'County configured.' });
}));

router.post('/config/sub-counties', authorizeRoles(...configRoles), asyncHandler(async (req, res) => {
  const input = subCountySchema.parse(req.body);
  const county = await County.findByPk(input.countyId);
  if (!county || county.status !== 'active') throw new AppError('Select an active configured county.', 422, 'INVALID_COUNTY');
  if (await SubCounty.findOne({ where: { countyId: input.countyId, name: { [Op.iLike]: input.name } } })) throw new AppError('That sub-county is already configured under this county.', 409, 'SUB_COUNTY_EXISTS');
  const row = await County.sequelize.transaction(async (transaction) => {
    const created = await SubCounty.create(input, { transaction });
    await recordAuditRequired(req, { action: 'jurisdiction.sub_county.create', entityType: 'sub_county', entityId: created.id, metadata: { countyId: county.id, name: created.name } }, transaction);
    return created;
  });
  return sendSuccess(res, { data: row, statusCode: 201, message: 'Sub-county configured.' });
}));

router.post('/config/land-control-areas', authorizeRoles(...configRoles), asyncHandler(async (req, res) => {
  const input = areaSchema.parse(req.body);
  const subCounty = await SubCounty.findByPk(input.subCountyId);
  if (!subCounty || subCounty.status !== 'active') throw new AppError('Select an active configured sub-county.', 422, 'INVALID_SUB_COUNTY');
  if (await LandControlArea.findOne({ where: { subCountyId: input.subCountyId, name: { [Op.iLike]: input.name } } })) throw new AppError('That Land Control Area already exists under this sub-county.', 409, 'LAND_CONTROL_AREA_EXISTS');
  const row = await County.sequelize.transaction(async (transaction) => {
    const created = await LandControlArea.create(input, { transaction });
    await recordAuditRequired(req, { action: 'jurisdiction.land_control_area.create', entityType: 'land_control_area', entityId: created.id, metadata: { subCountyId: subCounty.id, name: created.name } }, transaction);
    return created;
  });
  return sendSuccess(res, { data: row, statusCode: 201, message: 'Land Control Area configured.' });
}));

router.post('/config/boards', authorizeRoles(...configRoles), asyncHandler(async (req, res) => {
  const input = boardSchema.parse(req.body);
  const area = await LandControlArea.findByPk(input.landControlAreaId);
  if (!area || area.status !== 'active') throw new AppError('Select an active Land Control Area.', 422, 'INVALID_LAND_CONTROL_AREA');
  if (await LandControlBoard.findOne({ where: { [Op.or]: [{ landControlAreaId: area.id }, { reference: input.reference }] } })) throw new AppError('A Board is already configured for this Area or reference.', 409, 'BOARD_EXISTS');
  const row = await County.sequelize.transaction(async (transaction) => {
    const created = await LandControlBoard.create(input, { transaction });
    await recordAuditRequired(req, { action: 'land_control_board.create', entityType: 'land_control_board', entityId: created.id, metadata: { landControlAreaId: area.id, reference: created.reference } }, transaction);
    return created;
  });
  return sendSuccess(res, { data: row, statusCode: 201, message: 'Land Control Board configured.' });
}));

router.get('/boards', authorizeRoles('registrar', 'land_control_board_member'), asyncHandler(async (req, res) => {
  const where = { status: 'active' };
  if (req.user.role === 'land_control_board_member') {
    const appointments = await activeAppointments(req.user.id);
    const ids = [...new Set(appointments.map((row) => String(row.boardId)))];
    if (!ids.length) return sendSuccess(res, { data: [], message: 'Active Land Control Boards' });
    where.id = { [Op.in]: ids };
  }
  const rows = await LandControlBoard.findAll({
    where,
    include: [{ model: LandControlArea, as: 'landControlArea', include: [{ model: SubCounty, as: 'subCounty', include: [{ model: County, as: 'county' }] }] }],
    order: [['name', 'ASC']],
  });
  return sendSuccess(res, { data: rows, message: 'Active Land Control Boards' });
}));

router.get('/appointments/me', authorizeRoles('land_control_board_member'), asyncHandler(async (req, res) => {
  const rows = await activeAppointments(req.user.id);
  return sendSuccess(res, { data: rows, message: 'Your active Board appointments' });
}));

router.post('/appointments', authorizeRoles(...configRoles), asyncHandler(async (req, res) => {
  const input = appointmentSchema.parse(req.body);
  const [board, member] = await Promise.all([LandControlBoard.findByPk(input.boardId), User.findByPk(input.userId)]);
  if (!board || board.status !== 'active') throw new AppError('Select an active Board.', 422, 'INVALID_BOARD');
  if (!member || member.status !== 'active' || !member.emailVerifiedAt || member.deletedAt) throw new AppError('Board members need an active account and verified email.', 409, 'BOARD_MEMBER_NOT_VERIFIED');
  if (!['user', 'land_control_board_member'].includes(member.role)) throw new AppError('This account already holds another authority role and cannot be appointed as a Board member.', 409, 'AUTHORITY_ROLE_CONFLICT');
  if (input.endsAt && input.endsAt < input.startsAt) throw new AppError('Appointment end date must be on or after its start date.', 422, 'INVALID_APPOINTMENT_DATES');
  if (input.authorityRole === 'chairperson') {
    const existingChair = await BoardMemberAppointment.findOne({ where: { boardId: board.id, authorityRole: 'chairperson', appointmentStatus: 'active', [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gte]: today() } }] } });
    if (existingChair && String(existingChair.userId) !== String(member.id)) throw new AppError('This Board already has an active chairperson appointment.', 409, 'BOARD_CHAIR_EXISTS');
  }
  const created = await BoardMemberAppointment.sequelize.transaction(async (transaction) => {
    const appointment = await BoardMemberAppointment.create({ ...input, appointmentStatus: 'active', appointedBy: req.user.id }, { transaction });
    member.role = 'land_control_board_member';
    await member.save({ transaction });
    await recordAuditRequired(req, { action: 'land_control_board.member.appoint', entityType: 'board_member_appointment', entityId: appointment.id, metadata: { boardId: board.id, userId: member.id, authorityRole: appointment.authorityRole, authorityReference: appointment.authorityReference, authorityIssuer: appointment.authorityIssuer, startsAt: appointment.startsAt, endsAt: appointment.endsAt } }, transaction);
    return appointment;
  });
  await notify(member.id, { type: 'account', title: 'Board appointment recorded', body: `You have been appointed as ${created.authorityRole} to ${board.name}. Your access is limited to your active appointment and Board jurisdiction.` });
  return sendSuccess(res, { data: created, statusCode: 201, message: 'Board appointment recorded.' });
}));

router.post('/appointments/:id/revoke', authorizeRoles(...configRoles), asyncHandler(async (req, res) => {
  const reason = z.object({ reason: z.string().trim().min(10).max(2000) }).strict().parse(req.body).reason;
  const result = await BoardMemberAppointment.sequelize.transaction(async (transaction) => {
    const appointment = await BoardMemberAppointment.findByPk(parseId(req.params.id), { transaction, lock: transaction.LOCK.UPDATE });
    if (!appointment) throw new AppError('Appointment not found.', 404, 'APPOINTMENT_NOT_FOUND');
    if (appointment.appointmentStatus !== 'active') throw new AppError('Only an active appointment can be revoked.', 409, 'APPOINTMENT_NOT_ACTIVE');
    appointment.appointmentStatus = 'revoked';
    appointment.revokedAt = new Date();
    appointment.revocationReason = reason;
    await appointment.save({ transaction });
    const member = await User.findByPk(appointment.userId, { transaction, lock: transaction.LOCK.UPDATE });
    const remaining = await BoardMemberAppointment.count({ where: { userId: appointment.userId, appointmentStatus: 'active', startsAt: { [Op.lte]: today() }, [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gte]: today() } }] }, transaction });
    if (!remaining && member?.role === 'land_control_board_member') {
      member.role = 'user';
      await member.save({ transaction });
    }
    await recordAuditRequired(req, { action: 'land_control_board.member.revoke', entityType: 'board_member_appointment', entityId: appointment.id, metadata: { userId: appointment.userId, boardId: appointment.boardId, reason } }, transaction);
    return { appointment, member };
  });
  if (result.member) await notify(result.member.id, { type: 'account', title: 'Board appointment revoked', body: 'Your Board appointment is no longer active. Other active appointments, if any, remain in force.' });
  return sendSuccess(res, { data: result.appointment, message: 'Board appointment revoked.' });
}));

// A Registrar records why consent applies; the platform deliberately does not
// infer statutory applicability from the parcel or sale type.
router.post('/transfers/:transferId/applications', authorizeRoles('registrar'), asyncHandler(async (req, res) => {
  const input = transferApplicationSchema.parse(req.body);
  const created = await BoardApplication.sequelize.transaction(async (transaction) => {
    const transfer = await Transfer.findByPk(parseId(req.params.transferId, 'transfer id'), { transaction, lock: transaction.LOCK.UPDATE });
    if (!transfer || transfer.status !== 'pending') throw new AppError('Only a pending transfer can be referred to a Board.', 409, 'TRANSFER_NOT_PENDING');
    if (transfer.boardConsentRequired) throw new AppError('This transfer already has a Board consent referral.', 409, 'BOARD_REFERRAL_EXISTS');
    const parcel = await LandParcel.findByPk(transfer.parcelId, { transaction, lock: transaction.LOCK.UPDATE });
    const board = await LandControlBoard.findByPk(input.boardId, { transaction });
    if (!parcel || !board || board.status !== 'active' || !parcel.landControlAreaId || String(parcel.landControlAreaId) !== String(board.landControlAreaId)) {
      throw new AppError('The selected Board must be active and cover the parcel’s configured Land Control Area.', 422, 'BOARD_JURISDICTION_MISMATCH');
    }
    const application = await BoardApplication.create({ boardId: board.id, transferId: transfer.id, parcelId: parcel.id, requestedBy: req.user.id, applicabilityBasis: input.applicabilityBasis }, { transaction });
    transfer.boardConsentRequired = true;
    transfer.boardConsentStatus = 'pending';
    await transfer.save({ transaction });
    await recordAuditRequired(req, { action: 'land_control_board.application.submit', entityType: 'board_application', entityId: application.id, metadata: { transferId: transfer.id, parcelId: parcel.id, boardId: board.id, applicabilityBasis: input.applicabilityBasis } }, transaction);
    return application;
  });
  return sendSuccess(res, { data: created, statusCode: 201, message: 'Transfer referred to the applicable Land Control Board.' });
}));

router.get('/applications', asyncHandler(async (req, res) => {
  let where = {};
  if (req.user.role === 'land_control_board_member') {
    const appointments = await activeAppointments(req.user.id);
    const boardIds = [...new Set(appointments.map((row) => String(row.boardId)))];
    if (!boardIds.length) return sendSuccess(res, { data: [], message: 'Board applications' });
    where.boardId = { [Op.in]: boardIds };
  } else if (!staffRoles.includes(req.user.role)) {
    throw new AppError('Only the Registrar and appointed Board members can access Board applications.', 403, 'FORBIDDEN');
  }
  if (req.query.status) where.status = String(req.query.status);
  const rows = await BoardApplication.findAll({ where, include: applicationIncludes, order: [['createdAt', 'DESC']] });
  return sendSuccess(res, { data: rows, message: 'Board applications' });
}));

router.get('/applications/:id', asyncHandler(async (req, res) => {
  const application = await BoardApplication.findByPk(parseId(req.params.id), { include: applicationIncludes });
  if (!application) throw new AppError('Board application not found.', 404, 'BOARD_APPLICATION_NOT_FOUND');
  if (req.user.role === 'land_control_board_member') await appointmentFor(req.user.id, application.boardId);
  else if (!staffRoles.includes(req.user.role)) throw new AppError('Only the Registrar and appointed Board members can access Board applications.', 403, 'FORBIDDEN');
  return sendSuccess(res, { data: application, message: 'Board application' });
}));

router.post('/applications/:id/review', authorizeRoles('land_control_board_member'), asyncHandler(async (req, res) => {
  const input = reviewSchema.parse(req.body);
  const result = await BoardApplication.sequelize.transaction(async (transaction) => {
    const { application, appointment } = await applicationForBoardMember(parseId(req.params.id), req.user.id, transaction);
    if (!['submitted', 'under_review', 'information_required'].includes(application.status)) throw new AppError('This Board application is already closed.', 409, 'BOARD_APPLICATION_CLOSED');
    if (input.action === 'start_review') {
      if (application.status !== 'submitted') throw new AppError('Only a submitted Board application can enter review.', 409, 'BOARD_APPLICATION_NOT_SUBMITTED');
      application.status = 'under_review';
    } else {
      if (!['submitted', 'under_review'].includes(application.status)) throw new AppError('Additional information cannot be requested in this state.', 409, 'BOARD_APPLICATION_CLOSED');
      application.status = 'information_required';
      application.informationRequest = input.notes;
      application.applicantResponse = null;
    }
    await application.save({ transaction });
    await recordAuditRequired(req, { action: `land_control_board.application.${input.action}`, entityType: 'board_application', entityId: application.id, metadata: { appointmentId: appointment.id, notes: input.notes } }, transaction);
    return application;
  });
  return sendSuccess(res, { data: result, message: input.action === 'start_review' ? 'Board review started.' : 'Additional information requested.' });
}));

router.post('/applications/:id/respond', asyncHandler(async (req, res) => {
  const response = responseSchema.parse(req.body).response;
  const result = await BoardApplication.sequelize.transaction(async (transaction) => {
    const application = await BoardApplication.findByPk(parseId(req.params.id), { transaction, lock: transaction.LOCK.UPDATE });
    if (!application) throw new AppError('Board application not found.', 404, 'BOARD_APPLICATION_NOT_FOUND');
    const transfer = await Transfer.findByPk(application.transferId, { transaction });
    if (![transfer.fromOwnerId, transfer.toOwnerId].some((id) => String(id) === String(req.user.id))) throw new AppError('Only a transfer party can respond to this request.', 403, 'FORBIDDEN');
    if (application.status !== 'information_required') throw new AppError('This Board application is not awaiting information.', 409, 'BOARD_APPLICATION_NOT_AWAITING_INFORMATION');
    application.applicantResponse = response;
    application.informationRequest = null;
    application.status = 'under_review';
    await application.save({ transaction });
    await recordAuditRequired(req, { action: 'land_control_board.application.respond', entityType: 'board_application', entityId: application.id, metadata: { responseLength: response.length } }, transaction);
    return application;
  });
  return sendSuccess(res, { data: result, message: 'Information submitted to the Board.' });
}));

router.post('/applications/:id/meetings', authorizeRoles('land_control_board_member'), asyncHandler(async (req, res) => {
  const input = meetingSchema.parse(req.body);
  const result = await BoardApplication.sequelize.transaction(async (transaction) => {
    const { application, appointment } = await applicationForBoardMember(parseId(req.params.id), req.user.id, transaction);
    if (!['chairperson', 'secretary'].includes(appointment.authorityRole)) throw new AppError('Only the appointed chairperson or secretary may schedule a Board meeting.', 403, 'BOARD_MEETING_AUTHORITY_REQUIRED');
    if (application.status !== 'under_review') throw new AppError('Start Board review before scheduling a meeting.', 409, 'BOARD_APPLICATION_NOT_IN_REVIEW');
    if (application.meetingId) throw new AppError('A meeting is already linked to this application.', 409, 'BOARD_MEETING_EXISTS');
    const scheduledAt = new Date(input.scheduledAt);
    const date = scheduledAt.toISOString().slice(0, 10);
    const eligibleCount = await BoardMemberAppointment.count({ where: { boardId: application.boardId, appointmentStatus: 'active', startsAt: { [Op.lte]: date }, [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gte]: date } }] }, transaction });
    if (input.quorumRequired > eligibleCount) throw new AppError('The required quorum exceeds active appointments for the meeting date.', 422, 'QUORUM_EXCEEDS_MEMBERSHIP');
    const meeting = await BoardMeeting.create({ ...input, scheduledAt, venue: input.venue || null, boardId: application.boardId, createdBy: req.user.id }, { transaction });
    application.meetingId = meeting.id;
    await application.save({ transaction });
    await recordAuditRequired(req, { action: 'land_control_board.meeting.schedule', entityType: 'board_meeting', entityId: meeting.id, metadata: { applicationId: application.id, boardId: application.boardId, quorumRequired: meeting.quorumRequired } }, transaction);
    return meeting;
  });
  return sendSuccess(res, { data: result, statusCode: 201, message: 'Board meeting scheduled.' });
}));

router.post('/meetings/:id/mark-held', authorizeRoles('land_control_board_member'), asyncHandler(async (req, res) => {
  const result = await BoardMeeting.sequelize.transaction(async (transaction) => {
    const meeting = await BoardMeeting.findByPk(parseId(req.params.id), { transaction, lock: transaction.LOCK.UPDATE });
    if (!meeting) throw new AppError('Board meeting not found.', 404, 'BOARD_MEETING_NOT_FOUND');
    const appointment = await appointmentFor(req.user.id, meeting.boardId, transaction);
    if (appointment.authorityRole !== 'chairperson') throw new AppError('Only the appointed chairperson can record that a meeting was held.', 403, 'BOARD_CHAIRPERSON_REQUIRED');
    if (meeting.status !== 'scheduled' || new Date(meeting.scheduledAt) > new Date()) throw new AppError('Only a scheduled meeting whose date has passed can be marked held.', 409, 'BOARD_MEETING_NOT_READY');
    meeting.status = 'held';
    await meeting.save({ transaction });
    await recordAuditRequired(req, { action: 'land_control_board.meeting.mark_held', entityType: 'board_meeting', entityId: meeting.id, metadata: { appointmentId: appointment.id } }, transaction);
    return meeting;
  });
  return sendSuccess(res, { data: result, message: 'Meeting recorded as held.' });
}));

router.post('/applications/:id/votes', authorizeRoles('land_control_board_member'), asyncHandler(async (req, res) => {
  const input = voteSchema.parse(req.body);
  const result = await BoardDeliberation.sequelize.transaction(async (transaction) => {
    const { application, appointment } = await applicationForBoardMember(parseId(req.params.id), req.user.id, transaction);
    if (application.status !== 'under_review' || !application.meetingId) throw new AppError('The application must be under review and linked to a meeting.', 409, 'BOARD_MEETING_REQUIRED');
    const meeting = await BoardMeeting.findByPk(application.meetingId, { transaction });
    if (!meeting || meeting.status !== 'held') throw new AppError('Votes can only be recorded for a meeting marked held.', 409, 'BOARD_MEETING_NOT_HELD');
    if (await BoardDeliberation.findOne({ where: { applicationId: application.id, memberAppointmentId: appointment.id }, transaction })) throw new AppError('A decision has already been recorded for your appointment.', 409, 'BOARD_VOTE_ALREADY_RECORDED');
    const vote = await BoardDeliberation.create({ applicationId: application.id, meetingId: meeting.id, memberAppointmentId: appointment.id, vote: input.vote, remarks: input.remarks }, { transaction });
    await recordAuditRequired(req, { action: 'land_control_board.deliberation.record', entityType: 'board_application', entityId: application.id, metadata: { appointmentId: appointment.id, meetingId: meeting.id, vote: input.vote } }, transaction);
    return vote;
  });
  return sendSuccess(res, { data: result, statusCode: 201, message: 'Deliberation recorded.' });
}));

router.post('/applications/:id/decision', authorizeRoles('land_control_board_member'), asyncHandler(async (req, res) => {
  const input = decisionSchema.parse(req.body);
  const result = await BoardApplication.sequelize.transaction(async (transaction) => {
    const { application, appointment } = await applicationForBoardMember(parseId(req.params.id), req.user.id, transaction);
    if (appointment.authorityRole !== 'chairperson') throw new AppError('Only the appointed chairperson can sign the Board decision.', 403, 'BOARD_CHAIRPERSON_REQUIRED');
    if (application.status !== 'under_review' || !application.meetingId) throw new AppError('The application must be under review with a linked meeting.', 409, 'BOARD_MEETING_REQUIRED');
    const meeting = await BoardMeeting.findByPk(application.meetingId, { transaction });
    if (!meeting || meeting.status !== 'held') throw new AppError('A decision requires a meeting recorded as held.', 409, 'BOARD_MEETING_NOT_HELD');
    const votes = await BoardDeliberation.findAll({ where: { applicationId: application.id, meetingId: meeting.id }, order: [['createdAt', 'ASC']], transaction });
    if (votes.length < meeting.quorumRequired) throw new AppError(`The recorded votes do not meet the required quorum of ${meeting.quorumRequired}.`, 409, 'BOARD_QUORUM_NOT_MET');
    const consentCount = votes.filter((row) => row.vote === 'consent').length;
    const rejectCount = votes.filter((row) => row.vote === 'reject').length;
    if (consentCount === rejectCount) throw new AppError('The Board vote is tied or has no decisive votes; no consent decision can be signed.', 409, 'BOARD_DECISION_UNRESOLVED');
    const decision = consentCount > rejectCount ? 'consented' : 'rejected';
    const signedAt = new Date();
    const record = {
      applicationId: application.id, transferId: application.transferId, parcelId: application.parcelId,
      boardId: application.boardId, meetingId: meeting.id, decision,
      reason: input.reason, signedByAppointmentId: appointment.id,
      signedByUserId: req.user.id, signedAt: signedAt.toISOString(),
      votes: votes.map(({ memberAppointmentId, vote, remarks, createdAt }) => ({ memberAppointmentId, vote, remarks, createdAt })),
    };
    application.status = decision;
    application.decisionReason = input.reason;
    application.decisionSignedByAppointmentId = appointment.id;
    application.decisionSignedAt = signedAt;
    application.decisionDigest = crypto.createHash('sha256').update(JSON.stringify(record)).digest('hex');
    await application.save({ transaction });
    const transfer = await Transfer.findByPk(application.transferId, { transaction, lock: transaction.LOCK.UPDATE });
    transfer.boardConsentStatus = decision === 'consented' ? 'granted' : 'rejected';
    await transfer.save({ transaction });
    const saleCase = await MarketplaceSaleCase.findOne({ where: { transferId: transfer.id }, transaction, lock: transaction.LOCK.UPDATE });
    if (saleCase && saleCase.consentApplicability === 'required') {
      const previousStatus = saleCase.status;
      saleCase.status = decision === 'consented' ? 'consent_approved' : 'disputed';
      await saleCase.save({ transaction });
      await MarketplaceSaleCaseEvent.create({ saleCaseId: saleCase.id, actorId: req.user.id, action: `board_consent_${decision}`, fromStatus: previousStatus, toStatus: saleCase.status, note: input.reason, createdAt: signedAt }, { transaction });
    }
    await recordAuditRequired(req, { action: `land_control_board.decision.${decision}`, entityType: 'board_application', entityId: application.id, metadata: { transferId: transfer.id, parcelId: application.parcelId, boardId: application.boardId, meetingId: meeting.id, reason: input.reason, decisionDigest: application.decisionDigest, voteCounts: { consent: consentCount, reject: rejectCount, abstain: votes.length - consentCount - rejectCount } } }, transaction);
    return { application, transfer };
  });
  const owners = [result.transfer.fromOwnerId, result.transfer.toOwnerId];
  await Promise.all(owners.map((id) => notify(id, { type: 'transfer', title: `Land Control Board ${result.application.status}`, body: 'A Board decision was recorded for the referred transfer. The Registrar still reviews the transfer record.' })));
  return sendSuccess(res, { data: result.application, message: `Board decision signed: ${result.application.status}.` });
}));

export default router;
