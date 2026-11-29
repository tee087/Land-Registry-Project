import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const SurveyRequest = sequelize.define('SurveyRequest', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  parcelId: { type: DataTypes.BIGINT, allowNull: false, field: 'parcel_id' },
  requesterId: { type: DataTypes.BIGINT, allowNull: false, field: 'requester_id' },
  assignedSurveyorId: { type: DataTypes.BIGINT, allowNull: true, field: 'assigned_surveyor_id' },
  requestType: { type: DataTypes.ENUM('boundary_verification', 'survey_plan', 'coordinates_verification', 'subdivision', 'amalgamation', 'cadastral_update'), allowNull: false, field: 'request_type' },
  status: { type: DataTypes.ENUM('submitted', 'assigned', 'in_review', 'information_requested', 'information_provided', 'completed', 'rejected'), allowNull: false, defaultValue: 'submitted' },
  details: { type: DataTypes.TEXT, allowNull: false },
  informationRequest: { type: DataTypes.TEXT, allowNull: true, field: 'information_request' },
  requesterResponse: { type: DataTypes.TEXT, allowNull: true, field: 'requester_response' },
  surveyData: { type: DataTypes.JSON, allowNull: true, field: 'survey_data' },
  decisionNotes: { type: DataTypes.TEXT, allowNull: true, field: 'decision_notes' },
  attestation: { type: DataTypes.JSON, allowNull: true },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' },
}, { tableName: 'survey_requests', underscored: true, timestamps: true });

export default SurveyRequest;
