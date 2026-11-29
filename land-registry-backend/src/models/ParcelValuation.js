import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const ParcelValuation = sequelize.define('ParcelValuation', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  parcelId: { type: DataTypes.BIGINT, allowNull: false, field: 'parcel_id' },
  submittedBy: { type: DataTypes.BIGINT, allowNull: false, field: 'submitted_by' },
  reviewedBy: { type: DataTypes.BIGINT, allowNull: true, field: 'reviewed_by' },
  reportDocumentId: { type: DataTypes.BIGINT, allowNull: true, field: 'report_document_id' },
  valueKes: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'value_kes' },
  method: { type: DataTypes.ENUM('registered_appraisal', 'comparable_sales', 'administrative', 'owner_estimate'), allowNull: false },
  source: { type: DataTypes.STRING(255), allowNull: false },
  valuerReference: { type: DataTypes.STRING(160), allowNull: true, field: 'valuer_reference' },
  confidence: { type: DataTypes.ENUM('low', 'medium', 'high'), allowNull: false, defaultValue: 'medium' },
  status: { type: DataTypes.ENUM('submitted', 'approved', 'rejected', 'superseded'), allowNull: false, defaultValue: 'submitted' },
  effectiveDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_date' },
  notes: { type: DataTypes.TEXT, allowNull: true },
}, { tableName: 'parcel_valuations', underscored: true, timestamps: true });

export default ParcelValuation;
