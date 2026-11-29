'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.query('ALTER TYPE "enum_registrations_status" ADD VALUE IF NOT EXISTS \'information_requested\';');

    const parcelFields = {
      tenure: Sequelize.STRING(80),
      land_use: Sequelize.STRING(120),
      classification: Sequelize.STRING(120),
      cadastral_reference: Sequelize.STRING(160),
      cadastral_information: Sequelize.JSON,
      survey_information: Sequelize.JSON,
      encumbrances: Sequelize.JSON,
      restrictions: Sequelize.JSON,
      cautions: Sequelize.JSON,
      charges: Sequelize.JSON,
      consents: Sequelize.JSON,
    };
    for (const [field, type] of Object.entries(parcelFields)) {
      await queryInterface.addColumn('land_parcels', field, { type, allowNull: true });
    }

    await queryInterface.addColumn('registrations', 'review_stage', {
      type: Sequelize.STRING(40), allowNull: false, defaultValue: 'document_review',
    });
    await queryInterface.addColumn('registrations', 'information_request', { type: Sequelize.TEXT, allowNull: true });
    await queryInterface.addColumn('registrations', 'applicant_response', { type: Sequelize.TEXT, allowNull: true });
    await queryInterface.addColumn('registrations', 'flagged', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false });
    await queryInterface.addColumn('registrations', 'flag_notes', { type: Sequelize.TEXT, allowNull: true });

    await queryInterface.addColumn('documents', 'transfer_id', {
      type: Sequelize.BIGINT,
      allowNull: true,
      references: { model: 'transfers', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });
    await queryInterface.addColumn('documents', 'document_category', {
      type: Sequelize.STRING(40), allowNull: false, defaultValue: 'supporting',
    });
    await queryInterface.addIndex('documents', ['transfer_id']);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("UPDATE registrations SET status = 'submitted' WHERE status = 'information_requested';");
    await queryInterface.removeIndex('documents', ['transfer_id']);
    await queryInterface.removeColumn('documents', 'document_category');
    await queryInterface.removeColumn('documents', 'transfer_id');
    await queryInterface.removeColumn('registrations', 'flag_notes');
    await queryInterface.removeColumn('registrations', 'flagged');
    await queryInterface.removeColumn('registrations', 'applicant_response');
    await queryInterface.removeColumn('registrations', 'information_request');
    await queryInterface.removeColumn('registrations', 'review_stage');
    for (const field of [
      'consents', 'charges', 'cautions', 'restrictions', 'encumbrances',
      'survey_information', 'cadastral_information', 'cadastral_reference',
      'classification', 'land_use', 'tenure',
    ]) {
      await queryInterface.removeColumn('land_parcels', field);
    }
  },
};
