import type {ITenantWebhookKey} from '../../interfaces/ITenantWebhookKey.js';
import {TenantWebhookKeyModel} from '../../models/TenantWebhookKeyModel.js';
import {TenantWebhookKeySchema} from '../../schemas/TenantWebhookKeySchema.js';

export default class TenantWebhookKeyMongoRepository {
    async version(tenant: string) {
        const key = await TenantWebhookKeyModel.findById(tenant, {version: 1}).lean();
        return key?.version ?? null;
    }

    async find(tenant: string) {
        const key = await TenantWebhookKeyModel.findById(tenant).lean();
        return key && TenantWebhookKeySchema.parse(key);
    }

    async replace(key: ITenantWebhookKey, expectedVersion: string | null) {
        const {_id, ...values} = TenantWebhookKeySchema.parse(key);
        if (expectedVersion) {
            const result = await TenantWebhookKeyModel.updateOne({_id, version: expectedVersion}, {$set: values});
            return result.matchedCount === 1;
        }
        try {
            await TenantWebhookKeyModel.create({_id, ...values});
            return true;
        } catch (error) {
            if (error?.code === 11000) return false;
            throw error;
        }
    }
}
