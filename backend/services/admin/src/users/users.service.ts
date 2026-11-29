import { Inject, Injectable } from '@nestjs/common';
import { PASSWORD_HASHER, PasswordHasher } from '@rap/auth';
import {
  AUDIT_RECORDER,
  AuditAction,
  AuditRecorder,
  AuthenticatedActor,
  ConflictException,
  ErrorCode,
  generateId,
  PaginatedResult,
  ResourceNotFoundException,
  Role,
} from '@rap/shared';
import { User, UserStatus } from './domain/user.entity';
import { USER_REPOSITORY, UserRepository } from './domain/user.repository';
import { CreateUserDto } from './dto/create-user.dto';
import { ListUsersQueryDto } from './dto/list-users.query.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { AdminUserView, toAdminUserView } from './dto/user.response';

/**
 * User lifecycle application service (RAP §5B). Owns creation, profile updates,
 * activation/deactivation, and role assignment. Every mutation emits an audit
 * event. Credential lookups for the auth flow go through here too so the
 * password hash never leaves this boundary.
 */
@Injectable()
export class UsersService {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async create(dto: CreateUserDto, actor?: AuthenticatedActor): Promise<AdminUserView> {
    if (await this.users.existsByEmail(dto.email)) {
      throw new ConflictException(`A user with email '${dto.email}' already exists.`);
    }
    const now = new Date().toISOString();
    const user: User = {
      id: generateId(),
      email: dto.email.trim().toLowerCase(),
      passwordHash: await this.hasher.hash(dto.password),
      firstName: dto.firstName,
      lastName: dto.lastName,
      roles: dto.roles,
      status: UserStatus.ACTIVE,
      organizationId: dto.organizationId ?? null,
      jobTitle: dto.jobTitle ?? null,
      phone: dto.phone ?? null,
      avatarUrl: null,
      mfaEnabled: false,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    };
    const created = await this.users.create(user);
    await this.audit.record({
      action: AuditAction.USER_CREATED,
      actorId: actor?.id ?? null,
      actorRoles: actor?.roles,
      targetType: 'User',
      targetId: created.id,
      metadata: { roles: created.roles },
    });
    return toAdminUserView(created);
  }

  async list(query: ListUsersQueryDto): Promise<PaginatedResult<AdminUserView>> {
    const result = await this.users.list({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      role: query.role,
      status: query.status,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
    });
    return { ...result, items: result.items.map(toAdminUserView) };
  }

  async getById(id: string): Promise<AdminUserView> {
    return toAdminUserView(await this.getEntityOrThrow(id));
  }

  async updateProfile(id: string, dto: UpdateUserDto, actor?: AuthenticatedActor): Promise<AdminUserView> {
    await this.getEntityOrThrow(id);
    const updated = await this.users.update(id, { ...dto });
    if (!updated) throw new ResourceNotFoundException('User', id);
    await this.audit.record({
      action: AuditAction.USER_UPDATED,
      actorId: actor?.id ?? null,
      targetType: 'User',
      targetId: id,
    });
    return toAdminUserView(updated);
  }

  async setStatus(id: string, active: boolean, actor?: AuthenticatedActor): Promise<AdminUserView> {
    await this.getEntityOrThrow(id);
    const status = active ? UserStatus.ACTIVE : UserStatus.DISABLED;
    const updated = await this.users.update(id, { status });
    if (!updated) throw new ResourceNotFoundException('User', id);
    await this.audit.record({
      action: active ? AuditAction.USER_ACTIVATED : AuditAction.USER_DEACTIVATED,
      actorId: actor?.id ?? null,
      targetType: 'User',
      targetId: id,
    });
    return toAdminUserView(updated);
  }

  async assignRoles(id: string, roles: Role[], actor?: AuthenticatedActor): Promise<AdminUserView> {
    const existing = await this.getEntityOrThrow(id);
    const updated = await this.users.update(id, { roles });
    if (!updated) throw new ResourceNotFoundException('User', id);
    await this.audit.record({
      action: AuditAction.USER_ROLE_CHANGED,
      actorId: actor?.id ?? null,
      targetType: 'User',
      targetId: id,
      metadata: { from: existing.roles, to: roles },
    });
    return toAdminUserView(updated);
  }

  // ---- Internal helpers used by the Auth flow (return the domain entity) ----

  async findByEmail(email: string): Promise<User | null> {
    return this.users.findByEmail(email);
  }

  async findEntityById(id: string): Promise<User | null> {
    return this.users.findById(id);
  }

  async markLoggedIn(id: string): Promise<void> {
    await this.users.update(id, { lastLoginAt: new Date().toISOString() });
  }

  /** Verify email+password; returns the entity on success, null otherwise. */
  async verifyCredentials(email: string, password: string): Promise<User | null> {
    const user = await this.users.findByEmail(email);
    if (!user) return null;
    const ok = await this.hasher.compare(password, user.passwordHash);
    return ok ? user : null;
  }

  async setPassword(id: string, newPassword: string): Promise<void> {
    const hash = await this.hasher.hash(newPassword);
    await this.users.update(id, { passwordHash: hash });
  }

  assertActive(user: User): void {
    if (user.status === UserStatus.DISABLED) {
      throw new ConflictException('This account is disabled.', ErrorCode.ACCOUNT_DISABLED);
    }
    if (user.status === UserStatus.LOCKED) {
      throw new ConflictException('This account is locked.', ErrorCode.ACCOUNT_LOCKED);
    }
  }

  private async getEntityOrThrow(id: string): Promise<User> {
    const user = await this.users.findById(id);
    if (!user) throw new ResourceNotFoundException('User', id);
    return user;
  }
}
