import { GoogleGenAI, Modality } from '@google/genai';

export const DEFAULT_LIVE_MODEL = 'gemini-3.8-live';
export const TOKEN_TTL_MS = 15 * 60 * 1000;
export const NEW_SESSION_TTL_MS = 60 * 1000;

export function getLiveModel() {
  return process.env.GEMINI_LIVE_MODEL?.trim() || DEFAULT_LIVE_MODEL;
}

export function getApiKey() {
  return process.env.GEMINI_API_KEY?.trim() || '';
}

export function getConfig() {
  return {
    serverKeyConfigured: Boolean(getApiKey()),
    model: getLiveModel(),
  };
}

export async function mintEphemeralToken() {
  const apiKey = getApiKey();
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY not set');
    err.statusCode = 400;
    throw err;
  }

  const model = getLiveModel();
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion: 'v1beta' },
  });

  const now = Date.now();
  const expireTime = new Date(now + TOKEN_TTL_MS).toISOString();
  const newSessionExpireTime = new Date(now + NEW_SESSION_TTL_MS).toISOString();

  const token = await client.authTokens.create({
    config: {
      uses: 1,
      expireTime,
      newSessionExpireTime,
      liveConnectConstraints: {
        model,
        config: {
          sessionResumption: {},
          responseModalities: [Modality.AUDIO],
        },
      },
      lockAdditionalFields: [],
    },
  });

  if (!token?.name) {
    throw new Error('Auth token response missing token name');
  }

  return {
    name: token.name,
    expireTime: token.expireTime || expireTime,
    newSessionExpireTime: token.newSessionExpireTime || newSessionExpireTime,
    model,
  };
}
