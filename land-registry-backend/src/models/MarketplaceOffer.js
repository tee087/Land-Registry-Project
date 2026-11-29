import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const MarketplaceOffer = sequelize.define('MarketplaceOffer', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  listingId: { type: DataTypes.BIGINT, allowNull: false, field: 'listing_id' },
  buyerId: { type: DataTypes.BIGINT, allowNull: false, field: 'buyer_id' },
  sellerId: { type: DataTypes.BIGINT, allowNull: false, field: 'seller_id' },
  proposerId: { type: DataTypes.BIGINT, allowNull: false, field: 'proposer_id' },
  recipientId: { type: DataTypes.BIGINT, allowNull: false, field: 'recipient_id' },
  previousOfferId: { type: DataTypes.BIGINT, allowNull: true, field: 'previous_offer_id' },
  amountKes: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'amount_kes' },
  message: { type: DataTypes.TEXT, allowNull: true },
  expiresAt: { type: DataTypes.DATE, allowNull: true, field: 'expires_at' },
}, { tableName: 'marketplace_offers', underscored: true, timestamps: true });

export default MarketplaceOffer;
