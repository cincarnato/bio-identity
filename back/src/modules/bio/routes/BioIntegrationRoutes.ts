import {ForbiddenError, NotFoundError} from '@drax/common-back';
import type {FastifyPluginAsync, FastifyRequest} from 'fastify';
import QRCode from 'qrcode';
import {z} from 'zod';
import {bioConfig} from '../config/BioConfig.js';
import IdentityValidationServiceFactory from '../factory/services/IdentityValidationServiceFactory.js';
import type {IIdentityValidation} from '../interfaces/IIdentityValidation.js';
import type {Scope} from '../repository/mongo/IdentityValidationMongoRepository.js';
import IdentityValidationPermissions from '../permissions/IdentityValidationPermissions.js';
import {MongoIdSchema, ValidationStatusSchema, ValidationWebhookUrlSchema} from '../schemas/IdentityValidationSchema.js';
import {checkInvitationToken, checkPublicToken, issueInvitationToken, issuePublicToken} from '../storage/IdentityValidationPrivacy.js';
import {documentNumberSchema, submissionSchema, terminal} from '../services/IdentityValidationService.js';
import {findPublicTenant, listPublicTenants} from '../services/IdentityValidationTenantService.js';

import {installBioErrorHandler, json, parse} from './BioHttp.js';

const validId = z.uuid();
const transactionPath = z.object({transactionId: validId});
const publicSubmission = z.strictObject({tenantId: MongoIdSchema, input: submissionSchema, privacyAccepted: z.literal(true)});
const publicTenantPath = publicSubmission.pick({tenantId: true});
const publicTenantResponse = z.object({_id: MongoIdSchema, name: z.string()});
const publicTenantsQuery = z.object({page: z.coerce.number().int().min(1).max(1000).default(1)});
const verification = z.strictObject({documentNumber: documentNumberSchema});
const invitationRequest = z.strictObject({webhookUrl: ValidationWebhookUrlSchema.optional(), includeQr: z.boolean().optional()});
const invitationSubmission = publicSubmission.omit({tenantId: true});
const statusQuery = z.object({includeQr: z.enum(['true', 'false']).optional()});
const integrationPath = '/api/identity-validations';
const publicPath = '/api/public/identity-validations';

const response = z.object({
    transactionId: validId,
    status: ValidationStatusSchema,
    result: z.object({valid: z.boolean(), score: z.number().optional()}).optional(),
    createdAt: z.iso.datetime(),
    completedAt: z.iso.datetime().optional(),
    nextAttemptAt: z.iso.datetime().optional(),
    expiresAt: z.iso.datetime(),
    validationUrl: z.url().optional(),
    qrCodeDataUrl: z.string().optional(),
});
const publicResponse = response.pick({transactionId: true, status: true}).extend({
    valid: z.boolean().optional(),
    consultationToken: z.string().optional(),
});
const invitationResponse = publicResponse.extend({tenantName: z.string()});

function invitationBaseUrl() {
    const url = new URL(process.env.BIO_PUBLIC_BASE_URL || process.env.DRAX_BASE_URL || 'http://localhost:8080');
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.href.length > 1024) {
        throw new Error('Invalid Bio public base URL');
    }
    url.pathname = url.pathname.replace(/\/$/, '') + '/validar-identidad/transaccion/';
    return url;
}

async function invitationLink(base: URL, transactionId: string, token: string, includeQr?: boolean) {
    const validationUrl = new URL(transactionId + '#' + token, base).href;
    const qrCodeDataUrl = includeQr ? await QRCode.toDataURL(validationUrl, {width: 320}) : undefined;
    return {validationUrl, qrCodeDataUrl};
}

function authenticatedTenant(request: FastifyRequest, permission: string) {
    request.rbac.assertPermission(permission);
    if (!request.rbac.tenantId) throw new ForbiddenError();
    return request.rbac.tenantId;
}

function view(transaction: IIdentityValidation) {
    return {
        transactionId: transaction.transactionId, status: transaction.status,
        result: transaction.result && {valid: transaction.result.valid, score: transaction.result.score},
        createdAt: transaction.createdAt.toISOString(), completedAt: transaction.completedAt?.toISOString(),
        nextAttemptAt: transaction.nextAttemptAt?.toISOString(), expiresAt: transaction.expiresAt.toISOString(),
    };
}

function publicView(transaction: IIdentityValidation) {
    return {
        transactionId: transaction.transactionId, status: transaction.status,
        valid: transaction.status === 'COMPLETED' ? transaction.result?.valid : undefined,
    };
}

function publicConsultation(transaction: IIdentityValidation, tenant: string) {
    return {
        ...publicView(transaction),
        consultationToken: issuePublicToken(transaction.transactionId, transaction.expiresAt, tenant),
    };
}

function publicRateLimit(max: number) {
    let resetAt = 0;
    const requests = new Map<string, number>();
    return (ip: string) => {
        const now = Date.now();
        if (now >= resetAt) {
            resetAt = now + 60_000;
            requests.clear();
        }
        if (requests.size >= 10_000 && !requests.has(ip)) return false;
        const count = (requests.get(ip) ?? 0) + 1;
        requests.set(ip, count);
        return count <= max;
    };
}

export const BioIntegrationRoutes: FastifyPluginAsync = async fastify => {
    installBioErrorHandler(fastify);
    const service = IdentityValidationServiceFactory.instance;
    const config = bioConfig();
    const bodyLimit = Math.ceil(config.BIO_PHOTO_MAX_BYTES / 3) * 4 + 8192;
    const responses = {200: json(response), 202: json(response)};
    const publicResponses = {200: json(publicResponse), 202: json(publicResponse)};
    const tag = ['Bio'];
    const limitPublic = publicRateLimit(config.BIO_PUBLIC_RATE_PER_MINUTE);
    const noCache = async (_request, reply) => { reply.header('cache-control', 'no-store'); };
    const publicHook = async (request, reply) => {
        reply.header('cache-control', 'no-store');
        if (!limitPublic(request.ip)) {
            return reply.code(429).header('retry-after', '60').send({error: 'Demasiadas solicitudes'});
        }
    };

    fastify.post(integrationPath, {
        bodyLimit, onRequest: noCache,
        schema: {tags: tag, body: json(submissionSchema), response: responses},
    }, async (request, reply) => {
        const tenant = authenticatedTenant(request, IdentityValidationPermissions.Submit);
        const transaction = await service.submit(tenant, 'API', request.body);
        reply.header('location', integrationPath + '/by-transaction/' + transaction.transactionId);
        return reply.code(terminal(transaction.status) ? 200 : 202).send(view(transaction));
    });

    fastify.post(integrationPath + '/invitations', {
        onRequest: noCache,
        schema: {
            tags: tag, summary: 'Create an individual identity validation link',
            body: json(invitationRequest), response: {201: json(response.required({validationUrl: true}))},
        },
    }, async (request, reply) => {
        const tenant = authenticatedTenant(request, IdentityValidationPermissions.Submit);
        const {webhookUrl, includeQr} = parse(invitationRequest, request.body ?? {});
        const base = invitationBaseUrl();
        const {transaction, token} = await service.createInvitation(tenant, webhookUrl);
        reply.header('location', integrationPath + '/by-transaction/' + transaction.transactionId);
        return reply.code(201).send({
            ...view(transaction), ...await invitationLink(base, transaction.transactionId, token, includeQr),
        });
    });

    const scopeFor = (request: FastifyRequest): Scope => ({
        tenant: authenticatedTenant(request, IdentityValidationPermissions.View),
        transactionId: parse(transactionPath, request.params).transactionId,
    });

    fastify.get(integrationPath + '/by-transaction/:transactionId', {
        onRequest: noCache,
        schema: {tags: tag, params: json(transactionPath), querystring: json(statusQuery), response: {200: json(response)}},
    }, async request => {
        const scope = scopeFor(request);
        const {includeQr} = parse(statusQuery, request.query);
        const record = await service.findTransaction(scope);
        if (record.status !== 'WAITING_SUBMISSION' || record.expiresAt.getTime() <= Date.now()
            || !request.rbac.hasPermission(IdentityValidationPermissions.Submit)) return view(record);
        const token = issueInvitationToken(record.transactionId, record.expiresAt, scope.tenant);
        return {...view(record), ...await invitationLink(invitationBaseUrl(), record.transactionId, token, includeQr === 'true')};
    });

    fastify.post(integrationPath + '/:transactionId/verify', {
        onRequest: noCache, schema: {tags: tag, params: json(transactionPath), body: json(verification), response: {200: json(response)}},
    }, async request => view(await service.verifyDocument(scopeFor(request), parse(verification, request.body).documentNumber)));

    fastify.get(publicPath + '/tenants', {
        onRequest: publicHook,
        schema: {
            tags: tag, security: [], querystring: json(publicTenantsQuery),
            response: {200: json(z.array(publicTenantResponse))},
        },
    }, request => listPublicTenants(parse(publicTenantsQuery, request.query).page));

    fastify.get(publicPath + '/tenants/:tenantId', {
        onRequest: publicHook,
        schema: {tags: tag, security: [], params: json(publicTenantPath), response: {200: json(publicTenantResponse)}},
    }, request => findPublicTenant(parse(publicTenantPath, request.params).tenantId));

    fastify.post(publicPath, {
        bodyLimit, onRequest: publicHook, schema: {tags: tag, security: [], body: json(publicSubmission), response: publicResponses},
    }, async (request, reply) => {
        const {tenantId, input} = parse(publicSubmission, request.body);
        const transaction = await service.submit(tenantId, 'WEB', input);
        return reply.code(terminal(transaction.status) ? 200 : 202).send(publicConsultation(transaction, tenantId));
    });

    const invitationScope = (request: FastifyRequest): Scope => {
        const {transactionId} = parse(transactionPath, request.params);
        const token = request.headers['x-validation-token'];
        const tenant = typeof token === 'string' && checkInvitationToken(transactionId, token);
        if (!tenant) throw new NotFoundError();
        return {transactionId, tenant};
    };

    fastify.get(publicPath + '/invitations/:transactionId', {
        onRequest: publicHook,
        schema: {tags: tag, security: [], params: json(transactionPath), response: {200: json(invitationResponse)}},
    }, async request => {
        const scope = invitationScope(request);
        const record = await service.findInvitation(scope);
        const consultation = record.status === 'WAITING_SUBMISSION' ? publicView(record) : publicConsultation(record, scope.tenant);
        return {...consultation, tenantName: record.tenant.name};
    });

    fastify.post(publicPath + '/invitations/:transactionId', {
        bodyLimit, onRequest: publicHook,
        schema: {
            tags: tag, security: [], params: json(transactionPath), body: json(invitationSubmission), response: publicResponses,
        },
    }, async (request, reply) => {
        const scope = invitationScope(request);
        const {input} = parse(invitationSubmission, request.body);
        const record = await service.submitInvitation(scope, input);
        return reply.code(terminal(record.status) ? 200 : 202).send(publicConsultation(record, scope.tenant));
    });

    fastify.get(publicPath + '/:transactionId', {
        onRequest: publicHook, schema: {tags: tag, security: [], params: json(transactionPath), response: {200: json(publicResponse)}},
    }, async request => {
        const {transactionId} = parse(transactionPath, request.params);
        const token = request.headers['x-validation-token'];
        const tenant = typeof token === 'string' && checkPublicToken(transactionId, token);
        if (!tenant) throw new NotFoundError();
        const record = await service.findTransaction({transactionId, tenant});
        if (record.source !== 'WEB') throw new NotFoundError();
        return publicView(record);
    });
};
