import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const LandParcel = sequelize.define('LandParcel', {
  id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  parcelNumber: { type: DataTypes.STRING(80), allowNull: false, unique: true, field: 'parcel_number', set(value) { this.setDataValue('parcelNumber', value?.trim().toUpperCase()); } },
  county: { type: DataTypes.STRING(80), allowNull: false },
  subCounty: { type: DataTypes.STRING(80), allowNull: true, field: 'sub_county' },
  locality: { type: DataTypes.STRING(120), allowNull: true },
  landControlArea: { type: DataTypes.STRING(120), allowNull: true, field: 'land_control_area' },
  block: { type: DataTypes.STRING(80), allowNull: true },
  location: { type: DataTypes.STRING(160), allowNull: true },
  areaHectares: { type: DataTypes.DECIMAL(12, 4), allowNull: true, field: 'area_hectares' },
  tenure: { type: DataTypes.STRING(80), allowNull: true },
  landUse: { type: DataTypes.STRING(120), allowNull: true, field: 'land_use' },
  classification: { type: DataTypes.STRING(120), allowNull: true },
  cadastralReference: { type: DataTypes.STRING(160), allowNull: true, field: 'cadastral_reference' },
  locationSource: { type: DataTypes.ENUM('official_cadastral', 'approximate', 'user_submitted'), allowNull: false, defaultValue: 'approximate', field: 'location_source' },
  officialCadastralGeometry: { type: DataTypes.JSON, allowNull: true, field: 'official_cadastral_geometry' },
  officialCadastralSource: { type: DataTypes.STRING(255), allowNull: true, field: 'official_cadastral_source' },
  officialCadastralDocumentId: { type: DataTypes.BIGINT, allowNull: true, field: 'official_cadastral_document_id' },
  cadastralInformation: { type: DataTypes.JSON, allowNull: true, field: 'cadastral_information' },
  surveyInformation: { type: DataTypes.JSON, allowNull: true, field: 'survey_information' },
  encumbrances: { type: DataTypes.JSON, allowNull: true },
  restrictions: { type: DataTypes.JSON, allowNull: true },
  cautions: { type: DataTypes.JSON, allowNull: true },
  charges: { type: DataTypes.JSON, allowNull: true },
  consents: { type: DataTypes.JSON, allowNull: true },
  latitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
  longitude: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
  status: { type: DataTypes.ENUM('active', 'frozen', 'disputed', 'archived'), allowNull: false, defaultValue: 'active' },
  registeredBy: { type: DataTypes.BIGINT, allowNull: true, field: 'registered_by' },
}, { tableName: 'land_parcels', underscored: true, timestamps: true });

export default LandParcel;
