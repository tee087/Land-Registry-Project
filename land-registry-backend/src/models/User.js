import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const User = sequelize.define('User', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  fullName: { type: DataTypes.STRING(120), allowNull: false, field: 'full_name' },
  email: { type: DataTypes.STRING(190), allowNull: false, unique: true, set(value) { this.setDataValue('email', value?.trim().toLowerCase()); } },
  phone: { type: DataTypes.STRING(20), allowNull: true, unique: true },
  nationalId: { type: DataTypes.STRING(32), allowNull: true, unique: true, field: 'national_id' },
  kraPin: { type: DataTypes.STRING(16), allowNull: true, unique: true, field: 'kra_pin', set(value) { this.setDataValue('kraPin', value?.trim().toUpperCase() ?? null); } },
  residentialAddress: { type: DataTypes.STRING(500), allowNull: true, field: 'residential_address' },
  accountType: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'buyer_seller', field: 'account_type' },
  avatarKey: { type: DataTypes.STRING(512), allowNull: true, field: 'avatar_key' },
  avatarMimeType: { type: DataTypes.STRING(40), allowNull: true, field: 'avatar_mime_type' },
  walletAddress: { type: DataTypes.STRING(42), allowNull: true, unique: true, field: 'wallet_address' },
  passwordHash: { type: DataTypes.STRING(255), allowNull: false, field: 'password_hash' },
  // Legacy database enum values are migrated to these roles; they are not assignable by the app.
  role: { type: DataTypes.ENUM('user', 'registrar', 'surveyor', 'registered_valuer', 'land_control_board_member', 'system_administrator', 'super_administrator', 'investigator', 'auditor'), allowNull: false, defaultValue: 'user' },
  status: { type: DataTypes.ENUM('pending', 'active', 'suspended', 'disabled'), allowNull: false, defaultValue: 'active' },
  emailVerifiedAt: { type: DataTypes.DATE, allowNull: true, field: 'email_verified_at' },
  mfaSecretEncrypted: { type: DataTypes.TEXT, allowNull: true, field: 'mfa_secret_encrypted' },
  mfaEnabledAt: { type: DataTypes.DATE, allowNull: true, field: 'mfa_enabled_at' },
  deletedAt: { type: DataTypes.DATE, allowNull: true, field: 'deleted_at' },
  lastLoginAt: { type: DataTypes.DATE, allowNull: true, field: 'last_login_at' },
}, { tableName: 'users', defaultScope: { attributes: { exclude: ['passwordHash'] } }, scopes: { withPassword: { attributes: { include: ['passwordHash'] } } } });

export default User;
