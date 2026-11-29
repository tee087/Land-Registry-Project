import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const Registration = sequelize.define('Registration', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  parcelId: { type: DataTypes.BIGINT, allowNull: false, field: 'parcel_id' },
  applicantId: { type: DataTypes.BIGINT, allowNull: false, field: 'applicant_id' },
  claimDetails: { type: DataTypes.JSONB, allowNull: true, field: 'claim_details' },
  status: { type: DataTypes.ENUM('draft', 'submitted', 'under_review', 'information_requested', 'approved', 'rejected'), allowNull: false, defaultValue: 'submitted' },
  reviewStage: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'document_review', field: 'review_stage' },
  informationRequest: { type: DataTypes.TEXT, allowNull: true, field: 'information_request' },
  applicantResponse: { type: DataTypes.TEXT, allowNull: true, field: 'applicant_response' },
  flagged: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  flagNotes: { type: DataTypes.TEXT, allowNull: true, field: 'flag_notes' },
  reviewedBy: { type: DataTypes.BIGINT, allowNull: true, field: 'reviewed_by' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' },
  decisionNotes: { type: DataTypes.TEXT, allowNull: true, field: 'decision_notes' },
}, { tableName: 'registrations', underscored: true, timestamps: true });

export default Registration;
