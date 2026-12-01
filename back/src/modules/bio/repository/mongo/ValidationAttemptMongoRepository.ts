import {AbstractMongoRepository} from '@drax/crud-back';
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
}

export default ValidationAttemptMongoRepository;
export {ValidationAttemptMongoRepository};
