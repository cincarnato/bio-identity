import {createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {mkdir, opendir, readFile, realpath, stat, unlink} from 'node:fs/promises';
import {isAbsolute, join, resolve, sep} from 'node:path';
import {Readable} from 'node:stream';
import {BadRequestError, StoreManager} from '@drax/common-back';
import {reportError} from '../../../utils/ErrorLogging.js';
import {bioConfig} from '../config/BioConfig.js';

export class BioPrivacyError extends Error {}

function dataKey() {
    const key = process.env.BIO_DATA_KEY ?? '';
    if (!/^[a-f\d]{64}$/i.test(key)) throw new BioPrivacyError('BIO_DATA_KEY must be 32 bytes encoded as hex');
    return Buffer.from(key, 'hex');
}

export function privatePhotoDirectory() {
    const dir = process.env.BIO_PRIVATE_PHOTO_DIR;
    if (!dir || !isAbsolute(dir)) throw new BioPrivacyError('BIO_PRIVATE_PHOTO_DIR must be absolute');
    const real = resolve(dir);
    const publicRoots = [process.env.DRAX_FILE_DIR || 'files', 'public', 'out/public', 'build/public', 'front/public', 'back/src/public'];
    if (publicRoots.some(root => real === resolve(root) || real.startsWith(resolve(root) + sep))) {
        throw new BioPrivacyError('BIO_PRIVATE_PHOTO_DIR must be outside public storage');
    }
    return real;
}

export function encryptBio(value: Buffer, scope: string) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', dataKey(), iv);
    cipher.setAAD(Buffer.from(scope));
    const encrypted = Buffer.concat([cipher.update(value), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
}

export function decryptBio(value: Buffer, scope: string) {
    const decipher = createDecipheriv('aes-256-gcm', dataKey(), value.subarray(0, 12));
    decipher.setAAD(Buffer.from(scope));
    decipher.setAuthTag(value.subarray(12, 28));
    return Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]);
}

function mac(scope: string, value: string) {
    return createHmac('sha256', dataKey()).update(scope).update('\0').update(value).digest('hex');
}

export function documentKey(tenant: string, document: string) {
    return mac('document:' + tenant, document);
}

export function issuePublicToken(transactionId: string, expiresAt: Date, tenant: string) {
    const payload = tenant + '.' + (expiresAt.getTime() + 86_400_000);
    return payload + '.' + mac('public:' + transactionId, payload);
}

export function checkPublicToken(transactionId: string, token: string, now = Date.now()): string | false {
    if (!/^[a-f\d]{24}\.\d{13}\.[a-f\d]{64}$/.test(token)) return false;
    const [tenant, expiry, signature] = token.split('.');
    return Number(expiry) > now
        && timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(mac('public:' + transactionId, tenant + '.' + expiry), 'hex'))
        && tenant;
}

export function decodePhoto(foto: string) {
    const max = bioConfig().BIO_PHOTO_MAX_BYTES;
    if (foto.length > Math.ceil(max / 3) * 4) throw new BadRequestError('La fotografía supera el tamaño permitido');
    const data = Buffer.from(foto, 'base64');
    if (data.length > max || !isJpeg(data)) throw new BadRequestError('La fotografía debe ser un JPEG válido');
    return data;
}

// Validate segment framing, dimensions and the presence of a scan and end marker.
function isJpeg(data: Buffer) {
    if (data.length < 20 || data[0] !== 0xff || data[1] !== 0xd8
        || data[data.length - 2] !== 0xff || data[data.length - 1] !== 0xd9) return false;

    let dimensions = false;
    for (let pos = 2; pos + 4 < data.length;) {
        if (data[pos] !== 0xff) return false;
        const marker = data[pos + 1];
        if (marker === 0xff) { pos++; continue; }
        const length = data.readUInt16BE(pos + 2);
        if (length < 2 || pos + 2 + length > data.length - 2) return false;
        if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8) {
            const height = data.readUInt16BE(pos + 5);
            const width = data.readUInt16BE(pos + 7);
            dimensions = width > 0 && height > 0 && width * height <= 16_000_000;
        }
        if (marker === 0xda) return dimensions && pos + 2 + length < data.length - 2;
        pos += 2 + length;
    }
    return false;
}

const photoReference = /^[a-f\d]{16}-([a-f\d-]{36})\.bio$/i;

function photoFile(ref: string) {
    if (!photoReference.test(ref)) throw new BioPrivacyError('Invalid private photo reference');
    return join(privatePhotoDirectory(), ref);
}

export async function storePhoto(data: Buffer, transactionId: string) {
    const dir = privatePhotoDirectory();
    await mkdir(dir, {recursive: true, mode: 0o700});
    if (await realpath(dir) !== dir || ((await stat(dir)).mode & 0o077) !== 0) {
        throw new BioPrivacyError('BIO_PRIVATE_PHOTO_DIR must be canonical and accessible only to the application user');
    }
    const encrypted = encryptBio(data, 'photo:' + transactionId);
    const saved = await StoreManager.saveFile({
        filename: transactionId + '.bio',
        mimetype: 'application/octet-stream',
        encoding: 'binary',
        fileStream: Readable.from([encrypted]),
    }, dir, {maxSize: encrypted.length + 1});
    return saved.filename;
}

export async function readPhoto(ref: string, transactionId: string) {
    return decryptBio(await readFile(photoFile(ref)), 'photo:' + transactionId);
}

export async function removePhoto(ref: string) {
    await unlink(photoFile(ref)).catch(error => {
        if (!StoreManager.isFileNotFoundError(error)) throw error;
        reportError('Bio photo already absent during deletion', error, {module: 'bio'}, [ref]);
    });
}

export async function sweepOrphanPhotos(isReferenced: (transactionId: string, reference: string) => Promise<boolean>) {
    const root = privatePhotoDirectory();
    const directory = await opendir(root).catch(error => {
        if (!StoreManager.isFileNotFoundError(error)) throw error;
        reportError('Bio photo directory is missing during cleanup', error, {module: 'bio'});
    });
    if (!directory) return;
    const cutoff = Date.now() - 86_400_000;
    for await (const item of directory) {
        const reference = photoReference.exec(item.name);
        if (!item.isFile() || !reference) continue;
        const file = await stat(photoFile(item.name)).catch(error => {
            if (!StoreManager.isFileNotFoundError(error)) throw error;
            reportError('Bio photo disappeared during cleanup', error, {module: 'bio', transactionId: reference[1]}, [item.name]);
        });
        if (file && file.mtimeMs < cutoff && !await isReferenced(reference[1], item.name)) await removePhoto(item.name);
    }
}
