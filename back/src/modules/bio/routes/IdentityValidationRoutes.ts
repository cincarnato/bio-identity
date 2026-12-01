import {CrudSchemaBuilder} from '@drax/crud-back';
import type {CustomRequest} from '@drax/crud-back';
import type {FastifyPluginAsync} from 'fastify';
import {z} from 'zod';
import {BioPageQuerySchema} from '../controllers/BioReadController.js';
import IdentityValidationController from '../controllers/IdentityValidationController.js';
import {IdentityValidationReadSchema} from '../schemas/IdentityValidationSchema.js';

const IdentityValidationFastifyRoutes: FastifyPluginAsync = async (fastify) => {
    const controller = new IdentityValidationController();
    const schemas = new CrudSchemaBuilder(
        IdentityValidationReadSchema, z.object({}), z.object({}), 'IdentityValidation', 'openapi-3.0', ['Bio'],
    );

    fastify.get('/api/identity-validations', {
        schema: {...schemas.paginateSchema, query: z.toJSONSchema(BioPageQuerySchema)},
    }, (request, reply) => controller.paginate(request as CustomRequest, reply));

    fastify.get('/api/identity-validations/:id', {
        schema: schemas.findByIdSchema,
    }, (request, reply) => controller.findById(request as CustomRequest, reply));
};

export default IdentityValidationFastifyRoutes;
export {IdentityValidationFastifyRoutes};
