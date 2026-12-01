import type {IDraxCrudRepository} from '@drax/crud-share';
import type {IValidationAttempt, IValidationAttemptCreate, IValidationAttemptUpdate, IValidationAttemptBase} from './IValidationAttempt.js';

type IValidationAttemptInsert = IValidationAttemptCreate & Pick<IValidationAttemptBase, 'tenant'>;

interface IValidationAttemptRepository
    extends IDraxCrudRepository<IValidationAttempt, IValidationAttemptInsert, IValidationAttemptUpdate> {}

export type {IValidationAttemptInsert, IValidationAttemptRepository};
