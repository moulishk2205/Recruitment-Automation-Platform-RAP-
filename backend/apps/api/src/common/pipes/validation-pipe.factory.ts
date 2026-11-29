import { ValidationError, ValidationPipe } from '@nestjs/common';
import { AppException, ErrorCode, FieldIssue } from '@rap/shared';
import { HttpStatus } from '@nestjs/common';

/** Flatten nested class-validator errors into flat, dot-pathed field issues. */
function flatten(errors: ValidationError[], parent = ''): FieldIssue[] {
  const issues: FieldIssue[] = [];
  for (const error of errors) {
    const field = parent ? `${parent}.${error.property}` : error.property;
    if (error.constraints) {
      const constraints = error.constraints;
      issues.push({
        field,
        message: Object.values(constraints)[0] ?? 'Invalid value',
        constraints,
      });
    }
    if (error.children && error.children.length > 0) {
      issues.push(...flatten(error.children, field));
    }
  }
  return issues;
}

/**
 * Global request-validation pipe. Emits an AppException(VALIDATION_FAILED) whose
 * `details` become the `errors[]` array the frontend maps to per-field messages.
 */
export function buildValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: false,
    transformOptions: { enableImplicitConversion: false },
    exceptionFactory: (errors: ValidationError[]) => {
      const details = flatten(errors);
      return new AppException(ErrorCode.VALIDATION_FAILED, 'Validation failed.', {
        status: HttpStatus.BAD_REQUEST,
        details,
      });
    },
  });
}
