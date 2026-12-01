import {AbstractMongoRepository} from '@drax/crud-back';
import {IdentityValidationModel} from '../../models/IdentityValidationModel.js';
import type {IIdentityValidationRepository} from '../../interfaces/IIdentityValidationRepository.js';
import type {IIdentityValidation, IIdentityValidationUpdate, IIdentityValidationCreate} from '../../interfaces/IIdentityValidation.js';

class IdentityValidationMongoRepository
    extends AbstractMongoRepository<IIdentityValidation, IIdentityValidationCreate, IIdentityValidationUpdate>
    implements IIdentityValidationRepository {
    constructor() {
        super();
        this._model = IdentityValidationModel;
        this._populateFields = [{path: 'tenant', select: 'name'}];
    }
}

export default IdentityValidationMongoRepository;
export {IdentityValidationMongoRepository};
