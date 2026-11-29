import { getApiKey, mintEphemeralToken } from '../server/tokenService.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (!getApiKey()) {
    res.status(400).json({ error: 'GEMINI_API_KEY not set' });
    return;
  }

  try {
    const token = await mintEphemeralToken();
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(token);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    const status = err?.statusCode === 400 ? 400 : 502;
    console.error('[api/token] Failed to mint ephemeral token:', message);
    res.status(status).json({
      error: status === 400 ? message : 'Failed to create session token',
    });
  }
}
