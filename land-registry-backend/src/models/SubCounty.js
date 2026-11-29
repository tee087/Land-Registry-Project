import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export default sequelize.define('SubCounty', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  countyId: { type: DataTypes.BIGINT, allowNull: false, field: 'county_id' },
  name: { type: DataTypes.STRING(80), allowNull: false },
  code: { type: DataTypes.STRING(24), allowNull: true },
  status: { type: DataTypes.ENUM('active', 'inactive'), allowNull: false, defaultValue: 'active' },
}, { tableName: 'sub_counties', underscored: true, timestamps: true, indexes: [{ unique: true, fields: ['county_id', 'name'] }] });
