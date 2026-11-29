import { HttpStatus } from '@nestjs/common';
import { AppException, ErrorCode } from '@rap/shared';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

/**
 * SMTP passwords are encrypted at rest with AES-256-GCM. The key comes from
 * MAIL_SECRET_KEY (base64, 32 bytes). Without a key RAP refuses to store a
 * password rather than keep it in plain text.
 *
 * Format: v1:<iv b64>:<auth tag b64>:<ciphertext b64>
 */

function key(): Buffer {
  const raw = process.env.MAIL_SECRET_KEY?.trim();
  const decoded = raw ? Buffer.from(raw, 'base64') : null;
  if (!decoded || decoded.length !== 32) {
    throw new AppException(
      ErrorCode.INTEGRATION_NOT_CONFIGURED,
      'MAIL_SECRET_KEY must be set to a base64-encoded 32-byte key before an SMTP password can be saved.',
      { status: HttpStatus.SERVICE_UNAVAILABLE },
    );
  }
  return decoded;
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), ciphertext.toString('base64')].join(':');
}

export function decryptSecret(token: string): string {
  const [version, iv, tag, data] = token.split(':');
  if (version !== 'v1' || !iv || !tag || !data) {
    throw new Error('Unrecognised encrypted secret format.');
  }
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}
