import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Op } from 'sequelize';
import User from '../../models/User.js';
import RefreshToken from '../../models/RefreshToken.js';
import AuthToken from '../../models/AuthToken.js';
import AccountDeletionRequest from '../../models/AccountDeletionRequest.js';
import AuthorityRoleAssignment from '../../models/AuthorityRoleAssignment.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorizeRoles } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { updateProfileSchema, updateUserStatusSchema, updateUserRoleSchema, changePasswordSchema, reviewerAccessRequestSchema, profileAvatarSchema, accountDeletionRequestSchema, accountDeletionReviewSchema } from '../auth/auth.validation.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { AppError, sendSuccess } from '../../utils/responseHandler.js';
import { recordAudit, recordAuditRequired, notify } from '../../services/audit.service.js';
import { changePassword } from '../auth/auth.service.js';
import { sendReviewerAccessRequest } from '../../services/email.service.js';
import { randomUUID } from 'node:crypto';
import { deleteDocument, getDocument, putDocument } from '../../services/document-storage.service.js';
import rateLimit from 'express-rate-limit';
import env from '../../config/environment.js';
import { createRateLimitStore } from '../../config/redis-rate-limit.js';

const router = Router();
router.use(authenticate);
const reviewerRequestLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  limit: 3,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  ...(env.redisUrl ? { store: createRateLimitStore('reviewer-access-request') } : {}),
});
const ADMIN_ROLES = ['administrator', 'system_administrator', 'super_administrator'];
const PRIVILEGED_ASSIGNMENTS = ['registrar', 'surveyor', 'registered_valuer', 'investigator', 'auditor', 'system_administrator', 'super_administrator'];

async function ensureAnotherActiveSuperAdministrator(target, action, nextValue, transaction) {
  const wouldRemoveActiveSuper = target.role === 'super_administrator' && target.status === 'active'
    && ((action === 'role' && nextValue !== 'super_administrator')
      || (action === 'status' && nextValue !== 'active'));
  if (!wouldRemoveActiveSuper) return;
  const remaining = await User.count({
    where: { role: 'super_administrator', status: 'active', id: { [Op.ne]: target.id } },
    ...(transaction ? { transaction } : {}),
  });
  if (remaining === 0) {
    throw new AppError('Keep at least one active super administrator to avoid locking the service out of administration.', 409, 'LAST_SUPER_ADMIN_PROTECTED');
  }
}

const publicProfile = (user) => ({
  id: user.id,
  fullName: user.fullName,
  email: user.email,
  phone: user.phone,
  nationalId: user.nationalId ?? null,
  kraPin: user.kraPin ?? null,
  residentialAddress: user.residentialAddress ?? null,
  accountType: user.accountType,
  hasAvatar: Boolean(user.avatarKey),
  walletAddress: user.walletAddress ?? null,
  role: user.role,
  status: user.status,
  mfaEnabled: Boolean(user.mfaEnabledAt),
  emailVerifiedAt: user.emailVerifiedAt,
  createdAt: user.createdAt,
  lastLoginAt: user.lastLoginAt,
});

router.get('/me', asyncHandler(async (req, res) => sendSuccess(res, { data: publicProfile(req.user), message: 'Profile' })));

router.put('/me/avatar', validate(profileAvatarSchema), asyncHandler(async (req, res) => {
  const buffer = Buffer.from(req.body.contentBase64, 'base64');
  if (!buffer.length || buffer.length > 512 * 1024 || buffer.toString('base64') !== req.body.contentBase64) {
    throw new AppError('Profile images must be valid and no larger than 512 KB.', 422, 'INVALID_AVATAR');
  }
  const bytes = [...buffer.subarray(0, 12)];
  const signatures = {
    'image/jpeg': bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
    'image/png': bytes.slice(0, 8).join(',') === '137,80,78,71,13,10,26,10',
    'image/webp': bytes.slice(0, 4).join(',') === '82,73,70,70' && bytes.slice(8, 12).join(',') === '87,69,66,80',
  };
  if (!signatures[req.body.mimeType]) throw new AppError('The selected file does not match a supported image format.', 422, 'INVALID_AVATAR');

  const previousKey = req.user.avatarKey;
  const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[req.body.mimeType];
  const storageKey = `avatars/${req.user.id}/${randomUUID()}.${extension}`;
  await putDocument(storageKey, buffer, req.body.mimeType);
  req.user.avatarKey = storageKey;
  req.user.avatarMimeType = req.body.mimeType;
  await req.user.save();
  if (previousKey) await deleteDocument(previousKey).catch(() => {});
  await recordAudit(req, { action: 'user.avatar.update', entityType: 'user', entityId: req.user.id });
  return sendSuccess(res, { data: publicProfile(req.user), message: 'Profile photo updated.' });
}));

router.get('/me/avatar', asyncHandler(async (req, res) => {
  if (!req.user.avatarKey) throw new AppError('No profile photo is set', 404, 'AVATAR_NOT_FOUND');
  const buffer = await getDocument(req.user.avatarKey);
  if (!buffer) throw new AppError('Profile photo was not found', 404, 'AVATAR_NOT_FOUND');
  res.set({
    'Content-Type': req.user.avatarMimeType || 'application/octet-stream',
    'Cache-Control': 'private, max-age=300',
    'X-Content-Type-Options': 'nosniff',
  });
  return res.status(200).send(buffer);
}));

router.delete('/me/avatar', asyncHandler(async (req, res) => {
  if (req.user.avatarKey) await deleteDocument(req.user.avatarKey);
  req.user.avatarKey = null;
  req.user.avatarMimeType = null;
  await req.user.save();
  await recordAudit(req, { action: 'user.avatar.delete', entityType: 'user', entityId: req.user.id });
  return sendSuccess(res, { data: publicProfile(req.user), message: 'Profile photo removed.' });
}));

router.post('/me/reviewer-access-request', reviewerRequestLimiter, validate(reviewerAccessRequestSchema), asyncHandler(async (req, res) => {
  const reference = `LRC-${randomUUID().slice(0, 8).toUpperCase()}`;
  await sendReviewerAccessRequest({ reference, user: req.user, application: req.body });
  await recordAudit(req, {
    action: 'user.reviewer_access.requested',
    entityType: 'user',
    entityId: req.user.id,
    metadata: { reference, county: req.body.county, applicationType: req.body.applicationType },
  });
  return sendSuccess(res, {
    data: { reference },
    message: 'Your request was emailed for manual review. No reviewer permissions have been granted.',
    statusCode: 202,
  });
}));

router.patch('/me', validate(updateProfileSchema), asyncHandler(async (req, res) => {
  // Users may edit profile fields only; role/status are reserved for administrators.
  const { fullName, phone, nationalId, kraPin, residentialAddress, walletAddress } = req.body;
  if ((nationalId !== undefined && nationalId !== req.user.nationalId && await User.findOne({ where: { nationalId } }))
    || (kraPin !== undefined && kraPin.toUpperCase() !== req.user.kraPin && await User.findOne({ where: { kraPin: { [Op.iLike]: kraPin } } }))) {
    throw new AppError('That National ID or KRA PIN is already registered.', 409, 'IDENTITY_ALREADY_REGISTERED');
  }
  if (fullName !== undefined) req.user.fullName = fullName;
  if (phone !== undefined) req.user.phone = phone;
  if (nationalId !== undefined) req.user.nationalId = nationalId;
  if (kraPin !== undefined) req.user.kraPin = kraPin;
  if (residentialAddress !== undefined) req.user.residentialAddress = residentialAddress;
  if (walletAddress !== undefined) req.user.walletAddress = walletAddress;
  await req.user.save();
  await recordAudit(req, {
    action: 'user.profile.update',
    entityType: 'user',
    entityId: req.user.id,
    metadata: { fields: Object.keys(req.body) },
  });
  return sendSuccess(res, { data: publicProfile(req.user), message: 'Profile updated' });
}));

router.patch('/me/password', validate(changePasswordSchema), asyncHandler(async (req, res) => {
  // Users can only change their own password; the current password must be verified.
  await changePassword(req.user.id, req.body);
  await recordAudit(req, { action: 'user.password.change', entityType: 'user', entityId: req.user.id });
  return sendSuccess(res, { message: 'Password changed successfully. All other sessions have been signed out; please sign in again with your new password.' });
}));

router.get('/me/deletion-request', asyncHandler(async (req, res) => {
  const request = await AccountDeletionRequest.findOne({
    where: { userId: req.user.id },
    order: [['createdAt', 'DESC']],
    attributes: ['id', 'status', 'reason', 'reviewNotes', 'reviewedAt', 'createdAt'],
  });
  return sendSuccess(res, { data: request, message: 'Account deletion request' });
}));

router.post('/me/deletion-request', validate(accountDeletionRequestSchema), asyncHandler(async (req, res) => {
  const pending = await AccountDeletionRequest.findOne({ where: { userId: req.user.id, status: 'pending' } });
  if (pending) throw new AppError('Your account deletion request is already awaiting review.', 409, 'DELETION_REQUEST_PENDING');
  const request = await AccountDeletionRequest.create({ userId: req.user.id, reason: req.body.reason || null });
  await recordAudit(req, { action: 'user.deletion.requested', entityType: 'user', entityId: req.user.id, metadata: { requestId: request.id } });
  return sendSuccess(res, { data: { id: request.id, status: request.status }, message: 'Your account deletion request was submitted for review. Your account remains active until the review is complete.', statusCode: 202 });
}));

router.post('/me/deletion-request/cancel', asyncHandler(async (req, res) => {
  const request = await AccountDeletionRequest.findOne({ where: { userId: req.user.id, status: 'pending' } });
  if (!request) throw new AppError('There is no pending account deletion request to cancel.', 404, 'DELETION_REQUEST_NOT_FOUND');
  request.status = 'cancelled';
  request.reviewNotes = 'Cancelled by account holder.';
  request.reviewedAt = new Date();
  request.reviewedBy = req.user.id;
  await request.save();
  await recordAudit(req, { action: 'user.deletion.cancelled', entityType: 'user', entityId: req.user.id, metadata: { requestId: request.id } });
  return sendSuccess(res, { data: { id: request.id, status: request.status }, message: 'Your account deletion request was cancelled.' });
}));

router.get('/account-deletion-requests', authorizeRoles(...ADMIN_ROLES), asyncHandler(async (req, res) => {
  const rows = await AccountDeletionRequest.findAll({
    where: { status: 'pending' },
    order: [['createdAt', 'ASC']],
  });
  const data = await Promise.all(rows.map(async (row) => ({
    ...row.get({ plain: true }),
    account: await User.findByPk(row.userId, { attributes: ['id', 'fullName', 'email', 'role', 'status'] }),
  })));
  return sendSuccess(res, { data, message: 'Pending account deletion requests' });
}));

router.post('/account-deletion-requests/:id/review', authorizeRoles(...ADMIN_ROLES), validate(accountDeletionReviewSchema), asyncHandler(async (req, res) => {
  const request = await AccountDeletionRequest.findByPk(req.params.id);
  if (!request) throw new AppError('Deletion request not found.', 404, 'DELETION_REQUEST_NOT_FOUND');
  if (request.status !== 'pending') throw new AppError('This deletion request has already been reviewed.', 409, 'DELETION_REQUEST_ALREADY_REVIEWED');
  if (req.body.decision === 'approved' && String(request.userId) === String(req.user.id)) {
    throw new AppError('You cannot approve deletion of your own account.', 403, 'SELF_DELETION_APPROVAL_FORBIDDEN');
  }

  let avatarKey = null;
  await User.sequelize.transaction(async (transaction) => {
    const lockedRequest = await AccountDeletionRequest.findByPk(request.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!lockedRequest || lockedRequest.status !== 'pending') throw new AppError('This deletion request has already been reviewed.', 409, 'DELETION_REQUEST_ALREADY_REVIEWED');
    const target = await User.unscoped().findByPk(lockedRequest.userId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!target) throw new AppError('Account not found.', 404, 'USER_NOT_FOUND');
    if (req.body.decision === 'approved'
      && ['administrator', 'system_administrator', 'super_administrator'].includes(target.role)
      && req.user.role !== 'super_administrator') {
      throw new AppError('Only a super administrator may approve deletion of an administrator account.', 403, 'SUPER_ADMIN_REQUIRED');
    }
    if (req.body.decision === 'approved') {
      await ensureAnotherActiveSuperAdministrator(target, 'status', 'disabled', transaction);
    }

    lockedRequest.status = req.body.decision;
    lockedRequest.reviewedBy = req.user.id;
    lockedRequest.reviewNotes = req.body.reviewNotes;
    lockedRequest.reviewedAt = new Date();
    if (req.body.decision === 'approved') {
      avatarKey = target.avatarKey;
      target.fullName = `Deleted account ${target.id}`;
      target.email = `deleted-${target.id}-${crypto.randomUUID()}@account.invalid`;
      target.phone = null;
      target.nationalId = null;
      target.kraPin = null;
      target.residentialAddress = null;
      target.walletAddress = null;
      target.passwordHash = await bcrypt.hash(crypto.randomBytes(48).toString('base64url'), env.auth.bcryptRounds);
      target.avatarKey = null;
      target.avatarMimeType = null;
      target.mfaSecretEncrypted = null;
      target.mfaEnabledAt = null;
      target.emailVerifiedAt = null;
      target.deletedAt = new Date();
      target.status = 'disabled';
      lockedRequest.reason = null;
      await target.save({ transaction });
      await RefreshToken.update({ revokedAt: new Date() }, { where: { userId: target.id, revokedAt: null }, transaction });
      await AuthToken.destroy({ where: { userId: target.id }, transaction });
    }
    await lockedRequest.save({ transaction });
  });
  if (avatarKey) await deleteDocument(avatarKey).catch(() => {});
  await recordAudit(req, { action: `user.deletion.${req.body.decision}`, entityType: 'user', entityId: request.userId, metadata: { requestId: request.id } });
  return sendSuccess(res, { data: { id: request.id, status: req.body.decision }, message: req.body.decision === 'approved' ? 'Account deactivated and identifying profile fields removed. Registry and audit records are retained where required.' : 'Account deletion request declined.' });
}));

router.get('/lookup', asyncHandler(async (req, res) => {
  // Exact-email lookup for transfer recipients. Returns only public identity fields.
  const email = String(req.query.email || '').trim().toLowerCase();
  if (!email) throw new AppError('email is required', 422, 'VALIDATION_ERROR');
  const target = await User.findOne({ where: { email, status: 'active' }, attributes: ['id', 'fullName', 'email'] });
  if (!target) throw new AppError('No active user with that email', 404, 'USER_NOT_FOUND');
  return sendSuccess(res, { data: target, message: 'User' });
}));

router.get('/', authorizeRoles(...ADMIN_ROLES), asyncHandler(async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  const { count, rows } = await User.findAndCountAll({
    attributes: ['id', 'fullName', 'email', 'phone', 'accountType', 'walletAddress', 'role', 'status', 'emailVerifiedAt', 'createdAt'],
    limit,
    offset: (page - 1) * limit,
    order: [['createdAt', 'DESC']],
  });
  return sendSuccess(res, { data: rows, meta: { page, limit, total: count, totalPages: Math.ceil(count / limit) }, message: 'Users' });
}));

router.patch('/:id/status', authorizeRoles(...ADMIN_ROLES), validate(updateUserStatusSchema), asyncHandler(async (req, res) => {
  const target = await User.findByPk(req.params.id);
  if (!target) throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  if (target.deletedAt && req.body.status === 'active') throw new AppError('A deleted account cannot be reactivated.', 409, 'ACCOUNT_DELETED');
  if (!req.body.status) throw new AppError('status is required', 422, 'VALIDATION_ERROR');
  if (['administrator', 'system_administrator', 'super_administrator'].includes(target.role)
    && req.user.role !== 'super_administrator') {
    throw new AppError('Only a super administrator may change another administrator account status.', 403, 'SUPER_ADMIN_REQUIRED');
  }
  if (String(target.id) === String(req.user.id) && req.body.status !== 'active') {
    throw new AppError('Administrators cannot deactivate their own account', 403, 'SELF_DEACTIVATION_FORBIDDEN');
  }
  await ensureAnotherActiveSuperAdministrator(target, 'status', req.body.status);

  const previousStatus = target.status;
  target.status = req.body.status;
  await target.save();
  if (target.status !== 'active') {
    await RefreshToken.update({ revokedAt: new Date() }, { where: { userId: target.id, revokedAt: null } });
  }

  await recordAudit(req, {
    action: 'user.status.update',
    entityType: 'user',
    entityId: target.id,
    metadata: { from: previousStatus, to: target.status },
  });
  if (previousStatus !== target.status) {
    await notify(target.id, {
      type: 'account',
      title: 'Account status updated',
      body: `Your account status is now ${target.status}.`,
    });
  }

  return sendSuccess(res, { data: { id: target.id, status: target.status }, message: 'User status updated' });
}));

router.patch('/:id/role', authorizeRoles(...ADMIN_ROLES), validate(updateUserRoleSchema), asyncHandler(async (req, res) => {
  if (req.body.role === 'land_control_board_member') throw new AppError('Land Control Board access is controlled only by a dated Board appointment.', 403, 'BOARD_APPOINTMENT_REQUIRED');
  if (req.body.role !== 'user' && !PRIVILEGED_ASSIGNMENTS.includes(req.body.role)) throw new AppError('Unsupported account role.', 422, 'INVALID_ROLE');
  if (req.user.role !== 'super_administrator' && req.body.role !== 'user') throw new AppError('Only a super administrator can assign authority and professional roles.', 403, 'SUPER_ADMIN_REQUIRED');

  const result = await User.sequelize.transaction(async (transaction) => {
    const target = await User.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!target) throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    if (req.body.role === 'land_control_board_member' || target.role === 'land_control_board_member') throw new AppError('Land Control Board access is controlled only by a dated Board appointment.', 403, 'BOARD_APPOINTMENT_REQUIRED');
    if (String(target.id) === String(req.user.id) || (target.role === 'super_administrator' && req.user.role !== 'super_administrator')
      || (['administrator', 'system_administrator', 'registrar', 'surveyor', 'registered_valuer', 'investigator', 'auditor'].includes(target.role) && req.user.role !== 'super_administrator')) {
      throw new AppError('Authority roles cannot be changed through this account.', 403, 'ADMIN_ROLE_PROTECTED');
    }
    const previousRole = target.role;
    if (req.body.role !== 'user' && (!target.emailVerifiedAt || target.status !== 'active' || target.deletedAt)) {
      throw new AppError('Authority appointments require an active account with a verified email address.', 409, 'AUTHORITY_ACCOUNT_NOT_VERIFIED');
    }
    if (req.body.endsAt && req.body.startsAt && req.body.endsAt < req.body.startsAt) throw new AppError('Appointment end date must be on or after its start date.', 422, 'INVALID_APPOINTMENT_DATES');
    if (previousRole !== req.body.role && previousRole !== 'user' && !req.body.reason?.trim()) {
      throw new AppError('Add a reason when replacing or revoking an authority assignment.', 422, 'ROLE_REVOCATION_REASON_REQUIRED');
    }
    await ensureAnotherActiveSuperAdministrator(target, 'role', req.body.role, transaction);
    if (previousRole !== req.body.role && previousRole !== 'user') {
      await AuthorityRoleAssignment.update({ status: 'revoked', revokedAt: new Date(), revocationReason: req.body.reason.trim() }, {
        where: { userId: target.id, role: previousRole, status: 'active' }, transaction,
      });
    }
    let assignment = null;
    if (req.body.role !== 'user' && req.body.role !== previousRole) {
      assignment = await AuthorityRoleAssignment.create({
        userId: target.id,
        role: req.body.role,
        status: 'active',
        assignmentReference: req.body.appointmentReference,
        authorityIssuer: req.body.authorityIssuer,
        startsAt: req.body.startsAt || new Date().toISOString().slice(0, 10),
        endsAt: req.body.endsAt || null,
        assignedBy: req.user.id,
      }, { transaction });
    } else if (req.body.role === previousRole && req.body.role !== 'user') {
      const activeAssignment = await AuthorityRoleAssignment.findOne({ where: { userId: target.id, role: target.role, status: 'active' }, transaction });
      if (!activeAssignment) {
        assignment = await AuthorityRoleAssignment.create({
          userId: target.id, role: req.body.role, status: 'active',
          assignmentReference: req.body.appointmentReference,
          authorityIssuer: req.body.authorityIssuer,
          startsAt: req.body.startsAt || new Date().toISOString().slice(0, 10),
          endsAt: req.body.endsAt || null, assignedBy: req.user.id,
        }, { transaction });
      } else throw new AppError('This user already has an active assignment for that role. Revoke it first before replacing it.', 409, 'AUTHORITY_ASSIGNMENT_EXISTS');
    }
    target.role = req.body.role;
    await target.save({ transaction });
    await recordAuditRequired(req, {
      action: req.body.role === 'user' ? 'authority.role.revoke' : 'authority.role.assign',
      entityType: 'user',
      entityId: target.id,
      metadata: { from: previousRole, to: target.role, assignmentId: assignment?.id || null, assignmentReference: req.body.appointmentReference || null, authorityIssuer: req.body.authorityIssuer || null, startsAt: assignment?.startsAt || null, endsAt: assignment?.endsAt || null, reason: req.body.reason || null },
    }, transaction);
    return { target, previousRole, assignment };
  });
  if (result.previousRole !== result.target.role) {
    await RefreshToken.update({ revokedAt: new Date() }, { where: { userId: result.target.id, revokedAt: null } });
    await notify(result.target.id, { type: 'account', title: 'Account role updated', body: result.target.role === 'user' ? 'Your authority access has ended. Sign in again to refresh your account access.' : `Your account role is now ${result.target.role}.` });
  }
  return sendSuccess(res, { data: { id: result.target.id, role: result.target.role, assignmentId: result.assignment?.id || null }, message: result.target.role === 'user' ? 'Authority role revoked.' : 'Authority role assigned with an auditable appointment record.' });
}));

export default router;
