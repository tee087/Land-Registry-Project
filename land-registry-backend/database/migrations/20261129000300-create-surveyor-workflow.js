'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('survey_requests', {
      id: { type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
      parcel_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'land_parcels', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      requester_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      assigned_surveyor_id: { type: Sequelize.BIGINT, allowNull: true, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      request_type: { type: Sequelize.ENUM('boundary_verification', 'survey_plan', 'coordinates_verification', 'subdivision', 'amalgamation', 'cadastral_update'), allowNull: false },
      status: { type: Sequelize.ENUM('submitted', 'assigned', 'in_review', 'information_requested', 'information_provided', 'completed', 'rejected'), allowNull: false, defaultValue: 'submitted' },
      details: { type: Sequelize.TEXT, allowNull: false },
      information_request: { type: Sequelize.TEXT, allowNull: true },
      requester_response: { type: Sequelize.TEXT, allowNull: true },
      survey_data: { type: Sequelize.JSON, allowNull: true },
      decision_notes: { type: Sequelize.TEXT, allowNull: true },
      attestation: { type: Sequelize.JSON, allowNull: true },
      reviewed_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('survey_requests', ['requester_id', 'created_at']);
    await queryInterface.addIndex('survey_requests', ['assigned_surveyor_id', 'status']);
    await queryInterface.addIndex('survey_requests', ['parcel_id', 'status']);
    await queryInterface.sequelize.query(`
      CREATE UNIQUE INDEX survey_requests_one_open_per_requester_parcel
      ON survey_requests (parcel_id, requester_id)
      WHERE status NOT IN ('completed', 'rejected');
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query('DROP INDEX IF EXISTS survey_requests_one_open_per_requester_parcel;');
    await queryInterface.dropTable('survey_requests');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_survey_requests_status";');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_survey_requests_request_type";');
  },
};
