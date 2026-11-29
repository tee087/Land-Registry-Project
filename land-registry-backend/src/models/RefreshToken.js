import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import User from './User.js';

const RefreshToken = sequelize.define('RefreshToken', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT, allowNull: false, field: 'user_id' },
  tokenHash: { type: DataTypes.CHAR(64), allowNull: false, unique: true, field: 'token_hash' },
  sessionId: { type: DataTypes.STRING(36), allowNull: false, field: 'session_id' },
  userAgent: { type: DataTypes.STRING(500), allowNull: true, field: 'user_agent' },
  expiresAt: { type: DataTypes.DATE, allowNull: false, field: 'expires_at' },
  revokedAt: { type: DataTypes.DATE, allowNull: true, field: 'revoked_at' },
}, { tableName: 'refresh_tokens', updatedAt: false });
User.hasMany(RefreshToken, { foreignKey: 'userId', as: 'refreshTokens' });
RefreshToken.belongsTo(User, { foreignKey: 'userId', as: 'user' });
export default RefreshToken;
