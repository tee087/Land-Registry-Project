import User from './User.js';
import RefreshToken from './RefreshToken.js';
import LandParcel from './LandParcel.js';
import Ownership from './Ownership.js';
import Registration from './Registration.js';
import Transfer from './Transfer.js';
import Document from './Document.js';
import AuditLog from './AuditLog.js';
import Notification from './Notification.js';
import Evidence from './Evidence.js';
import EvidenceCustody from './EvidenceCustody.js';
import ForensicFinding from './ForensicFinding.js';
import BlockchainTransaction from './BlockchainTransaction.js';
import AccountDeletionRequest from './AccountDeletionRequest.js';
import SurveyRequest from './SurveyRequest.js';
import County from './County.js';
import SubCounty from './SubCounty.js';
import LandControlArea from './LandControlArea.js';
import LandControlBoard from './LandControlBoard.js';
import BoardMemberAppointment from './BoardMemberAppointment.js';
import BoardMeeting from './BoardMeeting.js';
import BoardApplication from './BoardApplication.js';
import BoardDeliberation from './BoardDeliberation.js';
import ParcelInterest from './ParcelInterest.js';
import AuthorityRoleAssignment from './AuthorityRoleAssignment.js';
import MarketplaceListing from './MarketplaceListing.js';
import MarketplaceOffer from './MarketplaceOffer.js';
import MarketplaceOfferEvent from './MarketplaceOfferEvent.js';
import MarketplaceSaleCase from './MarketplaceSaleCase.js';
import MarketplaceSaleCaseEvent from './MarketplaceSaleCaseEvent.js';
import ParcelValuation from './ParcelValuation.js';

// User / RefreshToken associations are already declared in RefreshToken.js.
User.hasMany(AccountDeletionRequest, { foreignKey: 'userId', as: 'accountDeletionRequests' });
AccountDeletionRequest.belongsTo(User, { foreignKey: 'userId', as: 'account' });
AccountDeletionRequest.belongsTo(User, { foreignKey: 'reviewedBy', as: 'reviewer' });

// Parcels
LandParcel.belongsTo(User, { foreignKey: 'registeredBy', as: 'registeredByUser' });
LandParcel.hasMany(Ownership, { foreignKey: 'parcelId', as: 'ownerships' });
LandParcel.hasMany(Registration, { foreignKey: 'parcelId', as: 'registrations' });
LandParcel.hasMany(Transfer, { foreignKey: 'parcelId', as: 'transfers' });
LandParcel.hasMany(Document, { foreignKey: 'parcelId', as: 'documents' });
LandParcel.belongsTo(Document, { foreignKey: 'officialCadastralDocumentId', as: 'officialCadastralDocument' });
LandParcel.hasMany(Evidence, { foreignKey: 'parcelId', as: 'evidence' });
LandParcel.hasMany(SurveyRequest, { foreignKey: 'parcelId', as: 'surveyRequests' });
LandParcel.belongsTo(County, { foreignKey: 'countyId', as: 'countyRecord' });
LandParcel.belongsTo(SubCounty, { foreignKey: 'subCountyId', as: 'subCountyRecord' });
LandParcel.belongsTo(LandControlArea, { foreignKey: 'landControlAreaId', as: 'landControlAreaRecord' });
LandParcel.hasMany(ParcelInterest, { foreignKey: 'parcelId', as: 'interests' });
ParcelInterest.belongsTo(LandParcel, { foreignKey: 'parcelId', as: 'parcel' });
ParcelInterest.belongsTo(Document, { foreignKey: 'documentId', as: 'document' });
ParcelInterest.belongsTo(User, { foreignKey: 'recordedBy', as: 'recorder' });

County.hasMany(SubCounty, { foreignKey: 'countyId', as: 'subCounties' });
SubCounty.belongsTo(County, { foreignKey: 'countyId', as: 'county' });
SubCounty.hasMany(LandControlArea, { foreignKey: 'subCountyId', as: 'landControlAreas' });
LandControlArea.belongsTo(SubCounty, { foreignKey: 'subCountyId', as: 'subCounty' });
LandControlArea.hasOne(LandControlBoard, { foreignKey: 'landControlAreaId', as: 'board' });
LandControlBoard.belongsTo(LandControlArea, { foreignKey: 'landControlAreaId', as: 'landControlArea' });
LandControlBoard.hasMany(BoardMemberAppointment, { foreignKey: 'boardId', as: 'appointments' });
BoardMemberAppointment.belongsTo(LandControlBoard, { foreignKey: 'boardId', as: 'board' });
BoardMemberAppointment.belongsTo(User, { foreignKey: 'userId', as: 'member' });
BoardMemberAppointment.belongsTo(User, { foreignKey: 'appointedBy', as: 'appointingAdministrator' });
User.hasMany(BoardMemberAppointment, { foreignKey: 'userId', as: 'boardAppointments' });
User.hasMany(AuthorityRoleAssignment, { foreignKey: 'userId', as: 'authorityRoleAssignments' });
AuthorityRoleAssignment.belongsTo(User, { foreignKey: 'userId', as: 'account' });
AuthorityRoleAssignment.belongsTo(User, { foreignKey: 'assignedBy', as: 'assigningAdministrator' });
LandControlBoard.hasMany(BoardMeeting, { foreignKey: 'boardId', as: 'meetings' });
BoardMeeting.belongsTo(LandControlBoard, { foreignKey: 'boardId', as: 'board' });
BoardMeeting.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });
BoardMeeting.belongsTo(Document, { foreignKey: 'minutesDocumentId', as: 'minutesDocument' });
LandControlBoard.hasMany(BoardApplication, { foreignKey: 'boardId', as: 'applications' });
BoardApplication.belongsTo(LandControlBoard, { foreignKey: 'boardId', as: 'board' });
BoardApplication.belongsTo(Transfer, { foreignKey: 'transferId', as: 'transfer' });
BoardApplication.belongsTo(LandParcel, { foreignKey: 'parcelId', as: 'parcel' });
BoardApplication.belongsTo(User, { foreignKey: 'requestedBy', as: 'requester' });
BoardApplication.belongsTo(BoardMeeting, { foreignKey: 'meetingId', as: 'meeting' });
BoardApplication.belongsTo(BoardMemberAppointment, { foreignKey: 'decisionSignedByAppointmentId', as: 'decisionSigner' });
BoardApplication.hasMany(BoardDeliberation, { foreignKey: 'applicationId', as: 'deliberations' });
BoardDeliberation.belongsTo(BoardApplication, { foreignKey: 'applicationId', as: 'application' });
BoardDeliberation.belongsTo(BoardMeeting, { foreignKey: 'meetingId', as: 'meeting' });
BoardDeliberation.belongsTo(BoardMemberAppointment, { foreignKey: 'memberAppointmentId', as: 'appointment' });
Transfer.hasOne(BoardApplication, { foreignKey: 'transferId', as: 'boardApplication' });

// Ownership
Ownership.belongsTo(LandParcel, { foreignKey: 'parcelId', as: 'parcel' });
Ownership.belongsTo(User, { foreignKey: 'ownerId', as: 'owner' });

// Registrations
Registration.belongsTo(LandParcel, { foreignKey: 'parcelId', as: 'parcel' });
Registration.belongsTo(User, { foreignKey: 'applicantId', as: 'applicant' });
Registration.belongsTo(User, { foreignKey: 'reviewedBy', as: 'reviewer' });
Registration.hasMany(Document, { foreignKey: 'registrationId', as: 'documents' });

// Transfers
Transfer.belongsTo(LandParcel, { foreignKey: 'parcelId', as: 'parcel' });
Transfer.belongsTo(User, { foreignKey: 'fromOwnerId', as: 'fromOwner' });
Transfer.belongsTo(User, { foreignKey: 'toOwnerId', as: 'toOwner' });
Transfer.belongsTo(User, { foreignKey: 'initiatedBy', as: 'initiator' });
Transfer.belongsTo(User, { foreignKey: 'reviewedBy', as: 'reviewer' });
Transfer.hasMany(Document, { foreignKey: 'transferId', as: 'documents' });
Transfer.hasOne(MarketplaceSaleCase, { foreignKey: 'transferId', as: 'marketplaceSaleCase' });

// Marketplace offers retain immutable terms; event rows record every response.
LandParcel.hasOne(MarketplaceListing, { foreignKey: 'parcelId', as: 'marketplaceListing' });
MarketplaceListing.belongsTo(LandParcel, { foreignKey: 'parcelId', as: 'parcel' });
MarketplaceListing.belongsTo(User, { foreignKey: 'sellerId', as: 'seller' });
MarketplaceListing.belongsTo(User, { foreignKey: 'reviewedBy', as: 'reviewer' });
MarketplaceListing.hasMany(MarketplaceOffer, { foreignKey: 'listingId', as: 'offers' });
MarketplaceOffer.belongsTo(MarketplaceListing, { foreignKey: 'listingId', as: 'listing' });
MarketplaceOffer.belongsTo(User, { foreignKey: 'buyerId', as: 'buyer' });
MarketplaceOffer.belongsTo(User, { foreignKey: 'sellerId', as: 'seller' });
MarketplaceOffer.belongsTo(User, { foreignKey: 'proposerId', as: 'proposer' });
MarketplaceOffer.belongsTo(User, { foreignKey: 'recipientId', as: 'recipient' });
MarketplaceOffer.belongsTo(MarketplaceOffer, { foreignKey: 'previousOfferId', as: 'previousOffer' });
MarketplaceOffer.hasMany(MarketplaceOfferEvent, { foreignKey: 'offerId', as: 'events' });
MarketplaceOfferEvent.belongsTo(MarketplaceOffer, { foreignKey: 'offerId', as: 'offer' });
MarketplaceOfferEvent.belongsTo(User, { foreignKey: 'actorId', as: 'actor' });
MarketplaceListing.hasMany(MarketplaceSaleCase, { foreignKey: 'listingId', as: 'saleCases' });
MarketplaceSaleCase.belongsTo(MarketplaceListing, { foreignKey: 'listingId', as: 'listing' });
MarketplaceSaleCase.belongsTo(MarketplaceOffer, { foreignKey: 'acceptedOfferId', as: 'acceptedOffer' });
MarketplaceSaleCase.belongsTo(Transfer, { foreignKey: 'transferId', as: 'transfer' });
MarketplaceSaleCase.belongsTo(User, { foreignKey: 'buyerId', as: 'buyer' });
MarketplaceSaleCase.belongsTo(User, { foreignKey: 'sellerId', as: 'seller' });
MarketplaceSaleCase.hasMany(MarketplaceSaleCaseEvent, { foreignKey: 'saleCaseId', as: 'events' });
MarketplaceSaleCaseEvent.belongsTo(MarketplaceSaleCase, { foreignKey: 'saleCaseId', as: 'saleCase' });
MarketplaceSaleCaseEvent.belongsTo(User, { foreignKey: 'actorId', as: 'actor' });
LandParcel.hasMany(ParcelValuation, { foreignKey: 'parcelId', as: 'valuations' });
ParcelValuation.belongsTo(LandParcel, { foreignKey: 'parcelId', as: 'parcel' });
ParcelValuation.belongsTo(User, { foreignKey: 'submittedBy', as: 'valuer' });
ParcelValuation.belongsTo(User, { foreignKey: 'reviewedBy', as: 'reviewer' });
ParcelValuation.belongsTo(Document, { foreignKey: 'reportDocumentId', as: 'reportDocument' });

// Documents / audit / notifications
Document.belongsTo(LandParcel, { foreignKey: 'parcelId', as: 'parcel' });
Document.belongsTo(Registration, { foreignKey: 'registrationId', as: 'registration' });
Document.belongsTo(Transfer, { foreignKey: 'transferId', as: 'transfer' });
Document.belongsTo(User, { foreignKey: 'uploadedBy', as: 'uploader' });
AuditLog.belongsTo(User, { foreignKey: 'actorId', as: 'actor' });
Notification.belongsTo(User, { foreignKey: 'userId', as: 'user' });
SurveyRequest.belongsTo(LandParcel, { foreignKey: 'parcelId', as: 'parcel' });
SurveyRequest.belongsTo(User, { foreignKey: 'requesterId', as: 'requester' });
SurveyRequest.belongsTo(User, { foreignKey: 'assignedSurveyorId', as: 'surveyor' });
SurveyRequest.hasMany(Document, { foreignKey: 'surveyRequestId', as: 'documents' });
Document.belongsTo(SurveyRequest, { foreignKey: 'surveyRequestId', as: 'surveyRequest' });

// Evidence
Evidence.belongsTo(LandParcel, { foreignKey: 'parcelId', as: 'parcel' });
Evidence.belongsTo(User, { foreignKey: 'collectedBy', as: 'collector' });
Evidence.hasMany(EvidenceCustody, { foreignKey: 'evidenceId', as: 'custody' });
Evidence.hasMany(ForensicFinding, { foreignKey: 'evidenceId', as: 'findings' });
EvidenceCustody.belongsTo(Evidence, { foreignKey: 'evidenceId', as: 'evidence' });
EvidenceCustody.belongsTo(User, { foreignKey: 'actorId', as: 'actor' });

// Forensic findings
ForensicFinding.belongsTo(Evidence, { foreignKey: 'evidenceId', as: 'evidence' });
ForensicFinding.belongsTo(LandParcel, { foreignKey: 'parcelId', as: 'parcel' });
ForensicFinding.belongsTo(User, { foreignKey: 'recordedBy', as: 'recorder' });

export {
  User,
  RefreshToken,
  LandParcel,
  Ownership,
  Registration,
  Transfer,
  Document,
  AuditLog,
  Notification,
  Evidence,
  EvidenceCustody,
  ForensicFinding,
  BlockchainTransaction,
  AccountDeletionRequest,
  SurveyRequest,
  County,
  SubCounty,
  LandControlArea,
  LandControlBoard,
  BoardMemberAppointment,
  BoardMeeting,
  BoardApplication,
  BoardDeliberation,
  ParcelInterest,
  AuthorityRoleAssignment,
  MarketplaceListing,
  MarketplaceOffer,
  MarketplaceOfferEvent,
  MarketplaceSaleCase,
  MarketplaceSaleCaseEvent,
  ParcelValuation,
};
