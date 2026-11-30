const completionIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function reply(status, message, extraHeaders = {}) {
  return Response.json({ message }, {
    status,
    headers: { 'Cache-Control': 'no-store', ...extraHeaders },
  });
}

export default async function recordDemoCompletion(request) {
  if (process.env.MAUMPET_DEMO_RECORDING_ENABLED !== 'true') {
    return reply(404, 'Completion recording is closed');
  }
  if (request.method !== 'POST') return reply(405, 'Use POST', { Allow: 'POST' });
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) {
    return reply(415, 'Use JSON');
  }

  let completionId;
  try {
    const body = await request.text();
    if (body.length > 256) return reply(413, 'Request is too large');
    ({ completion_id: completionId } = JSON.parse(body));
  } catch {
    return reply(400, 'Invalid JSON');
  }
  if (typeof completionId !== 'string' || !completionIdPattern.test(completionId)) {
    return reply(400, 'Invalid completion ID');
  }

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return reply(503, 'Completion recording is unavailable');

  try {
    const endpoint = new URL('/rest/v1/rpc/record_demo_completion', url);
    const headers = { 'Content-Type': 'application/json', apikey: key };
    if (!key.startsWith('sb_secret_')) headers.Authorization = 'Bearer ' + key;

    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ p_completion_id: completionId }),
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) {
      console.error('MindPet completion RPC returned', response.status);
      return reply(502, 'Completion could not be recorded');
    }
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    console.error('MindPet completion RPC request failed');
    return reply(502, 'Completion could not be recorded');
  }
}
