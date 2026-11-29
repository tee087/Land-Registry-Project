'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('documents', 'survey_request_id', {
      type: Sequelize.BIGINT,
      allowNull: true,
      references: { model: 'survey_requests', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });
    await queryInterface.addIndex('documents', ['survey_request_id']);
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('documents', ['survey_request_id']);
    await queryInterface.removeColumn('documents', 'survey_request_id');
  },
};
