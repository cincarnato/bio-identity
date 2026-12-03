import {BadRequestError} from '@drax/common-back';
import {TenantBaseSchema, TenantPermissions, TenantRoutes} from '@drax/identity-back';
import type {FastifyPluginAsync, preHandlerHookHandler} from 'fastify';
import {z} from 'zod';
import {MongoIdSchema} from '../schemas/IdentityValidationSchema.js';
import {IdentityValidationTenantConfigSchema} from '../schemas/IdentityValidationTenantConfigSchema.js';
import {
    GeneratedTenantWebhookKeySchema, GenerateTenantWebhookKeySchema, TenantWebhookKeyStatusSchema,
} from '../schemas/TenantWebhookKeySchema.js';
import {
    generateTenantWebhookKey, getTenantWebhookKeyStatus, prepareTenantValidationUpdate, validateTenantValidationConfig,
} from '../services/IdentityValidationTenantService.js';
import {installBioErrorHandler, json, parse} from './BioHttp.js';

const configInput = IdentityValidationTenantConfigSchema.extend({
    webhookUrl: z.string().nullish(),
    webhookSecretRef: z.string().nullish(),
});
const tenantWriteSchema = TenantBaseSchema.extend({
    custom: z.looseObject({identityValidation: configInput.optional()}).optional(),
});
const tenantParams = z.object({id: MongoIdSchema});

export const BioTenantRoutes: FastifyPluginAsync = async fastify => {
    fastify.addHook('onRoute', options => {
        const creating = options.method === 'POST' && options.url === '/api/tenants';
        if (!creating && !(options.method === 'PUT' && options.url === '/api/tenants/:id')) return;

        const prepare: preHandlerHookHandler = async request => {
            request.rbac.assertPermission(creating ? TenantPermissions.Create : TenantPermissions.Update);
            const {name, custom} = parse(tenantWriteSchema, request.body);
            const config = custom?.identityValidation;

            if (!custom) {
                request.body = {name};
            } else if (creating) {
                request.body = {
                    name,
                    custom: config ? {...custom, identityValidation: validateTenantValidationConfig(config)} : custom,
                };
            } else if (!config) {
                // A write from another module must not replace the identity settings namespace.
                const entries = Object.entries(custom);
                if (entries.some(([key]) => !key || /[.$\x00]/.test(key))) throw new BadRequestError('Atributo custom inválido');
                request.body = {...Object.fromEntries(entries.map(([key, value]) => ['custom.' + key, value])), name};
            } else {
                const {id} = parse(tenantParams, request.params);
                const {update} = await prepareTenantValidationUpdate(request.rbac, id, config);
                request.body = {name, ...update};
            }
        };

        options.schema = {...options.schema, body: json(tenantWriteSchema)};
        const existing = options.preHandler;
        options.preHandler = existing ? [...(Array.isArray(existing) ? existing : [existing]), prepare] : prepare;
    });
    await fastify.register(TenantRoutes);
    await fastify.register(async signingRoutes => {
        installBioErrorHandler(signingRoutes);
        const onRequest = async (_request, reply) => { reply.header('cache-control', 'no-store'); };
        const tags = ['Bio Backoffice'];
        const signingKey = '/api/tenants/:id/identity-validation/webhook-key';
        signingRoutes.get(signingKey, {
            onRequest, schema: {tags, params: json(tenantParams), response: {200: json(TenantWebhookKeyStatusSchema)}},
        }, async request => getTenantWebhookKeyStatus(request.rbac, parse(tenantParams, request.params).id));

        signingRoutes.post(signingKey, {
            onRequest, schema: {
                tags, params: json(tenantParams), body: json(GenerateTenantWebhookKeySchema),
                response: {
                    200: json(GeneratedTenantWebhookKeySchema),
                    409: json(z.object({message: z.string()})),
                },
            },
        }, async (request, reply) => {
            const {id} = parse(tenantParams, request.params);
            const {version} = parse(GenerateTenantWebhookKeySchema, request.body);
            const key = await generateTenantWebhookKey(request.rbac, id, version);
            if (!key) return reply.code(409).send({message: 'La clave cambió. Volvé a consultar su estado.'});
            return key;
        });
    });
};
