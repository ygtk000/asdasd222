import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { resolveBridge } from '../bridge/resolveBridge';
import '../styles.css';
import { CardApp } from './Card';

const root = document.getElementById('root');
if (!root) throw new Error('#root bulunamadı');
const bridge = resolveBridge();
if (bridge)
  createRoot(root).render(
    <StrictMode>
      <CardApp bridge={bridge} />
    </StrictMode>,
  );
