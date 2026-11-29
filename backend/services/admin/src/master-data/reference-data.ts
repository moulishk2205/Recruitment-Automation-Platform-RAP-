import { TaxTerm, US_STATES, UsState, WorkAuthorization } from '@rap/shared';

/** Visa / work-authorization catalogue (BRD §6.2, §10.2). */
export interface VisaTypeInfo {
  code: WorkAuthorization;
  label: string;
  description: string;
  dualIntent: boolean;
}

export const VISA_TYPES: readonly VisaTypeInfo[] = [
  { code: WorkAuthorization.US_CITIZEN, label: 'US Citizen', description: 'Eligible for all tax terms (W2, C2C, 1099).', dualIntent: false },
  { code: WorkAuthorization.GREEN_CARD, label: 'Green Card (Permanent Resident)', description: 'Permanent residency; eligible for 1099, C2C, and W2.', dualIntent: false },
  { code: WorkAuthorization.GC_EAD, label: 'Green Card EAD', description: 'EAD issued during GC processing.', dualIntent: false },
  { code: WorkAuthorization.H1B, label: 'H1B', description: 'Specialty occupation; 3 yrs (extendable to 6); employer-sponsored; dual intent.', dualIntent: true },
  { code: WorkAuthorization.H4_EAD, label: 'H4 EAD', description: 'Dependent of H1B with work authorization.', dualIntent: false },
  { code: WorkAuthorization.L1, label: 'L1 (A/B)', description: 'Intra-company transfer; L1A up to 7 yrs, L1B up to 5 yrs; dual intent.', dualIntent: true },
  { code: WorkAuthorization.F1_OPT, label: 'F1 / OPT', description: 'OPT: 1 yr work post-graduation; can apply for H1B/EAD.', dualIntent: false },
  { code: WorkAuthorization.F1_CPT, label: 'F1 / CPT', description: 'Curricular Practical Training while studying.', dualIntent: false },
  { code: WorkAuthorization.TN, label: 'TN', description: 'Canadian/Mexican nationals; 3 yrs renewable.', dualIntent: false },
  { code: WorkAuthorization.OTHER, label: 'Other', description: 'Other / unspecified work authorization.', dualIntent: false },
];

/** Tax-term eligibility matrix (BRD §6.1 Tax Term Rules). */
export interface TaxTermInfo {
  code: TaxTerm;
  label: string;
  eligibleWorkAuth: WorkAuthorization[];
  payFrequency: string;
  notes: string;
  requiresRmApproval: boolean;
}

export const TAX_TERMS: readonly TaxTermInfo[] = [
  {
    code: TaxTerm.W2,
    label: 'W2',
    eligibleWorkAuth: [
      WorkAuthorization.GREEN_CARD,
      WorkAuthorization.US_CITIZEN,
      WorkAuthorization.GC_EAD,
      WorkAuthorization.H4_EAD,
      WorkAuthorization.F1_OPT,
    ],
    payFrequency: 'Every 15 days',
    notes: 'Employer withholds taxes; employer needs state ID.',
    requiresRmApproval: false,
  },
  {
    code: TaxTerm.C2C,
    label: 'C2C (Corp-to-Corp)',
    eligibleWorkAuth: [WorkAuthorization.GREEN_CARD, WorkAuthorization.US_CITIZEN, WorkAuthorization.H1B],
    payFrequency: 'After 60 days',
    notes: 'Consultant must operate through their own corporation (H1B via employer corp).',
    requiresRmApproval: false,
  },
  {
    code: TaxTerm.TEMP_1099,
    label: '1099',
    eligibleWorkAuth: [WorkAuthorization.GREEN_CARD, WorkAuthorization.US_CITIZEN, WorkAuthorization.GC_EAD],
    payFrequency: 'After 60 days',
    notes: 'Independent contractor; RM approval required.',
    requiresRmApproval: true,
  },
];

/** Skills taxonomy (seed; the DB repo may extend/override). */
export const SKILLS: readonly string[] = [
  'Java', 'Spring Boot', 'Kafka', 'C#', '.NET', 'Azure', 'AWS', 'GCP', 'Python', 'Django',
  'Node.js', 'TypeScript', 'React', 'Angular', 'Vue', 'SQL Server', 'Oracle', 'PostgreSQL',
  'MongoDB', 'Kubernetes', 'Docker', 'Terraform', 'CI/CD', 'Spark', 'Airflow', 'Snowflake',
  'Selenium', 'Cypress', 'Salesforce', 'SAP', 'ServiceNow', 'Machine Learning', 'Data Engineering',
];

/** Job categories (seed). */
export const JOB_CATEGORIES: readonly string[] = [
  'Software Engineering', 'Data Engineering', 'Data Science / ML', 'DevOps / SRE', 'Cloud',
  'QA / Automation', 'Business Analysis', 'Project / Program Management', 'ERP (SAP/Oracle)',
  'Salesforce', 'Cybersecurity', 'Network / Infrastructure', 'UI/UX', 'Mobile',
];

/** Distinct IANA time zones covering the supported US states (BRD §10.4). */
export const TIME_ZONES: readonly string[] = Array.from(
  new Set(US_STATES.map((s) => s.timeZone).filter((z): z is string => z !== null)),
).sort();

export type { UsState };
export { US_STATES };
