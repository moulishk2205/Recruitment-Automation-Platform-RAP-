import { ServiceUnavailableException } from '@nestjs/common';
import type { AiServiceClient, ParseRequirementResult } from '@rap/integrations';
import { RecruiterIntelligenceController } from './recruiter-intelligence.controller';
import { RecruiterIntelligenceService } from './recruiter-intelligence.service';

const PARSED: ParseRequirementResult = {
  title: 'Senior Python Developer',
  skills: ['Python', 'FastAPI', 'PostgreSQL'],
  minExperienceYears: 5,
  location: 'Austin, TX',
  workMode: 'On-site',
  employmentType: 'Full-time',
  mandatorySkills: ['Python', 'FastAPI'],
  preferredSkills: ['PostgreSQL'],
  salaryMin: null,
  salaryMax: null,
  meta: { model: 'test', version: '1', generatedAt: '2026-10-14T00:00:00Z' } as never,
};

/** Only the members parseJobDescription touches. */
function fakeAi(configured: boolean) {
  const calls: unknown[] = [];
  const ai = {
    configured,
    parseRequirement: async (input: unknown) => {
      calls.push(input);
      return PARSED;
    },
  } as unknown as AiServiceClient;
  return { ai, calls };
}

function build(configured: boolean) {
  const { ai, calls } = fakeAi(configured);
  const service = new RecruiterIntelligenceService({} as never, {} as never, ai);
  return { service, controller: new RecruiterIntelligenceController(service), calls };
}

describe('JD parsing for the New requirement form', () => {
  it('forwards the pasted text to the AI service and returns its extraction unchanged', async () => {
    const { controller, calls } = build(true);

    const result = await controller.parseJobDescription({ rawText: 'Senior Python Developer in Austin…' });

    expect(calls).toEqual([{ rawText: 'Senior Python Developer in Austin…' }]);
    expect(result).toBe(PARSED);
  });

  it('returns 503 instead of a locally invented answer when the AI service is not configured', async () => {
    const { controller, calls } = build(false);

    await expect(controller.parseJobDescription({ rawText: 'Senior Python Developer in Austin…' })).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(calls).toHaveLength(0);
  });
});
