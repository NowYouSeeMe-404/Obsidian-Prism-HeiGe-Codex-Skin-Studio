import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const load = (file) => import(pathToFileURL(path.join(root, 'src', file)));
const { applySkin, removeSkin, skinStatus } = await load('injector.mjs');

const portIdx = process.argv.indexOf('--port');
const port = portIdx >= 0 && process.argv[portIdx + 1] ? Number(process.argv[portIdx + 1]) : 9341;

if (process.argv.includes('--restore')) {
  await removeSkin({ port });
  const status = await skinStatus({ port });
  if (status.statuses.some((s) => s.installed || s.mode !== 'native')) {
    throw new Error('Restore verification failed');
  }
  console.log('Original Codex appearance restored.');
} else {
  const { loadTheme } = await load('theme-schema.mjs');
  const theme = await loadTheme(path.join(root, 'themes', 'fanren-hanli-4k'));
  const result = await applySkin({ loadedTheme: theme, themes: [theme], port, currentVersion: '5.5.18' });
  const status = await skinStatus({ port });
  if (!result.applied || !status.statuses.length || status.statuses.some((s) => !s.installed || s.themeId !== theme.manifest.id)) {
    throw new Error('Theme verification failed');
  }
  console.log('Han Li 4K theme applied and verified.');
}