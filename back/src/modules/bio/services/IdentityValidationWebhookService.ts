import {createHmac, randomUUID} from 'node:crypto';
import {Resolver} from 'node:dns/promises';
import {request} from 'node:https';
import {reportError} from '../../../utils/ErrorLogging.js';
import {bioConfig} from '../config/BioConfig.js';
import {retryAfterMs} from '../provider/RenaperProvider.js';
import type IdentityValidationMongoRepository from '../repository/mongo/IdentityValidationMongoRepository.js';
import type {Scope} from '../repository/mongo/IdentityValidationMongoRepository.js';
import {tenantValidationConfig, webhookSecret} from './IdentityValidationTenantService.js';
import {publicIPv4, webhookUrl, WebhookUrlError} from '../webhook/WebhookUrl.js';

export async function deliverWebhook(url: URL, body: string, headers: Record<string, string>, signal: AbortSignal) {
    const resolver = new Resolver({timeout: 2000, tries: 1});
    const cancel = () => resolver.cancel();
    signal.throwIfAborted();
    signal.addEventListener('abort', cancel, {once: true});
    let addresses: string[];
    try {
        addresses = await resolver.resolve4(url.hostname);
    } finally {
        signal.removeEventListener('abort', cancel);
    }
    if (!addresses.length || addresses.some(address => !publicIPv4(address))) {
        throw new WebhookUrlError('Webhook DNS must resolve exclusively to public IPv4 addresses');
    }
    // Connect to the vetted IP. Host, SNI and TLS certificate verification use the DNS name.
    return new Promise<{status: number; retryAfter?: number}>((resolve, reject) => {
        const outgoing = request({
            hostname: addresses[0], servername: url.hostname, path: url.pathname + url.search,
            method: 'POST', signal, agent: false,
            headers: {...headers, host: url.hostname, 'content-length': Buffer.byteLength(body)},
        }, response => {
            const retryHeader = response.headers['retry-after'];
            resolve({
                status: response.statusCode,
                retryAfter: retryAfterMs(typeof retryHeader === 'string' ? retryHeader : null),
            });
            response.destroy();
        });
        outgoing.on('error', reject);
        outgoing.end(body);
    });
}

export function signWebhook(secret: string, timestamp: string, body: string) {
    return createHmac('sha256', secret).update(timestamp + '.').update(body).digest('hex');
}

export class IdentityValidationWebhookService {
    constructor(
        private readonly transactions: IdentityValidationMongoRepository,
        private readonly deliver = deliverWebhook,
        private readonly clock = () => new Date(),
    ) {}

    async process(scope: Scope) {
        const config = await tenantValidationConfig(scope.tenant);
        const now = this.clock();
        const token = randomUUID();
        const timeout = bioConfig().BIO_WEBHOOK_TIMEOUT_MS;
        await this.transactions.expireWebhook(scope, now);
        const record = await this.transactions.beginWebhook(scope, now, token, new Date(now.getTime() + timeout + 15_000));
        if (!record) return;

        const destination = record.webhookUrl ?? config.webhookUrl;
        const context = {module: 'bio', transactionId: scope.transactionId};
        let secret: string | undefined;
        let status: 'DELIVERED' | 'FAILED' | 'PENDING' = 'FAILED';
        let retryAfter = 0;
        try {
            secret = destination && await webhookSecret(scope.tenant, config);
            if (destination && secret) {
                const url = webhookUrl(destination);
                const event = 'identity.validation.' + record.status.toLowerCase();
                const eventId = record.transactionId + ':' + record.status.toLowerCase();
                const body = JSON.stringify({
                    event, eventId, transactionId: record.transactionId, source: record.source,
                    status: record.status, result: record.result && {valid: record.result.valid, score: record.result.score},
                    completedAt: record.completedAt,
                });
                const remaining = record.webhookExpiresAt.getTime() - this.clock().getTime();
                if (remaining <= 0) {
                    await this.transactions.expireWebhook(scope, this.clock());
                    return;
                }
                if (!await this.transactions.countWebhookAttempt(scope, token, this.clock())) return;
                const timestamp = Math.floor(this.clock().getTime() / 1000).toString();
                const response = await this.deliver(url, body, {
                    'content-type': 'application/json',
                    'x-bio-timestamp': timestamp,
                    'x-bio-signature': 'sha256=' + signWebhook(secret, timestamp, body),
                    'x-bio-event-id': eventId,
                }, AbortSignal.timeout(Math.min(timeout, remaining)));
                if (response.status >= 200 && response.status < 300) status = 'DELIVERED';
                else if ([408, 425, 429].includes(response.status) || response.status >= 500) status = 'PENDING';
                if (status !== 'DELIVERED') {
                    reportError('Bio webhook rejected', new Error(`Webhook responded with HTTP ${response.status}`), context);
                }
                retryAfter = response.retryAfter ?? 0;
            } else {
                reportError('Bio webhook failed', new Error('Webhook URL or signing secret is missing or invalid'), context);
            }
        } catch (error) {
            reportError('Bio webhook failed', error, context, [destination, secret]);
            if (!(error instanceof WebhookUrlError)) status = 'PENDING';
        }

        const finishedAt = this.clock();
        await this.transactions.finishWebhook(scope, token, finishedAt, {
            webhookStatus: status,
            webhookNotifiedAt: status === 'DELIVERED' ? finishedAt : undefined,
            webhookNextAttemptAt: status === 'PENDING' ? new Date(Math.min(
                record.webhookExpiresAt.getTime(), finishedAt.getTime() + Math.max(config.webhookRetryIntervalSeconds * 1000, retryAfter),
            )) : undefined,
        });
        console.info(JSON.stringify({module: 'bio', transactionId: scope.transactionId, event: 'webhook_' + status.toLowerCase()}));
    }
}
