'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('users', 'national_id', { type: Sequelize.STRING(32), allowNull: true });
    await queryInterface.addColumn('users', 'kra_pin', { type: Sequelize.STRING(16), allowNull: true });
    await queryInterface.addColumn('users', 'residential_address', { type: Sequelize.STRING(500), allowNull: true });
    await queryInterface.sequelize.query('CREATE UNIQUE INDEX users_national_id_uq ON users (national_id) WHERE national_id IS NOT NULL');
    await queryInterface.sequelize.query('CREATE UNIQUE INDEX users_kra_pin_uq ON users (UPPER(kra_pin)) WHERE kra_pin IS NOT NULL');
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('users', 'users_national_id_uq');
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS users_kra_pin_uq');
    await queryInterface.removeColumn('users', 'residential_address');
    await queryInterface.removeColumn('users', 'kra_pin');
    await queryInterface.removeColumn('users', 'national_id');
  },
};
