import {BioReadController} from './BioReadController.js';
import IdentityValidationServiceFactory from '../factory/services/IdentityValidationServiceFactory.js';
import IdentityValidationPermissions from '../permissions/IdentityValidationPermissions.js';
import type {IIdentityValidation, IIdentityValidationCreate, IIdentityValidationUpdate} from '../interfaces/IIdentityValidation.js';

class IdentityValidationController extends BioReadController<IIdentityValidation, IIdentityValidationCreate, IIdentityValidationUpdate> {
    constructor() {
        super(IdentityValidationServiceFactory.instance, IdentityValidationPermissions);
    }
}

export default IdentityValidationController;
export {IdentityValidationController};
