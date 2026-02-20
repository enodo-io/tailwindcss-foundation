import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = process.env.PORT ?? 3333;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

const SSE_SNIPPET = `<script>
  new EventSource('/__reload').onmessage = () => location.reload();
</script>`;

// Inline local @import statements inside <style type="text/tailwindcss"> blocks
// so the Tailwind browser CDN can process @theme and @utility directives.
function inlineImports(html, baseDir) {
  return html.replace(
    /(<style[^>]*type="text\/tailwindcss"[^>]*>)([\s\S]*?)(<\/style>)/g,
    (_, open, css, close) => {
      const resolved = css.replace(/@import\s+['"]([^'"]+)['"]\s*;/g, (match, filepath) => {
        try {
          return fs.readFileSync(path.join(baseDir, filepath), 'utf-8');
        } catch {
          return match;
        }
      });
      return `${open}${resolved}${close}`;
    },
  );
}

// ── SSE clients ───────────────────────────────────────────────────────────────

const clients = new Set();

function broadcast() {
  for (const res of clients) res.write('data: reload\n\n');
}

// ── File watcher ──────────────────────────────────────────────────────────────

for (const dir of [ROOT, path.join(ROOT, 'src')]) {
  fs.watch(dir, (_, filename) => {
    if (!filename) return;
    if (filename.endsWith('.css') || filename.endsWith('.html')) {
      console.log(`  changed → ${filename}`);
      broadcast();
    }
  });
}

// ── HTTP server ───────────────────────────────────────────────────────────────

const server = http.createServer((req, res) => {
  const url = req.url === '/' ? '/example.html' : req.url;

  // Live reload SSE endpoint
  if (url === '/__reload') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(':\n\n'); // keep-alive comment
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  const filePath = path.join(ROOT, url);
  const ext = path.extname(filePath);

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'text/plain' });

    if (ext === '.html') {
      const dir = path.dirname(filePath);
      const html = inlineImports(data.toString(), dir).replace(
        '</body>',
        `${SSE_SNIPPET}\n</body>`,
      );
      res.end(html);
    } else {
      res.end(data);
    }
  });
});

server.listen(PORT, () => {
  console.log(`\n  @enodo/tailwindcss-foundation — dev server`);
  console.log(`  http://localhost:${PORT}\n`);
});
