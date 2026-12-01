import {NotFoundError, ZodErrorToValidationError} from '@drax/common-back';
import {AbstractService} from '@drax/crud-back';
import IdentityValidationServiceFactory from '../factory/services/IdentityValidationServiceFactory.js';
import type {IValidationAttempt, IValidationAttemptCreate, IValidationAttemptUpdate} from '../interfaces/IValidationAttempt.js';
import type {IValidationAttemptInsert} from '../interfaces/IValidationAttemptRepository.js';
import {ValidationAttemptCreateSchema, ValidationAttemptSchema, ValidationAttemptUpdateSchema} from '../schemas/ValidationAttemptSchema.js';

import type ValidationAttemptMongoRepository from '../repository/mongo/ValidationAttemptMongoRepository.js';

class ValidationAttemptService extends AbstractService<IValidationAttempt, IValidationAttemptCreate, IValidationAttemptUpdate> {
    constructor(private readonly attempts: ValidationAttemptMongoRepository) {
        super(attempts, ValidationAttemptUpdateSchema, ValidationAttemptSchema);
        this.transformCreate = async (data): Promise<IValidationAttemptInsert> => {
            const validation = await IdentityValidationServiceFactory.instance.findById(data.identityValidation);
            if (!validation) throw new NotFoundError();
            return {...data, tenant: validation.tenant._id};
        };
    }

    start(data: IValidationAttemptInsert) {
        return this.attempts.start(data);
    }

    finish(...args: Parameters<ValidationAttemptMongoRepository['finish']>) {
        return this.attempts.finish(...args);
    }

    reconcile(...args: Parameters<ValidationAttemptMongoRepository['reconcile']>) {
        return this.attempts.reconcile(...args);
    }

    operationalMetrics(tenant: string | undefined, since: Date) {
        return this.attempts.operationalMetrics(tenant, since);
    }

    async validateInputCreate(data: IValidationAttemptCreate): Promise<IValidationAttemptCreate> {
        const result = ValidationAttemptCreateSchema.safeParse(data);
        if (!result.success) throw ZodErrorToValidationError(result.error, data);
        return result.data;
    }

    async validateInputUpdatePartial(data: IValidationAttemptUpdate): Promise<IValidationAttemptUpdate> {
        return this.validateInputUpdate(data);
    }
}

export default ValidationAttemptService;
export {ValidationAttemptService};
