import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export default sequelize.define('BoardMeeting', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  boardId: { type: DataTypes.BIGINT, allowNull: false, field: 'board_id' },
  reference: { type: DataTypes.STRING(80), allowNull: false },
  scheduledAt: { type: DataTypes.DATE, allowNull: false, field: 'scheduled_at' },
  status: { type: DataTypes.ENUM('scheduled', 'held', 'cancelled'), allowNull: false, defaultValue: 'scheduled' },
  venue: { type: DataTypes.STRING(180), allowNull: true },
  agenda: { type: DataTypes.TEXT, allowNull: false },
  quorumRequired: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1, field: 'quorum_required' },
  minutesDocumentId: { type: DataTypes.BIGINT, allowNull: true, field: 'minutes_document_id' },
  createdBy: { type: DataTypes.BIGINT, allowNull: false, field: 'created_by' },
}, { tableName: 'board_meetings', underscored: true, timestamps: true, indexes: [{ unique: true, fields: ['board_id', 'reference'] }] });
