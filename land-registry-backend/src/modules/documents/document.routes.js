import crypto from 'node:crypto';
import { Router } from 'express';
import { Op } from 'sequelize';

import { authenticate } from '../../middleware/authenticate.js';
import { authorize, ROLE_PERMISSIONS } from '../../middleware/authorize.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { AppError, sendSuccess } from '../../utils/responseHandler.js';
import { Ownership, Document, Registration, Transfer, SurveyRequest, BoardApplication, BoardMemberAppointment, ForensicFinding } from '../../models/index.js';
import { recordAudit, recordAuditRequired } from '../../services/audit.service.js';
import env from '../../config/environment.js';
import {
  createDocumentUploadUrl,
  createDocumentDownloadUrl,
  documentStorageDriver,
  getDocument,
  putDocument,
  verifyUploadedDocument,
} from '../../services/document-storage.service.js';

const router = Router();
router.use(['/parcels', '/documents', '/registrations', '/transfers', '/surveys'], authenticate);

const MAX_BYTES = 10 * 1024 * 1024;

const hasPermission = (user, permission) => {
  const perms = ROLE_PERMISSIONS[user?.role] || [];
  return perms.includes('*') || perms.includes(permission);
};
const parseId = (value, label = 'id') => {
  const id = Number.parseInt(value, 10);
  if (!Number.isInteger(id) || id <= 0) throw new AppError(`Invalid ${label}`, 422, 'VALIDATION_ERROR');
  return id;
};
const isOwner = async (userId, parcelId) =>
  (await Ownership.count({ where: { parcelId, ownerId: userId, isCurrent: true } })) > 0;

const isApplicant = async (userId, registrationId) =>
  (await Registration.count({ where: { id: registrationId, applicantId: userId } })) > 0;
const isTransferParticipant = async (userId, transferId) =>
  (await Transfer.count({ where: { id: transferId, [Op.or]: [{ fromOwnerId: userId }, { toOwnerId: userId }, { initiatedBy: userId }] } })) > 0;

async function isBoardCaseReader(user, transferId) {
  if (user.role !== 'land_control_board_member') return false;
  const application = await BoardApplication.findOne({ where: { transferId }, attributes: ['boardId'] });
  if (!application) return false;
  const date = new Date().toISOString().slice(0, 10);
  return (await BoardMemberAppointment.count({
    where: {
      userId: user.id,
      boardId: application.boardId,
      appointmentStatus: 'active',
      startsAt: { [Op.lte]: date },
      [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gte]: date } }],
    },
  })) > 0;
}

async function assertDocumentAccess(user, doc) {
  if (hasPermission(user, 'document:read') || hasPermission(user, 'document:read:case')) return;
  if (doc.surveyRequestId) {
    const request = await SurveyRequest.findByPk(doc.surveyRequestId);
    if (request && [request.requesterId, request.assignedSurveyorId].some((id) => String(id) === String(user.id))) return;
  }
  if (doc.uploadedBy === user.id) return;
  if (doc.parcelId && (await isOwner(user.id, doc.parcelId))) return;
  if (doc.registrationId && (await isApplicant(user.id, doc.registrationId))) return;
  if (doc.transferId && (await isTransferParticipant(user.id, doc.transferId))) return;
  if (doc.transferId && (await isBoardCaseReader(user, doc.transferId))) return;
  throw new AppError('You do not have access to this document', 403, 'FORBIDDEN');
}

function decodeContent(contentBase64) {
  if (typeof contentBase64 !== 'string' || contentBase64.length === 0) {
    throw new AppError('contentBase64 is required', 422, 'VALIDATION_ERROR');
  }
  const stripped = contentBase64.includes(',') ? contentBase64.slice(contentBase64.indexOf(',') + 1) : contentBase64;
  const buffer = Buffer.from(stripped, 'base64');
  if (buffer.length === 0) throw new AppError('Document content is empty or invalid', 422, 'VALIDATION_ERROR');
  if (buffer.length > MAX_BYTES) throw new AppError('Document exceeds the 10MB limit', 413, 'PAYLOAD_TOO_LARGE');
  return buffer;
}

const newStorageKey = () => crypto.randomUUID();
const DOCUMENT_CATEGORIES = ['title', 'identity', 'sale_agreement', 'transfer_instrument', 'consent', 'survey_plan', 'official_search', 'supporting'];

async function assertTransferUploadAccess(userId, transferId) {
  const transfer = await Transfer.findByPk(transferId);
  if (!transfer) throw new AppError('Transfer not found', 404, 'TRANSFER_NOT_FOUND');
  if (![transfer.fromOwnerId, transfer.toOwnerId, transfer.initiatedBy].some((id) => String(id) === String(userId))) {
    throw new AppError('Only a transfer participant can attach supporting documents.', 403, 'FORBIDDEN');
  }
  if (transfer.status !== 'pending') throw new AppError('Documents can only be added while a transfer is pending review.', 409, 'TRANSFER_CLOSED');
}

async function assertSurveyUploadAccess(user, surveyRequestId, { readOnly = false } = {}) {
  const request = await SurveyRequest.findByPk(surveyRequestId);
  if (!request) throw new AppError('Survey request not found', 404, 'SURVEY_REQUEST_NOT_FOUND');
  const isParticipant = [request.requesterId, request.assignedSurveyorId].some((id) => String(id) === String(user.id));
  const staffCanRead = readOnly && (hasPermission(user, 'document:read') || hasPermission(user, 'document:read:case'));
  if (!isParticipant && !staffCanRead && !hasPermission(user, 'document:create')) throw new AppError('Only the requester or assigned surveyor can access survey documents.', 403, 'FORBIDDEN');
  if (!readOnly && ['completed', 'rejected'].includes(request.status)) throw new AppError('Documents cannot be added to a closed survey request.', 409, 'SURVEY_REQUEST_CLOSED');
}

router.post(
  '/parcels/:id/documents/upload-url',
  authorize('document:create'),
  asyncHandler(async (req, res) => {
    const parcelId = parseId(req.params.id, 'parcel id');
    if (!(await isOwner(req.user.id, parcelId))) {
      throw new AppError('You can only upload documents for parcels you own', 403, 'FORBIDDEN');
    }
    return createUploadUrl(req, res, { ...req.body, resourceType: 'parcels', resourceId: parcelId });
  })
);

router.post(
  '/registrations/:id/documents/upload-url',
  authorize('document:create'),
  asyncHandler(async (req, res) => {
    const registrationId = parseId(req.params.id, 'registration id');
    const registration = await Registration.findByPk(registrationId);
    if (!registration) throw new AppError('Registration not found', 404, 'REGISTRATION_NOT_FOUND');
    if (String(registration.applicantId) !== String(req.user.id)) {
      throw new AppError('You can only upload documents for your own registration applications', 403, 'FORBIDDEN');
    }
    if (['approved', 'rejected'].includes(registration.status)) throw new AppError('Documents cannot be added to a closed registration.', 409, 'REGISTRATION_CLOSED');
    return createUploadUrl(req, res, { ...req.body, resourceType: 'registrations', resourceId: registrationId });
  })
);

router.post(
  '/parcels/:id/documents/complete',
  authorize('document:create'),
  asyncHandler(async (req, res) => {
    const parcelId = parseId(req.params.id, 'parcel id');
    if (!(await isOwner(req.user.id, parcelId))) {
      throw new AppError('You can only upload documents for parcels you own', 403, 'FORBIDDEN');
    }
    return finalizeDirectUpload(req, res, { ...req.body, resourceType: 'parcels', resourceId: parcelId });
  })
);

router.post(
  '/registrations/:id/documents/complete',
  authorize('document:create'),
  asyncHandler(async (req, res) => {
    const registrationId = parseId(req.params.id, 'registration id');
    const registration = await Registration.findByPk(registrationId);
    if (!registration) throw new AppError('Registration not found', 404, 'REGISTRATION_NOT_FOUND');
    if (String(registration.applicantId) !== String(req.user.id)) {
      throw new AppError('You can only upload documents for your own registration applications', 403, 'FORBIDDEN');
    }
    if (['approved', 'rejected'].includes(registration.status)) throw new AppError('Documents cannot be added to a closed registration.', 409, 'REGISTRATION_CLOSED');
    return finalizeDirectUpload(req, res, { ...req.body, resourceType: 'registrations', resourceId: registrationId });
  })
);

router.post('/transfers/:id/documents/upload-url', authorize('document:create'), asyncHandler(async (req, res) => {
  const transferId = parseId(req.params.id, 'transfer id');
  await assertTransferUploadAccess(req.user.id, transferId);
  return createUploadUrl(req, res, { ...req.body, resourceType: 'transfers', resourceId: transferId });
}));

router.post('/transfers/:id/documents/complete', authorize('document:create'), asyncHandler(async (req, res) => {
  const transferId = parseId(req.params.id, 'transfer id');
  await assertTransferUploadAccess(req.user.id, transferId);
  return finalizeDirectUpload(req, res, { ...req.body, resourceType: 'transfers', resourceId: transferId });
}));

router.post('/surveys/:id/documents/upload-url', authorize('survey:document:create'), asyncHandler(async (req, res) => {
  const surveyRequestId = parseId(req.params.id, 'survey request id');
  await assertSurveyUploadAccess(req.user, surveyRequestId);
  return createUploadUrl(req, res, { ...req.body, resourceType: 'surveys', resourceId: surveyRequestId });
}));

router.post('/surveys/:id/documents/complete', authorize('survey:document:create'), asyncHandler(async (req, res) => {
  const surveyRequestId = parseId(req.params.id, 'survey request id');
  await assertSurveyUploadAccess(req.user, surveyRequestId);
  return finalizeDirectUpload(req, res, { ...req.body, resourceType: 'surveys', resourceId: surveyRequestId });
}));

function validateUploadMetadata({ originalName, mimeType, sizeBytes, sha256, category = 'supporting' }) {
  const containsControlCharacters = typeof originalName === 'string' && Array.from(originalName).some((character) => {
    const code = character.codePointAt(0);
    return code < 32 || (code >= 127 && code <= 159);
  });
  if (typeof originalName !== 'string' || !originalName.trim() || originalName.length > 255 || containsControlCharacters) {
    throw new AppError('A valid originalName (maximum 255 characters) is required', 422, 'VALIDATION_ERROR');
  }
  if (!['application/pdf', 'image/jpeg', 'image/png', 'image/tiff'].includes(mimeType)) {
    throw new AppError('Only PDF, JPEG, PNG, and TIFF documents are accepted', 422, 'UNSUPPORTED_DOCUMENT_TYPE');
  }
  if (!DOCUMENT_CATEGORIES.includes(category)) throw new AppError('Select a supported document category.', 422, 'INVALID_DOCUMENT_CATEGORY');
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_BYTES) {
    throw new AppError('Document size must be between 1 byte and 10MB', 413, 'PAYLOAD_TOO_LARGE');
  }
  if (typeof sha256 !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(sha256) || Buffer.from(sha256, 'base64').length !== 32) {
    throw new AppError('A valid base64 SHA-256 digest is required', 422, 'VALIDATION_ERROR');
  }
}

async function createUploadUrl(req, res, { resourceType, resourceId, originalName, mimeType, sizeBytes, sha256, category }) {
  validateUploadMetadata({ originalName, mimeType, sizeBytes, sha256, category });
  if (documentStorageDriver !== 's3') {
    throw new AppError('Direct uploads require configured S3-compatible storage', 503, 'DIRECT_UPLOAD_UNAVAILABLE');
  }
  const storageKey = `land-registry/${req.user.id}/${resourceType}/${resourceId}/${newStorageKey()}`;
  const signed = await createDocumentUploadUrl(storageKey, mimeType, sha256);
  return sendSuccess(res, {
    data: { storageKey, uploadUrl: signed.url, headers: signed.headers, expiresIn: 300 },
    message: 'Upload URL created',
  });
}

async function finalizeDirectUpload(req, res, { resourceType, resourceId, storageKey, originalName, mimeType, sizeBytes, sha256, category = 'supporting' }) {
  validateUploadMetadata({ originalName, mimeType, sizeBytes, sha256, category });
  const expectedPrefix = `land-registry/${req.user.id}/${resourceType}/${resourceId}/`;
  if (typeof storageKey !== 'string' || !storageKey.startsWith(expectedPrefix) || !/^[\w/-]+$/.test(storageKey)) {
    throw new AppError('Invalid document storage key', 422, 'VALIDATION_ERROR');
  }
  const stored = await verifyUploadedDocument(storageKey);
  if (!stored || stored.ContentLength !== sizeBytes || stored.ContentType !== mimeType || stored.ChecksumSHA256 !== sha256) {
    throw new AppError('Uploaded document metadata or checksum did not match', 422, 'UPLOAD_VERIFICATION_FAILED');
  }

  const scope = resourceType === 'parcels' ? { parcelId: resourceId } : resourceType === 'registrations' ? { registrationId: resourceId } : resourceType === 'transfers' ? { transferId: resourceId } : { surveyRequestId: resourceId };
  const hashHex = crypto.createHash('sha256').update(Buffer.from(sha256, 'base64')).digest('hex');
  const result = await Document.sequelize.transaction(async (transaction) => {
    const existing = await Document.findOne({ where: { storageKey }, transaction, lock: transaction.LOCK.UPDATE });
    if (existing) return { document: existing, alreadyRecorded: true };

    const [previous, duplicate] = await Promise.all([
      Document.findOne({ where: { ...scope, originalName }, order: [['version', 'DESC']], transaction, lock: transaction.LOCK.UPDATE }),
      Document.findOne({ where: { sha256: hashHex }, attributes: ['id', 'parcelId', 'registrationId', 'transferId', 'category'], transaction }),
    ]);
    const version = previous ? previous.version + 1 : 1;
    await Document.update({ isCurrent: false }, { where: { ...scope, originalName, isCurrent: true }, transaction });
    const document = await Document.create({
      ...scope,
      category,
      uploadedBy: req.user.id,
      originalName,
      storageKey,
      mimeType,
      sizeBytes,
      sha256: hashHex,
      version,
      isCurrent: true,
    }, { transaction });

    if (duplicate) {
      const parcelId = scope.parcelId ?? (resourceType === 'registrations'
        ? (await Registration.findByPk(resourceId, { transaction }))?.parcelId
        : null);
      const caseId = `DUPDOC-${hashHex.slice(0, 16).toUpperCase()}`;
      await ForensicFinding.create({
        parcelId: parcelId || null,
        caseId,
        title: 'Potential duplicate document digest',
        description: `Document ${document.id} has the same SHA-256 digest as stored document ${duplicate.id}. This is a review signal and does not establish fraud.`,
        finding: `Repeated SHA-256 digest ${hashHex} detected for document records ${duplicate.id} and ${document.id}.`,
        riskLevel: 'medium',
        status: 'open',
        recordedBy: req.user.id,
      }, { transaction });
    }

    await recordAuditRequired(req, {
      action: 'document.upload',
      entityType: 'document',
      entityId: document.id,
      metadata: { ...scope, sha256: document.sha256, version, duplicateDigestDetected: Boolean(duplicate) },
    }, transaction);
    return { document, alreadyRecorded: false, duplicateDigestDetected: Boolean(duplicate) };
  });
  return sendSuccess(res, {
    data: result.document,
    statusCode: result.alreadyRecorded ? 200 : 201,
    message: result.alreadyRecorded ? 'Document already recorded' : result.duplicateDigestDetected ? 'Document uploaded and flagged for authorized review because its digest matches another record.' : 'Document uploaded',
  });
}

router.post(
  '/parcels/:id/documents',
  authorize('document:create'),
  asyncHandler(async (req, res) => {
    if (env.isProduction) throw new AppError('Use the signed direct-upload flow', 410, 'DIRECT_UPLOAD_REQUIRED');
    const parcelId = parseId(req.params.id);
    if (!(await isOwner(req.user.id, parcelId))) {
      throw new AppError('You can only upload documents for parcels you own', 403, 'FORBIDDEN');
    }
    const { originalName, mimeType, contentBase64 } = req.body || {};
    if (!originalName || !mimeType) throw new AppError('originalName and mimeType are required', 422, 'VALIDATION_ERROR');
    const buffer = decodeContent(contentBase64);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

    const storageKey = newStorageKey();
    await putDocument(storageKey, buffer, String(mimeType));

    const previous = await Document.findOne({
      where: { parcelId, originalName: String(originalName) },
      order: [['version', 'DESC']],
    });
    const version = previous ? previous.version + 1 : 1;

    await Document.update(
      { isCurrent: false },
      { where: { parcelId, originalName: String(originalName), isCurrent: true } }
    );

    const document = await Document.create({
      parcelId,
      uploadedBy: req.user.id,
      originalName: String(originalName),
      storageKey,
      mimeType: String(mimeType),
      sizeBytes: buffer.length,
      sha256,
      version,
      isCurrent: true,
    });
    await recordAudit(req, {
      action: 'document.upload',
      entityType: 'document',
      entityId: document.id,
      metadata: { parcelId, sha256, version },
    });
    return sendSuccess(res, { data: document, statusCode: 201, message: 'Document uploaded' });
  })
);

router.post(
  '/registrations/:id/documents',
  authorize('document:create'),
  asyncHandler(async (req, res) => {
    if (env.isProduction) throw new AppError('Use the signed direct-upload flow', 410, 'DIRECT_UPLOAD_REQUIRED');
    const registrationId = parseId(req.params.id);
    const registration = await Registration.findByPk(registrationId);
    if (!registration) throw new AppError('Registration not found', 404, 'REGISTRATION_NOT_FOUND');
    if (registration.applicantId !== req.user.id) {
      throw new AppError('You can only upload documents for your own registration applications', 403, 'FORBIDDEN');
    }
    const { originalName, mimeType, contentBase64, category = 'supporting' } = req.body || {};
    if (!originalName || !mimeType) throw new AppError('originalName and mimeType are required', 422, 'VALIDATION_ERROR');
    const buffer = decodeContent(contentBase64);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

    const storageKey = newStorageKey();
    await putDocument(storageKey, buffer, String(mimeType));

    const previous = await Document.findOne({
      where: { registrationId, originalName: String(originalName) },
      order: [['version', 'DESC']],
    });
    const version = previous ? previous.version + 1 : 1;

    await Document.update(
      { isCurrent: false },
      { where: { registrationId, originalName: String(originalName), isCurrent: true } }
    );

    const document = await Document.create({
      registrationId,
      category,
      uploadedBy: req.user.id,
      originalName: String(originalName),
      storageKey,
      mimeType: String(mimeType),
      sizeBytes: buffer.length,
      sha256,
      version,
      isCurrent: true,
    });
    await recordAudit(req, {
      action: 'document.upload',
      entityType: 'document',
      entityId: document.id,
      metadata: { registrationId, sha256, version },
    });
    return sendSuccess(res, { data: document, statusCode: 201, message: 'Document uploaded' });
  })
);

router.post('/transfers/:id/documents', authorize('document:create'), asyncHandler(async (req, res) => {
  if (env.isProduction) throw new AppError('Use the signed direct-upload flow', 410, 'DIRECT_UPLOAD_REQUIRED');
  const transferId = parseId(req.params.id, 'transfer id');
  await assertTransferUploadAccess(req.user.id, transferId);
  const { originalName, mimeType, contentBase64, category = 'supporting' } = req.body || {};
  validateUploadMetadata({ originalName, mimeType, sizeBytes: Number(req.body?.sizeBytes), sha256: req.body?.sha256, category });
  const buffer = decodeContent(contentBase64);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const storageKey = newStorageKey();
  await putDocument(storageKey, buffer, String(mimeType));
  const previous = await Document.findOne({ where: { transferId, originalName }, order: [['version', 'DESC']] });
  const version = previous ? previous.version + 1 : 1;
  await Document.update({ isCurrent: false }, { where: { transferId, originalName, isCurrent: true } });
  const document = await Document.create({ transferId, category, uploadedBy: req.user.id, originalName, storageKey, mimeType, sizeBytes: buffer.length, sha256, version, isCurrent: true });
  await recordAudit(req, { action: 'document.upload', entityType: 'document', entityId: document.id, metadata: { transferId, category, sha256, version } });
  return sendSuccess(res, { data: document, statusCode: 201, message: 'Transfer document uploaded' });
}));

router.post('/surveys/:id/documents', authorize('survey:document:create'), asyncHandler(async (req, res) => {
  if (env.isProduction) throw new AppError('Use the signed direct-upload flow', 410, 'DIRECT_UPLOAD_REQUIRED');
  const surveyRequestId = parseId(req.params.id, 'survey request id');
  await assertSurveyUploadAccess(req.user, surveyRequestId);
  const { originalName, mimeType, contentBase64, category = 'survey_plan' } = req.body || {};
  if (!originalName || !mimeType) throw new AppError('originalName and mimeType are required', 422, 'VALIDATION_ERROR');
  const buffer = decodeContent(contentBase64);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  validateUploadMetadata({ originalName, mimeType, sizeBytes: buffer.length, sha256: crypto.createHash('sha256').update(buffer).digest('base64'), category });
  const storageKey = newStorageKey();
  await putDocument(storageKey, buffer, String(mimeType));
  const previous = await Document.findOne({ where: { surveyRequestId, originalName: String(originalName) }, order: [['version', 'DESC']] });
  const version = previous ? previous.version + 1 : 1;
  await Document.update({ isCurrent: false }, { where: { surveyRequestId, originalName: String(originalName), isCurrent: true } });
  const document = await Document.create({ surveyRequestId, category, uploadedBy: req.user.id, originalName: String(originalName), storageKey, mimeType: String(mimeType), sizeBytes: buffer.length, sha256, version, isCurrent: true });
  await recordAudit(req, { action: 'survey.document.upload', entityType: 'document', entityId: document.id, metadata: { surveyRequestId, sha256, version } });
  return sendSuccess(res, { data: document, statusCode: 201, message: 'Survey document uploaded' });
}));

router.get(
  '/documents/:id/download-url',
  asyncHandler(async (req, res) => {
    const document = await Document.findByPk(parseId(req.params.id));
    if (!document) throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND');
    await assertDocumentAccess(req.user, document);
    if (documentStorageDriver !== 's3') {
      throw new AppError('Direct downloads require configured S3-compatible storage', 503, 'DIRECT_DOWNLOAD_UNAVAILABLE');
    }
    const downloadUrl = await createDocumentDownloadUrl(document.storageKey, document.mimeType, document.originalName);
    await recordAudit(req, { action: 'document.download', entityType: 'document', entityId: document.id });
    return sendSuccess(res, { data: { downloadUrl, expiresIn: 60 }, message: 'Download URL created' });
  })
);

router.get(
  '/registrations/:id/documents',
  asyncHandler(async (req, res) => {
    const registrationId = parseId(req.params.id);
    const registration = await Registration.findByPk(registrationId);
    if (!registration) throw new AppError('Registration not found', 404, 'REGISTRATION_NOT_FOUND');
    if (
      !hasPermission(req.user, 'document:read') &&
      !hasPermission(req.user, 'document:read:case') &&
      registration.applicantId !== req.user.id
    ) {
      throw new AppError('You do not have access to this registration', 403, 'FORBIDDEN');
    }
    const documents = await Document.findAll({
      where: { registrationId },
      order: [['createdAt', 'DESC']],
    });
    return sendSuccess(res, { data: documents, message: 'Documents' });
  })
);

router.get('/transfers/:id/documents', asyncHandler(async (req, res) => {
  const transferId = parseId(req.params.id, 'transfer id');
  const transfer = await Transfer.findByPk(transferId);
  if (!transfer) throw new AppError('Transfer not found', 404, 'TRANSFER_NOT_FOUND');
  const participant = [transfer.fromOwnerId, transfer.toOwnerId, transfer.initiatedBy].some((id) => String(id) === String(req.user.id));
  if (!participant && !hasPermission(req.user, 'document:read') && !hasPermission(req.user, 'document:read:case') && !(await isBoardCaseReader(req.user, transferId))) {
    throw new AppError('You do not have access to this transfer', 403, 'FORBIDDEN');
  }
  const documents = await Document.findAll({ where: { transferId }, attributes: ['id', 'transferId', 'parcelId', 'originalName', 'category', 'mimeType', 'sizeBytes', 'sha256', 'version', 'isCurrent', 'createdAt'], order: [['createdAt', 'DESC']] });
  return sendSuccess(res, { data: documents, message: 'Transfer documents' });
}));

router.get('/surveys/:id/documents', asyncHandler(async (req, res) => {
  const surveyRequestId = parseId(req.params.id, 'survey request id');
  await assertSurveyUploadAccess(req.user, surveyRequestId, { readOnly: true });
  const documents = await Document.findAll({ where: { surveyRequestId }, order: [['createdAt', 'DESC']] });
  return sendSuccess(res, { data: documents, message: 'Survey documents' });
}));

router.get(
  '/parcels/:id/documents',
  asyncHandler(async (req, res) => {
    const parcelId = parseId(req.params.id);
    if (
      !hasPermission(req.user, 'document:read') &&
      !hasPermission(req.user, 'document:read:case') &&
      !(await isOwner(req.user.id, parcelId))
    ) {
      throw new AppError('You do not have access to this parcel', 403, 'FORBIDDEN');
    }
    const documents = await Document.findAll({ where: { parcelId }, order: [['createdAt', 'DESC']] });
    return sendSuccess(res, { data: documents, message: 'Documents' });
  })
);

router.get(
  '/documents/:id',
  asyncHandler(async (req, res) => {
    const document = await Document.findByPk(parseId(req.params.id));
    if (!document) throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND');
    await assertDocumentAccess(req.user, document);
    return sendSuccess(res, { data: document, message: 'Document' });
  })
);

router.post(
  '/documents/:id/verify',
  asyncHandler(async (req, res) => {
    const document = await Document.findByPk(parseId(req.params.id));
    if (!document) throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND');
    await assertDocumentAccess(req.user, document);
    let actual;
    try {
      const buffer = await getDocument(document.storageKey);
      if (!buffer) throw new Error('Stored document file is missing');
      actual = crypto.createHash('sha256').update(buffer).digest('hex');
    } catch {
      throw new AppError('Stored document file is missing', 404, 'FILE_MISSING');
    }
    const matches = actual === document.sha256;
    await recordAudit(req, {
      action: 'document.verify',
      entityType: 'document',
      entityId: document.id,
      metadata: { matches },
    });
    return sendSuccess(res, {
      data: { documentId: document.id, expected: document.sha256, actual, matches },
      message: matches ? 'Document integrity verified' : 'Document integrity check FAILED',
    });
  })
);

router.get(
  '/documents/:id/download',
  asyncHandler(async (req, res) => {
    const document = await Document.findByPk(parseId(req.params.id));
    if (!document) throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND');
    await assertDocumentAccess(req.user, document);
    const buffer = await getDocument(document.storageKey);
    if (!buffer) throw new AppError('Stored document file is missing', 404, 'FILE_MISSING');
    await recordAudit(req, { action: 'document.download', entityType: 'document', entityId: document.id });
    res.setHeader('Content-Type', document.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(document.originalName)}"`);
    res.setHeader('Content-Length', buffer.length);
    return res.send(buffer);
  })
);

export default router;
