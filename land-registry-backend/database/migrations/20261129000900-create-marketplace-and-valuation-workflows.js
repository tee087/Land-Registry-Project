'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.query(`ALTER TYPE "enum_users_role" ADD VALUE IF NOT EXISTS 'registered_valuer';`);
    await queryInterface.sequelize.query(`ALTER TYPE "enum_authority_role_assignments_role" ADD VALUE IF NOT EXISTS 'registered_valuer';`);
    await queryInterface.addColumn('ownerships', 'acquisition_price_kes', { type: Sequelize.DECIMAL(16, 2), allowNull: true });
    await queryInterface.addColumn('transfers', 'sale_price_kes', { type: Sequelize.DECIMAL(16, 2), allowNull: true });

    await queryInterface.createTable('marketplace_listings', {
      id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
      parcel_id: { type: Sequelize.BIGINT, allowNull: false, unique: true, references: { model: 'land_parcels', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      seller_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      asking_price_kes: { type: Sequelize.DECIMAL(16, 2), allowNull: false },
      description: { type: Sequelize.TEXT, allowNull: true },
      status: { type: Sequelize.ENUM('draft', 'pending_review', 'published', 'under_offer', 'rejected', 'suspended', 'withdrawn', 'sold'), allowNull: false, defaultValue: 'draft' },
      reviewed_by: { type: Sequelize.BIGINT, allowNull: true, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      reviewed_at: { type: Sequelize.DATE, allowNull: true },
      review_notes: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('marketplace_listings', ['status', 'created_at']);
    await queryInterface.addIndex('marketplace_listings', ['asking_price_kes']);

    await queryInterface.createTable('marketplace_offers', {
      id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
      listing_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'marketplace_listings', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      buyer_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      seller_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      proposer_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      recipient_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      previous_offer_id: { type: Sequelize.BIGINT, allowNull: true, references: { model: 'marketplace_offers', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      amount_kes: { type: Sequelize.DECIMAL(16, 2), allowNull: false },
      message: { type: Sequelize.TEXT, allowNull: true },
      expires_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('marketplace_offers', ['listing_id', 'created_at']);
    await queryInterface.addIndex('marketplace_offers', ['buyer_id', 'created_at']);
    await queryInterface.createTable('marketplace_offer_events', {
      id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
      offer_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'marketplace_offers', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      actor_id: { type: Sequelize.BIGINT, allowNull: true, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      action: { type: Sequelize.ENUM('submitted', 'accepted', 'rejected', 'countered', 'withdrawn', 'expired', 'deal_created'), allowNull: false },
      counter_offer_id: { type: Sequelize.BIGINT, allowNull: true, references: { model: 'marketplace_offers', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      note: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('marketplace_offer_events', ['offer_id', 'created_at']);

    await queryInterface.createTable('marketplace_sale_cases', {
      id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
      listing_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'marketplace_listings', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      accepted_offer_id: { type: Sequelize.BIGINT, allowNull: false, unique: true, references: { model: 'marketplace_offers', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      transfer_id: { type: Sequelize.BIGINT, allowNull: true, unique: true, references: { model: 'transfers', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      buyer_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      seller_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      agreed_price_kes: { type: Sequelize.DECIMAL(16, 2), allowNull: false },
      status: { type: Sequelize.ENUM('agreement', 'due_diligence', 'documents', 'consent_check', 'consent_pending', 'consent_approved', 'consent_not_required', 'transfer_filed', 'registry_review', 'completed', 'cancelled', 'disputed'), allowNull: false, defaultValue: 'agreement' },
      consent_applicability: { type: Sequelize.ENUM('unassessed', 'required', 'not_required'), allowNull: false, defaultValue: 'unassessed' },
      consent_reason: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('marketplace_sale_cases', ['buyer_id', 'status']);
    await queryInterface.addIndex('marketplace_sale_cases', ['seller_id', 'status']);
    await queryInterface.createTable('marketplace_sale_case_events', {
      id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
      sale_case_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'marketplace_sale_cases', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      actor_id: { type: Sequelize.BIGINT, allowNull: true, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      action: { type: Sequelize.STRING(60), allowNull: false },
      from_status: { type: Sequelize.STRING(40), allowNull: true },
      to_status: { type: Sequelize.STRING(40), allowNull: false },
      note: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('marketplace_sale_case_events', ['sale_case_id', 'created_at']);

    await queryInterface.createTable('parcel_valuations', {
      id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
      parcel_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'land_parcels', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      submitted_by: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      reviewed_by: { type: Sequelize.BIGINT, allowNull: true, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      report_document_id: { type: Sequelize.BIGINT, allowNull: true, references: { model: 'documents', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      value_kes: { type: Sequelize.DECIMAL(16, 2), allowNull: false },
      method: { type: Sequelize.ENUM('registered_appraisal', 'comparable_sales', 'administrative', 'owner_estimate'), allowNull: false },
      source: { type: Sequelize.STRING(255), allowNull: false },
      valuer_reference: { type: Sequelize.STRING(160), allowNull: true },
      confidence: { type: Sequelize.ENUM('low', 'medium', 'high'), allowNull: false, defaultValue: 'medium' },
      status: { type: Sequelize.ENUM('submitted', 'approved', 'rejected', 'superseded'), allowNull: false, defaultValue: 'submitted' },
      effective_date: { type: Sequelize.DATEONLY, allowNull: false },
      notes: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('parcel_valuations', ['parcel_id', 'status', 'effective_date']);

    await queryInterface.sequelize.query(`
      CREATE OR REPLACE FUNCTION prevent_registry_history_mutation() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'This registry history is append-only'; END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION prevent_registry_history_mutation();
      CREATE TRIGGER marketplace_offer_events_append_only BEFORE UPDATE OR DELETE ON marketplace_offer_events FOR EACH ROW EXECUTE FUNCTION prevent_registry_history_mutation();
      CREATE TRIGGER marketplace_sale_events_append_only BEFORE UPDATE OR DELETE ON marketplace_sale_case_events FOR EACH ROW EXECUTE FUNCTION prevent_registry_history_mutation();
      CREATE TRIGGER marketplace_offer_terms_immutable BEFORE UPDATE OR DELETE ON marketplace_offers FOR EACH ROW EXECUTE FUNCTION prevent_registry_history_mutation();
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      DROP TRIGGER IF EXISTS marketplace_offer_terms_immutable ON marketplace_offers;
      DROP TRIGGER IF EXISTS marketplace_sale_events_append_only ON marketplace_sale_case_events;
      DROP TRIGGER IF EXISTS marketplace_offer_events_append_only ON marketplace_offer_events;
      DROP TRIGGER IF EXISTS audit_logs_append_only ON audit_logs;
      DROP FUNCTION IF EXISTS prevent_registry_history_mutation();
    `);
    for (const table of ['parcel_valuations', 'marketplace_sale_case_events', 'marketplace_sale_cases', 'marketplace_offer_events', 'marketplace_offers', 'marketplace_listings']) {
      await queryInterface.dropTable(table);
    }
    await queryInterface.removeColumn('transfers', 'sale_price_kes');
    await queryInterface.removeColumn('ownerships', 'acquisition_price_kes');
    await queryInterface.sequelize.query(`
      DROP TYPE IF EXISTS "enum_marketplace_sale_cases_status";
      DROP TYPE IF EXISTS "enum_marketplace_sale_cases_consent_applicability";
      DROP TYPE IF EXISTS "enum_marketplace_offer_events_action";
      DROP TYPE IF EXISTS "enum_marketplace_listings_status";
      DROP TYPE IF EXISTS "enum_parcel_valuations_method";
      DROP TYPE IF EXISTS "enum_parcel_valuations_confidence";
      DROP TYPE IF EXISTS "enum_parcel_valuations_status";
    `);
  },
};
