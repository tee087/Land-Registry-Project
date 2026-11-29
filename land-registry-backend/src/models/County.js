import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export default sequelize.define('County', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  name: { type: DataTypes.STRING(80), allowNull: false },
  code: { type: DataTypes.STRING(20), allowNull: true },
  status: { type: DataTypes.ENUM('active', 'inactive'), allowNull: false, defaultValue: 'active' },
}, { tableName: 'counties', underscored: true, timestamps: true });
