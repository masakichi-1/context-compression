import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installButtonFeedback } from './ui/feedback';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { App } from './ui/App';
import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/cormorant-garamond/latin-700.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './ui/global.css';

const el = document.getElementById('root');
if (!el) throw new Error('#root not found');
installButtonFeedback();
createRoot(el).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
