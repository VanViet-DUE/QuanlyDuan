const { copyFileSync, mkdirSync } = require('node:fs');
const { dirname, join } = require('node:path');
const { assets } = require('./site-assets');

const output = join(__dirname, 'dist', 'vercel');
for (const [url, source] of assets) {
  const destination = join(output, url === '/' ? 'index.html' : url.slice(1));
  mkdirSync(dirname(destination), { recursive: true });
  copyFileSync(join(__dirname, source), destination);
}
