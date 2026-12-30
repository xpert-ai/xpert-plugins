import { readFileSync } from 'fs'

// Reading the SWC compilation config for the spec files
const swcJestConfig = JSON.parse(readFileSync(new URL('./.spec.swcrc', import.meta.url), 'utf-8'))

// Disable .swcrc look-up by SWC core because we're passing in swcJestConfig ourselves
swcJestConfig.swcrc = false

export default {
  displayName: '@xpert-ai/plugin-mssql',
  preset: '../../jest.preset.js',
  testEnvironment: 'node',
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  transform: {
    '^.+\\.[tj]s$': ['@swc/jest', swcJestConfig]
  },
  moduleFileExtensions: ['ts', 'js', 'html'],
  coverageDirectory: 'test-output/jest/coverage'
}
