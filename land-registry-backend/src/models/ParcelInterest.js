import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export default sequelize.define('ParcelInterest', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  parcelId: { type: DataTypes.BIGINT, allowNull: false, field: 'parcel_id' },
  interestType: { type: DataTypes.ENUM('encumbrance', 'charge', 'caution', 'restriction'), allowNull: false, field: 'interest_type' },
  status: { type: DataTypes.ENUM('active', 'discharged', 'expired', 'withdrawn'), allowNull: false, defaultValue: 'active' },
  reference: { type: DataTypes.STRING(120), allowNull: true },
  description: { type: DataTypes.TEXT, allowNull: false },
  holder: { type: DataTypes.STRING(180), allowNull: true },
  amount: { type: DataTypes.DECIMAL(16, 2), allowNull: true },
  currency: { type: DataTypes.STRING(3), allowNull: true },
  effectiveAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'effective_at' },
  expiresAt: { type: DataTypes.DATEONLY, allowNull: true, field: 'expires_at' },
  documentId: { type: DataTypes.BIGINT, allowNull: true, field: 'document_id' },
  recordedBy: { type: DataTypes.BIGINT, allowNull: false, field: 'recorded_by' },
}, { tableName: 'parcel_interests', underscored: true, timestamps: true });
