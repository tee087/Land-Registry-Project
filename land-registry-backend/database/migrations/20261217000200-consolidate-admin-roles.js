'use strict';

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
        UPDATE users SET role = 'administrator'
        WHERE role::text IN ('system_administrator', 'super_administrator')
      `, { transaction });
      await queryInterface.sequelize.query(`
        ALTER TYPE enum_users_role RENAME TO enum_users_role_legacy;
        CREATE TYPE enum_users_role AS ENUM ('user','registrar','surveyor','registered_valuer','land_control_board_member','administrator','investigator','auditor');
        ALTER TABLE users ALTER COLUMN role DROP DEFAULT;
        ALTER TABLE users ALTER COLUMN role TYPE enum_users_role USING role::text::enum_users_role;
        ALTER TABLE users ALTER COLUMN role SET DEFAULT 'user';
        DROP TYPE enum_users_role_legacy;
      `, { transaction });
    });
  },
  async down() {
    throw new Error('Admin role consolidation is irreversible because former Admin levels are intentionally merged.');
  },
};
