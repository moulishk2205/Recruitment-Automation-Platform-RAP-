import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  ValidateBy,
  ValidationArguments,
  ValidationOptions,
} from 'class-validator';
import {
  MAX_IMPORT_URLS,
  MAX_IMPORT_URL_LENGTH,
  MAX_RESUME_BYTES,
  MAX_RESUME_FILES,
  RESUME_CONTENT_TYPES,
  RESUME_INBOX_SOURCES,
  ResumeInboxSourceValue,
  importUrlProblem,
} from './candidate-import.policy';

/**
 * A public http(s) page address: no credentials, no local or private-network
 * host. With `each`, the message names the first offending URL by position.
 */
function IsImportableUrl(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isImportableUrl',
      validator: {
        validate: (value: unknown) => importUrlProblem(value) === null,
        defaultMessage: (args?: ValidationArguments) => {
          const values: unknown[] = Array.isArray(args?.value) ? args!.value : [args?.value];
          for (const [i, value] of values.entries()) {
            const problem = importUrlProblem(value);
            if (problem) return values.length > 1 ? `URL ${i + 1} ${problem}` : `URL ${problem}`;
          }
          return 'each URL must be a public http(s) web page';
        },
      },
    },
    options,
  );
}

export class ImportUrlsDto {
  @ApiProperty({
    type: [String],
    minItems: 1,
    maxItems: MAX_IMPORT_URLS,
    example: ['https://jdoe.dev/resume'],
    description:
      `1 to ${MAX_IMPORT_URLS} public http(s) pages (each at most ${MAX_IMPORT_URL_LENGTH} characters), ` +
      'such as a personal site, portfolio or a resume the candidate published. ' +
      'Pages on LinkedIn, Monster, Dice, Indeed, Glassdoor, ZipRecruiter and CareerBuilder ' +
      'are never fetched and come back in `skipped` with code BLOCKED_DOMAIN.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_IMPORT_URLS)
  @IsImportableUrl({ each: true })
  urls!: string[];
}

/** Text fields of the resume upload; the files arrive as multipart parts. */
export class ResumeInboxUploadDto {
  @ApiProperty({
    enum: RESUME_INBOX_SOURCES,
    description: 'Where the resumes came from; `other` files them in the inbox root.',
  })
  @IsIn(RESUME_INBOX_SOURCES)
  source!: ResumeInboxSourceValue;
}

/** OpenAPI body for the multipart resume upload. */
export const RESUME_UPLOAD_SCHEMA = {
  type: 'object',
  required: ['source', 'files'],
  properties: {
    source: { type: 'string', enum: [...RESUME_INBOX_SOURCES] },
    files: {
      type: 'array',
      minItems: 1,
      maxItems: MAX_RESUME_FILES,
      items: { type: 'string', format: 'binary' },
      description:
        `1 to ${MAX_RESUME_FILES} files (${Object.keys(RESUME_CONTENT_TYPES).join(' ')}), ` +
        `at most ${MAX_RESUME_BYTES / (1024 * 1024)} MB each.`,
    },
  },
};
