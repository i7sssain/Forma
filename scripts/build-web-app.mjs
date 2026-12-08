// Builds Forma as an installable web app (Safari → Share → Add to Home Screen) for GitHub Pages.
//
//   node scripts/build-web-app.mjs [outDir] [basePath]      defaults: dist-web /forma
//
// The iPhone app is built with EAS instead (see README). The web app keeps data in the
// browser on the device and has no Apple Health, reminders or barcode camera.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const out = path.resolve(process.argv[2] || 'dist-web');
const base = (process.argv[3] || '/forma').replace(/\/$/, '');
const BRAND = '#F2542D';

fs.rmSync(out, { recursive: true, force: true });
execFileSync('npx', ['expo', 'export', '-p', 'web', '--output-dir', out], {
  stdio: 'inherit',
  env: { ...process.env, EXPO_OFFLINE: '1', WEB_BASE_URL: base },
});

// Icons for the Home Screen and the manifest (ImageMagick, from the app icon).
const icon = path.resolve('assets/images/icon.png');
for (const [name, size] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]]) {
  execFileSync('convert', [icon, '-resize', `${size}x${size}`, path.join(out, name)]);
}

fs.writeFileSync(
  path.join(out, 'manifest.json'),
  JSON.stringify(
    {
      name: 'Forma',
      short_name: 'Forma',
      description: 'Nutrition, training and body tracking.',
      start_url: `${base}/`,
      scope: `${base}/`,
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#FFFFFF',
      theme_color: BRAND,
      icons: [
        { src: `${base}/icon-192.png`, sizes: '192x192', type: 'image/png' },
        { src: `${base}/icon-512.png`, sizes: '512x512', type: 'image/png' },
      ],
    },
    null,
    2,
  ),
);

const head = [
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />',
  `<link rel="manifest" href="${base}/manifest.json" />`,
  `<link rel="apple-touch-icon" href="${base}/apple-touch-icon.png" />`,
  '<meta name="apple-mobile-web-app-capable" content="yes" />',
  '<meta name="mobile-web-app-capable" content="yes" />',
  '<meta name="apple-mobile-web-app-title" content="Forma" />',
  '<meta name="apple-mobile-web-app-status-bar-style" content="default" />',
  '<meta name="theme-color" content="#FFFFFF" media="(prefers-color-scheme: light)" />',
  '<meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)" />',
].join('\n    ');

const indexPath = path.join(out, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');
html = html.replace(/<meta name="viewport"[^>]*\/>/, '');
html = html.replace('<title>Forma</title>', `<title>Forma</title>\n    ${head}`);
// Stop iOS from zooming the page or bouncing it while scrolling inside the app.
html = html.replace('</style>', '  html, body { overscroll-behavior: none; -webkit-text-size-adjust: 100%; }\n    </style>');
fs.writeFileSync(indexPath, html);

// GitHub Pages: serve the app for any path (reloads on /forma/food etc.), and don't run
// Jekyll, which would hide the _expo folder.
fs.copyFileSync(indexPath, path.join(out, '404.html'));
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log(`\nWeb app ready in ${out} (base ${base}/)`);
