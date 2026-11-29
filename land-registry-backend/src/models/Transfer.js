import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const Transfer = sequelize.define('Transfer', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  parcelId: { type: DataTypes.BIGINT, allowNull: false, field: 'parcel_id' },
  fromOwnerId: { type: DataTypes.BIGINT, allowNull: false, field: 'from_owner_id' },
  toOwnerId: { type: DataTypes.BIGINT, allowNull: false, field: 'to_owner_id' },
  salePriceKes: { type: DataTypes.DECIMAL(16, 2), allowNull: true, field: 'sale_price_kes' },
  initiatedBy: { type: DataTypes.BIGINT, allowNull: false, field: 'initiated_by' },
  status: { type: DataTypes.ENUM('pending', 'approved', 'rejected', 'cancelled'), allowNull: false, defaultValue: 'pending' },
  boardConsentRequired: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'board_consent_required' },
  boardConsentStatus: { type: DataTypes.ENUM('not_required', 'pending', 'granted', 'rejected'), allowNull: false, defaultValue: 'not_required', field: 'board_consent_status' },
  reviewedBy: { type: DataTypes.BIGINT, allowNull: true, field: 'reviewed_by' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' },
  notes: { type: DataTypes.TEXT, allowNull: true },
}, { tableName: 'transfers', underscored: true, timestamps: true });

export default Transfer;
