import type {IDraxCrudRepository} from '@drax/crud-share';
import type {IIdentityValidation, IIdentityValidationCreate, IIdentityValidationUpdate} from './IIdentityValidation.js';

interface IIdentityValidationRepository
    extends IDraxCrudRepository<IIdentityValidation, IIdentityValidationCreate, IIdentityValidationUpdate> {}

export type {IIdentityValidationRepository};
