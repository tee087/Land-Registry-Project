'use strict';

module.exports = {
  async up(queryInterface) {
    // The previous migration collapsed these values. Restore both enum values;
    // role assignment history remains available to recover known assignments.
    await queryInterface.sequelize.query(`ALTER TYPE "enum_users_role" ADD VALUE IF NOT EXISTS 'system_administrator'`);
    await queryInterface.sequelize.query(`ALTER TYPE "enum_users_role" ADD VALUE IF NOT EXISTS 'super_administrator'`);

    // Prefer the latest role decision in the audit trail, which records the
    // exact role transition. This recovers roles even if an assignment expired.
    await queryInterface.sequelize.query(`
      WITH latest_role_events AS (
        SELECT DISTINCT ON (entity_id) entity_id, action, metadata
        FROM audit_logs
        WHERE entity_type = 'user' AND action IN ('authority.role.assign', 'authority.role.revoke')
        ORDER BY entity_id, created_at DESC, id DESC
      )
      UPDATE users AS u
      SET role = CASE
        WHEN e.action = 'authority.role.revoke' AND e.metadata->>'to' = 'user' THEN 'user'::enum_users_role
        WHEN e.metadata->>'to' = 'system_administrator' THEN 'system_administrator'::enum_users_role
        WHEN e.metadata->>'to' = 'super_administrator' THEN 'super_administrator'::enum_users_role
        ELSE u.role
      END
      FROM latest_role_events AS e
      WHERE u.id = e.entity_id AND u.role::text = 'administrator'
    `);
    // Backfill accounts whose appointment history exists without a role audit.
    await queryInterface.sequelize.query(`
      UPDATE users AS u
      SET role = 'super_administrator'
      WHERE u.role::text = 'administrator'
        AND EXISTS (
          SELECT 1 FROM authority_role_assignments AS a
          WHERE a.user_id = u.id AND a.role::text = 'super_administrator'
            AND a.status = 'active'
        )
    `);
    await queryInterface.sequelize.query(`
      UPDATE users AS u
      SET role = 'system_administrator'
      WHERE u.role::text = 'administrator'
        AND EXISTS (
          SELECT 1 FROM authority_role_assignments AS a
          WHERE a.user_id = u.id AND a.role::text = 'system_administrator'
            AND a.status = 'active'
        )
    `);
  },

  async down() {
    throw new Error('Admin role restoration is intentionally irreversible; review assignments before changing roles.');
  },
};
