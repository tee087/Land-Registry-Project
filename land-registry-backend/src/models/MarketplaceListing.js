import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const MarketplaceListing = sequelize.define('MarketplaceListing', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  parcelId: { type: DataTypes.BIGINT, allowNull: false, unique: true, field: 'parcel_id' },
  sellerId: { type: DataTypes.BIGINT, allowNull: false, field: 'seller_id' },
  askingPriceKes: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'asking_price_kes' },
  description: { type: DataTypes.TEXT, allowNull: true },
  status: { type: DataTypes.ENUM('draft', 'pending_review', 'published', 'under_offer', 'rejected', 'suspended', 'withdrawn', 'sold'), allowNull: false, defaultValue: 'draft' },
  reviewedBy: { type: DataTypes.BIGINT, allowNull: true, field: 'reviewed_by' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' },
  reviewNotes: { type: DataTypes.TEXT, allowNull: true, field: 'review_notes' },
}, { tableName: 'marketplace_listings', underscored: true, timestamps: true });

export default MarketplaceListing;
