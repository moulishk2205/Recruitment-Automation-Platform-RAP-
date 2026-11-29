/**
 * Root Jest configuration for the RAP backend.
 *
 * ts-jest is configured to honour the TypeScript path aliases (`@rap/*`) declared
 * in tsconfig.json so unit/integration/e2e specs resolve packages the same way
 * the runtime does.
 */
const { pathsToModuleNameMapper } = require('ts-jest');
const { compilerOptions } = require('./tsconfig.json');

/** @type {import('jest').Config} */
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '\\.(spec|e2e-spec)\\.ts$',
  transform: {
    '^.+\\.ts$': [
      'ts-jest',
      {
        tsconfig: 'tsconfig.json',
      },
    ],
  },
  moduleNameMapper: pathsToModuleNameMapper(compilerOptions.paths, {
    prefix: '<rootDir>/',
  }),
  collectCoverageFrom: [
    'apps/**/*.ts',
    'services/**/*.ts',
    'packages/**/*.ts',
    '!**/*.spec.ts',
    '!**/*.e2e-spec.ts',
    '!**/index.ts',
    '!**/*.module.ts',
    '!**/main.ts',
  ],
  coverageDirectory: './coverage',
  testEnvironment: 'node',
  moduleDirectories: ['node_modules', '<rootDir>'],
  // Nest e2e suites cold-compile the whole AppModule in beforeAll; under jest's
  // default parallelism several workers do this at once, so the 5s default hook
  // timeout can be starved on CPU contention. Give hooks/tests generous headroom.
  testTimeout: 30000,
};
