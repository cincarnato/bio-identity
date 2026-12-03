import TenantWebhookKeyMongoRepository from '../../repository/mongo/TenantWebhookKeyMongoRepository.js';
import TenantWebhookKeyService from '../../services/TenantWebhookKeyService.js';

const service = new TenantWebhookKeyService(new TenantWebhookKeyMongoRepository());

export default function TenantWebhookKeyServiceFactory() {
    return service;
}
