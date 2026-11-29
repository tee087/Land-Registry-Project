import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const AccountDeletionRequest = sequelize.define('AccountDeletionRequest', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT, allowNull: false, field: 'user_id' },
  status: { type: DataTypes.ENUM('pending', 'approved', 'rejected', 'cancelled'), allowNull: false, defaultValue: 'pending' },
  reason: { type: DataTypes.STRING(500), allowNull: true },
  reviewedBy: { type: DataTypes.BIGINT, allowNull: true, field: 'reviewed_by' },
  reviewNotes: { type: DataTypes.STRING(500), allowNull: true, field: 'review_notes' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' },
}, { tableName: 'account_deletion_requests', underscored: true });

export default AccountDeletionRequest;
