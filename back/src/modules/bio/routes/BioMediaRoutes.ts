import {NotFoundError} from '@drax/common-back';
import {FilePermissions, MediaRoutes} from '@drax/media-back';
import type {FastifyPluginAsync} from 'fastify';
import IdentityValidationServiceFactory from '../factory/services/IdentityValidationServiceFactory.js';
import IdentityValidationPermissions from '../permissions/IdentityValidationPermissions.js';
import {bioPhotoDir, photoLocation, readPhoto} from '../storage/IdentityValidationPhoto.js';

export const BioMediaRoutes: FastifyPluginAsync = async fastify => {
    fastify.addHook('preHandler', async (request, reply) => {
        const {dir, year, month, filename} = request.params as Record<string, string>;
        if (dir !== bioPhotoDir) return;

        reply.header('cache-control', 'private, no-store');
        if (request.method !== 'GET' && request.method !== 'HEAD') throw new NotFoundError();
        const {rbac} = request;
        rbac.assertPermission(FilePermissions.View);
        rbac.assertPermission(FilePermissions.ViewAll);
        rbac.assertPermission(IdentityValidationPermissions.ViewSensitive);
        if (!rbac.tenantId) rbac.assertPermission(IdentityValidationPermissions.ViewAllTenants);

        const {ref, transactionId} = photoLocation(year, month, filename);
        const filters = rbac.tenantId ? [{field: 'tenant', operator: 'eq' as const, value: rbac.tenantId}] : [];
        const validation = await IdentityValidationServiceFactory.instance.findOneBy('transactionId', transactionId, filters);
        if (validation?.photoRef !== ref) throw new NotFoundError();

        const photo = await readPhoto(ref, transactionId, request.method === 'GET');
        return reply.type('image/jpeg').send(photo);
    });
    await fastify.register(MediaRoutes);
};
