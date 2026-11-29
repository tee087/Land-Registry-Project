import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export default sequelize.define('BoardApplication', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  boardId: { type: DataTypes.BIGINT, allowNull: false, field: 'board_id' },
  transferId: { type: DataTypes.BIGINT, allowNull: false, unique: true, field: 'transfer_id' },
  parcelId: { type: DataTypes.BIGINT, allowNull: false, field: 'parcel_id' },
  requestedBy: { type: DataTypes.BIGINT, allowNull: false, field: 'requested_by' },
  status: { type: DataTypes.ENUM('submitted', 'under_review', 'information_required', 'consented', 'rejected', 'withdrawn'), allowNull: false, defaultValue: 'submitted' },
  applicabilityBasis: { type: DataTypes.TEXT, allowNull: false, field: 'applicability_basis' },
  informationRequest: { type: DataTypes.TEXT, allowNull: true, field: 'information_request' },
  applicantResponse: { type: DataTypes.TEXT, allowNull: true, field: 'applicant_response' },
  meetingId: { type: DataTypes.BIGINT, allowNull: true, field: 'meeting_id' },
  decisionReason: { type: DataTypes.TEXT, allowNull: true, field: 'decision_reason' },
  decisionSignedByAppointmentId: { type: DataTypes.BIGINT, allowNull: true, field: 'decision_signed_by_appointment_id' },
  decisionSignedAt: { type: DataTypes.DATE, allowNull: true, field: 'decision_signed_at' },
  decisionDigest: { type: DataTypes.CHAR(64), allowNull: true, field: 'decision_digest' },
}, { tableName: 'board_applications', underscored: true, timestamps: true });
