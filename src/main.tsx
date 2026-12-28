import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Keep canonical URL and og:url synchronized with the active origin and path.
if (typeof window !== 'undefined' && window.location?.origin) {
  const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
  const canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (canonicalLink) {
    canonicalLink.setAttribute('href', canonicalUrl);
  }
  const ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
  if (ogUrl) {
    ogUrl.setAttribute('content', canonicalUrl);
  }
}

createRoot(document.getElementById('root')!).render(<App />);
