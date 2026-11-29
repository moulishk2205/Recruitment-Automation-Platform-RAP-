/**
 * US states, districts, and territories with IANA time zones.
 *
 * Master data from the BRD §11.1. Consumed by the admin master-data API and by
 * interview scheduling (which stores IANA zones, per RAP: UTC internally,
 * IANA zones for scheduling). This is a backend-side default; the database
 * repository may override with authoritative data.
 */
export interface UsState {
  code: string;
  name: string;
  capital: string;
  /** Primary IANA time zone; null for regions the BRD left blank. */
  timeZone: string | null;
}

export const US_STATES: readonly UsState[] = [
  { code: 'AK', name: 'Alaska', capital: 'Juneau', timeZone: 'America/Anchorage' },
  { code: 'AL', name: 'Alabama', capital: 'Montgomery', timeZone: 'America/Chicago' },
  { code: 'AR', name: 'Arkansas', capital: 'Little Rock', timeZone: 'America/Chicago' },
  { code: 'AZ', name: 'Arizona', capital: 'Phoenix', timeZone: 'America/Phoenix' },
  { code: 'CA', name: 'California', capital: 'Sacramento', timeZone: 'America/Los_Angeles' },
  { code: 'CO', name: 'Colorado', capital: 'Denver', timeZone: 'America/Denver' },
  { code: 'CT', name: 'Connecticut', capital: 'Hartford', timeZone: 'America/New_York' },
  { code: 'DC', name: 'District of Columbia', capital: 'Washington', timeZone: 'America/New_York' },
  { code: 'DE', name: 'Delaware', capital: 'Dover', timeZone: 'America/New_York' },
  { code: 'FL', name: 'Florida', capital: 'Tallahassee', timeZone: 'America/New_York' },
  { code: 'GA', name: 'Georgia', capital: 'Atlanta', timeZone: 'America/New_York' },
  { code: 'HI', name: 'Hawaii', capital: 'Honolulu', timeZone: 'Pacific/Honolulu' },
  { code: 'IA', name: 'Iowa', capital: 'Des Moines', timeZone: 'America/Chicago' },
  { code: 'ID', name: 'Idaho', capital: 'Boise', timeZone: 'America/Denver' },
  { code: 'IL', name: 'Illinois', capital: 'Springfield', timeZone: 'America/Chicago' },
  { code: 'IN', name: 'Indiana', capital: 'Indianapolis', timeZone: 'America/Indiana/Indianapolis' },
  { code: 'KS', name: 'Kansas', capital: 'Topeka', timeZone: 'America/Chicago' },
  { code: 'KY', name: 'Kentucky', capital: 'Frankfort', timeZone: 'America/New_York' },
  { code: 'LA', name: 'Louisiana', capital: 'Baton Rouge', timeZone: 'America/Chicago' },
  { code: 'MA', name: 'Massachusetts', capital: 'Boston', timeZone: 'America/New_York' },
  { code: 'MD', name: 'Maryland', capital: 'Annapolis', timeZone: 'America/New_York' },
  { code: 'ME', name: 'Maine', capital: 'Augusta', timeZone: 'America/New_York' },
  { code: 'MI', name: 'Michigan', capital: 'Lansing', timeZone: 'America/New_York' },
  { code: 'MN', name: 'Minnesota', capital: 'St. Paul', timeZone: 'America/Chicago' },
  { code: 'MO', name: 'Missouri', capital: 'Jefferson City', timeZone: 'America/Chicago' },
  { code: 'MS', name: 'Mississippi', capital: 'Jackson', timeZone: 'America/Chicago' },
  { code: 'MT', name: 'Montana', capital: 'Helena', timeZone: 'America/Denver' },
  { code: 'NC', name: 'North Carolina', capital: 'Raleigh', timeZone: 'America/New_York' },
  { code: 'ND', name: 'North Dakota', capital: 'Bismarck', timeZone: 'America/Chicago' },
  { code: 'NE', name: 'Nebraska', capital: 'Lincoln', timeZone: 'America/Chicago' },
  { code: 'NH', name: 'New Hampshire', capital: 'Concord', timeZone: 'America/New_York' },
  { code: 'NJ', name: 'New Jersey', capital: 'Trenton', timeZone: 'America/New_York' },
  { code: 'NM', name: 'New Mexico', capital: 'Santa Fe', timeZone: 'America/Denver' },
  { code: 'NV', name: 'Nevada', capital: 'Carson City', timeZone: 'America/Los_Angeles' },
  { code: 'NY', name: 'New York', capital: 'Albany', timeZone: 'America/New_York' },
  { code: 'OH', name: 'Ohio', capital: 'Columbus', timeZone: 'America/New_York' },
  { code: 'OK', name: 'Oklahoma', capital: 'Oklahoma City', timeZone: 'America/Chicago' },
  { code: 'OR', name: 'Oregon', capital: 'Salem', timeZone: 'America/Los_Angeles' },
  { code: 'PA', name: 'Pennsylvania', capital: 'Harrisburg', timeZone: 'America/New_York' },
  { code: 'RI', name: 'Rhode Island', capital: 'Providence', timeZone: 'America/New_York' },
  { code: 'SC', name: 'South Carolina', capital: 'Columbia', timeZone: 'America/New_York' },
  { code: 'SD', name: 'South Dakota', capital: 'Pierre', timeZone: 'America/Chicago' },
  { code: 'TN', name: 'Tennessee', capital: 'Nashville', timeZone: 'America/Chicago' },
  { code: 'TX', name: 'Texas', capital: 'Austin', timeZone: 'America/Chicago' },
  { code: 'UT', name: 'Utah', capital: 'Salt Lake City', timeZone: 'America/Denver' },
  { code: 'VA', name: 'Virginia', capital: 'Richmond', timeZone: 'America/New_York' },
  { code: 'VT', name: 'Vermont', capital: 'Montpelier', timeZone: 'America/New_York' },
  { code: 'WA', name: 'Washington', capital: 'Olympia', timeZone: 'America/Los_Angeles' },
  { code: 'WI', name: 'Wisconsin', capital: 'Madison', timeZone: 'America/Chicago' },
  { code: 'WV', name: 'West Virginia', capital: 'Charleston', timeZone: 'America/New_York' },
  { code: 'WY', name: 'Wyoming', capital: 'Cheyenne', timeZone: 'America/Denver' },
  { code: 'PR', name: 'Puerto Rico', capital: 'San Juan', timeZone: 'America/Puerto_Rico' },
  { code: 'VI', name: 'Virgin Islands', capital: 'St. Thomas', timeZone: 'America/Puerto_Rico' },
  { code: 'GU', name: 'Guam', capital: 'Hagatna', timeZone: 'Pacific/Guam' },
  { code: 'AS', name: 'American Samoa', capital: 'Pago Pago', timeZone: 'Pacific/Pago_Pago' },
];

export const US_STATE_CODES: readonly string[] = US_STATES.map((s) => s.code);
