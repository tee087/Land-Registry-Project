import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export default sequelize.define('LandControlBoard', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  landControlAreaId: { type: DataTypes.BIGINT, allowNull: false, unique: true, field: 'land_control_area_id' },
  name: { type: DataTypes.STRING(160), allowNull: false },
  reference: { type: DataTypes.STRING(60), allowNull: false, unique: true },
  status: { type: DataTypes.ENUM('active', 'inactive'), allowNull: false, defaultValue: 'active' },
  decisionQuorum: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1, field: 'decision_quorum' },
}, { tableName: 'land_control_boards', underscored: true, timestamps: true });
