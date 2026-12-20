import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import { App } from './App';
import { scrubStoredAiSecrets } from './lib/ai';
import './index.css';

// Remove legacy plaintext API keys and access passwords before the app renders.
scrubStoredAiSecrets();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
