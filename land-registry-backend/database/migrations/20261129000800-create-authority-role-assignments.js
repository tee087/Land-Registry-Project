'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('authority_role_assignments', {
      id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
      user_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      role: { type: Sequelize.ENUM('registrar', 'surveyor', 'investigator', 'auditor', 'system_administrator', 'super_administrator'), allowNull: false },
      status: { type: Sequelize.ENUM('active', 'revoked', 'expired'), allowNull: false, defaultValue: 'active' },
      assignment_reference: { type: Sequelize.STRING(160), allowNull: false },
      authority_issuer: { type: Sequelize.STRING(160), allowNull: false },
      starts_at: { type: Sequelize.DATEONLY, allowNull: false },
      ends_at: { type: Sequelize.DATEONLY, allowNull: true },
      assigned_by: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      revoked_at: { type: Sequelize.DATE, allowNull: true },
      revocation_reason: { type: Sequelize.TEXT, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('authority_role_assignments', ['user_id', 'role', 'status'], { name: 'authority_role_assignments_user_role_status_idx' });
    await queryInterface.addIndex('authority_role_assignments', ['ends_at']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('authority_role_assignments');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_authority_role_assignments_role"; DROP TYPE IF EXISTS "enum_authority_role_assignments_status";');
  },
};
