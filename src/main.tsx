import '@fontsource-variable/outfit/index.css';
import './styles/looks.css';
import './styles/app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { onSaveFailed, openBook } from './data/store.ts';
import { startSync } from './data/sync.ts';
import { justUpdated, startUpdates } from './data/update.ts';
import { say } from './ui/toast.ts';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
onSaveFailed(() => say('沒有存進去，這台裝置可能沒有空間了'));
await openBook();
if (justUpdated()) say('App 更新好了');
void startSync();
void startUpdates();
