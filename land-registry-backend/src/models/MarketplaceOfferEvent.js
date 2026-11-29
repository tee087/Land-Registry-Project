import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const MarketplaceOfferEvent = sequelize.define('MarketplaceOfferEvent', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  offerId: { type: DataTypes.BIGINT, allowNull: false, field: 'offer_id' },
  actorId: { type: DataTypes.BIGINT, allowNull: true, field: 'actor_id' },
  action: { type: DataTypes.ENUM('submitted', 'accepted', 'rejected', 'countered', 'withdrawn', 'expired', 'deal_created'), allowNull: false },
  counterOfferId: { type: DataTypes.BIGINT, allowNull: true, field: 'counter_offer_id' },
  note: { type: DataTypes.TEXT, allowNull: true },
  createdAt: { type: DataTypes.DATE, allowNull: false, field: 'created_at' },
}, { tableName: 'marketplace_offer_events', underscored: true, timestamps: false });

export default MarketplaceOfferEvent;
