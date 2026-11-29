import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  PayloadTooLargeException,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Observable } from 'rxjs';
import { MAX_RESUME_BYTES, MAX_RESUME_FILES } from './candidate-import.policy';

/**
 * Multer for the resume upload: memory storage (multer's default when no
 * storage is given — files are forwarded, never written by the backend), and
 * the shared contract's limits enforced while the body streams in, so an
 * oversized or over-long upload is cut off rather than buffered.
 */
const MultipartResumes = FilesInterceptor('files', MAX_RESUME_FILES, {
  limits: {
    fileSize: MAX_RESUME_BYTES,
    files: MAX_RESUME_FILES,
    fields: 10,
    fieldSize: 1024,
    parts: MAX_RESUME_FILES + 10,
  },
});

/**
 * Parses `files` + `source` from multipart/form-data and replaces multer's
 * terse "File too large" / "Too many files" with messages a recruiter can act
 * on.
 */
@Injectable()
export class ResumeFilesInterceptor implements NestInterceptor {
  private readonly multipart = new MultipartResumes();

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    try {
      return await this.multipart.intercept(context, next);
    } catch (error) {
      throw this.explain(error);
    }
  }

  private explain(error: unknown): unknown {
    if (error instanceof PayloadTooLargeException) {
      return new PayloadTooLargeException(
        `Each resume must be ${MAX_RESUME_BYTES / (1024 * 1024)} MB or smaller.`,
      );
    }
    if (
      error instanceof BadRequestException &&
      /^(Too many files|Unexpected field|Too many parts)$/.test(error.message)
    ) {
      return new BadRequestException(
        `Upload 1 to ${MAX_RESUME_FILES} resumes at a time, in the "files" field.`,
      );
    }
    return error;
  }
}
