import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vite';

// Device addresses and tokens live in ~/.g2-hub/devices.json, outside the project.
// They are only handed out by this test server, which only this computer can reach.
const home = process.env.G2_HUB_HOME ?? join(homedir(), '.g2-hub');
export default defineConfig({
  // A second copy with its own settings folder (verify.mjs) keeps its own cache too.
  ...(process.env.G2_HUB_HOME && { cacheDir: join(home, 'vite') }),
  build: { target: 'es2022' },
  server: { host: '127.0.0.1', port: 5173, strictPort: true, cors: false },
  plugins: [{
    name: 'private-setup',
    configureServer(server) {
      server.middlewares.use('/setup.json', (req, res) => {
        const devices = JSON.parse(readFileSync(join(home, 'devices.json'), 'utf8'));
        const settings = JSON.parse(readFileSync(new URL('./settings.json', import.meta.url), 'utf8'));
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ...settings, devices }));
      });
    },
  }],
});
