/**
 * Database persistence for RAP.
 *
 * The schema is owned by the RAP_DB package; this package only adapts it to the
 * domain repository interfaces. Nothing here defines or migrates tables.
 */
export * from './prisma.service';
export * from './persistence.module';
export * from './repository-provider';
export * from './mappers';
export * from './repositories/prisma-candidate.repository';
export * from './repositories/prisma-requirement.repository';
export * from './repositories/prisma-user.repository';
export * from './repositories/prisma-submission.repository';
export * from './repositories/prisma-ai-job.repository';
export * from './prisma-repository.base';
export * from './repositories/prisma-recruiter.repositories';
export * from './repositories/prisma-admin.repositories';
export * from './repositories/prisma-platform.repositories';
export * from './repositories/prisma-outreach.repositories';
export * from './repositories/prisma-submission-history.repository';
