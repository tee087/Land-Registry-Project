import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export default sequelize.define('BoardMemberAppointment', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  boardId: { type: DataTypes.BIGINT, allowNull: false, field: 'board_id' },
  userId: { type: DataTypes.BIGINT, allowNull: false, field: 'user_id' },
  authorityRole: { type: DataTypes.ENUM('chairperson', 'secretary', 'member'), allowNull: false, defaultValue: 'member', field: 'authority_role' },
  appointmentStatus: { type: DataTypes.ENUM('active', 'suspended', 'revoked', 'expired'), allowNull: false, defaultValue: 'active', field: 'appointment_status' },
  authorityReference: { type: DataTypes.STRING(160), allowNull: false, field: 'authority_reference' },
  authorityIssuer: { type: DataTypes.STRING(160), allowNull: false, field: 'authority_issuer' },
  startsAt: { type: DataTypes.DATEONLY, allowNull: false, field: 'starts_at' },
  endsAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'ends_at' },
  appointedBy: { type: DataTypes.BIGINT, allowNull: false, field: 'appointed_by' },
  revokedAt: { type: DataTypes.DATE, allowNull: true, field: 'revoked_at' },
  revocationReason: { type: DataTypes.TEXT, allowNull: true, field: 'revocation_reason' },
}, { tableName: 'board_member_appointments', underscored: true, timestamps: true });
