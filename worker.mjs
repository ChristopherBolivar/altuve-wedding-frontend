const WEDDING_API = 'https://qfretwtxfkrofoqrkrly.supabase.co/functions/v1/wedding/api/wedding';

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/wedding-details') return env.ASSETS.fetch(request);
    if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });

    try {
      const response = await fetch(WEDDING_API, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error('Wedding details unavailable.');
      const { content } = await response.json();
      const ceremony = content.schedule?.events?.find((event) => /\bceremony\b/i.test(event.title));
      return Response.json({
        coupleNames: content.hero?.coupleNames || '',
        startsAt: ceremony?.startsAt || content.hero?.startsAt || '',
        venueName: content.venue?.name || '',
        address: content.venue?.address || ceremony?.location || content.hero?.location || '',
      }, { headers: { 'Cache-Control': 'no-store' } });
    } catch {
      return Response.json({}, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
  },
};
