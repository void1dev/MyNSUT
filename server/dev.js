import { createServer as createViteServer } from 'vite';
import { createApp } from './index.js';

const API_PORT = Number(process.env.API_PORT) || 3001;
const UI_PORT = Number(process.env.PORT) || 5173;

const app = createApp();
app.listen(API_PORT, async () => {
  console.log(`MyNSUT API running on http://localhost:${API_PORT}`);
  const vite = await createViteServer({
    server: { port: UI_PORT },
  });
  await vite.listen();
  vite.printUrls();
});
