import {randomUUID} from 'node:crypto';
import {BadRequestError, NotFoundError, ZodErrorToValidationError} from '@drax/common-back';
import {AbstractService} from '@drax/crud-back';
import {z} from 'zod';
import {reportError, withErrorCause} from '../../../utils/ErrorLogging.js';
import {bioConfig} from '../config/BioConfig.js';
import ValidationAttemptServiceFactory from '../factory/services/ValidationAttemptServiceFactory.js';
import type {IIdentityValidation, IIdentityValidationCreate, IIdentityValidationUpdate, ValidationSource} from '../interfaces/IIdentityValidation.js';
import {RenaperError, RenaperProvider} from '../provider/RenaperProvider.js';
import type IdentityValidationMongoRepository from '../repository/mongo/IdentityValidationMongoRepository.js';
import type {Scope, Submission} from '../repository/mongo/IdentityValidationMongoRepository.js';
import {IdentityValidationCreateSchema, IdentityValidationSchema, IdentityValidationUpdateSchema, ValidationInputSchema} from '../schemas/IdentityValidationSchema.js';
import {decodePhoto, decryptBio, documentKey, encryptBio, issueInvitationToken} from '../storage/IdentityValidationPrivacy.js';
import {readPhoto, removePhoto, storePhoto} from '../storage/IdentityValidationPhoto.js';
import {assertTenantValidation, hasWebhookSecret, tenantValidationConfig, validateWebhookUrl, webhookSecret} from './IdentityValidationTenantService.js';
import type {IIdentityValidationTenantConfig} from '../interfaces/IIdentityValidationTenantConfig.js';

const documentNumberSchema = z.string().regex(/^\d{1,32}$/);
const privateInputSchema = ValidationInputSchema.omit({photoRef: true});
const submissionSchema = privateInputSchema.extend({
    documentNumber: documentNumberSchema,
    idTramite: z.string().regex(/^\d{1,32}$/),
    name: z.string().trim().min(1).max(150),
    lastName: z.string().trim().min(1).max(150),
    foto: z.base64().min(1),
}).strict();

const decisionConfigSchema = z.object({
    RENAPER_MIN_SCORE: z.string().trim().min(1).pipe(z.coerce.number<string>().positive()),
    RENAPER_PAD_PASS: z.enum(['POSITIVO', 'NEGATIVO']),
});
const terminal = (status: string) => ['COMPLETED', 'FAILED', 'EXPIRED'].includes(status);
type Clock = () => Date;

function event(transactionId: string, name: string) {
    console.info(JSON.stringify({time: new Date().toISOString(), module: 'bio', transactionId, event: name}));
}

class IdentityValidationService extends AbstractService<IIdentityValidation, IIdentityValidationCreate, IIdentityValidationUpdate> {
    constructor(
        private readonly validations: IdentityValidationMongoRepository,
        private readonly provider = () => new RenaperProvider(),
        private readonly clock: Clock = () => new Date(),
    ) {
        super(validations, IdentityValidationUpdateSchema, IdentityValidationSchema);
    }

    operationalMetrics(tenant: string | undefined, since: Date) {
        return this.validations.operationalMetrics(tenant, since);
    }

    async validateInputCreate(data: IIdentityValidationCreate): Promise<IIdentityValidationCreate> {
        const result = IdentityValidationCreateSchema.safeParse(data);
        if (!result.success) throw ZodErrorToValidationError(result.error, data);
        return result.data;
    }

    async validateInputUpdatePartial(data: IIdentityValidationUpdate): Promise<IIdentityValidationUpdate> {
        return this.validateInputUpdate(data);
    }

    async createInvitation(tenant: string, destination?: string) {
        const config = await assertTenantValidation(tenant, 'API');
        const webhookUrl = destination && validateWebhookUrl(destination);
        if (webhookUrl && !await webhookSecret(tenant, config)) {
            throw new BadRequestError('Configurá el secreto de firma del tenant para usar un webhook personalizado');
        }

        const notify = webhookUrl || (config.webhookUrl && await hasWebhookSecret(tenant, config));
        const transactionId = randomUUID();
        const createdAt = this.clock();
        const expiresAt = new Date(createdAt.getTime() + bioConfig().BIO_INVITATION_TTL_SECONDS * 1000);
        const token = issueInvitationToken(transactionId, expiresAt, tenant);
        const transaction = await this.validations.insertInvitation({
            tenant, transactionId, createdAt, expiresAt, webhookUrl,
            webhookStatus: notify ? 'WAITING_RESULT' : 'NOT_REQUIRED',
        });
        event(transactionId, 'invitation_created');
        return {transaction, token};
    }

    async findInvitation(scope: Scope) {
        const transaction = await this.findTransaction(scope);
        if (transaction.status === 'WAITING_SUBMISSION') await assertTenantValidation(scope.tenant, 'API');
        return transaction;
    }

    async submitInvitation(scope: Scope, body: unknown) {
        const invitation = await this.findTransaction(scope);
        if (invitation.status !== 'WAITING_SUBMISSION') return invitation;
        if (invitation.expiresAt <= this.clock()) throw new NotFoundError();
        return this.submitInput(scope.tenant, 'WEB', body, invitation);
    }

    submit(tenant: string, source: ValidationSource, body: unknown) {
        return this.submitInput(tenant, source, body);
    }

    private async submitInput(tenant: string, source: ValidationSource, body: unknown, invitation?: IIdentityValidation) {
        const config = await assertTenantValidation(tenant, invitation ? 'API' : source);
        const parsed = submissionSchema.safeParse(body);
        if (!parsed.success) throw withErrorCause(new BadRequestError('Los datos de validación tienen un formato inválido'), parsed.error);
        const {foto, ...input} = parsed.data;
        const photo = decodePhoto(foto);
        const transactionId = invitation?.transactionId ?? randomUUID();
        const scope = {tenant, transactionId};
        const protectedInput = encryptBio(Buffer.from(JSON.stringify(input)), 'input:' + transactionId).toString('base64');
        const indexedDocument = documentKey(tenant, input.documentNumber);
        const notify = (invitation?.webhookUrl ?? config.webhookUrl) && await hasWebhookSecret(tenant, config);
        const photoRef = await storePhoto(photo, transactionId, tenant);
        const submittedAt = this.clock();
        const submission: Submission = {
            protectedInput, photoRef, documentKey: indexedDocument,
            nextAttemptAt: submittedAt,
            expiresAt: new Date(submittedAt.getTime() + config.retryTimeoutSeconds * 1000),
            webhookStatus: notify ? 'WAITING_RESULT' : 'NOT_REQUIRED',
        };

        let accepted = true;
        try {
            if (invitation) accepted = !!await this.validations.submitInvitation(scope, submittedAt, submission);
            else await this.validations.insertProtected({...scope, ...submission, source, createdAt: submittedAt});
        } catch (error) {
            const context = {module: 'bio', transactionId};
            reportError('Bio validation insert failed', error, context, Object.values(parsed.data));
            // A network failure can occur after MongoDB committed the insert.
            const persisted = await this.validations.byTransaction(scope).catch(cause => {
                reportError('Bio could not check whether the validation was saved', cause, context);
                return undefined;
            });
            if (persisted !== undefined && persisted?.photoRef !== photoRef) {
                await this.discardPhoto(scope, photoRef);
                if (invitation && persisted && persisted.status !== 'WAITING_SUBMISSION') return persisted;
            }
            if (persisted?.photoRef !== photoRef) throw error;
        }
        if (!accepted) {
            await this.discardPhoto(scope, photoRef);
            const current = await this.findTransaction(scope);
            if (current.status === 'WAITING_SUBMISSION') throw new NotFoundError();
            return current;
        }

        event(transactionId, invitation ? 'invitation_submitted' : 'created');
        const processing = this.process(scope).catch(error => reportError('Bio processing interrupted', error, {module: 'bio', transactionId}));
        const budget = bioConfig().BIO_HTTP_BUDGET_MS;
        let timer: ReturnType<typeof setTimeout>;
        try {
            await Promise.race([processing, new Promise<void>(resolve => {timer = setTimeout(resolve, budget);})]);
        } finally {
            clearTimeout(timer);
        }
        return this.findTransaction(scope);
    }

    private async discardPhoto(scope: Scope, photoRef: string) {
        await removePhoto(photoRef).catch(cause => reportError('Bio photo cleanup deferred', cause, {module: 'bio', transactionId: scope.transactionId}));
    }

    async findTransaction(scope: Scope) {
        const transaction = await this.validations.byTransaction(scope);
        if (!transaction) throw new NotFoundError();
        return transaction;
    }

    readPrivateInput(transaction: Pick<IIdentityValidation, 'transactionId' | 'protectedInput' | 'input'>) {
        if (!transaction.protectedInput) return transaction.input && privateInputSchema.parse(transaction.input);
        const input = decryptBio(Buffer.from(transaction.protectedInput, 'base64'), 'input:' + transaction.transactionId);
        return privateInputSchema.parse(JSON.parse(input.toString()));
    }

    async verifyDocument(scope: Scope, documentNumber: string) {
        const transaction = await this.findTransaction(scope);
        if (transaction.status !== 'COMPLETED' || !transaction.result
            || this.readPrivateInput(transaction)?.documentNumber !== documentNumber) throw new NotFoundError();
        return transaction;
    }

    async process(scope: Scope) {
        const config = await tenantValidationConfig(scope.tenant);
        const now = this.clock();
        const token = randomUUID();
        const options = bioConfig();
        const until = new Date(now.getTime() + options.BIO_ATTEMPT_TIMEOUT_MS + 30_000);
        const previous = await this.validations.acquire(scope, now, token, until, !config.enabled);
        if (!previous) return;

        const attempts = ValidationAttemptServiceFactory.instance;
        const id = previous._id.toString();
        if (previous.attemptCompletion) await this.settleAttempt(scope, previous);
        if (previous.status === 'PROCESSING' && previous.attemptCount > 0) {
            await attempts.reconcile(scope.tenant, id, previous.attemptCount, previous.lastAttemptAt, now);
            event(scope.transactionId, 'recovered');
        }
        if (previous.expiresAt <= this.clock()) {
            await this.complete(scope, token, 'EXPIRED', config, previous.webhookUrl);
            return;
        }

        // Recheck after acquiring, so a tenant disabled while the job was waiting is suspended.
        const currentConfig = await tenantValidationConfig(scope.tenant);
        if (!currentConfig.enabled) {
            const now = this.clock();
            if (previous.expiresAt <= now) await this.complete(scope, token, 'EXPIRED', currentConfig, previous.webhookUrl);
            else await this.validations.finish(scope, token, now, {
                status: 'PENDING', nextAttemptAt: new Date(now.getTime() + currentConfig.retryIntervalSeconds * 1000),
            });
            return;
        }

        const startedAt = this.clock();
        const reserved = await this.validations.reserveAttempt(scope, token, startedAt);
        if (!reserved) return;
        const attemptNumber = reserved.attemptCount;
        await attempts.start({tenant: scope.tenant, identityValidation: id, attemptNumber, startedAt});
        event(scope.transactionId, 'attempt_started');

        let result: IIdentityValidation['result'];
        let failure: RenaperError | undefined;
        let input: ReturnType<IdentityValidationService['readPrivateInput']>;
        let fotoBase64: string;
        let provider: RenaperProvider | undefined;
        try {
            input = this.readPrivateInput(reserved);
            const ref = reserved.photoRef ?? reserved.input?.photoRef;
            if (!input || !ref) throw new RenaperError('validateFacial', 'MISSING_INPUT', 'faltan datos de la operación', false);
            fotoBase64 = (await readPhoto(ref, scope.transactionId)).toString('base64');
            const remaining = reserved.expiresAt.getTime() - this.clock().getTime();
            if (remaining <= 0 || !(await this.validations.owns(scope, token, this.clock()))) return;
            if (options.RENAPER_SIMULATED) {
                result = {valid: true, score: 98};
                event(scope.transactionId, 'renaper_simulated');
            } else {
                const decision = decisionConfigSchema.safeParse(process.env);
                if (!decision.success) {
                    const fields = decision.error.issues.map(issue => issue.path.join('.')).join(', ');
                    throw new RenaperError('validateFacial', 'INVALID_CONFIGURATION', `configuración inválida (${fields})`, false);
                }
                provider = this.provider();
                const response = await provider.validateFacial({
                    dni: input.documentNumber, sexo: input.gender, fotoBase64,
                }, AbortSignal.timeout(Math.min(options.BIO_ATTEMPT_TIMEOUT_MS, remaining)), {
                    transactionId: scope.transactionId, attemptNumber, sensitive: Object.values(input),
                });
                const pad = /^SuccessProbing\s*-\s*PAD\s*:\s*(POSITIVO|NEGATIVO)$/i.exec(response.mensaje)?.[1].toUpperCase();
                if (!pad) {
                    throw new RenaperError('validateFacial', 'UNRECOGNIZED_PAD', 'devolvió un resultado PAD que no se pudo interpretar', true, 200);
                }
                result = {
                    valid: pad === decision.data.RENAPER_PAD_PASS && response.score >= decision.data.RENAPER_MIN_SCORE,
                    score: response.score,
                };
            }
        } catch (error) {
            failure = error instanceof RenaperError
                ? error
                : withErrorCause(new RenaperError('validateFacial', 'LOCAL_PROCESSING_ERROR', 'falló el acceso a los datos privados', true), error);
            if (!provider || !(error instanceof RenaperError) || failure.errorCode === 'UNRECOGNIZED_PAD') {
                reportError('Falló el intento de validación con RENAPER.', failure, {
                    time: this.clock().toISOString(), module: 'bio', transactionId: scope.transactionId, attemptNumber,
                    stage: failure.stage, outcome: 'ERROR', errorCode: failure.errorCode, retryable: failure.retryable,
                }, [...Object.values(input ?? {}), fotoBase64]);
            }
        }

        const finishedAt = this.clock();
        if (!await this.validations.owns(scope, token, finishedAt)) return;
        const durationMs = Math.max(0, finishedAt.getTime() - startedAt.getTime());
        if (reserved.expiresAt <= finishedAt) {
            await this.complete(scope, token, 'EXPIRED', currentConfig, reserved.webhookUrl, undefined, {
                attemptNumber, status: 'RETRYABLE_ERROR', errorCode: 'DEADLINE',
                errorMessage: 'Venció el plazo de la operación', finishedAt, durationMs,
            });
            return;
        }

        if (!failure) {
            await this.complete(scope, token, 'COMPLETED', currentConfig, reserved.webhookUrl, result, {
                attemptNumber, status: 'SUCCESS', finishedAt, durationMs,
            });
            return;
        }

        const attemptCompletion: IIdentityValidation['attemptCompletion'] = {
            attemptNumber, status: failure.retryable ? 'RETRYABLE_ERROR' : 'PERMANENT_ERROR',
            stage: failure.stage, httpStatus: failure.httpStatus, errorCode: failure.errorCode,
            errorMessage: failure.errorMessage, finishedAt, durationMs,
        };
        if (!failure.retryable) {
            await this.complete(scope, token, 'FAILED', currentConfig, reserved.webhookUrl, undefined, attemptCompletion);
            return;
        }

        const delay = Math.max(currentConfig.retryIntervalSeconds * 1000, failure.retryAfterMs ?? 0);
        const saved = await this.validations.finish(scope, token, this.clock(), {
            status: 'PENDING', attemptCompletion,
            nextAttemptAt: new Date(Math.min(finishedAt.getTime() + delay, reserved.expiresAt.getTime())),
        });
        if (saved) {
            event(scope.transactionId, 'retry_scheduled');
            await this.settleAttempt(scope, saved);
        }
    }

    async settlePendingAttempt(scope: Scope) {
        const record = await this.validations.byTransaction(scope);
        if (record) await this.settleAttempt(scope, record);
    }

    private async settleAttempt(scope: Scope, record: Pick<IIdentityValidation, '_id' | 'attemptCompletion'>) {
        if (!record.attemptCompletion) return;
        const {attemptNumber, ...outcome} = record.attemptCompletion;
        await ValidationAttemptServiceFactory.instance.finish(scope.tenant, record._id.toString(), attemptNumber, outcome);
        await this.validations.clearAttemptCompletion(scope, attemptNumber);
    }

    private async complete(
        scope: Scope, token: string, status: 'COMPLETED' | 'FAILED' | 'EXPIRED',
        config: IIdentityValidationTenantConfig, destination: string | undefined, result?: IIdentityValidation['result'],
        attemptCompletion?: IIdentityValidation['attemptCompletion'],
    ) {
        const completedAt = this.clock();
        const webhook = (destination ?? config.webhookUrl) && await hasWebhookSecret(scope.tenant, config);
        const saved = await this.validations.finish(scope, token, completedAt, {
            status, result, completedAt, attemptCompletion, webhookStatus: webhook ? 'PENDING' : 'NOT_REQUIRED',
            webhookNextAttemptAt: webhook ? completedAt : undefined,
            webhookExpiresAt: webhook ? new Date(completedAt.getTime() + config.webhookRetryTimeoutSeconds * 1000) : undefined,
        });
        if (saved) {
            event(scope.transactionId, status.toLowerCase());
            await this.settleAttempt(scope, saved);
        }
    }
}

export {IdentityValidationService, documentNumberSchema, submissionSchema, terminal};
export default IdentityValidationService;
