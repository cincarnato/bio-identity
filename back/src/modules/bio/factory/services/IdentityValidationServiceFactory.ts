import IdentityValidationMongoRepository from '../../repository/mongo/IdentityValidationMongoRepository.js';
import {IdentityValidationService} from '../../services/IdentityValidationService.js';

class IdentityValidationServiceFactory {
    private static service: IdentityValidationService;

    public static get instance(): IdentityValidationService {
        return this.service ??= new IdentityValidationService(new IdentityValidationMongoRepository());
    }
}

export default IdentityValidationServiceFactory;
export {IdentityValidationServiceFactory};
