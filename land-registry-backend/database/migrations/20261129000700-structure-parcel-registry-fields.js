'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('land_parcels', 'county_id', {
      type: Sequelize.BIGINT, allowNull: true,
      references: { model: 'counties', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL',
    });
    await queryInterface.addColumn('land_parcels', 'size_value', { type: Sequelize.DECIMAL(14, 4), allowNull: true });
    await queryInterface.addColumn('land_parcels', 'size_unit', {
      type: Sequelize.ENUM('hectares', 'acres', 'square_metres'), allowNull: false, defaultValue: 'hectares',
    });
    await queryInterface.addColumn('land_parcels', 'verification_status', {
      type: Sequelize.ENUM('unverified', 'submitted', 'under_review', 'information_required', 'survey_review', 'registrar_review', 'verified', 'rejected', 'suspended'),
      allowNull: false, defaultValue: 'unverified',
    });
    await queryInterface.addColumn('land_parcels', 'marketplace_status', {
      type: Sequelize.ENUM('not_listed', 'pending_review', 'published', 'rejected', 'suspended', 'withdrawn'),
      allowNull: false, defaultValue: 'not_listed',
    });
    await queryInterface.sequelize.query(`UPDATE land_parcels SET size_value = area_hectares WHERE area_hectares IS NOT NULL`);
    await queryInterface.addIndex('land_parcels', ['county_id']);
    await queryInterface.addIndex('land_parcels', ['verification_status']);
    await queryInterface.addIndex('land_parcels', ['marketplace_status']);

    await queryInterface.createTable('parcel_interests', {
      id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
      parcel_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'land_parcels', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      interest_type: { type: Sequelize.ENUM('encumbrance', 'charge', 'caution', 'restriction'), allowNull: false },
      status: { type: Sequelize.ENUM('active', 'discharged', 'expired', 'withdrawn'), allowNull: false, defaultValue: 'active' },
      reference: { type: Sequelize.STRING(120), allowNull: true },
      description: { type: Sequelize.TEXT, allowNull: false },
      holder: { type: Sequelize.STRING(180), allowNull: true },
      amount: { type: Sequelize.DECIMAL(16, 2), allowNull: true },
      currency: { type: Sequelize.STRING(3), allowNull: true },
      effective_at: { type: Sequelize.DATEONLY, allowNull: true },
      expires_at: { type: Sequelize.DATEONLY, allowNull: true },
      document_id: { type: Sequelize.BIGINT, allowNull: true, references: { model: 'documents', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      recorded_by: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('parcel_interests', ['parcel_id', 'interest_type', 'status']);
    await queryInterface.addIndex('parcel_interests', ['reference']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('parcel_interests');
    for (const field of ['marketplace_status', 'verification_status', 'size_unit', 'size_value', 'county_id']) {
      await queryInterface.removeColumn('land_parcels', field);
    }
    await queryInterface.sequelize.query(`
      DROP TYPE IF EXISTS "enum_parcel_interests_interest_type";
      DROP TYPE IF EXISTS "enum_parcel_interests_status";
      DROP TYPE IF EXISTS "enum_land_parcels_size_unit";
      DROP TYPE IF EXISTS "enum_land_parcels_verification_status";
      DROP TYPE IF EXISTS "enum_land_parcels_marketplace_status";
    `);
  },
};
