const MAX_IMAGE_SIZE = 2 * 1024 * 1024;
const MODEL = '@cf/google/gemma-4-26b-a4b-it';

async function matchesCode(provided, expected) {
  const encoder = new TextEncoder();
  const digest = (text) => crypto.subtle.digest('SHA-256', encoder.encode(text));
  const [a, b] = await Promise.all([digest(provided), digest(expected)]);
  return crypto.subtle.timingSafeEqual(a, b);
}

async function imageDataUrl(image) {
  const bytes = new Uint8Array(await image.arrayBuffer());
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += 16_384) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 16_384)));
  }
  return `data:image/jpeg;base64,${btoa(chunks.join(''))}`;
}

export async function onRequest({ request, env }) {
  const origin = request.headers.get('Origin');
  const headers = { 'Cache-Control': 'no-store', Vary: 'Origin' };
  const error = (status) => Response.json({ error: true }, { status, headers });
  if (origin && origin !== new URL(request.url).origin && origin !== env.GITHUB_PAGES_ORIGIN) return error(403);
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  if (request.method === 'OPTIONS') {
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== 'POST') return error(405);
  if (!env.AI || !env.FOOD_ACCESS_CODE) return error(503);

  const code = request.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]{1,128})$/)?.[1];
  if (!code || !await matchesCode(code, env.FOOD_ACCESS_CODE)) return error(401);
  if (Number(request.headers.get('Content-Length')) > MAX_IMAGE_SIZE + 16_384) return error(413);

  let form;
  try {
    form = await request.formData();
  } catch {
    return error(400);
  }
  const prompt = form.get('prompt');
  const image = form.get('image');
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 5000) return error(400);
  if (image !== null && (!(image instanceof File) || image.type !== 'image/jpeg' || !image.size)) return error(400);
  if (image && image.size > MAX_IMAGE_SIZE) return error(413);

  const content = image
    ? [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: await imageDataUrl(image) } }]
    : prompt;
  let result;
  try {
    result = await env.AI.run(MODEL, {
      messages: [{ role: 'user', content }],
      max_completion_tokens: 1200,
      temperature: 0.1,
      chat_template_kwargs: { enable_thinking: false },
      response_format: { type: 'json_object' },
    });
  } catch (cause) {
    if (cause?.status === 429 || /(?:\b429\b|\b3036\b|\b3040\b)/.test(String(cause?.message))) return error(429);
    return error(502);
  }

  try {
    const text = result.choices?.[0]?.message?.content ?? result.response;
    const data = typeof text === 'string' ? JSON.parse(text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')) : text;
    if (!Array.isArray(data?.items)) return error(502);
    return Response.json(data, { headers });
  } catch {
    return error(502);
  }
}
