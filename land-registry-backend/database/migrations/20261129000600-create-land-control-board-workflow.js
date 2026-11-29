'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const id = () => ({ type: Sequelize.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false });
    const timestamps = () => ({ created_at: { type: Sequelize.DATE, allowNull: false }, updated_at: { type: Sequelize.DATE, allowNull: false } });

    await queryInterface.createTable('counties', {
      id: id(),
      name: { type: Sequelize.STRING(80), allowNull: false, unique: true },
      code: { type: Sequelize.STRING(20), allowNull: true, unique: true },
      status: { type: Sequelize.ENUM('active', 'inactive'), allowNull: false, defaultValue: 'active' },
      ...timestamps(),
    });
    await queryInterface.createTable('sub_counties', {
      id: id(),
      county_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'counties', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      name: { type: Sequelize.STRING(80), allowNull: false },
      code: { type: Sequelize.STRING(24), allowNull: true },
      status: { type: Sequelize.ENUM('active', 'inactive'), allowNull: false, defaultValue: 'active' },
      ...timestamps(),
    });
    await queryInterface.addConstraint('sub_counties', { fields: ['county_id', 'name'], type: 'unique', name: 'sub_counties_county_name_unique' });
    await queryInterface.createTable('land_control_areas', {
      id: id(),
      sub_county_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'sub_counties', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      name: { type: Sequelize.STRING(120), allowNull: false },
      code: { type: Sequelize.STRING(40), allowNull: true, unique: true },
      status: { type: Sequelize.ENUM('active', 'inactive'), allowNull: false, defaultValue: 'active' },
      ...timestamps(),
    });
    await queryInterface.addConstraint('land_control_areas', { fields: ['sub_county_id', 'name'], type: 'unique', name: 'land_control_areas_sub_county_name_unique' });
    await queryInterface.createTable('land_control_boards', {
      id: id(),
      land_control_area_id: { type: Sequelize.BIGINT, allowNull: false, unique: true, references: { model: 'land_control_areas', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      name: { type: Sequelize.STRING(160), allowNull: false },
      reference: { type: Sequelize.STRING(60), allowNull: false, unique: true },
      status: { type: Sequelize.ENUM('active', 'inactive'), allowNull: false, defaultValue: 'active' },
      decision_quorum: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
      ...timestamps(),
    });
    await queryInterface.createTable('board_member_appointments', {
      id: id(),
      board_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'land_control_boards', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      user_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      authority_role: { type: Sequelize.ENUM('chairperson', 'secretary', 'member'), allowNull: false, defaultValue: 'member' },
      appointment_status: { type: Sequelize.ENUM('active', 'suspended', 'revoked', 'expired'), allowNull: false, defaultValue: 'active' },
      authority_reference: { type: Sequelize.STRING(160), allowNull: false },
      authority_issuer: { type: Sequelize.STRING(160), allowNull: false },
      starts_at: { type: Sequelize.DATEONLY, allowNull: false },
      ends_at: { type: Sequelize.DATEONLY, allowNull: true },
      appointed_by: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      revoked_at: { type: Sequelize.DATE, allowNull: true },
      revocation_reason: { type: Sequelize.TEXT, allowNull: true },
      ...timestamps(),
    });
    await queryInterface.createTable('board_meetings', {
      id: id(),
      board_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'land_control_boards', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      reference: { type: Sequelize.STRING(80), allowNull: false },
      scheduled_at: { type: Sequelize.DATE, allowNull: false },
      status: { type: Sequelize.ENUM('scheduled', 'held', 'cancelled'), allowNull: false, defaultValue: 'scheduled' },
      venue: { type: Sequelize.STRING(180), allowNull: true },
      agenda: { type: Sequelize.TEXT, allowNull: false },
      quorum_required: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
      minutes_document_id: { type: Sequelize.BIGINT, allowNull: true, references: { model: 'documents', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      created_by: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      ...timestamps(),
    });
    await queryInterface.addConstraint('board_meetings', { fields: ['board_id', 'reference'], type: 'unique', name: 'board_meetings_board_reference_unique' });
    await queryInterface.createTable('board_applications', {
      id: id(),
      board_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'land_control_boards', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      transfer_id: { type: Sequelize.BIGINT, allowNull: false, unique: true, references: { model: 'transfers', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      parcel_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'land_parcels', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      requested_by: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'users', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      status: { type: Sequelize.ENUM('submitted', 'under_review', 'information_required', 'consented', 'rejected', 'withdrawn'), allowNull: false, defaultValue: 'submitted' },
      applicability_basis: { type: Sequelize.TEXT, allowNull: false },
      information_request: { type: Sequelize.TEXT, allowNull: true },
      applicant_response: { type: Sequelize.TEXT, allowNull: true },
      meeting_id: { type: Sequelize.BIGINT, allowNull: true, references: { model: 'board_meetings', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL' },
      decision_reason: { type: Sequelize.TEXT, allowNull: true },
      decision_signed_by_appointment_id: { type: Sequelize.BIGINT, allowNull: true, references: { model: 'board_member_appointments', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      decision_signed_at: { type: Sequelize.DATE, allowNull: true },
      decision_digest: { type: Sequelize.CHAR(64), allowNull: true },
      ...timestamps(),
    });
    await queryInterface.createTable('board_deliberations', {
      id: id(),
      application_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'board_applications', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      meeting_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'board_meetings', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      member_appointment_id: { type: Sequelize.BIGINT, allowNull: false, references: { model: 'board_member_appointments', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'RESTRICT' },
      vote: { type: Sequelize.ENUM('consent', 'reject', 'abstain'), allowNull: false },
      remarks: { type: Sequelize.TEXT, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addConstraint('board_deliberations', { fields: ['application_id', 'member_appointment_id'], type: 'unique', name: 'board_deliberations_one_vote_per_appointment' });

    await queryInterface.addColumn('land_parcels', 'sub_county_id', {
      type: Sequelize.BIGINT, allowNull: true,
      references: { model: 'sub_counties', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL',
    });
    await queryInterface.addColumn('land_parcels', 'land_control_area_id', {
      type: Sequelize.BIGINT, allowNull: true,
      references: { model: 'land_control_areas', key: 'id' }, onUpdate: 'CASCADE', onDelete: 'SET NULL',
    });
    await queryInterface.addColumn('transfers', 'board_consent_required', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false });
    await queryInterface.addColumn('transfers', 'board_consent_status', {
      type: Sequelize.ENUM('not_required', 'pending', 'granted', 'rejected'), allowNull: false, defaultValue: 'not_required',
    });
    for (const [table, columns] of Object.entries({
      sub_counties: ['county_id'], land_control_areas: ['sub_county_id'],
      board_member_appointments: ['board_id', 'user_id', 'appointment_status'],
      board_meetings: ['board_id', 'scheduled_at'], board_applications: ['board_id', 'status', 'parcel_id'],
      board_deliberations: ['meeting_id', 'application_id'], land_parcels: ['sub_county_id', 'land_control_area_id'],
    })) for (const column of columns) await queryInterface.addIndex(table, [column]);
  },

  async down(queryInterface) {
    for (const [table, column] of [['land_parcels', 'land_control_area_id'], ['land_parcels', 'sub_county_id']]) {
      await queryInterface.removeIndex(table, [column]);
      await queryInterface.removeColumn(table, column);
    }
    await queryInterface.removeColumn('transfers', 'board_consent_status');
    await queryInterface.removeColumn('transfers', 'board_consent_required');
    for (const table of ['board_deliberations', 'board_applications', 'board_meetings', 'board_member_appointments', 'land_control_boards', 'land_control_areas', 'sub_counties', 'counties']) {
      await queryInterface.dropTable(table);
    }
    await queryInterface.sequelize.query(`
      DROP TYPE IF EXISTS "enum_board_deliberations_vote";
      DROP TYPE IF EXISTS "enum_board_applications_status";
      DROP TYPE IF EXISTS "enum_board_meetings_status";
      DROP TYPE IF EXISTS "enum_board_member_appointments_appointment_status";
      DROP TYPE IF EXISTS "enum_board_member_appointments_authority_role";
      DROP TYPE IF EXISTS "enum_land_control_boards_status";
      DROP TYPE IF EXISTS "enum_land_control_areas_status";
      DROP TYPE IF EXISTS "enum_sub_counties_status";
      DROP TYPE IF EXISTS "enum_counties_status";
      DROP TYPE IF EXISTS "enum_transfers_board_consent_status";
    `);
  },
};
