'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('evidence', 'original_name', { type: Sequelize.STRING(255), allowNull: true });
    await queryInterface.addColumn('evidence', 'storage_key', { type: Sequelize.STRING(512), allowNull: true });
    await queryInterface.addColumn('evidence', 'mime_type', { type: Sequelize.STRING(160), allowNull: true });
    await queryInterface.addColumn('evidence', 'size_bytes', { type: Sequelize.BIGINT, allowNull: true });
    await queryInterface.addColumn('evidence', 'sha256', { type: Sequelize.CHAR(64), allowNull: true });
    await queryInterface.addColumn('evidence', 'integrity_verified_at', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addIndex('evidence', ['storage_key'], { unique: true, name: 'evidence_storage_key_unique' });
    await queryInterface.sequelize.query(`
      CREATE TRIGGER evidence_custody_append_only BEFORE UPDATE OR DELETE ON evidence_custody FOR EACH ROW EXECUTE FUNCTION prevent_registry_history_mutation();
      CREATE TRIGGER forensic_findings_append_only BEFORE UPDATE OR DELETE ON forensic_findings FOR EACH ROW EXECUTE FUNCTION prevent_registry_history_mutation();
      CREATE FUNCTION protect_sealed_evidence() RETURNS trigger AS $$
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Evidence records cannot be deleted';
        END IF;
        IF NEW.custody_ref IS DISTINCT FROM OLD.custody_ref
          OR NEW.parcel_id IS DISTINCT FROM OLD.parcel_id
          OR NEW.collected_by IS DISTINCT FROM OLD.collected_by
          OR NEW.description IS DISTINCT FROM OLD.description THEN
          RAISE EXCEPTION 'Evidence identity fields are immutable';
        END IF;
        IF OLD.storage_key IS NOT NULL AND (
          NEW.original_name IS DISTINCT FROM OLD.original_name
          OR NEW.storage_key IS DISTINCT FROM OLD.storage_key
          OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
          OR NEW.size_bytes IS DISTINCT FROM OLD.size_bytes
          OR NEW.sha256 IS DISTINCT FROM OLD.sha256
        ) THEN
          RAISE EXCEPTION 'Sealed evidence file metadata is immutable';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER evidence_identity_protect BEFORE UPDATE OR DELETE ON evidence FOR EACH ROW EXECUTE FUNCTION protect_sealed_evidence();
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      DROP TRIGGER IF EXISTS forensic_findings_append_only ON forensic_findings;
      DROP TRIGGER IF EXISTS evidence_custody_append_only ON evidence_custody;
      DROP TRIGGER IF EXISTS evidence_identity_protect ON evidence;
      DROP FUNCTION IF EXISTS protect_sealed_evidence();
    `);
    await queryInterface.removeIndex('evidence', 'evidence_storage_key_unique');
    for (const field of ['integrity_verified_at', 'sha256', 'size_bytes', 'mime_type', 'storage_key', 'original_name']) await queryInterface.removeColumn('evidence', field);
  },
};
