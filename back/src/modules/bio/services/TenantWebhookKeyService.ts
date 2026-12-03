import {randomBytes, randomUUID} from 'node:crypto';
import type TenantWebhookKeyMongoRepository from '../repository/mongo/TenantWebhookKeyMongoRepository.js';
import {decryptWebhookKey, encryptWebhookKey} from '../storage/IdentityValidationPrivacy.js';

export default class TenantWebhookKeyService {
    constructor(private readonly keys: TenantWebhookKeyMongoRepository) {}

    version(tenant: string) {
        return this.keys.version(tenant.toLowerCase());
    }

    async secret(tenant: string) {
        const key = await this.keys.find(tenant.toLowerCase());
        return key ? decryptWebhookKey(key.encryptedKey, key._id) : undefined;
    }

    async generate(tenant: string, expectedVersion: string | null) {
        const secret = randomBytes(32).toString('hex');
        const version = randomUUID();
        const _id = tenant.toLowerCase();
        const encryptedKey = encryptWebhookKey(secret, _id);
        if (!await this.keys.replace({_id, version, encryptedKey}, expectedVersion)) return null;
        return {secret, version, configured: true};
    }
}
