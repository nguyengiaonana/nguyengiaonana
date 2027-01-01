import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const configPath = path.join(__dirname, 'config.json');
const PORT = Number(process.env.PORT || 4173);

function buildPreviewHtml(config, mode = 'light') {
  const isDark = mode === 'dark';
  const bg = isDark ? '#0d1117' : '#ffffff';
  const border = isDark ? '#30363d' : '#d0d7de';
  const text = isDark ? '#e6edf3' : '#1f2328';
  const projects = (config.projects || []).slice(0, 4);
  const links = config.links || [];
  const linkWidth = links.length >= 5 ? '19%' : '23%';

  const img = (name, width, alt) =>
    `<img src="/profile/cards/${name}-${mode}.svg" alt="${alt}" style="width:${width};height:auto;display:inline-block;vertical-align:top;" />`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Profile Cards Preview (${mode})</title>
  <style>
    body { margin: 0; padding: 24px; background: ${bg}; color: ${text}; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    .bar { max-width: 896px; margin: 0 auto 16px; display: flex; justify-content: space-between; align-items: center; }
    .btn { padding: 6px 14px; border-radius: 6px; border: 1px solid ${border}; color: ${text}; text-decoration: none; font-size: 14px; font-weight: 600; }
    .readme { max-width: 896px; margin: 0 auto; padding: 32px; border: 1px solid ${border}; border-radius: 6px; text-align: center; }
    .row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px 0; margin: 10px 0; }
    .full { margin: 10px 0; }
    a { text-decoration: none; }
  </style>
</head>
<body>
  <div class="bar">
    <strong>GitHub README Preview — ${mode.toUpperCase()} MODE (896px)</strong>
    <div>
      <a class="btn" href="/?mode=light">Light</a>
      <a class="btn" href="/?mode=dark">Dark</a>
    </div>
  </div>
  <div class="readme">
    <div class="full">${img('header', '100%', 'Header')}</div>
    <div class="full">${img('about', '100%', 'About')}</div>
    <div class="full">${img('stack', '100%', 'Stack')}</div>
    <div class="row">
      ${img('stats', '49%', 'Stats')}
      ${img('languages', '49%', 'Languages')}
    </div>
    <div class="full">${img('streak', '100%', 'Streak')}</div>
    <div class="full">${img('projects-heading', '100%', 'Projects')}</div>
    <div class="row">
      <a href="${projects[0]?.url || '#'}" style="width:49%">${img('project-0', '100%', projects[0]?.name || '')}</a>
      <a href="${projects[1]?.url || '#'}" style="width:49%">${img('project-1', '100%', projects[1]?.name || '')}</a>
    </div>
    <div class="row">
      <a href="${projects[2]?.url || '#'}" style="width:49%">${img('project-2', '100%', projects[2]?.name || '')}</a>
      <a href="${projects[3]?.url || '#'}" style="width:49%">${img('project-3', '100%', projects[3]?.name || '')}</a>
    </div>
    <div class="row">
      ${links.map((l, i) => `<a href="${l.url}" style="width:${linkWidth}">${img(`link-${i}`, '100%', l.label)}</a>`).join('')}
    </div>
    <div class="full">${img('footer', '100%', 'Footer')}</div>
  </div>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  if (url.pathname === '/') {
    const mode = url.searchParams.get('mode') === 'dark' ? 'dark' : 'light';
    const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(buildPreviewHtml(config, mode));
    return;
  }

  if (url.pathname.startsWith('/profile/cards/') && url.pathname.endsWith('.svg')) {
    const filePath = path.join(rootDir, url.pathname);
    try {
      const svg = await fs.readFile(filePath, 'utf8');
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
      res.end(svg);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Preview server running at http://localhost:${PORT}/`);
});
