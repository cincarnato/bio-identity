import type {FastifyPluginAsync} from 'fastify';
import {errorDetails} from '../../../utils/ErrorLogging.js';
import IdentityValidationServiceFactory from '../factory/services/IdentityValidationServiceFactory.js';
import IdentityValidationMongoRepository from '../repository/mongo/IdentityValidationMongoRepository.js';
import type {Job, Scope} from '../repository/mongo/IdentityValidationMongoRepository.js';
import {IdentityValidationWebhookService} from '../services/IdentityValidationWebhookService.js';
import {bioConfig} from '../config/BioConfig.js';
import {removePhoto, sweepOrphanPhotos} from '../storage/IdentityValidationPrivacy.js';

export const IdentityValidationWorkers: FastifyPluginAsync = async (fastify) => {
    if (process.env.BIO_WORKERS_ENABLED === 'false') return;
    if (!process.env.BIO_DATA_KEY) {
        fastify.log.error('Bio workers could not start because BIO_DATA_KEY is missing');
        return;
    }
    const config = bioConfig();
    const repository = new IdentityValidationMongoRepository();
    const service = IdentityValidationServiceFactory.instance;
    const webhook = new IdentityValidationWebhookService(repository);
    const cursors: Partial<Record<Job, string>> = {};
    type JobAction = (scope: Scope, photoRef?: string) => Promise<unknown>;

    async function scan(job: Job, action: JobAction, cutoff = new Date()) {
        const limit = config.BIO_WORKER_CONCURRENCY * 2;
        const items = await repository.jobs(job, cutoff, limit, cursors[job]);
        cursors[job] = items.length === limit ? items.at(-1)._id.toString() : undefined;

        const tenants = new Map<string, typeof items>();
        for (const item of items) {
            const tenant = item.tenant.toString();
            const queue = tenants.get(tenant) ?? [];
            queue.push(item);
            tenants.set(tenant, queue);
        }
        const ordered: typeof items = [];
        for (let i = 0; ordered.length < items.length; i++) {
            for (const queue of tenants.values()) if (queue[i]) ordered.push(queue[i]);
        }

        for (let i = 0; i < ordered.length; i += config.BIO_WORKER_CONCURRENCY) {
            await Promise.all(ordered.slice(i, i + config.BIO_WORKER_CONCURRENCY).map(item => action({
                transactionId: item.transactionId, tenant: item.tenant.toString(),
            }, item.photoRef).catch(error => fastify.log.error({
                job, transactionId: item.transactionId, error: errorDetails(error, [item.photoRef]),
            }, 'Bio job failed'))));
        }
    }

    let timers: ReturnType<typeof setInterval>[] = [];
    const pending = new Set<Promise<unknown>>();
    function start(job: string, run: () => Promise<unknown>, interval = config.BIO_WORKER_INTERVAL_MS) {
        let running = false;
        const tick = () => {
            if (running) return;
            running = true;
            const operation = run().catch(error => fastify.log.error({job, error: errorDetails(error)}, 'Bio worker scan failed')).finally(() => {
                running = false;
                pending.delete(operation);
            });
            pending.add(operation);
        };
        timers.push(setInterval(tick, interval).unref());
        tick();
    }

    fastify.addHook('onReady', async () => {
        start('orphan photos', () => sweepOrphanPhotos((id, ref) => repository.hasPhotoReference(id, ref)), 3_600_000);
        start('audit', () => scan('audit', scope => service.settlePendingAttempt(scope)));
        start('expiry', () => scan('expiry', scope => service.process(scope)));
        start('validation', () => scan('validation', scope => service.process(scope)));
        start('webhook', () => scan('webhook', scope => webhook.process(scope)));
        start('retention', async () => {
            await scan('photo', async (scope, photoRef) => {
                await removePhoto(photoRef);
                await repository.removePhotoReference(scope, photoRef);
            }, new Date(Date.now() - config.BIO_PHOTO_RETENTION_SECONDS * 1000));
            if (config.BIO_INPUT_RETENTION_SECONDS !== undefined) {
                await scan('input', scope => repository.removePersonalData(scope),
                    new Date(Date.now() - config.BIO_INPUT_RETENTION_SECONDS * 1000));
            }
        });
    });
    fastify.addHook('onClose', async () => {
        for (const timer of timers) clearInterval(timer);
        timers = [];
        await Promise.allSettled([...pending]);
    });
};
