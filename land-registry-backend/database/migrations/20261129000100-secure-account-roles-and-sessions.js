'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const roles = ['user', 'surveyor', 'land_control_board_member', 'system_administrator', 'super_administrator'];
    for (const role of roles) {
      await queryInterface.sequelize.query(`ALTER TYPE "enum_users_role" ADD VALUE IF NOT EXISTS '${role}';`);
    }
    await queryInterface.sequelize.query(`
      UPDATE "users" SET "role" = 'user' WHERE "role" = 'landowner';
      UPDATE "users" SET "role" = 'system_administrator' WHERE "role" = 'administrator';
    `);

    await queryInterface.addColumn('refresh_tokens', 'session_id', {
      type: Sequelize.STRING(36),
      allowNull: true,
    });
    await queryInterface.addColumn('refresh_tokens', 'user_agent', {
      type: Sequelize.STRING(500),
      allowNull: true,
    });
    await queryInterface.addColumn('users', 'deleted_at', { type: Sequelize.DATE, allowNull: true });
    // Session endpoints validate UUIDs, so backfill legacy refresh-token rows
    // with proper UUID values before making the column mandatory.
    await queryInterface.sequelize.query('UPDATE "refresh_tokens" SET "session_id" = gen_random_uuid()::text WHERE "session_id" IS NULL;');
    await queryInterface.changeColumn('refresh_tokens', 'session_id', {
      type: Sequelize.STRING(36),
      allowNull: false,
    });
    await queryInterface.addIndex('refresh_tokens', ['session_id']);

    await queryInterface.createTable('account_deletion_requests', {
      id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
      user_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'CASCADE' },
      status: { type: Sequelize.ENUM('pending', 'approved', 'rejected'), allowNull: false, defaultValue: 'pending' },
      reason: { type: Sequelize.STRING(500), allowNull: true },
      reviewed_by: { type: Sequelize.BIGINT, allowNull: true, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      review_notes: { type: Sequelize.STRING(500), allowNull: true },
      reviewed_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.sequelize.query('ALTER TYPE "enum_account_deletion_requests_status" ADD VALUE IF NOT EXISTS \'cancelled\';');
    await queryInterface.addIndex('account_deletion_requests', ['user_id', 'status']);
    await queryInterface.sequelize.query(`
      CREATE UNIQUE INDEX account_deletion_requests_one_pending_per_user
      ON account_deletion_requests (user_id) WHERE status = 'pending';
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS account_deletion_requests_one_pending_per_user;');
    await queryInterface.dropTable('account_deletion_requests');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_account_deletion_requests_status";');
    await queryInterface.removeIndex('refresh_tokens', ['session_id']);
    await queryInterface.removeColumn('refresh_tokens', 'user_agent');
    await queryInterface.removeColumn('refresh_tokens', 'session_id');
    await queryInterface.removeColumn('users', 'deleted_at');
    await queryInterface.sequelize.query(`
      UPDATE "users" SET "role" = 'landowner' WHERE "role" = 'user';
      UPDATE "users" SET "role" = 'administrator' WHERE "role" = 'system_administrator';
      UPDATE "users" SET "role" = 'landowner' WHERE "role" IN ('surveyor', 'land_control_board_member', 'super_administrator');
    `);
  },
};
