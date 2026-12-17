'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    // Some deployments already have these columns from the earlier manual schema setup.
    // Keep this migration safe to retry after a partial run.
    await queryInterface.sequelize.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS national_id VARCHAR(32),
        ADD COLUMN IF NOT EXISTS kra_pin VARCHAR(16),
        ADD COLUMN IF NOT EXISTS residential_address VARCHAR(500)
    `);
    await queryInterface.sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS users_national_id_uq ON users (national_id) WHERE national_id IS NOT NULL');
    await queryInterface.sequelize.query('CREATE UNIQUE INDEX IF NOT EXISTS users_kra_pin_uq ON users (UPPER(kra_pin)) WHERE kra_pin IS NOT NULL');
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('users', 'users_national_id_uq');
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS users_kra_pin_uq');
    await queryInterface.removeColumn('users', 'residential_address');
    await queryInterface.removeColumn('users', 'kra_pin');
    await queryInterface.removeColumn('users', 'national_id');
  },
};
