import { Injectable } from '@nestjs/common';
import { US_STATES } from '@rap/shared';
import {
  JOB_CATEGORIES,
  SKILLS,
  TAX_TERMS,
  TIME_ZONES,
  VISA_TYPES,
} from './reference-data';

/**
 * Platform master data (RAP §5B). Read-only reference lists that power dropdowns
 * across every portal (visa types, tax terms, skills, job categories, US states,
 * time zones). The database repository may later back these with editable
 * config; the shapes here are the contract.
 */
@Injectable()
export class MasterDataService {
  visaTypes() {
    return VISA_TYPES;
  }

  taxTerms() {
    return TAX_TERMS;
  }

  skills() {
    return SKILLS;
  }

  jobCategories() {
    return JOB_CATEGORIES;
  }

  states() {
    return US_STATES;
  }

  timeZones() {
    return TIME_ZONES;
  }

  /** Everything in one call, for a bootstrap fetch. */
  all() {
    return {
      visaTypes: VISA_TYPES,
      taxTerms: TAX_TERMS,
      skills: SKILLS,
      jobCategories: JOB_CATEGORIES,
      states: US_STATES,
      timeZones: TIME_ZONES,
    };
  }
}
