import { GoogleGenAI } from '@google/genai';
import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '1mb' }));

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

function collectProjectFiles(rootDir: string, currentDir: string, out: Array<{ path: string; content: string }>) {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'build' || entry.name.startsWith('.')) continue;
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectProjectFiles(rootDir, full, out);
    } else if (entry.isFile()) {
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      out.push({ path: rel, content: fs.readFileSync(full, 'utf8') });
    }
  }
}

app.get('/api/react-native/files', (_req, res) => {
  const rnRoot = path.resolve(__dirname, 'react-native');
  if (!fs.existsSync(rnRoot)) {
    res.status(404).json({ error: 'React Native companion folder not found.' });
    return;
  }
  const files: Array<{ path: string; content: string }> = [];
  collectProjectFiles(rnRoot, rnRoot, files);
  files.sort((a, b) => a.path.localeCompare(b.path));
  res.json({ projectName: 'ledgercore-react-native', files });
});

app.post('/api/audit/analyze', async (req, res) => {
  if (!ai) {
    res.status(503).json({
      error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const { prompt, financialSummary } = req.body ?? {};
  if (!prompt || typeof prompt !== 'string') {
    res.status(400).json({ error: 'A question or audit prompt is required.' });
    return;
  }

  try {
    const contextJson = JSON.stringify(financialSummary ?? {}, null, 2).slice(0, 24000);
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are a senior chartered accountant and inventory controller reviewing a small-to-medium business ledger. Provide concise, structured, actionable accounting and reconciliation findings grounded strictly in the provided figures. Cite exact numbers and account codes where relevant. Never invent numbers.',
      input: `Business Ledger Snapshot:\n${contextJson}\n\nAudit Question:\n${prompt}`,
      generation_config: {
        thinking_level: 'high',
      },
      store: false,
    });

    const thoughtSummary = (interaction.steps ?? [])
      .filter((s) => s.type === 'thought')
      .flatMap((s) => (Array.isArray(s.summary) ? s.summary : []))
      .filter((c): c is { type: 'text'; text: string } => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text)
      .join('\n')
      .trim();

    res.json({
      answer: interaction.output_text || 'No analysis text was returned.',
      thoughtSummary,
      modelUsed: 'gemini-helium',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Audit analysis failed:', message);
    res.status(502).json({ error: message });
  }
});

const port = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

async function start() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`LedgerCore server listening on http://localhost:${port}`);
  });
}

start().catch((err) => {
  console.error('Server boot failed:', err);
  process.exit(1);
});
