import { mount } from 'svelte';
import './app/styles.css';
import App from './app/App.svelte';

const app = mount(App, { target: document.getElementById('app')! });

// Développement uniquement : charger un exemple depuis le disque (tests).
if (import.meta.env.DEV) {
  import('./app/state.svelte').then(({ app: etat }) => {
    (window as any).__chargerExemple = async (chemin: string) => {
      const r = await fetch('/@fs/' + chemin);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      etat.ouvrirOctets(new Uint8Array(await r.arrayBuffer()), chemin.split('/').pop()!);
    };
    (window as any).__app = etat;
  });
}

export default app;

// Version publiée : fonctionnement hors ligne après la première visite.
if (import.meta.env.PROD && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
