<script lang="ts">
  /** Aide → Signaler un bug / Suggérer */
  import { app } from './state.svelte';
  import { EMAIL_CONTACT, envoyerRapport, lienMail, type PieceClient, type RapportClient } from './rapport';

  let { fermer }: { fermer: () => void } = $props();

  let type = $state<'bug' | 'suggestion'>('bug');
  let message = $state('');
  let email = $state('');
  let joindreFichier = $state(false);
  let joindreGraphe = $state(false);
  let envoi = $state(false);
  let erreur = $state('');
  let mailto = $state('');
  const grapheVisible = !!document.querySelector('.mdi canvas');

  async function captureGraphe(): Promise<PieceClient | null> {
    const c = document.querySelector<HTMLCanvasElement>('.mdi canvas');
    if (!c) return null;
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
    return blob ? { nom: 'graphe.png', type: 'image/png', octets: new Uint8Array(await blob.arrayBuffer()) } : null;
  }

  async function envoyer() {
    erreur = '';
    if (message.trim().length < 5) {
      erreur = 'Décrivez le problème ou la suggestion en quelques mots.';
      return;
    }
    envoi = true;
    const pieces: PieceClient[] = [];
    if (joindreFichier && app.doc) {
      const nom = (app.nomFichier || 'sans-titre').replace(/\.rw3$/i, '') + '.rw3';
      pieces.push({ nom, type: 'application/octet-stream', octets: app.octetsAEnregistrer() });
    }
    if (joindreGraphe) {
      const p = await captureGraphe();
      if (p) pieces.push(p);
    }
    if (app.ws?.erreurs.length) {
      const txt = app.ws.erreurs.map((e) => `ligne ${e.ligne + 1} : ${e.message}`).join('\n');
      pieces.push({ nom: 'erreurs-memo.txt', type: 'text/plain', octets: new TextEncoder().encode(txt) });
    }
    const r: RapportClient = { type, message: message.trim(), email: email.trim(), fichier: app.nomFichier, pieces };
    const res = await envoyerRapport(r);
    envoi = false;
    if (res.etat === 'envoye') {
      app.info('Merci ! Votre message a été transmis.');
      fermer();
    } else if (res.etat === 'en-attente') {
      app.info('Pas de connexion : le message sera envoyé automatiquement dès le retour du réseau.');
      fermer();
    } else if (res.etat === 'indisponible') {
      mailto = lienMail(r);
      erreur = `Le service d'envoi n'est pas disponible sur cette version. Vous pouvez écrire à ${EMAIL_CONTACT}.`;
    } else erreur = res.erreur;
  }
</script>

<div class="voile" role="presentation">
  <div class="dialogue rapport" role="dialog" aria-label="Signaler un bug ou suggérer une amélioration">
    <div class="titre">Signaler un bug / Suggérer une amélioration</div>
    <div class="corps">
      <div class="types">
        <label><input type="radio" bind:group={type} value="bug" /> Signaler un bug</label>
        <label><input type="radio" bind:group={type} value="suggestion" /> Suggérer un ajout</label>
      </div>
      <label for="rapport-msg">
        {type === 'bug' ? 'Que faisiez-vous, que s\'est-il passé, et quel résultat attendiez-vous ?' : 'Décrivez la fonction souhaitée :'}
      </label>
      <textarea id="rapport-msg" bind:value={message} rows="8" maxlength="8000"></textarea>
      <label>
        E-mail pour vous répondre (facultatif)
        <input type="email" bind:value={email} maxlength="200" placeholder="prenom.nom@ac-academie.fr" />
      </label>
      <label class:inactif={!app.doc}>
        <input type="checkbox" bind:checked={joindreFichier} disabled={!app.doc} /> Joindre le fichier ouvert {app.nomFichier ? `(${app.nomFichier})` : ''}
      </label>
      <label class:inactif={!grapheVisible}>
        <input type="checkbox" bind:checked={joindreGraphe} disabled={!grapheVisible} /> Joindre une image du graphe
      </label>
      <p class="note">
        Le message est lu par l'équipe du projet. Ne joignez pas de fichier contenant des données personnelles d'élèves.
      </p>
      {#if erreur}
        <p class="err">{erreur} {#if mailto}<a href={mailto}>Ouvrir la messagerie</a>{/if}</p>
      {/if}
    </div>
    <div class="pied">
      <button onclick={envoyer} disabled={envoi}>{envoi ? 'Envoi…' : 'Envoyer'}</button>
      <button onclick={fermer}>Annuler</button>
    </div>
  </div>
</div>

<style>
  .rapport { width: min(560px, 95vw); }
  .types { display: flex; gap: 20px; }
  label { display: flex; flex-direction: column; gap: 2px; }
  label:has(input[type='checkbox']),
  .types label { flex-direction: row; align-items: center; gap: 6px; }
  textarea { resize: vertical; }
  .inactif { color: #888; }
  .note { margin: 0; font-size: 0.9em; color: #555; }
  .err { margin: 0; color: #b00; }
</style>
