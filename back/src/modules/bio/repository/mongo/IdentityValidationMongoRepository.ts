import {AbstractMongoRepository} from '@drax/crud-back';
import type {FilterQuery, UpdateQuery} from 'mongoose';
import {mongoose} from '@drax/common-back';
import {IdentityValidationModel} from '../../models/IdentityValidationModel.js';
import type {IIdentityValidationRepository} from '../../interfaces/IIdentityValidationRepository.js';
import type {IIdentityValidation, IIdentityValidationUpdate, IIdentityValidationCreate} from '../../interfaces/IIdentityValidation.js';

type Scope = {transactionId: string; tenant: string};
type Submission = Pick<IIdentityValidation, 'protectedInput' | 'photoRef' | 'documentKey' | 'nextAttemptAt' | 'expiresAt' | 'webhookStatus'>;
type ProtectedValidation = Scope & Submission & Pick<IIdentityValidation, 'source' | 'createdAt'>;
type Job = 'audit' | 'expiry' | 'validation' | 'webhook' | 'photo' | 'input';

const active = ['PENDING', 'PROCESSING'];
const terminal = ['COMPLETED', 'FAILED', 'EXPIRED'];

function dueExpiry(now: Date) {
    return {
        status: {$in: [...active, 'WAITING_SUBMISSION']}, expiresAt: {$lte: now},
        $or: [{status: {$ne: 'PROCESSING'}}, {lockedUntil: {$lte: now}}, {lockedUntil: {$exists: false}}],
    };
}

class IdentityValidationMongoRepository
    extends AbstractMongoRepository<IIdentityValidation, IIdentityValidationCreate, IIdentityValidationUpdate>
    implements IIdentityValidationRepository {
    constructor() {
        super();
        this._model = IdentityValidationModel;
        this._populateFields = [{path: 'tenant', select: 'name'}];
    }

    async insertProtected(data: ProtectedValidation) {
        return IdentityValidationModel.create(data);
    }

    async insertInvitation(data: Scope & Pick<IIdentityValidation, 'createdAt' | 'expiresAt' | 'webhookUrl' | 'webhookStatus'>) {
        return IdentityValidationModel.create({...data, source: 'WEB', status: 'WAITING_SUBMISSION'});
    }

    async submitInvitation(scope: Scope, now: Date, submission: Submission) {
        return IdentityValidationModel.findOneAndUpdate(
            {...scope, status: 'WAITING_SUBMISSION', expiresAt: {$gt: now}},
            {$set: {...submission, status: 'PENDING'}},
            {returnDocument: 'after'},
        ).lean();
    }

    async byTransaction(scope: Scope) {
        return IdentityValidationModel.findOne(scope).populate(this._populateFields).lean();
    }

    async operationalMetrics(tenant: string | undefined, since: Date) {
        const [summary] = await IdentityValidationModel.aggregate([{
            $match: {createdAt: {$gte: since}, ...(tenant ? {tenant: new mongoose.Types.ObjectId(tenant)} : {})},
        }, {$facet: {
            byStatus: [{$group: {_id: '$status', count: {$sum: 1}}}],
            webhooks: [
                {$match: {webhookStatus: {$in: ['PENDING', 'FAILED']}}},
                {$group: {_id: '$webhookStatus', count: {$sum: 1}}},
            ],
            completed: [
                {$match: {status: {$in: terminal}, completedAt: {$type: 'date'}}},
                {$group: {
                    _id: null,
                    averageAttempts: {$avg: '$attemptCount'},
                    averageResolutionMs: {$avg: {$subtract: ['$completedAt', '$createdAt']}},
                }},
            ],
        }}]);
        const counts = (entries: {_id: string; count: number}[]) => Object.fromEntries(entries.map(row => [row._id, row.count]));
        return {
            byStatus: counts(summary.byStatus), webhooks: counts(summary.webhooks),
            averageAttempts: summary.completed[0]?.averageAttempts ?? null,
            averageResolutionMs: summary.completed[0]?.averageResolutionMs ?? null,
        };
    }

    async jobs(job: Job, now: Date, limit: number, cursor?: string) {
        const query: FilterQuery<IIdentityValidation> = {
            audit: {attemptCompletion: {$exists: true}},
            expiry: dueExpiry(now),
            validation: {
                status: {$in: active}, expiresAt: {$gt: now},
                $or: [
                    {status: 'PENDING', nextAttemptAt: {$lte: now}},
                    {status: 'PROCESSING', lockedUntil: {$lte: now}},
                ],
            },
            webhook: {
                webhookStatus: 'PENDING',
                $or: [
                    {webhookExpiresAt: {$lte: now}},
                    {webhookNextAttemptAt: {$lte: now}, webhookLockedUntil: {$exists: false}},
                    {webhookNextAttemptAt: {$lte: now}, webhookLockedUntil: {$lte: now}},
                ],
            },
            photo: {status: {$in: terminal}, photoRef: {$exists: true}, completedAt: {$lte: now}},
            input: {
                status: {$in: terminal}, completedAt: {$lte: now},
                $or: [{protectedInput: {$exists: true}}, {input: {$exists: true}}],
            },
        }[job];
        if (cursor) query._id = {$gt: cursor};
        return IdentityValidationModel.find(query).select('_id tenant transactionId photoRef').sort({_id: 1}).limit(limit).lean();
    }

    async acquire(scope: Scope, now: Date, token: string, until: Date, expireOnly = false) {
        const expiry = dueExpiry(now);
        const candidates = expireOnly ? [expiry] : [
            expiry,
            {status: 'PENDING', nextAttemptAt: {$lte: now}},
            {status: 'PROCESSING', lockedUntil: {$lte: now}},
        ];
        return IdentityValidationModel.findOneAndUpdate(
            {...scope, $or: candidates},
            {$set: {status: 'PROCESSING', lockToken: token, lockedUntil: until}},
            {returnDocument: 'before'},
        ).lean();
    }

    private owned(scope: Scope, token: string, now: Date) {
        return {...scope, status: 'PROCESSING', lockToken: token, lockedUntil: {$gt: now}};
    }

    async reserveAttempt(scope: Scope, token: string, now: Date) {
        return IdentityValidationModel.findOneAndUpdate(
            {...this.owned(scope, token, now), expiresAt: {$gt: now}},
            {$inc: {attemptCount: 1}, $set: {lastAttemptAt: now}}, {returnDocument: 'after'},
        ).lean();
    }

    async owns(scope: Scope, token: string, now: Date) {
        return !!await IdentityValidationModel.exists(this.owned(scope, token, now));
    }

    async finish(scope: Scope, token: string, now: Date, fields: Partial<IIdentityValidation>) {
        const deadline = fields.status === 'EXPIRED' ? {$lte: now} : {$gt: now};
        const update: UpdateQuery<IIdentityValidation> = {$set: fields, $unset: {lockToken: 1, lockedUntil: 1}};
        if (fields.status !== 'PENDING') update.$unset.nextAttemptAt = 1;
        return IdentityValidationModel.findOneAndUpdate(
            {...this.owned(scope, token, now), expiresAt: deadline}, update, {returnDocument: 'after'},
        ).lean();
    }

    async clearAttemptCompletion(scope: Scope, attemptNumber: number) {
        await IdentityValidationModel.updateOne(
            {...scope, 'attemptCompletion.attemptNumber': attemptNumber},
            {$unset: {attemptCompletion: 1}},
        );
    }

    async beginWebhook(scope: Scope, now: Date, token: string, until: Date) {
        return IdentityValidationModel.findOneAndUpdate({
            ...scope, webhookStatus: 'PENDING', webhookNextAttemptAt: {$lte: now}, webhookExpiresAt: {$gt: now},
            $or: [{webhookLockedUntil: {$exists: false}}, {webhookLockedUntil: {$lte: now}}],
        }, {$set: {webhookLockToken: token, webhookLockedUntil: until}},
        {returnDocument: 'after'}).lean();
    }

    async countWebhookAttempt(scope: Scope, token: string, now: Date) {
        const result = await IdentityValidationModel.updateOne({
            ...scope, webhookStatus: 'PENDING', webhookLockToken: token,
            webhookLockedUntil: {$gt: now}, webhookExpiresAt: {$gt: now},
        }, {$inc: {webhookAttempts: 1}});
        return result.modifiedCount === 1;
    }

    async finishWebhook(scope: Scope, token: string, now: Date, fields: Partial<IIdentityValidation>) {
        const unset = {webhookLockToken: 1, webhookLockedUntil: 1};
        if (fields.webhookStatus !== 'PENDING') Object.assign(unset, {webhookNextAttemptAt: 1});
        return IdentityValidationModel.updateOne({
            ...scope, webhookStatus: 'PENDING', webhookLockToken: token,
            webhookLockedUntil: {$gt: now}, webhookExpiresAt: {$gt: now},
        }, {$set: fields, $unset: unset});
    }

    async expireWebhook(scope: Scope, now: Date) {
        return IdentityValidationModel.updateOne({
            ...scope, webhookStatus: 'PENDING', webhookExpiresAt: {$lte: now},
        }, {
            $set: {webhookStatus: 'FAILED'},
            $unset: {webhookLockToken: 1, webhookLockedUntil: 1, webhookNextAttemptAt: 1},
        });
    }

    async hasPhotoReference(transactionId: string, photoRef: string) {
        return !!await IdentityValidationModel.exists({transactionId, photoRef});
    }

    async removePhotoReference(scope: Scope, photoRef: string) {
        return IdentityValidationModel.updateOne({...scope, photoRef, status: {$in: terminal}}, {$unset: {photoRef: 1}});
    }

    async removePersonalData(scope: Scope) {
        return IdentityValidationModel.updateOne(
            {...scope, status: {$in: terminal}}, {$unset: {protectedInput: 1, documentKey: 1, input: 1}},
        );
    }
}

export type {Scope, Job, ProtectedValidation, Submission};
export default IdentityValidationMongoRepository;
export {IdentityValidationMongoRepository};
