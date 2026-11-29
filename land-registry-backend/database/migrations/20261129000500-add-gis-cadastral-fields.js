'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('land_parcels', 'sub_county', { type: Sequelize.STRING(80), allowNull: true });
    await queryInterface.addColumn('land_parcels', 'locality', { type: Sequelize.STRING(120), allowNull: true });
    await queryInterface.addColumn('land_parcels', 'land_control_area', { type: Sequelize.STRING(120), allowNull: true });
    await queryInterface.addColumn('land_parcels', 'location_source', {
      type: Sequelize.ENUM('official_cadastral', 'approximate', 'user_submitted'),
      allowNull: false,
      defaultValue: 'approximate',
    });
    await queryInterface.addColumn('land_parcels', 'official_cadastral_geometry', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addColumn('land_parcels', 'official_cadastral_source', { type: Sequelize.STRING(255), allowNull: true });
    await queryInterface.addColumn('land_parcels', 'official_cadastral_document_id', {
      type: Sequelize.BIGINT,
      allowNull: true,
      references: { model: 'documents', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });
    await queryInterface.addIndex('land_parcels', ['county', 'sub_county', 'locality']);
    await queryInterface.addIndex('land_parcels', ['land_control_area']);
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('land_parcels', ['land_control_area']);
    await queryInterface.removeIndex('land_parcels', ['county', 'sub_county', 'locality']);
    await queryInterface.removeColumn('land_parcels', 'official_cadastral_document_id');
    await queryInterface.removeColumn('land_parcels', 'official_cadastral_source');
    await queryInterface.removeColumn('land_parcels', 'official_cadastral_geometry');
    await queryInterface.removeColumn('land_parcels', 'location_source');
    await queryInterface.removeColumn('land_parcels', 'land_control_area');
    await queryInterface.removeColumn('land_parcels', 'locality');
    await queryInterface.removeColumn('land_parcels', 'sub_county');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_land_parcels_location_source";');
  },
};
