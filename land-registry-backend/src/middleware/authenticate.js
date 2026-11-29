import jwt from 'jsonwebtoken';
import { Op } from 'sequelize';
import env from '../config/environment.js';
import User from '../models/User.js';
import RefreshToken from '../models/RefreshToken.js';
import AuthorityRoleAssignment from '../models/AuthorityRoleAssignment.js';
import BoardMemberAppointment from '../models/BoardMemberAppointment.js';
import AuditLog from '../models/AuditLog.js';
import { AppError } from '../utils/responseHandler.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const authenticate = asyncHandler(async (req, res, next) => {
  const [scheme, token] = (req.get('authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) throw new AppError('Authentication required', 401, 'AUTHENTICATION_REQUIRED');
  let payload;
  try { payload = jwt.verify(token, env.auth.accessSecret, { issuer: 'land-registry-api', audience: 'land-registry-client' }); }
  catch { throw new AppError('Invalid or expired access token', 401, 'INVALID_TOKEN'); }
  const user = await User.findByPk(payload.sub);
  if (!user || user.status !== 'active' || user.deletedAt) throw new AppError('Account is unavailable', 401, 'ACCOUNT_UNAVAILABLE');
  // Access tokens are short-lived, but checking the session record makes a
  // sign-out, password reset, or administrator suspension take effect at once.
  if (typeof payload.sid === 'string') {
    const activeSession = await RefreshToken.findOne({
      where: { userId: user.id, sessionId: payload.sid, revokedAt: null, expiresAt: { [Op.gt]: new Date() } },
      attributes: ['id'],
    });
    if (!activeSession) throw new AppError('This session has ended. Please sign in again.', 401, 'SESSION_REVOKED');
  }
  const today = new Date().toISOString().slice(0, 10);
  let appointmentActive = true;
  let appointmentFuture = false;
  if (user.role === 'land_control_board_member') {
    appointmentActive = Boolean(await BoardMemberAppointment.findOne({
      where: { userId: user.id, appointmentStatus: 'active', startsAt: { [Op.lte]: today }, [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gte]: today } }] },
      attributes: ['id'],
    }));
    if (!appointmentActive) appointmentFuture = Boolean(await BoardMemberAppointment.findOne({
      where: { userId: user.id, appointmentStatus: 'active', startsAt: { [Op.gt]: today }, [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gte]: today } }] }, attributes: ['id'],
    }));
  }
  const assignmentBackedRole = ['registrar', 'surveyor', 'registered_valuer', 'investigator', 'auditor', 'system_administrator'];
  let roleAssignmentActive = true;
  let roleAssignmentFuture = false;
  if (assignmentBackedRole.includes(user.role)) {
    roleAssignmentActive = Boolean(await AuthorityRoleAssignment.findOne({
      where: { userId: user.id, role: user.role, status: 'active', startsAt: { [Op.lte]: today }, [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gte]: today } }] },
      attributes: ['id'],
    }));
    if (!roleAssignmentActive) roleAssignmentFuture = Boolean(await AuthorityRoleAssignment.findOne({
      where: { userId: user.id, role: user.role, status: 'active', startsAt: { [Op.gt]: today }, [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gte]: today } }] }, attributes: ['id'],
    }));
  }
  if ((!appointmentActive && !appointmentFuture && user.role === 'land_control_board_member') || (!roleAssignmentActive && !roleAssignmentFuture && assignmentBackedRole.includes(user.role))) {
    const expiredRole = user.role;
    await User.sequelize.transaction(async (transaction) => {
      const locked = await User.findByPk(user.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (locked && locked.role === expiredRole) {
        locked.role = 'user';
        await locked.save({ transaction });
        if (expiredRole === 'land_control_board_member') {
          await BoardMemberAppointment.update({ appointmentStatus: 'expired' }, { where: { userId: user.id, appointmentStatus: 'active', endsAt: { [Op.lt]: today } }, transaction });
        } else {
          await AuthorityRoleAssignment.update({ status: 'expired' }, { where: { userId: user.id, role: expiredRole, status: 'active', endsAt: { [Op.lt]: today } }, transaction });
        }
        await RefreshToken.update({ revokedAt: new Date() }, { where: { userId: user.id, revokedAt: null }, transaction });
        await AuditLog.create({ actorId: null, action: 'authority.role.expired', entityType: 'user', entityId: user.id, requestId: req.id ?? null, ip: req.ip ?? null, metadata: { role: expiredRole } }, { transaction });
      }
    });
    user.setDataValue('role', 'user');
  } else if ((!appointmentActive && user.role === 'land_control_board_member') || (!roleAssignmentActive && assignmentBackedRole.includes(user.role))) {
    // Future-dated appointment: allow ordinary user functions until it starts.
    user.setDataValue('role', 'user');
  }
  if (env.isProduction && ['registrar', 'surveyor', 'registered_valuer', 'land_control_board_member', 'administrator', 'system_administrator', 'super_administrator', 'investigator', 'auditor'].includes(user.role) && !user.mfaEnabledAt && !req.path.startsWith('/mfa/')) {
    throw new AppError('Complete authenticator enrollment to use this privileged account', 403, 'MFA_ENROLLMENT_REQUIRED');
  }
  req.user = user;
  req.sessionId = typeof payload.sid === 'string' ? payload.sid : null;
  next();
});
