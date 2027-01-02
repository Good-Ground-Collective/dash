import { generateKeyPairSync } from 'node:crypto';

/** The environment the modules are built for: development, so the dev web origin is allowed too. */
export const inventoryEnvironment: NodeJS.ProcessEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgres://dash:dash@127.0.0.1:1/mission_control',
  BETTER_AUTH_SECRET: 'inventory-secret-that-is-long-enough-to-pass',
  BETTER_AUTH_URL: 'http://localhost:3000',
  GITHUB_APP_ID: '1',
  GITHUB_APP_SLUG: 'dash-inventory',
  GITHUB_APP_CLIENT_ID: 'inventory-client',
  GITHUB_APP_CLIENT_SECRET: 'inventory-client-secret',
  GITHUB_APP_PRIVATE_KEY: generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  }).privateKey,
  GITHUB_WEBHOOK_SECRET: 'inventory-webhook-secret',
  JIRA_TOKEN_SECRET: 'inventory-jira-token-secret-that-is-long-enough',
  JIRA_APP_ID: 'ari:cloud:ecosystem::app/00000000-0000-4000-8000-000000000001',
  FLIGHT_RULES_ATLASSIAN_CLIENT_ID: 'inventory-atlassian-client',
  FLIGHT_RULES_ATLASSIAN_CLIENT_SECRET: 'inventory-atlassian-client-secret',
  FLIGHT_RULES_LOGIN_SECRET: 'inventory-login-secret-that-is-long-enough',
};
