import { AppError } from '../utils/responseHandler.js';

// Roles are deliberately assigned by trusted administrators, never by public registration.
export const ROLE_PERMISSIONS = Object.freeze({
  user: ['profile:read', 'profile:update', 'land:read:own', 'registration:create', 'registration:read:own', 'transfer:create', 'transfer:read:own', 'document:create', 'document:read:own', 'survey:request', 'survey:read:own', 'survey:document:create'],
  registrar: ['profile:read', 'land:read', 'land:create', 'land:update', 'registration:read', 'registration:review', 'transfer:create', 'transfer:read', 'transfer:review', 'document:read', 'document:verify', 'survey:request', 'survey:document:create'],
  // Surveyors work only on requests assigned to their verified staff account.
  // Parcel and document access is scoped by the survey request handlers.
  surveyor: ['profile:read', 'survey:read:assigned', 'survey:review:assigned', 'survey:document:create'],
  registered_valuer: ['profile:read', 'valuation:create', 'valuation:read:assigned'],
  // Board members receive parcel/transfer information only through an
  // application linked to their active Board appointment.
  land_control_board_member: ['profile:read', 'board:review'],
  administrator: ['profile:read', 'land:read', 'registration:read', 'transfer:read', 'document:read', 'document:read:case', 'audit:read'],
  // Operational administration deliberately excludes registry decisions and
  // professional appointment powers. Administrator routes use role checks.
  system_administrator: ['profile:read', 'land:read', 'registration:read', 'transfer:read', 'document:read', 'document:read:case', 'survey:request', 'audit:read'],
  super_administrator: ['*'],
  investigator: ['profile:read', 'land:read', 'investigation:read', 'investigation:update', 'document:read:case'],
  auditor: ['profile:read', 'audit:read', 'land:read', 'registration:read', 'transfer:read'],
});
export function authorize(...required) {
  return (req, res, next) => {
    if (!req.user) return next(new AppError('Authentication required', 401, 'AUTHENTICATION_REQUIRED'));
    const permissions = ROLE_PERMISSIONS[req.user.role] || [];
    if (permissions.includes('*') || required.every((permission) => permissions.includes(permission))) return next();
    return next(new AppError('You do not have permission to perform this action', 403, 'FORBIDDEN'));
  };
}
export function authorizeRoles(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(new AppError('Authentication required', 401, 'AUTHENTICATION_REQUIRED'));
    if (roles.includes(req.user.role)) return next();
    return next(new AppError('Your role cannot perform this action', 403, 'FORBIDDEN'));
  };
}
