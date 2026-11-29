import { Injectable } from '@nestjs/common';
import { AppConfigService } from '@rap/config';
import * as bcrypt from 'bcryptjs';
import { PasswordHasher } from '../interfaces';

/** bcrypt-backed PasswordHasher. The cost factor comes from configuration. */
@Injectable()
export class BcryptPasswordHasher implements PasswordHasher {
  constructor(private readonly config: AppConfigService) {}

  hash(plain: string): Promise<string> {
    return bcrypt.hash(plain, this.config.security.bcryptSaltRounds);
  }

  compare(plain: string, hash: string): Promise<boolean> {
    return bcrypt.compare(plain, hash);
  }

  needsRehash(hash: string): boolean {
    const match = /^\$2[aby]\$(\d{2})\$/.exec(hash);
    if (!match) return true;
    return Number(match[1]) < this.config.security.bcryptSaltRounds;
  }
}
