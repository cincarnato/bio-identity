import {BadRequestError, ForbiddenError, NotFoundError} from '@drax/common-back';
import {AbstractFastifyController} from '@drax/crud-back';
import type {CustomRequest} from '@drax/crud-back';
import type {IDraxFieldFilter} from '@drax/crud-share';
import type {FastifyReply} from 'fastify';
import {z} from 'zod';
import {MongoIdSchema} from '../schemas/IdentityValidationSchema.js';

const BioPageQuerySchema = z.strictObject({
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
});

class BioReadController<T, C, U> extends AbstractFastifyController<T, C, U> {
    protected tenantFilter = true;
    protected tenantAssert = true;
    protected crossTenantViewPermission?: string;

    protected assertReadPermission(request: CustomRequest) {
        super.assertReadPermission(request);
        if (!request.rbac.tenantId && (!this.crossTenantViewPermission || !request.rbac.hasPermission(this.crossTenantViewPermission))) {
            throw new ForbiddenError();
        }
    }

    async paginate(request: CustomRequest, reply: FastifyReply) {
        const query = BioPageQuerySchema.safeParse(request.query);
        if (!query.success) {
            this.handleError(new BadRequestError('Invalid pagination parameters'), reply);
            return;
        }

        // The application disables Fastify request validation. Keep arbitrary
        // filters and order fields away from private persisted attributes.
        request.query = {...query.data, orderBy: 'createdAt', order: 'desc'};
        return super.paginate(request, reply);
    }

    async findById(request: CustomRequest, reply: FastifyReply): Promise<T> {
        try {
            this.assertReadPermission(request);
            const id = MongoIdSchema.safeParse(request.params.id);
            if (!id.success) throw new BadRequestError('Invalid ObjectId');

            const filters: IDraxFieldFilter[] = [];
            this.applyTenantFilter(filters, request.rbac);
            const item = await this.service.findOneBy('_id', id.data, filters);
            if (!item) throw new NotFoundError();

            this.assertTenant(item, request.rbac);
            return item;
        } catch (error) {
            this.handleError(error, reply);
        }
    }
}

export {BioReadController, BioPageQuerySchema};
