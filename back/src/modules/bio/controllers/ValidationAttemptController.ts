import {BioReadController} from './BioReadController.js';
import ValidationAttemptServiceFactory from '../factory/services/ValidationAttemptServiceFactory.js';
import ValidationAttemptPermissions from '../permissions/ValidationAttemptPermissions.js';
import type {IValidationAttempt, IValidationAttemptCreate, IValidationAttemptUpdate} from '../interfaces/IValidationAttempt.js';

class ValidationAttemptController extends BioReadController<IValidationAttempt, IValidationAttemptCreate, IValidationAttemptUpdate> {
    constructor() {
        super(ValidationAttemptServiceFactory.instance, ValidationAttemptPermissions);
    }
}

export default ValidationAttemptController;
export {ValidationAttemptController};
