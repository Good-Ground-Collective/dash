import { API_BASE_URL } from '$app/env/public';
import {
  type ClaudeTokensLoader,
  MissionControlClaudeTokensLoader,
} from '#lib/server/agents/claude-tokens-loader.ts';
import type { PageServerLoad } from './$types';

const claudeTokensLoader: ClaudeTokensLoader =
  new MissionControlClaudeTokensLoader({ apiBaseUrl: API_BASE_URL });

export const load: PageServerLoad = claudeTokensLoader.page;
