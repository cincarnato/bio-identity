import {mongoose} from '@drax/common-back';
import type {ITenantWebhookKey} from '../interfaces/ITenantWebhookKey.js';

const schema = new mongoose.Schema<ITenantWebhookKey>({
    _id: {type: String, required: true},
    version: {type: String, required: true},
    encryptedKey: {type: String, required: true},
}, {versionKey: false});

export const TenantWebhookKeyModel = mongoose.model('TenantWebhookKey', schema);
