import {mongoose} from '@drax/common-back';
import {AbstractMongoRepository} from '@drax/crud-back';
import {reportError} from '../../../../utils/ErrorLogging.js';
import {ValidationAttemptModel} from '../../models/ValidationAttemptModel.js';
import type {IValidationAttemptRepository, IValidationAttemptInsert} from '../../interfaces/IValidationAttemptRepository.js';
import type {IValidationAttempt, IValidationAttemptUpdate} from '../../interfaces/IValidationAttempt.js';

class ValidationAttemptMongoRepository
    extends AbstractMongoRepository<IValidationAttempt, IValidationAttemptInsert, IValidationAttemptUpdate>
    implements IValidationAttemptRepository {
    constructor() {
        super();
        this._model = ValidationAttemptModel;
        this._populateFields = [{path: 'tenant', select: 'name'}, {path: 'identityValidation', select: 'transactionId'}];
    }

    async operationalMetrics(tenant: string | undefined, since: Date) {
        const [summary] = await ValidationAttemptModel.aggregate([{$match: {
            startedAt: {$gte: since}, status: {$in: ['SUCCESS', 'RETRYABLE_ERROR', 'PERMANENT_ERROR']},
            ...(tenant ? {tenant: new mongoose.Types.ObjectId(tenant)} : {}),
        }}, {$group: {
            _id: null, finalizedAttempts: {$sum: 1},
            successfulAttempts: {$sum: {$cond: [{$eq: ['$status', 'SUCCESS']}, 1, 0]}},
        }}]);
        return {
            technicalSuccessRate: summary ? summary.successfulAttempts / summary.finalizedAttempts : null,
        };
    }

    async start(data: IValidationAttemptInsert) {
        return ValidationAttemptModel.create(data);
    }

    async finish(tenant: string, identityValidation: string, attemptNumber: number, fields: IValidationAttemptUpdate) {
        return ValidationAttemptModel.updateOne(
            {tenant, identityValidation, attemptNumber, status: 'PROCESSING'}, {$set: fields},
        );
    }

    async reconcile(tenant: string, identityValidation: string, attemptNumber: number, startedAt: Date, finishedAt: Date) {
        if (!attemptNumber || !startedAt) return;
        const key = {tenant, identityValidation, attemptNumber};
        const interrupted = {
            status: 'RETRYABLE_ERROR', errorCode: 'INTERRUPTED', errorMessage: 'Procesamiento interrumpido',
            finishedAt, durationMs: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
        };
        // A reserved counter may survive a crash before the insert. Restore it once.
        await ValidationAttemptModel.updateOne(key, {$setOnInsert: {...key, startedAt, ...interrupted}}, {upsert: true})
            .catch(error => {
                if (error?.code !== 11000) throw error;
                reportError('Bio attempt was restored concurrently', error, {module: 'bio', attemptNumber});
            });
        await ValidationAttemptModel.updateMany(
            {tenant, identityValidation, attemptNumber: {$lte: attemptNumber}, status: 'PROCESSING'},
            {$set: interrupted},
        );
    }
}

export default ValidationAttemptMongoRepository;
export {ValidationAttemptMongoRepository};
