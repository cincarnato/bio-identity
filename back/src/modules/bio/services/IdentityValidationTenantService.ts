import {BadRequestError, ForbiddenError, NotFoundError} from '@drax/common-back';
import {TenantPermissions, TenantServiceFactory} from '@drax/identity-back';
import type {IRbac, ITenant} from '@drax/identity-share';
import {reportError, withErrorCause} from '../../../utils/ErrorLogging.js';
import TenantWebhookKeyServiceFactory from '../factory/services/TenantWebhookKeyServiceFactory.js';
import type {IIdentityValidationTenantConfig} from '../interfaces/IIdentityValidationTenantConfig.js';
import {webhookUrl} from '../webhook/WebhookUrl.js';
import {IdentityValidationTenantConfigSchema, IdentityValidationTenantCustomSchema} from '../schemas/IdentityValidationTenantConfigSchema.js';

export function readTenantValidationConfig(tenant: ITenant | null) {
    if (tenant?.custom != null) {
        const config = IdentityValidationTenantCustomSchema.safeParse(tenant.custom);
        if (config.success) return config.data.identityValidation;
        reportError('Bio tenant settings are invalid', config.error, {module: 'bio'});
    }
    return IdentityValidationTenantConfigSchema.parse({});
}

export async function tenantValidationConfig(tenantId: string) {
    return readTenantValidationConfig(await TenantServiceFactory().findById(tenantId));
}

function isPublicTenant(tenant: ITenant) {
    const config = readTenantValidationConfig(tenant);
    return config.enabled && config.publicValidationEnabled;
}

function publicTenant(tenant: ITenant) {
    return {_id: tenant._id.toString(), name: tenant.name};
}

export async function findPublicTenant(tenantId: string) {
    const tenant = await TenantServiceFactory().findById(tenantId);
    if (!tenant || !isPublicTenant(tenant)) throw new NotFoundError();
    return publicTenant(tenant);
}

export async function listPublicTenants(page = 1) {
    const {items} = await TenantServiceFactory().paginate({
        page, limit: 100, orderBy: 'name', order: 'asc',
        filters: [
            {field: 'custom.identityValidation.enabled', operator: 'eq', value: true},
            {field: 'custom.identityValidation.publicValidationEnabled', operator: 'eq', value: true},
        ],
    });
    return items.filter(isPublicTenant).map(publicTenant);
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

function legacyWebhookSecret(tenant: string, ref?: string | null) {
    const prefix = 'BIO_WEBHOOK_SECRET_' + tenant.toUpperCase();
    if (ref && (ref === prefix || ref.startsWith(prefix + '_'))) {
        const secret = process.env[ref];
        if (secret && Buffer.byteLength(secret) >= 32) return secret;
    }
}

export async function hasWebhookSecret(tenant: string, config: IIdentityValidationTenantConfig) {
    return !!config.webhookSecretRef || !!await TenantWebhookKeyServiceFactory().version(tenant);
}

export async function webhookSecret(tenant: string, config: IIdentityValidationTenantConfig) {
    return await TenantWebhookKeyServiceFactory().secret(tenant) ?? legacyWebhookSecret(tenant, config.webhookSecretRef);
}

export async function getTenantWebhookKeyStatus(rbac: IRbac, id: string) {
    const tenant = await authorizedTenant(rbac, id, TenantPermissions.Update);
    const config = readTenantValidationConfig(tenant);
    const version = await TenantWebhookKeyServiceFactory().version(id);
    return {version, configured: !!version || !!legacyWebhookSecret(id, config.webhookSecretRef)};
}

export async function generateTenantWebhookKey(rbac: IRbac, id: string, expectedVersion: string | null) {
    await authorizedTenant(rbac, id, TenantPermissions.Update);
    return TenantWebhookKeyServiceFactory().generate(id, expectedVersion);
}

export function validateWebhookUrl(url: string) {
    try { return webhookUrl(url).href; }
    catch (cause) { throw withErrorCause(new BadRequestError('El webhook requiere una URL HTTPS pública'), cause); }
}

export function validateTenantValidationConfig(data: unknown, tenantId?: string, currentRef?: string | null) {
    const optionalText = (value: unknown) => typeof value === 'string' ? value.trim() || null : value;
    const config = data && typeof data === 'object' && !Array.isArray(data)
        ? {
            ...data,
            webhookUrl: optionalText(data['webhookUrl']),
            webhookSecretRef: data['webhookSecretRef'] === undefined ? currentRef : optionalText(data['webhookSecretRef']),
        }
        : data;
    const parsed = IdentityValidationTenantConfigSchema.safeParse(config);
    if (!parsed.success) throw withErrorCause(new BadRequestError('Configuración de validación inválida'), parsed.error);
    if (!tenantId && (parsed.data.webhookUrl || parsed.data.webhookSecretRef)) {
        throw new BadRequestError('Guardá el tenant antes de configurar el webhook');
    }
    if (parsed.data.webhookUrl) validateWebhookUrl(parsed.data.webhookUrl);
    const ref = parsed.data.webhookSecretRef;
    if (ref && ref !== currentRef && !legacyWebhookSecret(tenantId, ref)) {
        throw new BadRequestError('Referencia de firma inválida para el tenant');
    }
    return parsed.data;
}

export async function prepareTenantValidationUpdate(rbac: IRbac, id: string, data: unknown) {
    const tenant = await authorizedTenant(rbac, id, TenantPermissions.Update);
    const config = validateTenantValidationConfig(data, id, readTenantValidationConfig(tenant).webhookSecretRef);
    const update = tenant.custom === null ? {custom: {identityValidation: config}} : {'custom.identityValidation': config};
    return {config, update};
}

export async function updateTenantValidationConfig(rbac: IRbac, id: string, data: unknown) {
    const {config, update} = await prepareTenantValidationUpdate(rbac, id, data);
    await TenantServiceFactory().updatePartial(id, update);
    return config;
}

export async function assertTenantValidation(tenantId: string, source: 'API' | 'WEB') {
    const config = await tenantValidationConfig(tenantId);
    if (!config.enabled || (source === 'WEB' && !config.publicValidationEnabled)) throw new ForbiddenError();
    return config;
}
