import {opendir, readFile, stat} from 'node:fs/promises';
import {join, relative, sep} from 'node:path';
import {Readable} from 'node:stream';
import {BadRequestError, CommonConfig, DraxConfig, NotFoundError, StoreManager} from '@drax/common-back';
import {FileServiceFactory, MediaService} from '@drax/media-back';
import {
    decryptBio, encryptBio, readPhoto as readLegacyPhoto, removePhoto as removeLegacyPhoto,
    sweepOrphanPhotos as sweepLegacyPhotos,
} from './IdentityValidationPrivacy.js';

export const bioPhotoDir = 'identity-validation-photos';

// Bio requires a File record even if metadata is disabled for general uploads.
const media = new class extends MediaService {
    protected isMetadataEnabled() { return true; }
}();

const jpegFilename = /^[a-f\d]{16}-([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\.jpg$/;
const root = () => join(DraxConfig.getOrLoad(CommonConfig.FileDir) || 'files', bioPhotoDir);

export function photoLocation(year: string, month: string, filename: string) {
    const match = jpegFilename.exec(filename);
    if (!match || !media.validateYear(year) || !media.validateMonth(month)) throw new NotFoundError();
    return {dir: bioPhotoDir, year, month, filename, transactionId: match[1], ref: join(root(), year, month, filename)};
}

function mediaLocation(ref: string) {
    const [year, month, filename] = relative(root(), ref).split(sep);
    const location = photoLocation(year, month, filename);
    if (location.ref !== ref) throw new NotFoundError();
    return location;
}

export async function storePhoto(data: Buffer, transactionId: string, tenant: string) {
    const encrypted = encryptBio(data, 'photo:' + transactionId);
    const maxSize = Number.parseInt(DraxConfig.getOrLoad('DRAX_MAX_UPLOAD_SIZE') || '1');
    if (encrypted.length > maxSize) throw new BadRequestError('La fotografía supera el tamaño permitido por Media');

    const saved = await media.saveFile({
        dir: bioPhotoDir,
        file: {
            filename: transactionId + '.jpg',
            mimetype: 'image/jpeg',
            encoding: 'binary',
            fileStream: Readable.from([encrypted]),
        },
    });

    try {
        const files = FileServiceFactory.instance;
        const file = await files.findOneBy('relativePath', saved.relativePath);
        if (!file) throw new NotFoundError();
        await files.updatePartial(file._id, {tenant, isPublic: false});
    } catch (error) {
        await removePhoto(saved.relativePath).catch(() => undefined);
        throw error;
    }
    return saved.relativePath;
}

export async function readPhoto(ref: string, transactionId: string, registerHit = false) {
    if (ref.endsWith('.bio')) return readLegacyPhoto(ref, transactionId);
    const location = mediaLocation(ref);
    if (location.transactionId !== transactionId) throw new NotFoundError();
    const file = await media.getFile({...location, registerHit});
    return decryptBio(await readFile(file.absolutePath), 'photo:' + transactionId);
}

export async function removePhoto(ref: string) {
    if (ref.endsWith('.bio')) return removeLegacyPhoto(ref);
    await media.deleteFileByRelativePath({relativePath: mediaLocation(ref).ref});
}

export async function sweepOrphanPhotos(isReferenced: (transactionId: string, ref: string) => Promise<boolean>) {
    await sweepLegacyPhotos(isReferenced);
    const directory = await opendir(root(), {recursive: true}).catch(error => {
        if (!StoreManager.isFileNotFoundError(error)) throw error;
    });
    if (!directory) return;

    const cutoff = Date.now() - 86_400_000;
    for await (const item of directory) {
        const match = jpegFilename.exec(item.name);
        if (!item.isFile() || !match) continue;
        const ref = join(item.parentPath, item.name);
        const parts = relative(root(), ref).split(sep);
        if (parts.length !== 3 || !media.validateYear(parts[0]) || !media.validateMonth(parts[1])) continue;
        const file = await stat(ref).catch(error => {
            if (!StoreManager.isFileNotFoundError(error)) throw error;
        });
        if (file && file.mtimeMs < cutoff && !await isReferenced(match[1], ref)) await removePhoto(ref);
    }
}
