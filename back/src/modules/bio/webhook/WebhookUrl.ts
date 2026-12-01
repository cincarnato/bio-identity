import {isIP} from 'node:net';

export class WebhookUrlError extends Error {}

function publicIPv4(address: string) {
    if (isIP(address) !== 4) return false;
    const [a, b, c] = address.split('.').map(Number);
    return a > 0 && a < 224 && a !== 10 && a !== 127
        && !(a === 100 && b >= 64 && b <= 127)
        && !(a === 169 && b === 254)
        && !(a === 172 && b >= 16 && b <= 31)
        && !(a === 192 && (b === 0 || b === 168 || (b === 88 && c === 99)))
        && !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)))
        && !(a === 203 && b === 0 && c === 113);
}

export function webhookUrl(raw: string) {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash
        || isIP(url.hostname) || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(url.hostname)
        || /\.(local|internal|localhost|test|invalid|example|onion|arpa)$/i.test(url.hostname)) {
        throw new WebhookUrlError('Webhook URL must target a public HTTPS hostname');
    }
    return url;
}

export {publicIPv4};
