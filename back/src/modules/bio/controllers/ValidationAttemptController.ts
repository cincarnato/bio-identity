import {BioReadController} from './BioReadController.js';
import ValidationAttemptServiceFactory from '../factory/services/ValidationAttemptServiceFactory.js';
import ValidationAttemptPermissions from '../permissions/ValidationAttemptPermissions.js';
import IdentityValidationPermissions from '../permissions/IdentityValidationPermissions.js';
import type {IValidationAttempt, IValidationAttemptCreate, IValidationAttemptUpdate} from '../interfaces/IValidationAttempt.js';

class ValidationAttemptController extends BioReadController<IValidationAttempt, IValidationAttemptCreate, IValidationAttemptUpdate> {
    protected crossTenantViewPermission = IdentityValidationPermissions.ViewAllTenants;

    constructor() {
        super(ValidationAttemptServiceFactory.instance, ValidationAttemptPermissions);
    }
}

export default ValidationAttemptController;
export {ValidationAttemptController};
