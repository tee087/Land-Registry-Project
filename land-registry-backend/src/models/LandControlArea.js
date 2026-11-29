import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export default sequelize.define('LandControlArea', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  subCountyId: { type: DataTypes.BIGINT, allowNull: false, field: 'sub_county_id' },
  name: { type: DataTypes.STRING(120), allowNull: false },
  code: { type: DataTypes.STRING(40), allowNull: true, unique: true },
  status: { type: DataTypes.ENUM('active', 'inactive'), allowNull: false, defaultValue: 'active' },
}, { tableName: 'land_control_areas', underscored: true, timestamps: true, indexes: [{ unique: true, fields: ['sub_county_id', 'name'] }] });
