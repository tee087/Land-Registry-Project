import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export default sequelize.define('BoardDeliberation', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  applicationId: { type: DataTypes.BIGINT, allowNull: false, field: 'application_id' },
  meetingId: { type: DataTypes.BIGINT, allowNull: false, field: 'meeting_id' },
  memberAppointmentId: { type: DataTypes.BIGINT, allowNull: false, field: 'member_appointment_id' },
  vote: { type: DataTypes.ENUM('consent', 'reject', 'abstain'), allowNull: false },
  remarks: { type: DataTypes.TEXT, allowNull: false },
  createdAt: { type: DataTypes.DATE, allowNull: false, field: 'created_at' },
}, { tableName: 'board_deliberations', underscored: true, timestamps: false, indexes: [{ unique: true, fields: ['application_id', 'member_appointment_id'] }] });
