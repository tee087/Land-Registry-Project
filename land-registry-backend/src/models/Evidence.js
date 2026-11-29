import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const Evidence = sequelize.define('Evidence', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  parcelId: { type: DataTypes.BIGINT, allowNull: true, field: 'parcel_id' },
  custodyRef: { type: DataTypes.STRING(80), allowNull: false, unique: true, field: 'custody_ref' },
  description: { type: DataTypes.TEXT, allowNull: false },
  originalName: { type: DataTypes.STRING(255), allowNull: true, field: 'original_name' },
  storageKey: { type: DataTypes.STRING(512), allowNull: true, unique: true, field: 'storage_key' },
  mimeType: { type: DataTypes.STRING(160), allowNull: true, field: 'mime_type' },
  sizeBytes: { type: DataTypes.BIGINT, allowNull: true, field: 'size_bytes' },
  sha256: { type: DataTypes.CHAR(64), allowNull: true },
  integrityVerifiedAt: { type: DataTypes.DATE, allowNull: true, field: 'integrity_verified_at' },
  collectedBy: { type: DataTypes.BIGINT, allowNull: true, field: 'collected_by' },
  status: { type: DataTypes.ENUM('collected', 'in_custody', 'analyzed', 'released'), allowNull: false, defaultValue: 'collected' },
}, { tableName: 'evidence', underscored: true, timestamps: true });

export default Evidence;
