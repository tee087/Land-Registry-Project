import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { Op } from 'sequelize';
import env from '../../config/environment.js';
import User from '../../models/User.js';
import RefreshToken from '../../models/RefreshToken.js';
import AuthToken from '../../models/AuthToken.js';
import { sendAuthLink } from '../../services/email.service.js';
import { generateSecret, generateURI, verify as verifyTotp } from 'otplib';
import { AppError } from '../../utils/responseHandler.js';
import { verifyHuman } from '../../services/human-verification.service.js';
import { recordAuditRequired } from '../../services/audit.service.js';

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const privilegedRoles = new Set(['registrar', 'surveyor', 'registered_valuer', 'land_control_board_member', 'administrator', 'system_administrator', 'super_administrator', 'investigator', 'auditor']);
const googleClient = env.googleClientId ? new OAuth2Client(env.googleClientId) : null;
function encryptionKey() { return Buffer.from(env.mfaEncryptionKey || '', 'hex'); }
function encryptSecret(secret) {
  const iv = crypto.randomBytes(12); const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return [iv.toString('hex'), cipher.getAuthTag().toString('hex'), data.toString('hex')].join(':');
}
function decryptSecret(value) {
  const [iv, tag, data] = value.split(':'); const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'hex'));
  decipher.setAuthTag(Buffer.from(tag, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'hex')), decipher.final()]).toString('utf8');
}
const publicUser = (user) => ({ id: user.id, fullName: user.fullName, email: user.email, phone: user.phone, nationalId: user.nationalId ?? null, kraPin: user.kraPin ?? null, residentialAddress: user.residentialAddress ?? null, accountType: user.accountType, hasAvatar: Boolean(user.avatarKey), walletAddress: user.walletAddress ?? null, role: user.role, status: user.status, emailVerifiedAt: user.emailVerifiedAt, mfaEnabled: Boolean(user.mfaEnabledAt), createdAt: user.createdAt, lastLoginAt: user.lastLoginAt });
function accessToken(user, sessionId) {
  return jwt.sign({ role: user.role, sid: sessionId }, env.auth.accessSecret, { subject: String(user.id), expiresIn: env.auth.accessTtl, issuer: 'land-registry-api', audience: 'land-registry-client' });
}
async function issueRefreshToken(user, transaction, ttlDays = env.auth.refreshTtlDays, sessionId = crypto.randomUUID(), userAgent = null) {
  const token = crypto.randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + ttlDays * 86400000);
  await RefreshToken.create({ userId: user.id, tokenHash: hashToken(token), sessionId, userAgent, expiresAt }, { transaction });
  return { token, sessionId };
}
export async function register(input, sessionMetadata = {}) {
  await verifyHuman(input.captchaToken, 'register');
  const existing = await User.findOne({ where: { email: input.email } });
  if (existing) {
    const emailSent = env.email.required && existing.status === 'pending'
      ? await issueAuthLink(existing, 'email_verification', { awaitDelivery: true })
      : false;
    return { accepted: true, verificationRequired: env.email.required, emailSent };
  }
  const duplicateIdentity = await User.findOne({ where: { [Op.or]: [{ nationalId: input.nationalId }, { kraPin: input.kraPin }] } });
  if (duplicateIdentity) throw new AppError('That National ID or KRA PIN is already registered.', 409, 'IDENTITY_ALREADY_REGISTERED');
  const passwordHash = await bcrypt.hash(input.password, env.auth.bcryptRounds);
  const user = await User.sequelize.transaction(async (transaction) => {
    const created = await User.create({ fullName: input.fullName, email: input.email, phone: input.phone, nationalId: input.nationalId, kraPin: input.kraPin, residentialAddress: input.residentialAddress, accountType: input.accountType, passwordHash, role: 'user', status: env.email.required ? 'pending' : 'active' }, { transaction });
    await recordAuditRequired(
      { user: { id: created.id }, id: sessionMetadata.requestId, ip: sessionMetadata.ip },
      { action: 'auth.register', entityType: 'user', entityId: created.id, metadata: { accountType: created.accountType } },
      transaction,
    );
    return created;
  });
  if (env.email.required) {
    const emailSent = await issueAuthLink(user, 'email_verification', { awaitDelivery: true });
    return { user: publicUser(user), verificationRequired: true, emailSent };
  }
  const session = await issueRefreshToken(user, undefined, env.auth.refreshTtlDays, undefined, sessionMetadata.userAgent);
  return { user: publicUser(user), accessToken: accessToken(user, session.sessionId), refreshToken: session.token, tokenType: 'Bearer', expiresIn: env.auth.accessTtl };
}
export async function login(input, sessionMetadata = {}) {
  const user = await User.unscoped().findOne({ where: { email: input.email }, attributes: ['id', 'fullName', 'email', 'phone', 'nationalId', 'kraPin', 'residentialAddress', 'accountType', 'avatarKey', 'avatarMimeType', 'walletAddress', 'passwordHash', 'role', 'status', 'emailVerifiedAt', 'mfaSecretEncrypted', 'mfaEnabledAt', 'lastLoginAt', 'createdAt', 'updatedAt'] });
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
  if (user.status !== 'active') throw new AppError('Your account is not active', 403, 'ACCOUNT_NOT_ACTIVE');
  if (env.email.required && !user.emailVerifiedAt) throw new AppError('Verify your email before signing in', 403, 'EMAIL_NOT_VERIFIED');
  if (user.mfaEnabledAt) {
    const valid = input.mfaCode && (await verifyTotp({ secret: decryptSecret(user.mfaSecretEncrypted), token: input.mfaCode })).valid;
    if (!valid) throw new AppError('A valid authenticator code is required', 401, 'MFA_REQUIRED');
  }
  user.lastLoginAt = new Date();
  await user.save();
  const session = await issueRefreshToken(user, undefined, input.rememberMe ? 30 : 1, undefined, sessionMetadata.userAgent);
  return { user: publicUser(user), accessToken: accessToken(user, session.sessionId), refreshToken: session.token, tokenType: 'Bearer', expiresIn: env.auth.accessTtl, mfaEnrollmentRequired: env.isProduction && privilegedRoles.has(user.role) && !user.mfaEnabledAt };
}

export async function googleAuth(input, sessionMetadata = {}) {
  if (input.accountType) await verifyHuman(input.captchaToken, 'register');
  if (!googleClient) throw new AppError('Google sign-in is not configured yet.', 503, 'GOOGLE_AUTH_UNAVAILABLE');
  let ticket;
  try {
    ticket = await googleClient.verifyIdToken({ idToken: input.credential, audience: env.googleClientId });
  } catch {
    throw new AppError('Google could not verify this sign-in. Please try again.', 401, 'GOOGLE_AUTH_FAILED');
  }
  const identity = ticket.getPayload();
  if (!identity?.sub || !identity.email || identity.email_verified !== true) {
    throw new AppError('Use a Google account with a verified email address.', 401, 'GOOGLE_EMAIL_UNVERIFIED');
  }

  let user = await User.unscoped().findOne({ where: { email: identity.email.toLowerCase() } });
  if (!user) {
    if (!input.accountType) {
      throw new AppError('Choose an account type to finish Google registration.', 422, 'GOOGLE_REGISTRATION_DETAILS_REQUIRED');
    }
    if (!input.phone || !input.nationalId || !input.kraPin || !input.residentialAddress) {
      throw new AppError('Phone, National ID, KRA PIN and residential address are required to create an account.', 422, 'GOOGLE_REGISTRATION_DETAILS_REQUIRED');
    }
    user = await User.create({
      fullName: String(identity.name || identity.email).slice(0, 120),
      email: identity.email.toLowerCase(),
      phone: input.phone,
      nationalId: input.nationalId,
      kraPin: input.kraPin,
      residentialAddress: input.residentialAddress,
      accountType: input.accountType,
      passwordHash: await bcrypt.hash(crypto.randomBytes(48).toString('base64url'), env.auth.bcryptRounds),
      role: 'user', status: 'active', emailVerifiedAt: new Date(),
    });
  } else {
    if (user.status !== 'active') throw new AppError('Your account is not active. Contact support.', 403, 'ACCOUNT_NOT_ACTIVE');
    if (!user.emailVerifiedAt) { user.emailVerifiedAt = new Date(); user.status = 'active'; await user.save(); }
    if (user.mfaEnabledAt) {
      const valid = input.mfaCode && (await verifyTotp({ secret: decryptSecret(user.mfaSecretEncrypted), token: input.mfaCode })).valid;
      if (!valid) throw new AppError('A valid authenticator app code is required.', 401, 'MFA_REQUIRED');
    }
  }

  user.lastLoginAt = new Date();
  await user.save();
  const session = await issueRefreshToken(user, undefined, input.rememberMe ? 30 : 1, undefined, sessionMetadata.userAgent);
  return { user: publicUser(user), accessToken: accessToken(user, session.sessionId), refreshToken: session.token, tokenType: 'Bearer', expiresIn: env.auth.accessTtl };
}
export async function setupMfa(userId, password) {
  const user = await User.unscoped().findByPk(userId, { attributes: ['id','email','passwordHash','role','mfaSecretEncrypted','mfaEnabledAt'] });
  if (!user) throw new AppError('Account not found', 404, 'USER_NOT_FOUND');
  if (user.mfaEnabledAt) throw new AppError('MFA is already enabled. Contact a security administrator to reset it.', 409, 'MFA_ALREADY_ENABLED');
  if (!(await bcrypt.compare(password, user.passwordHash))) throw new AppError('Password is incorrect', 401, 'INVALID_CREDENTIALS');
  const secret = generateSecret();
  user.mfaSecretEncrypted = encryptSecret(secret); await user.save();
  return { secret, otpauthUrl: generateURI({ issuer: 'LandRegistryChain', label: user.email, secret }) };
}
export async function enableMfa(userId, code) {
  const user = await User.unscoped().findByPk(userId, { attributes: ['id','role','mfaSecretEncrypted','mfaEnabledAt'] });
  if (!user || !user.mfaSecretEncrypted || user.mfaEnabledAt) throw new AppError('Start MFA enrollment first', 400, 'MFA_SETUP_REQUIRED');
  if (!(await verifyTotp({ secret: decryptSecret(user.mfaSecretEncrypted), token: code })).valid) throw new AppError('Authenticator code is invalid', 400, 'INVALID_MFA_CODE');
  user.mfaEnabledAt = new Date(); await user.save();
  return { enabled: true };
}
export async function issueAuthLink(user, purpose, { awaitDelivery = false } = {}) {
  const token = purpose === 'email_verification'
    ? String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
    : crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
  const tokenHash = purpose === 'email_verification'
    ? hashToken(`${user.id}:${token}:${expiresAt.toISOString()}`)
    : hashToken(token);
  const issued = await User.sequelize.transaction(async (transaction) => {
    await User.unscoped().findByPk(user.id, { transaction, lock: transaction.LOCK.UPDATE });
    const recent = await AuthToken.findOne({ where: { userId: user.id, purpose, createdAt: { [Op.gt]: new Date(Date.now() - 60_000) } }, transaction });
    if (recent) return false;
    await AuthToken.update({ usedAt: new Date() }, { where: { userId: user.id, purpose, usedAt: null }, transaction });
    await AuthToken.create({ userId: user.id, tokenHash, purpose, expiresAt }, { transaction });
    return true;
  });
  if (!issued) return false;
  const invalidateFailedToken = async (error) => {
    await AuthToken.update({ usedAt: new Date() }, { where: { tokenHash, usedAt: null } });
    console.error(`[auth] email delivery failed for purpose=${purpose}: ${error.message}`);
  };
  if (awaitDelivery) {
    try {
      await sendAuthLink({ to: user.email, token, purpose });
    } catch (error) {
      await invalidateFailedToken(error);
      throw new AppError('We could not send the email. Check the mail settings and try again shortly.', 503, 'EMAIL_DELIVERY_FAILED');
    }
  } else {
    setImmediate(() => {
      void sendAuthLink({ to: user.email, token, purpose }).catch(async (error) => {
        try { await invalidateFailedToken(error); } catch { console.error(`[auth] failed to invalidate undelivered token for purpose=${purpose}`); }
      });
    });
  }
  return true;
}
export async function verifyEmail(rawToken) {
  return User.sequelize.transaction(async (transaction) => {
    const candidate = await AuthToken.findOne({ where: { tokenHash: hashToken(rawToken), purpose: 'email_verification', usedAt: null }, transaction });
    if (!candidate) throw new AppError('Verification link is invalid or expired', 400, 'INVALID_AUTH_LINK');
    const user = await User.findByPk(candidate.userId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!user) throw new AppError('Account is unavailable', 400, 'INVALID_AUTH_LINK');
    const token = await AuthToken.findOne({ where: { id: candidate.id, usedAt: null }, transaction, lock: transaction.LOCK.UPDATE });
    if (!token || token.expiresAt <= new Date()) throw new AppError('Verification link is invalid or expired', 400, 'INVALID_AUTH_LINK');
    token.usedAt = new Date(); await token.save({ transaction });
    user.emailVerifiedAt = new Date(); user.status = 'active'; await user.save({ transaction });
    return { verified: true };
  });
}
export async function verifyEmailCode(rawEmail, code, sessionMetadata = {}) {
  return User.sequelize.transaction(async (transaction) => {
    const user = await User.unscoped().findOne({
      where: { email: rawEmail.toLowerCase() },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!user) throw new AppError('Verification code is invalid or expired', 400, 'INVALID_AUTH_LINK');

    const candidate = await AuthToken.findOne({
      where: {
        userId: user.id,
        purpose: 'email_verification',
        usedAt: null,
        expiresAt: { [Op.gt]: new Date() },
      },
      order: [['createdAt', 'DESC']],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const expectedHash = candidate
      ? hashToken(`${user.id}:${code}:${candidate.expiresAt.toISOString()}`)
      : null;
    if (!candidate || candidate.tokenHash !== expectedHash) {
      throw new AppError('Verification code is invalid or expired', 400, 'INVALID_AUTH_LINK');
    }

    candidate.usedAt = new Date();
    await candidate.save({ transaction });
    user.emailVerifiedAt = new Date();
    user.status = 'active';
    await user.save({ transaction });
    const session = await issueRefreshToken(user, transaction, undefined, undefined, sessionMetadata.userAgent);
    return { verified: true, user: publicUser(user), accessToken: accessToken(user, session.sessionId), refreshToken: session.token, tokenType: 'Bearer', expiresIn: env.auth.accessTtl };
  });
}

export async function requestEmailVerification(email) {
  const user = await User.unscoped().findOne({ where: { email: email.toLowerCase() } });
  const emailSent = env.email.required && user && !user.emailVerifiedAt && ['pending', 'active'].includes(user.status)
    ? await issueAuthLink(user, 'email_verification', { awaitDelivery: true })
    : false;
  return { accepted: true, emailSent };
}
export async function requestPasswordReset(email, { awaitDelivery = false } = {}) {
  const user = await User.findOne({ where: { email: email.toLowerCase() } });
  if (!user || user.status !== 'active') return { accepted: true, emailSent: false };
  const emailSent = await issueAuthLink(user, 'password_reset', { awaitDelivery });
  return { accepted: true, emailSent };
}
export async function resetPassword(rawToken, newPassword) {
  const passwordHash = await bcrypt.hash(newPassword, env.auth.bcryptRounds);
  await User.sequelize.transaction(async (transaction) => {
    const candidate = await AuthToken.findOne({ where: { tokenHash: hashToken(rawToken), purpose: 'password_reset', usedAt: null }, transaction });
    if (!candidate) throw new AppError('Password reset link is invalid or expired', 400, 'INVALID_AUTH_LINK');
    const user = await User.findByPk(candidate.userId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!user || user.status !== 'active') throw new AppError('Account is unavailable', 400, 'INVALID_AUTH_LINK');
    const token = await AuthToken.findOne({ where: { id: candidate.id, usedAt: null }, transaction, lock: transaction.LOCK.UPDATE });
    if (!token || token.expiresAt <= new Date()) throw new AppError('Password reset link is invalid or expired', 400, 'INVALID_AUTH_LINK');
    token.usedAt = new Date(); await token.save({ transaction });
    user.passwordHash = passwordHash; await user.save({ transaction });
    await RefreshToken.update({ revokedAt: new Date() }, { where: { userId: user.id, revokedAt: null }, transaction });
    await AuthToken.update({ usedAt: new Date() }, { where: { userId: user.id, purpose: 'password_reset', usedAt: null }, transaction });
  });
  return { reset: true };
}
export async function refresh(rawToken) {
  const tokenHash = hashToken(rawToken);
  return User.sequelize.transaction(async (transaction) => {
    const record = await RefreshToken.findOne({ where: { tokenHash }, transaction, lock: transaction.LOCK.UPDATE });
    if (!record) throw new AppError('Refresh token is invalid or expired', 401, 'INVALID_REFRESH_TOKEN');
    // Reusing an already rotated/revoked token is a strong signal of theft:
    // revoke every active session for that user instead of silently failing.
    if (record.revokedAt) {
      await RefreshToken.update(
        { revokedAt: new Date() },
        { where: { userId: record.userId, revokedAt: null }, transaction }
      );
      throw new AppError('Refresh token reuse detected; all sessions have been revoked', 401, 'REFRESH_TOKEN_REUSED');
    }
    if (record.expiresAt <= new Date()) throw new AppError('Refresh token is invalid or expired', 401, 'INVALID_REFRESH_TOKEN');
    const user = await User.findByPk(record.userId, { transaction });
    if (!user || user.status !== 'active' || user.deletedAt) throw new AppError('Account is unavailable', 401, 'ACCOUNT_UNAVAILABLE');
    record.revokedAt = new Date();
    await record.save({ transaction });
    // Opportunistic cleanup so expired rows do not accumulate forever.
    await RefreshToken.destroy({ where: { userId: user.id, expiresAt: { [Op.lt]: new Date() } }, transaction });
    const nextSession = await issueRefreshToken(user, transaction, undefined, record.sessionId, record.userAgent);
    return { user: publicUser(user), accessToken: accessToken(user, record.sessionId), refreshToken: nextSession.token, tokenType: 'Bearer', expiresIn: env.auth.accessTtl };
  });
}

export async function listSessions(userId, currentSessionId) {
  const rows = await RefreshToken.findAll({
    where: { userId, revokedAt: null, expiresAt: { [Op.gt]: new Date() } },
    attributes: ['sessionId', 'userAgent', 'createdAt', 'expiresAt'],
    order: [['createdAt', 'DESC']],
  });
  const uniqueSessions = new Map();
  for (const row of rows) {
    if (!uniqueSessions.has(row.sessionId)) uniqueSessions.set(row.sessionId, {
      id: row.sessionId,
      device: row.userAgent || 'Unknown device',
      signedInAt: row.createdAt,
      expiresAt: row.expiresAt,
      current: Boolean(currentSessionId && row.sessionId === currentSessionId),
    });
  }
  return [...uniqueSessions.values()];
}

export async function revokeSession(userId, sessionId) {
  const [revoked] = await RefreshToken.update({ revokedAt: new Date() }, {
    where: { userId, sessionId, revokedAt: null },
  });
  if (!revoked) throw new AppError('That session is already signed out or unavailable.', 404, 'SESSION_NOT_FOUND');
  return { revoked: true };
}

export async function revokeOtherSessions(userId, currentSessionId) {
  const where = { userId, revokedAt: null, expiresAt: { [Op.gt]: new Date() } };
  if (currentSessionId) where.sessionId = { [Op.ne]: currentSessionId };
  const [revoked] = await RefreshToken.update({ revokedAt: new Date() }, { where });
  return { revokedSessions: revoked };
}
export async function logout(rawToken) {
  if (!rawToken) return;
  await RefreshToken.update({ revokedAt: new Date() }, { where: { tokenHash: hashToken(rawToken), revokedAt: null } });
}

export async function changePassword(userId, { currentPassword, newPassword }) {
  const user = await User.unscoped().findByPk(userId, { attributes: ['id', 'passwordHash', 'status'] });
  if (!user) throw new AppError('User not found', 404, 'USER_NOT_FOUND');
  if (user.status !== 'active') throw new AppError('Account is not active', 403, 'ACCOUNT_NOT_ACTIVE');
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw new AppError('Current password is incorrect', 401, 'INVALID_CURRENT_PASSWORD');
  }
  const passwordHash = await bcrypt.hash(newPassword, env.auth.bcryptRounds);
  user.passwordHash = passwordHash;
  await user.save();
  // A password change invalidates every other session: revoke all outstanding
  // refresh tokens so the user must sign in again everywhere with the new password.
  await RefreshToken.update({ revokedAt: new Date() }, { where: { userId: user.id, revokedAt: null } });
  return publicUser(user);
}
export async function cleanupExpiredRefreshTokens() {
  return RefreshToken.destroy({ where: { expiresAt: { [Op.lt]: new Date() } } });
}
export { publicUser };
