import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export default sequelize.define('AuthorityRoleAssignment', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT, allowNull: false, field: 'user_id' },
  role: { type: DataTypes.ENUM('registrar', 'surveyor', 'registered_valuer', 'investigator', 'auditor', 'system_administrator', 'super_administrator'), allowNull: false },
  status: { type: DataTypes.ENUM('active', 'revoked', 'expired'), allowNull: false, defaultValue: 'active' },
  assignmentReference: { type: DataTypes.STRING(160), allowNull: false, field: 'assignment_reference' },
  authorityIssuer: { type: DataTypes.STRING(160), allowNull: false, field: 'authority_issuer' },
  startsAt: { type: DataTypes.DATEONLY, allowNull: false, field: 'starts_at' },
  endsAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'ends_at' },
  assignedBy: { type: DataTypes.BIGINT, allowNull: false, field: 'assigned_by' },
  revokedAt: { type: DataTypes.DATE, allowNull: true, field: 'revoked_at' },
  revocationReason: { type: DataTypes.TEXT, allowNull: true, field: 'revocation_reason' },
}, { tableName: 'authority_role_assignments', underscored: true, timestamps: true });
