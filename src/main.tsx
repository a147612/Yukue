import '@fontsource-variable/outfit/index.css';
import './styles/app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { openBook } from './data/store.ts';
import { startSync } from './data/sync.ts';
import { startUpdates } from './data/update.ts';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
await openBook();
void startSync();
void startUpdates();
