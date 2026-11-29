import jwt from 'jsonwebtoken';
import { Op } from 'sequelize';
import env from '../config/environment.js';
import User from '../models/User.js';
import RefreshToken from '../models/RefreshToken.js';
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
  if (env.isProduction && ['registrar', 'surveyor', 'land_control_board_member', 'administrator', 'system_administrator', 'super_administrator', 'investigator', 'auditor'].includes(user.role) && !user.mfaEnabledAt && !req.path.startsWith('/mfa/')) {
    throw new AppError('Complete authenticator enrollment to use this privileged account', 403, 'MFA_ENROLLMENT_REQUIRED');
  }
  req.user = user;
  req.sessionId = typeof payload.sid === 'string' ? payload.sid : null;
  next();
});
