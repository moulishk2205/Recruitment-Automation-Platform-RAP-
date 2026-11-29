import { ApiProperty, getSchemaPath } from '@nestjs/swagger';
import { CandidateSource, ProvenanceMethod } from '@rap/shared';
import { CandidateProvenanceEntry } from '../domain/provenance';

/**
 * Swagger schema for one `provenance[]` entry on a candidate response. Response
 * documentation only — provenance is written by sourcing ingestion, never
 * accepted from a client.
 */
export class CandidateProvenanceEntryDto implements CandidateProvenanceEntry {
  @ApiProperty({
    enum: CandidateSource,
    example: CandidateSource.GITHUB,
    description: 'Source identifier. An unrecognised value is kept verbatim here.',
  })
  source!: string;

  @ApiProperty({
    example: 'jdoe',
    description:
      'Id on that platform: HN comment id, GitHub login, file sha256[:16], ' +
      'or sha256(normalised URL)[:16] for a public web page (source WEB).',
  })
  sourceCandidateId!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'https://github.com/jdoe',
    description: 'Exact page the person was found on; null for files.',
  })
  sourceUrl!: string | null;

  @ApiProperty({ format: 'date-time', description: 'When RAP retrieved it (ISO-8601 UTC).' })
  retrievedAt!: string;

  @ApiProperty({ enum: ProvenanceMethod, example: ProvenanceMethod.OFFICIAL_API })
  method!: string;

  @ApiProperty({
    example: 'GitHub profile @jdoe via REST user search (location:Austin language:Python)',
  })
  evidence!: string;
}

/**
 * OpenAPI fragment for the sourcing fields every candidate response carries.
 * The rest of the candidate view is unchanged and not re-declared here.
 */
export function candidateProvenanceSchema(): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      source: { type: 'string', enum: Object.values(CandidateSource), nullable: true },
      sourceUrl: { type: 'string', nullable: true },
      sourcedAt: { type: 'string', format: 'date-time', nullable: true },
      provenance: {
        type: 'array',
        items: { $ref: getSchemaPath(CandidateProvenanceEntryDto) },
      },
    },
  };
}
