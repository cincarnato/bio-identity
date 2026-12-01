import { ArchGenerator } from '@drax/arch';
import IdentityValidationSchema from './schemas/bio/IdentityValidationSchema.js';
import ValidationAttemptSchema from './schemas/bio/ValidationAttemptSchema.js';

// Generate the MongoDB domain and HTTP scaffolds. Deploy with copy:safe to retain
// the validation, indexes and read-only route restrictions in back/src/modules/bio.
class MongoDomainGenerator extends ArchGenerator {
    override async writeToFile(dirPath: string, fileName: string, content: string) {
        if (dirPath.split('/').includes('back') && !dirPath.endsWith('/repository/sqlite')) {
            await super.writeToFile(dirPath, fileName, content);
        }
    }
}

const generator = new MongoDomainGenerator([IdentityValidationSchema, ValidationAttemptSchema]);
generator.build().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
