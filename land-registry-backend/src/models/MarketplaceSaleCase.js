import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const MarketplaceSaleCase = sequelize.define('MarketplaceSaleCase', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  listingId: { type: DataTypes.BIGINT, allowNull: false, field: 'listing_id' },
  acceptedOfferId: { type: DataTypes.BIGINT, allowNull: false, unique: true, field: 'accepted_offer_id' },
  transferId: { type: DataTypes.BIGINT, allowNull: true, unique: true, field: 'transfer_id' },
  buyerId: { type: DataTypes.BIGINT, allowNull: false, field: 'buyer_id' },
  sellerId: { type: DataTypes.BIGINT, allowNull: false, field: 'seller_id' },
  agreedPriceKes: { type: DataTypes.DECIMAL(16, 2), allowNull: false, field: 'agreed_price_kes' },
  status: { type: DataTypes.ENUM('agreement', 'due_diligence', 'documents', 'consent_check', 'consent_pending', 'consent_approved', 'consent_not_required', 'transfer_filed', 'registry_review', 'completed', 'cancelled', 'disputed'), allowNull: false, defaultValue: 'agreement' },
  consentApplicability: { type: DataTypes.ENUM('unassessed', 'required', 'not_required'), allowNull: false, defaultValue: 'unassessed', field: 'consent_applicability' },
  consentReason: { type: DataTypes.TEXT, allowNull: true, field: 'consent_reason' },
}, { tableName: 'marketplace_sale_cases', underscored: true, timestamps: true });

export default MarketplaceSaleCase;
