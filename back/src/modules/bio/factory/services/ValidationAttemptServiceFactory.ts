import ValidationAttemptMongoRepository from '../../repository/mongo/ValidationAttemptMongoRepository.js';
import {ValidationAttemptService} from '../../services/ValidationAttemptService.js';

class ValidationAttemptServiceFactory {
    private static service: ValidationAttemptService;

    public static get instance(): ValidationAttemptService {
        return this.service ??= new ValidationAttemptService(new ValidationAttemptMongoRepository());
    }
}

export default ValidationAttemptServiceFactory;
export {ValidationAttemptServiceFactory};
