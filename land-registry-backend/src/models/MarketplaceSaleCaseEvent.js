import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const MarketplaceSaleCaseEvent = sequelize.define('MarketplaceSaleCaseEvent', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  saleCaseId: { type: DataTypes.BIGINT, allowNull: false, field: 'sale_case_id' },
  actorId: { type: DataTypes.BIGINT, allowNull: true, field: 'actor_id' },
  action: { type: DataTypes.STRING(60), allowNull: false },
  fromStatus: { type: DataTypes.STRING(40), allowNull: true, field: 'from_status' },
  toStatus: { type: DataTypes.STRING(40), allowNull: false, field: 'to_status' },
  note: { type: DataTypes.TEXT, allowNull: true },
  createdAt: { type: DataTypes.DATE, allowNull: false, field: 'created_at' },
}, { tableName: 'marketplace_sale_case_events', underscored: true, timestamps: false });

export default MarketplaceSaleCaseEvent;
