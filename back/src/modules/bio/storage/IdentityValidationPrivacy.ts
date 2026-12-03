import {createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual} from 'node:crypto';
import {opendir, readFile, stat, unlink} from 'node:fs/promises';
import {isAbsolute, join, resolve, sep} from 'node:path';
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

function encrypt(value: Buffer, scope: string, key: Buffer) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(scope));
    const encrypted = Buffer.concat([cipher.update(value), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
}

function decrypt(value: Buffer, scope: string, key: Buffer) {
    const decipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12));
    decipher.setAAD(Buffer.from(scope));
    decipher.setAuthTag(value.subarray(12, 28));
    return Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]);
}

export function encryptBio(value: Buffer, scope: string) {
    return encrypt(value, scope, dataKey());
}

export function decryptBio(value: Buffer, scope: string) {
    return decrypt(value, scope, dataKey());
}

function webhookEncryptionKey() {
    return Buffer.from(hkdfSync('sha256', dataKey(), '', 'bio:webhook-key:v1', 32));
}

export function encryptWebhookKey(secret: string, tenant: string) {
    return encrypt(Buffer.from(secret, 'utf8'), 'webhook:' + tenant, webhookEncryptionKey()).toString('base64');
}

export function decryptWebhookKey(encrypted: string, tenant: string) {
    return decrypt(Buffer.from(encrypted, 'base64'), 'webhook:' + tenant, webhookEncryptionKey()).toString('utf8');
}

function mac(scope: string, value: string) {
    return createHmac('sha256', dataKey()).update(scope).update('\0').update(value).digest('hex');
}

export function documentKey(tenant: string, document: string) {
    return mac('document:' + tenant, document);
}

export function issuePublicToken(transactionId: string, expiresAt: Date, tenant: string) {
    return issueToken('public:' + transactionId, expiresAt.getTime() + 86_400_000, tenant);
}

export function issueInvitationToken(transactionId: string, expiresAt: Date, tenant: string) {
    return issueToken('invitation:' + transactionId, expiresAt.getTime(), tenant);
}

function issueToken(scope: string, expiresAt: number, tenant: string) {
    const payload = tenant + '.' + expiresAt;
    return payload + '.' + mac(scope, payload);
}

export function checkPublicToken(transactionId: string, token: string, now = Date.now()): string | false {
    return checkToken('public:' + transactionId, token, now);
}

export function checkInvitationToken(transactionId: string, token: string, now = Date.now()): string | false {
    return checkToken('invitation:' + transactionId, token, now);
}

function checkToken(scope: string, token: string, now: number): string | false {
    if (!/^[a-f\d]{24}\.\d{13}\.[a-f\d]{64}$/.test(token)) return false;
    const [tenant, expiry, signature] = token.split('.');
    return Number(expiry) > now
        && timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(mac(scope, tenant + '.' + expiry), 'hex'))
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
    if (!process.env.BIO_PRIVATE_PHOTO_DIR) return;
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
