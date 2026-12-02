import {BadRequestError} from '@drax/common-back';
import {TenantBaseSchema, TenantPermissions, TenantRoutes} from '@drax/identity-back';
import type {FastifyPluginAsync, preHandlerHookHandler} from 'fastify';
import {z} from 'zod';
import {MongoIdSchema} from '../schemas/IdentityValidationSchema.js';
import {IdentityValidationTenantConfigSchema} from '../schemas/IdentityValidationTenantConfigSchema.js';
import {prepareTenantValidationUpdate, validateTenantValidationConfig} from '../services/IdentityValidationTenantService.js';
import {json, parse} from './BioHttp.js';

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
};
