import {ZodErrorToValidationError} from '@drax/common-back';
import {AbstractService} from '@drax/crud-back';
import type {IIdentityValidation, IIdentityValidationCreate, IIdentityValidationUpdate} from '../interfaces/IIdentityValidation.js';
import type {IIdentityValidationRepository} from '../interfaces/IIdentityValidationRepository.js';
import {IdentityValidationCreateSchema, IdentityValidationSchema, IdentityValidationUpdateSchema} from '../schemas/IdentityValidationSchema.js';

class IdentityValidationService extends AbstractService<IIdentityValidation, IIdentityValidationCreate, IIdentityValidationUpdate> {
    constructor(repository: IIdentityValidationRepository) {
        super(repository, IdentityValidationUpdateSchema, IdentityValidationSchema);
    }

    async validateInputCreate(data: IIdentityValidationCreate): Promise<IIdentityValidationCreate> {
        const result = IdentityValidationCreateSchema.safeParse(data);
        if (!result.success) throw ZodErrorToValidationError(result.error, data);
        return result.data;
    }

    async validateInputUpdatePartial(data: IIdentityValidationUpdate): Promise<IIdentityValidationUpdate> {
        return this.validateInputUpdate(data);
    }
}

export default IdentityValidationService;
export {IdentityValidationService};
