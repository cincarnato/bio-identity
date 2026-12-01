import {ForbiddenError, NotFoundError, BadRequestError} from '@drax/common-back';
import type {IDraxFieldFilter} from '@drax/crud-share';
import type {FastifyPluginAsync, FastifyRequest} from 'fastify';
import {z} from 'zod';
import IdentityValidationServiceFactory from '../factory/services/IdentityValidationServiceFactory.js';
import ValidationAttemptServiceFactory from '../factory/services/ValidationAttemptServiceFactory.js';
import type {IIdentityValidation} from '../interfaces/IIdentityValidation.js';
import IdentityValidationPermissions from '../permissions/IdentityValidationPermissions.js';
import ValidationAttemptPermissions from '../permissions/ValidationAttemptPermissions.js';
import {
    IdentityValidationReadSchema, MongoIdSchema, ValidationSourceSchema, ValidationStatusSchema, WebhookStatusSchema,
} from '../schemas/IdentityValidationSchema.js';
import {IdentityValidationTenantConfigSchema} from '../schemas/IdentityValidationTenantConfigSchema.js';
import {documentNumberSchema} from '../services/IdentityValidationService.js';
import {getTenantValidationConfig, updateTenantValidationConfig} from '../services/IdentityValidationTenantService.js';
import {documentKey} from '../storage/IdentityValidationPrivacy.js';
import {installBioErrorHandler, json, parse} from './BioHttp.js';

const pagination = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
});
const filtersSchema = pagination.extend({
    transactionId: z.uuid().optional(),
    tenant: MongoIdSchema.optional(),
    documentNumber: documentNumberSchema.optional(),
    source: ValidationSourceSchema.optional(),
    status: ValidationStatusSchema.optional(),
    valid: z.enum(['true', 'false']).optional(),
    webhookStatus: WebhookStatusSchema.optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
}).strict();
const idSchema = z.object({id: MongoIdSchema});
const path = '/api/bio/backoffice/validations';

export const BioBackofficeRoutes: FastifyPluginAsync = async fastify => {
    installBioErrorHandler(fastify);
    const service = IdentityValidationServiceFactory.instance;
    const attempts = ValidationAttemptServiceFactory.instance;

    function scope(request: FastifyRequest) {
        request.rbac.assertPermission(IdentityValidationPermissions.View);
        const tenant = request.rbac.tenantId;
        if (!tenant) request.rbac.assertPermission(IdentityValidationPermissions.ViewAllTenants);
        return tenant;
    }

    function project(item: IIdentityValidation, request: FastifyRequest, detail = false) {
        const privateData = request.rbac.hasPermission(IdentityValidationPermissions.ViewSensitive);
        const input = service.readPrivateInput(item);
        const maskedDocument = input && (input.documentNumber.length > 4 ? '••••' + input.documentNumber.slice(-4) : '••••');
        return {
            ...IdentityValidationReadSchema.parse(item),
            documentNumber: privateData ? input?.documentNumber : maskedDocument,
            name: privateData ? input?.name : undefined,
            lastName: privateData ? input?.lastName : undefined,
            input: privateData && detail ? input : undefined,
            result: item.result,
        };
    }

    async function readItem(request: FastifyRequest) {
        const tenant = scope(request);
        const {id} = parse(idSchema, request.params);
        const filters: IDraxFieldFilter[] = tenant ? [{field: 'tenant', operator: 'eq', value: tenant}] : [];
        const item = await service.findOneBy('_id', id, filters);
        if (!item) throw new NotFoundError();
        return item;
    }

    const tags = ['Bio Backoffice'];
    const onRequest = async (_request, reply) => { reply.header('cache-control', 'no-store'); };

    // Document numbers travel in the body to keep them out of access logs.
    fastify.post(path + '/search', {onRequest, schema: {tags, body: json(filtersSchema)}}, async request => {
        const currentTenant = scope(request);
        const query = parse(filtersSchema, request.body);
        if (currentTenant && query.tenant && currentTenant !== query.tenant) throw new ForbiddenError();
        const tenant = currentTenant ?? query.tenant;
        const filters: IDraxFieldFilter[] = [];
        const field = (name: string, value: string | undefined, operator: IDraxFieldFilter['operator'] = 'eq') => {
            if (value !== undefined) filters.push({field: name, value, operator});
        };
        field('tenant', tenant);
        field('transactionId', query.transactionId);
        field('source', query.source);
        field('status', query.status);
        field('result.valid', query.valid);
        field('webhookStatus', query.webhookStatus);
        field('createdAt', query.from && query.from + 'T00:00:00.000Z', 'gte');
        field('createdAt', query.to && query.to + 'T23:59:59.999Z', 'lte');
        if (query.documentNumber) {
            request.rbac.assertPermission(IdentityValidationPermissions.ViewSensitive);
            if (!tenant) throw new BadRequestError('Seleccioná un tenant para filtrar por documento');
            field('documentKey', documentKey(tenant, query.documentNumber));
        }
        const page = await service.paginate({page: query.page, limit: query.limit, filters, orderBy: 'createdAt', order: 'desc'});
        return {...page, items: page.items.map(item => project(item, request))};
    });

    fastify.get(path + '/metrics', {onRequest, schema: {tags}}, async request => {
        const tenant = scope(request);
        const since = new Date(Date.now() - 30 * 86_400_000);
        const [transactions, technical] = await Promise.all([
            service.operationalMetrics(tenant, since), attempts.operationalMetrics(tenant, since),
        ]);
        return {since, ...transactions, ...technical};
    });

    fastify.get(path + '/:id', {onRequest, schema: {tags, params: json(idSchema)}}, async request => {
        return project(await readItem(request), request, true);
    });

    fastify.get(path + '/:id/attempts', {
        onRequest, schema: {tags, params: json(idSchema), querystring: json(pagination)},
    }, async request => {
        request.rbac.assertPermission(ValidationAttemptPermissions.View);
        const transaction = await readItem(request);
        const query = parse(pagination, request.query);
        return attempts.paginate({...query, filters: [
            {field: 'tenant', operator: 'eq', value: transaction.tenant._id},
            {field: 'identityValidation', operator: 'eq', value: transaction._id},
        ], orderBy: 'attemptNumber', order: 'asc'});
    });

    const settings = '/api/tenants/:id/identity-validation';
    fastify.get(settings, {onRequest, schema: {tags, params: json(idSchema)}}, async request => {
        return getTenantValidationConfig(request.rbac, parse(idSchema, request.params).id);
    });
    fastify.put(settings, {
        onRequest, schema: {tags, params: json(idSchema), body: json(IdentityValidationTenantConfigSchema)},
    }, async request => updateTenantValidationConfig(request.rbac, parse(idSchema, request.params).id, request.body));
};
