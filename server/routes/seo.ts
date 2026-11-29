import type express from 'express';

function resolveRequestOrigin(req: express.Request): string {
  const protoHeader = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const hostHeader = String(req.headers['x-forwarded-host'] || req.get('host') || '')
    .split(',')[0]
    .trim();
  if (hostHeader) {
    return `${protoHeader}://${hostHeader}`;
  }
  return process.env.APP_URL || 'https://gfkholidays.com';
}

export function registerSeoRoutes(
  app: express.Express,
  getCollections: () => Record<string, { data?: any[] }> | undefined
) {
  app.get('/robots.txt', (req, res) => {
    const origin = resolveRequestOrigin(req);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(
      [
        'User-agent: *',
        'Allow: /',
        'Allow: /search',
        'Allow: /tickets',
        'Allow: /hotels',
        'Allow: /transport',
        'Allow: /flights',
        'Allow: /cruises',
        'Allow: /restaurants',
        'Allow: /marketplaces',
        'Allow: /terms',
        'Allow: /package',
        '',
        'Disallow: /admin',
        'Disallow: /admin.html',
        'Disallow: /checkout',
        'Disallow: /booking-success',
        'Disallow: /agent',
        'Disallow: /api/',
        '',
        `Sitemap: ${origin}/sitemap.xml`
      ].join('\n')
    );
  });

  app.get('/sitemap.xml', (req, res) => {
    const origin = resolveRequestOrigin(req);
    const today = new Date().toISOString().split('T')[0];
    const staticPages = [
      { path: '/', changefreq: 'daily', priority: '1.0' },
      { path: '/search', changefreq: 'daily', priority: '0.9' },
      { path: '/tickets', changefreq: 'daily', priority: '0.9' },
      { path: '/hotels', changefreq: 'daily', priority: '0.85' },
      { path: '/transport', changefreq: 'weekly', priority: '0.85' },
      { path: '/flights', changefreq: 'daily', priority: '0.8' },
      { path: '/cruises', changefreq: 'weekly', priority: '0.8' },
      { path: '/restaurants', changefreq: 'weekly', priority: '0.75' },
      { path: '/marketplaces', changefreq: 'weekly', priority: '0.8' },
      { path: '/terms', changefreq: 'monthly', priority: '0.6' }
    ];

    const collections = getCollections() || {};
    const catalogIds: string[] = [];
    for (const col of ['packages', 'tickets', 'hotels', 'transport']) {
      const items = collections[col]?.data;
      if (Array.isArray(items)) {
        for (const item of items) {
          if (item?.id) catalogIds.push(String(item.id));
        }
      }
    }

    const urlBlocks = [
      ...staticPages.map(
        (p) => `  <url>
    <loc>${origin}${p.path}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${p.changefreq}</changefreq>
    <priority>${p.priority}</priority>
    <xhtml:link rel="alternate" hreflang="en-in" href="${origin}${p.path}?region=IN" />
    <xhtml:link rel="alternate" hreflang="en-my" href="${origin}${p.path}?region=MY" />
    <xhtml:link rel="alternate" hreflang="en-sg" href="${origin}${p.path}?region=SG" />
    <xhtml:link rel="alternate" hreflang="x-default" href="${origin}${p.path}" />
  </url>`
      ),
      ...catalogIds.slice(0, 100).map(
        (id) => `  <url>
    <loc>${origin}/package?id=${encodeURIComponent(id)}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.75</priority>
  </url>`
      )
    ];

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset
  xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
  xmlns:xhtml="http://www.w3.org/1999/xhtml"
>
${urlBlocks.join('\n')}
</urlset>`);
  });
}
