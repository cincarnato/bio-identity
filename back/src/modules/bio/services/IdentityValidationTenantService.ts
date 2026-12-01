import {BadRequestError, ForbiddenError, NotFoundError} from '@drax/common-back';
import {TenantPermissions, TenantServiceFactory} from '@drax/identity-back';
import type {IRbac, ITenant} from '@drax/identity-share';
import {webhookUrl} from '../webhook/WebhookUrl.js';
import {IdentityValidationTenantConfigSchema, IdentityValidationTenantCustomSchema} from '../schemas/IdentityValidationTenantConfigSchema.js';

export function readTenantValidationConfig(tenant: ITenant | null) {
    const config = tenant && IdentityValidationTenantCustomSchema.safeParse(tenant.custom);
    return config && config.success ? config.data.identityValidation : IdentityValidationTenantConfigSchema.parse({});
}

export async function tenantValidationConfig(tenantId: string) {
    return readTenantValidationConfig(await TenantServiceFactory().findById(tenantId));
}

export async function listPublicTenants(page = 1) {
    const {items} = await TenantServiceFactory().paginate({
        page, limit: 100, orderBy: 'name', order: 'asc',
        filters: [
            {field: 'custom.identityValidation.enabled', operator: 'eq', value: true},
            {field: 'custom.identityValidation.publicValidationEnabled', operator: 'eq', value: true},
        ],
    });
    return items.filter(tenant => {
        const config = readTenantValidationConfig(tenant);
        return config.enabled && config.publicValidationEnabled;
    }).map(tenant => ({_id: tenant._id.toString(), name: tenant.name}));
}

async function authorizedTenant(rbac: IRbac, id: string, permission: string) {
    rbac.assertPermission(permission);
    if (!rbac.tenantId) rbac.assertPermission(TenantPermissions.Manage);
    if (rbac.tenantId && rbac.tenantId !== id) throw new NotFoundError();
    const tenant = await TenantServiceFactory().findById(id);
    if (!tenant) throw new NotFoundError();
    return tenant;
}

export async function getTenantValidationConfig(rbac: IRbac, id: string) {
    return readTenantValidationConfig(await authorizedTenant(rbac, id, TenantPermissions.View));
}

export function webhookSecret(tenant: string, ref?: string | null) {
    const prefix = 'BIO_WEBHOOK_SECRET_' + tenant.toUpperCase();
    if (ref && (ref === prefix || ref.startsWith(prefix + '_'))) return process.env[ref];
}

export async function updateTenantValidationConfig(rbac: IRbac, id: string, data: unknown) {
    const tenant = await authorizedTenant(rbac, id, TenantPermissions.Update);
    const parsed = IdentityValidationTenantConfigSchema.safeParse(data);
    if (!parsed.success) throw new BadRequestError('Configuración de validación inválida');
    if (parsed.data.webhookUrl) {
        try { webhookUrl(parsed.data.webhookUrl); }
        catch { throw new BadRequestError('El webhook requiere una URL HTTPS pública'); }
        const secret = webhookSecret(id, parsed.data.webhookSecretRef);
        if (!secret || Buffer.byteLength(secret) < 32) throw new BadRequestError('Referencia de firma inválida para el tenant');
    }
    await TenantServiceFactory().updatePartial(tenant._id.toString(), {'custom.identityValidation': parsed.data} as never);
    return parsed.data;
}

export async function assertTenantValidation(tenantId: string, source: 'API' | 'WEB') {
    const config = await tenantValidationConfig(tenantId);
    if (!config.enabled || (source === 'WEB' && !config.publicValidationEnabled)) throw new ForbiddenError();
    return config;
}
