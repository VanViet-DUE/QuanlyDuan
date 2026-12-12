const { createHandler, environmentOptions } = require('../server');

let app;

module.exports = async (req, res) => {
  const env = process.env;
  const options = {
    ...environmentOptions(env),
    production: true,
    vercel: true,
    proxyHops: Number(env.ITFLOW_PROXY_HOPS ?? 1),
    origins: [env.VERCEL_URL, env.VERCEL_BRANCH_URL,
      env.VERCEL_ENV === 'production' && env.VERCEL_PROJECT_PRODUCTION_URL]
      .filter(Boolean).map(host => 'https://' + host),
  };
  try {
    // Keep Vercel's original URL when present. Some runtimes send the rewrite destination instead.
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/itflow' || url.pathname === '/api/itflow.js') {
      const path = url.searchParams.get('itflowPath');
      if (path && /^[a-zA-Z0-9-]+(?:\/[a-zA-Z0-9-]+)*$/.test(path)) {
        url.searchParams.delete('itflowPath');
        req.url = '/api/' + path + url.search;
      }
    }
    app ??= createHandler(options).catch(error => {
      app = undefined;
      throw error;
    });
    await (await app).handle(req, res);
  } catch (error) {
    console.error('Không thể xử lý yêu cầu ITFlow trên Vercel.', error.code || error.message);
    if (res.headersSent) return res.destroy();
    res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: 'ITFlow tạm thời chưa sẵn sàng. Hãy thử lại sau.' }));
  }
};
