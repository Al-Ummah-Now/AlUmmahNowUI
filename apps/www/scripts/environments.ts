/** The three www environments: one source of truth for the config check, smoke and release scripts. */
export type EnvName = 'production' | 'stage' | 'qa';

export interface WwwEnvironment {
  env: EnvName;
  worker: string;
  /** wrangler flags selecting the env (production is the top level) */
  envArgs: string[];
  www: string;
  /** Apex: serves the passkey domain files (it is the env's passkey RP ID) and 301s everything else to www */
  apex: string | null;
  vars: Record<string, string>;
  cmsService: string;
  kvId: string;
  /** The home timeline feed (written by the CMS feed job; www reads it). */
  feedKvId: string;
}

const vars = (sub: string, clientId: string, env: string) => ({
  APP_ENV: env,
  SITE_URL: `https://www.${sub}alummahnow.net`,
  AUTH_URL: `https://auth.${sub}alummahnow.net`,
  WWW_CLIENT_ID: clientId,
  VIDEOS_WEB_URL: `https://videos.${sub}alummahnow.net`,
  VIDEOS_API_URL: `https://videos.api.${sub}alummahnow.net`,
  PROFILE_URL: `https://profile.auth.${sub}alummahnow.net`,
  CMS_PUBLIC_URL: `https://cms.${sub}alummahnow.net`,
  ADMIN_API_URL: `https://admin.api.${sub}alummahnow.net`,
});

const PROD_STAGE_CLIENT = 'd34701ed-03de-43f8-95a8-91cd1e1874bb';
const QA_CLIENT = 'ecda6f18-89cb-415c-b746-7e77184d75a2';

export const ENVIRONMENTS: Record<EnvName, WwwEnvironment> = {
  production: {
    env: 'production',
    worker: 'al-ummah-now-www',
    envArgs: [],
    www: 'https://www.alummahnow.net',
    apex: 'https://alummahnow.net',
    vars: vars('', PROD_STAGE_CLIENT, 'production'),
    cmsService: 'al-ummah-now-cms',
    kvId: 'a741f3844e344bf1b7bb6409bbba01f6',
    feedKvId: 'b673af6c02b542d0b2e0fa1b1bca9b7c',
  },
  stage: {
    env: 'stage',
    worker: 'al-ummah-now-www-stage',
    envArgs: ['--env', 'stage'],
    www: 'https://www.stage.alummahnow.net',
    apex: 'https://stage.alummahnow.net',
    vars: vars('stage.', PROD_STAGE_CLIENT, 'stage'),
    cmsService: 'al-ummah-now-cms-stage',
    kvId: '3e3f5d1124504cc3bdcb3ceadb49a1aa',
    feedKvId: '46b0a44323294087aac39954b3e36b47',
  },
  qa: {
    env: 'qa',
    worker: 'al-ummah-now-www-qa',
    envArgs: ['--env', 'qa'],
    www: 'https://www.qa.alummahnow.net',
    apex: 'https://qa.alummahnow.net',
    vars: vars('qa.', QA_CLIENT, 'qa'),
    cmsService: 'al-ummah-now-cms-qa',
    kvId: '374b8c1e3686412bb1253c38643ed3ca',
    feedKvId: '2b41c86724294b48b754f339515c1f14',
  },
};

export function parseEnvArg(argv: string[], allowed: EnvName[] = ['production', 'stage', 'qa']): EnvName {
  const i = argv.indexOf('--env');
  const v = i >= 0 ? argv[i + 1] : undefined;
  if (!v || !(allowed as string[]).includes(v)) throw new Error(`--env ${allowed.join('|')} is required`);
  return v as EnvName;
}
