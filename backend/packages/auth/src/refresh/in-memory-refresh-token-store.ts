import { Injectable } from '@nestjs/common';
import { RefreshTokenStore, StoredRefresh } from './refresh-token-store';

/** Dev/in-process refresh store. Not for multi-instance production use. */
@Injectable()
export class InMemoryRefreshTokenStore implements RefreshTokenStore {
  private readonly active = new Map<string, StoredRefresh>();

  async save(record: StoredRefresh): Promise<void> {
    this.active.set(record.family, record);
  }

  async isActive(family: string, jti: string): Promise<boolean> {
    const record = this.active.get(family);
    if (!record) return false;
    if (record.jti !== jti) return false;
    if (record.expiresAt <= Date.now()) {
      this.active.delete(family);
      return false;
    }
    return true;
  }

  async rotate(record: StoredRefresh): Promise<void> {
    this.active.set(record.family, record);
  }

  async revokeFamily(family: string): Promise<void> {
    this.active.delete(family);
  }
}
