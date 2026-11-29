import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';

import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { AppError, sendSuccess } from '../../utils/responseHandler.js';
import { Evidence, EvidenceCustody, ForensicFinding, LandParcel, User } from '../../models/index.js';
import { notify, recordAuditRequired } from '../../services/audit.service.js';
import {
  createDocumentDownloadUrl,
  createDocumentUploadUrl,
  documentStorageDriver,
  getDocument,
  verifyUploadedDocument,
} from '../../services/document-storage.service.js';

const router = Router();
router.use('/evidence', authenticate);

const parseId = (value, label = 'id') => {
  const id = Number.parseInt(value, 10);
  if (!Number.isInteger(id) || id <= 0) throw new AppError(`Invalid ${label}`, 422, 'VALIDATION_ERROR');
  return id;
};

const EVIDENCE_MAX_BYTES = 25 * 1024 * 1024;
const EVIDENCE_MIME_TYPES = new Set([
  'application/pdf', 'text/plain', 'text/csv', 'image/jpeg', 'image/png', 'image/tiff',
  'image/webp', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'video/mp4', 'video/quicktime',
]);
const validStatusChanges = Object.freeze({ collected: ['in_custody', 'released'], in_custody: ['analyzed', 'released'], analyzed: ['in_custody', 'released'], released: [] });
const safeFilename = (value) => Array.from(String(value || ''), (character) => {
  const code = character.codePointAt(0);
  return code < 32 || (code >= 127 && code <= 159) || '/\\'.includes(character) ? '_' : character;
}).join('').trim().slice(0, 255);

function validateFileMetadata({ originalName, mimeType, sizeBytes, sha256 }) {
  const filename = safeFilename(originalName);
  if (!filename || filename === '.' || filename === '..') throw new AppError('Choose a valid evidence filename.', 422, 'VALIDATION_ERROR');
  if (!EVIDENCE_MIME_TYPES.has(mimeType)) throw new AppError('This evidence file type is not supported.', 422, 'UNSUPPORTED_EVIDENCE_TYPE');
  if (!Number.isSafeInteger(Number(sizeBytes)) || Number(sizeBytes) <= 0 || Number(sizeBytes) > EVIDENCE_MAX_BYTES) throw new AppError('Evidence files must be smaller than 25 MB.', 413, 'EVIDENCE_FILE_TOO_LARGE');
  if (typeof sha256 !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(sha256)) throw new AppError('A SHA-256 file checksum is required.', 422, 'INVALID_EVIDENCE_CHECKSUM');
  return { originalName: filename, mimeType, sizeBytes: Number(sizeBytes), sha256 };
}

function privateStorageKey(userId, evidenceId) {
  return `land-registry/evidence/${userId}/${evidenceId}/${crypto.randomUUID()}`;
}

// ---- Evidence --------------------------------------------------------------

router.post(
  '/evidence',
  authorize('investigation:update'),
  asyncHandler(async (req, res) => {
    const description = req.body?.description;
    if (!description || String(description).trim().length < 3) {
      throw new AppError('description is required', 422, 'VALIDATION_ERROR');
    }
    const evidence = await Evidence.sequelize.transaction(async (transaction) => {
      const row = await Evidence.create({
        parcelId: req.body?.parcelId ? parseId(req.body.parcelId, 'parcelId') : null,
        custodyRef: `EVD-${crypto.randomUUID()}`,
        description: String(description).trim().slice(0, 4000),
        collectedBy: req.user.id,
        status: 'collected',
      }, { transaction });
      await EvidenceCustody.create({ evidenceId: row.id, actorId: req.user.id, action: 'collected', notes: 'Evidence registered' }, { transaction });
      await recordAuditRequired(req, { action: 'evidence.create', entityType: 'evidence', entityId: row.id }, transaction);
      return row;
    });
    return sendSuccess(res, { data: evidence, statusCode: 201, message: 'Evidence recorded' });
  })
);

router.post('/evidence/:id/upload-url', authorize('investigation:update'), asyncHandler(async (req, res) => {
  const evidence = await Evidence.findByPk(parseId(req.params.id));
  if (!evidence) throw new AppError('Evidence not found', 404, 'EVIDENCE_NOT_FOUND');
  if (evidence.status === 'released') throw new AppError('Released evidence cannot accept file changes.', 409, 'EVIDENCE_RELEASED');
  if (evidence.storageKey) throw new AppError('A file is already sealed to this evidence record. Add a new evidence record for another file.', 409, 'EVIDENCE_FILE_ALREADY_SEALED');
  const metadata = validateFileMetadata(req.body || {});
  if (documentStorageDriver !== 's3') throw new AppError('Evidence uploads require private S3-compatible storage.', 503, 'EVIDENCE_STORAGE_UNAVAILABLE');
  const storageKey = privateStorageKey(req.user.id, evidence.id);
  const ticket = await createDocumentUploadUrl(storageKey, metadata.mimeType, metadata.sha256);
  return sendSuccess(res, { data: { ...metadata, storageKey, uploadUrl: ticket.url, headers: ticket.headers, expiresIn: 300 }, message: 'Secure upload prepared' });
}));

router.post('/evidence/:id/complete', authorize('investigation:update'), asyncHandler(async (req, res) => {
  const id = parseId(req.params.id);
  const metadata = validateFileMetadata(req.body || {});
  const expectedPrefix = `land-registry/evidence/${req.user.id}/${id}/`;
  if (typeof req.body?.storageKey !== 'string' || !req.body.storageKey.startsWith(expectedPrefix) || !/^[\w/-]+$/.test(req.body.storageKey)) throw new AppError('Invalid evidence storage key.', 422, 'VALIDATION_ERROR');
  const stored = await verifyUploadedDocument(req.body.storageKey);
  if (!stored || Number(stored.ContentLength) !== metadata.sizeBytes || stored.ContentType !== metadata.mimeType || stored.ChecksumSHA256 !== metadata.sha256) throw new AppError('The stored file did not match its declared size, type and checksum.', 422, 'EVIDENCE_UPLOAD_VERIFICATION_FAILED');
  const hashHex = crypto.createHash('sha256').update(Buffer.from(metadata.sha256, 'base64')).digest('hex');
  const updated = await Evidence.sequelize.transaction(async (transaction) => {
    const evidence = await Evidence.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!evidence) throw new AppError('Evidence not found', 404, 'EVIDENCE_NOT_FOUND');
    if (evidence.status === 'released' || evidence.storageKey) throw new AppError('This evidence record can no longer accept a file.', 409, 'EVIDENCE_FILE_ALREADY_SEALED');
    evidence.originalName = metadata.originalName;
    evidence.storageKey = req.body.storageKey;
    evidence.mimeType = metadata.mimeType;
    evidence.sizeBytes = metadata.sizeBytes;
    evidence.sha256 = hashHex;
    evidence.integrityVerifiedAt = new Date();
    await evidence.save({ transaction });
    await EvidenceCustody.create({ evidenceId: evidence.id, actorId: req.user.id, action: 'file_sealed', notes: `SHA-256 ${hashHex}; ${metadata.sizeBytes} bytes. Malware scanning is not configured.` }, { transaction });
    await recordAuditRequired(req, { action: 'forensic.evidence.file_sealed', entityType: 'evidence', entityId: evidence.id, metadata: { sha256: hashHex, sizeBytes: metadata.sizeBytes, mimeType: metadata.mimeType } }, transaction);
    return evidence;
  });
  return sendSuccess(res, { data: updated, statusCode: 201, message: 'Evidence file sealed and checksum recorded.' });
}));

router.post('/evidence/:id/verify-integrity', authorize('investigation:read'), asyncHandler(async (req, res) => {
  const evidence = await Evidence.findByPk(parseId(req.params.id));
  if (!evidence) throw new AppError('Evidence not found', 404, 'EVIDENCE_NOT_FOUND');
  if (!evidence.storageKey || !evidence.sha256) throw new AppError('No sealed evidence file is available to verify.', 409, 'EVIDENCE_FILE_MISSING');
  const file = await getDocument(evidence.storageKey);
  if (!file) throw new AppError('The stored evidence file could not be found.', 404, 'EVIDENCE_FILE_MISSING');
  const actualHash = crypto.createHash('sha256').update(file).digest('hex');
  const matches = actualHash === evidence.sha256;
  await Evidence.sequelize.transaction(async (transaction) => {
    if (matches) {
      evidence.integrityVerifiedAt = new Date();
      await evidence.save({ transaction });
    }
    await EvidenceCustody.create({ evidenceId: evidence.id, actorId: req.user.id, action: matches ? 'integrity_match' : 'integrity_mismatch', notes: `Recorded ${evidence.sha256}; computed ${actualHash}.` }, { transaction });
    await recordAuditRequired(req, { action: matches ? 'forensic.evidence.integrity_match' : 'forensic.evidence.integrity_mismatch', entityType: 'evidence', entityId: evidence.id, metadata: { expectedSha256: evidence.sha256, actualSha256: actualHash } }, transaction);
  });
  return sendSuccess(res, { data: { matches, expectedSha256: evidence.sha256, actualSha256: actualHash, verifiedAt: matches ? evidence.integrityVerifiedAt : null, legalOwnershipVerified: false }, message: matches ? 'Evidence file checksum matches its sealed record.' : 'Evidence file checksum does not match its sealed record.' });
}));

router.get('/evidence/:id/download-url', authorize('investigation:read'), asyncHandler(async (req, res) => {
  const evidence = await Evidence.findByPk(parseId(req.params.id));
  if (!evidence) throw new AppError('Evidence not found', 404, 'EVIDENCE_NOT_FOUND');
  if (!evidence.storageKey) throw new AppError('No file is attached to this evidence record.', 404, 'EVIDENCE_FILE_MISSING');
  const url = await createDocumentDownloadUrl(evidence.storageKey, evidence.mimeType, evidence.originalName);
  if (!url) throw new AppError('Use the authenticated file download endpoint for local storage.', 409, 'DIRECT_DOWNLOAD_UNAVAILABLE');
  await recordAuditRequired(req, { action: 'forensic.evidence.file_access', entityType: 'evidence', entityId: evidence.id });
  return sendSuccess(res, { data: { downloadUrl: url, expiresIn: 60, filename: evidence.originalName }, message: 'Temporary evidence download URL' });
}));

router.get('/evidence/:id/download', authorize('investigation:read'), asyncHandler(async (req, res) => {
  const evidence = await Evidence.findByPk(parseId(req.params.id));
  if (!evidence) throw new AppError('Evidence not found', 404, 'EVIDENCE_NOT_FOUND');
  if (!evidence.storageKey) throw new AppError('No file is attached to this evidence record.', 404, 'EVIDENCE_FILE_MISSING');
  const file = await getDocument(evidence.storageKey);
  if (!file) throw new AppError('The evidence file could not be found.', 404, 'EVIDENCE_FILE_MISSING');
  await recordAuditRequired(req, { action: 'forensic.evidence.file_access', entityType: 'evidence', entityId: evidence.id });
  res.setHeader('Content-Type', evidence.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename(evidence.originalName).replaceAll('"', '_')}"`);
  res.setHeader('Content-Length', file.length);
  return res.send(file);
}));

router.get(
  '/evidence',
  authorize('investigation:read'),
  asyncHandler(async (req, res) => {
    const rows = await Evidence.findAll({
      order: [['createdAt', 'DESC']],
      include: [{ model: User, as: 'collector', attributes: ['id', 'fullName', 'email', 'role'] }],
    });
    return sendSuccess(res, { data: rows, message: 'Evidence' });
  })
);

// ---- Forensic findings -----------------------------------------------------

router.get(
  '/evidence/findings',
  authorize('investigation:read'),
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const where = {};
    if (req.query.caseId) where.caseId = String(req.query.caseId);
    if (req.query.riskLevel) where.riskLevel = String(req.query.riskLevel);
    if (req.query.status) where.status = String(req.query.status);
    if (req.query.evidenceId) where.evidenceId = parseId(req.query.evidenceId, 'evidenceId');

    const { count, rows } = await ForensicFinding.findAndCountAll({
      where,
      limit,
      offset: (page - 1) * limit,
      order: [['createdAt', 'DESC']],
      include: [
        { model: User, as: 'recorder', attributes: ['id', 'fullName', 'email', 'role'] },
        { model: Evidence, as: 'evidence', attributes: ['id', 'custodyRef', 'description', 'status'] },
      ],
    });
    return sendSuccess(res, { data: rows, meta: { page, limit, total: count, totalPages: Math.ceil(count / limit) }, message: 'Forensic findings' });
  })
);

router.get(
  '/evidence/findings/:id',
  authorize('investigation:read'),
  asyncHandler(async (req, res) => {
    const finding = await ForensicFinding.findByPk(parseId(req.params.id), {
      include: [
        { model: User, as: 'recorder', attributes: ['id', 'fullName', 'email', 'role'] },
        { model: Evidence, as: 'evidence' },
        { model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county', 'status'] },
      ],
    });
    if (!finding) throw new AppError('Forensic finding not found', 404, 'FORENSIC_FINDING_NOT_FOUND');
    return sendSuccess(res, { data: finding, message: 'Forensic finding' });
  })
);

router.post(
  '/evidence/:evidenceId/findings',
  authorize('investigation:update'),
  asyncHandler(async (req, res) => {
    const evidenceId = parseId(req.params.evidenceId, 'evidenceId');
    const input = z.object({
      caseId: z.string().trim().min(2).max(80).regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/),
      title: z.string().trim().min(3).max(160),
      description: z.string().trim().max(5000).optional().nullable(),
      finding: z.string().trim().min(10).max(10000),
      riskLevel: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
      status: z.enum(['open', 'closed']).default('open'),
      parcelId: z.coerce.number().int().positive().optional().nullable(),
    }).strict().parse(req.body || {});

    const newFinding = await ForensicFinding.sequelize.transaction(async (transaction) => {
      const evidence = await Evidence.findByPk(evidenceId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!evidence) throw new AppError('Evidence not found', 404, 'EVIDENCE_NOT_FOUND');
      const parcelId = input.parcelId ?? evidence.parcelId ?? null;
      if (evidence.parcelId && String(parcelId) !== String(evidence.parcelId)) {
        throw new AppError('A finding must reference the parcel attached to its evidence.', 422, 'EVIDENCE_PARCEL_MISMATCH');
      }
      const created = await ForensicFinding.create({
        evidenceId,
        parcelId,
        caseId: input.caseId,
        title: input.title,
        description: input.description || null,
        finding: input.finding,
        riskLevel: input.riskLevel,
        status: input.status,
        recordedBy: req.user.id,
      }, { transaction });
      await recordAuditRequired(req, {
        action: 'forensic.finding.create',
        entityType: 'forensic_finding',
        entityId: created.id,
        metadata: { caseId: created.caseId, evidenceId, riskLevel: created.riskLevel },
      }, transaction);
      return created;
    });
    return sendSuccess(res, { data: newFinding, statusCode: 201, message: 'Forensic finding recorded' });
  })
);

router.get('/evidence/cases/:caseId/report', authorize('investigation:read'), asyncHandler(async (req, res) => {
  const caseId = String(req.params.caseId || '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{1,79}$/.test(caseId)) throw new AppError('Invalid case reference.', 422, 'VALIDATION_ERROR');
  const findings = await ForensicFinding.findAll({ where: { caseId }, order: [['createdAt', 'ASC'], ['id', 'ASC']], limit: 500, include: [
    { model: Evidence, as: 'evidence', attributes: ['id', 'custodyRef', 'description', 'originalName', 'mimeType', 'sizeBytes', 'sha256', 'integrityVerifiedAt', 'status', 'createdAt'], include: [{ model: EvidenceCustody, as: 'custody', order: [['createdAt', 'ASC']] }] },
    { model: LandParcel, as: 'parcel', attributes: ['id', 'parcelNumber', 'county', 'subCounty', 'locality', 'verificationStatus'] },
    { model: User, as: 'recorder', attributes: ['id', 'fullName', 'role'] },
  ] });
  if (!findings.length) throw new AppError('No findings were found for this case reference.', 404, 'FORENSIC_CASE_NOT_FOUND');
  const report = {
    reportId: `FREP-${crypto.randomUUID()}`,
    generatedAt: new Date().toISOString(),
    generatedBy: { userId: req.user.id, role: req.user.role },
    caseId,
    reportType: 'Forensic investigation summary',
    findings: findings.map((finding) => finding.toJSON()),
    limitations: ['This system report summarizes recorded platform data; it is not a court finding or official title document.', 'File integrity checks compare bytes with the recorded SHA-256 digest. Malware scanning is not configured.'],
  };
  report.sha256 = crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex');
  await recordAuditRequired(req, { action: 'forensic.report.generate', entityType: 'forensic_case', metadata: { caseId, reportId: report.reportId, reportSha256: report.sha256, findingCount: findings.length } });
  return sendSuccess(res, { data: report, message: 'Forensic case report' });
}));

router.get(
  '/evidence/:id',
  authorize('investigation:read'),
  asyncHandler(async (req, res) => {
    const evidence = await Evidence.findByPk(parseId(req.params.id), {
      include: [
        { model: User, as: 'collector', attributes: ['id', 'fullName', 'email', 'role'] },
        { model: EvidenceCustody, as: 'custody', include: [{ model: User, as: 'actor', attributes: ['id', 'fullName', 'email', 'role'] }] },
      ],
      order: [[{ model: EvidenceCustody, as: 'custody' }, 'createdAt', 'ASC']],
    });
    if (!evidence) throw new AppError('Evidence not found', 404, 'EVIDENCE_NOT_FOUND');
    return sendSuccess(res, { data: evidence, message: 'Evidence' });
  })
);

router.post(
  '/evidence/:id/custody',
  authorize('investigation:update'),
  asyncHandler(async (req, res) => {
    const evidence = await Evidence.findByPk(parseId(req.params.id));
    if (!evidence) throw new AppError('Evidence not found', 404, 'EVIDENCE_NOT_FOUND');
    const action = String(req.body?.action || '').trim().toLowerCase();
    const notes = req.body?.notes == null ? null : String(req.body.notes).trim();
    const nextStatus = req.body?.status || null;
    if (!/^[a-z][a-z0-9_:-]{1,59}$/.test(action)) throw new AppError('Enter a short custody action using letters, numbers, or underscores.', 422, 'VALIDATION_ERROR');
    if (notes && notes.length > 2000) throw new AppError('Custody notes must be 2,000 characters or fewer.', 422, 'VALIDATION_ERROR');
    const result = await Evidence.sequelize.transaction(async (transaction) => {
      const locked = await Evidence.findByPk(evidence.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (nextStatus && !validStatusChanges[locked.status]?.includes(nextStatus)) throw new AppError('That evidence status transition is not allowed.', 409, 'EVIDENCE_STATUS_TRANSITION_INVALID');
      locked.status = nextStatus || locked.status;
      await locked.save({ transaction });
      const entry = await EvidenceCustody.create({ evidenceId: locked.id, actorId: req.user.id, action, notes }, { transaction });
      await recordAuditRequired(req, { action: 'evidence.custody', entityType: 'evidence', entityId: locked.id, metadata: { action, status: locked.status } }, transaction);
      return entry;
    });
    if (nextStatus === 'released') await notify(evidence.collectedBy, { type: 'forensics', title: 'Evidence released', body: `Evidence ${evidence.custodyRef} was marked released.` });
    return sendSuccess(res, { data: result, statusCode: 201, message: 'Custody event recorded' });
  })
);

export default router;
