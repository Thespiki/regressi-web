// Copie l'aide HTML de Regressi (HelpNDoc, sources/aide-chm) dans public/aide :
// noms de fichiers en minuscules (serveur sensible à la casse), sommaire tiré de toc.hhc.
// Usage : node scripts/importer-aide.mjs <dossier aide-chm>
import fs from 'node:fs';
import path from 'node:path';

const src = process.argv[2];
if (!src) throw new Error('dossier aide-chm attendu');
const dst = path.resolve('public/aide');
fs.rmSync(dst, { recursive: true, force: true });
fs.mkdirSync(dst, { recursive: true });

// pages renommées depuis la rédaction de l'aide
const RENOMMEES = {
  'modele.htm': 'modelisation1.htm', 'derivee.htm': 'deriveeetintegrale.htm', 'fonctionsstat.htm': 'fonctionsstatistiques.htm',
  'fonctionsdate.htm': 'fonctionsdegestiondesdates.htm', 'eulersimul.htm': 'methodedeulersimulation.htm',
  'filenewclavier.htm': 'entreededonneesauclavier.htm',
};
const lien = (s) => s
  // les fichiers d'exemple ne sont pas fournis avec la version web : on garde le texte du lien
  .replace(/<a [^>]*href="[^"]*\.rw3"[^>]*>([\s\S]*?)<\/a>/gi, '$1')
  .replace(/href="([^"#:]+?\.htm)(#[^"]*)?"/gi, (_, f, a) => {
    const h = f.toLowerCase();
    return `href="${RENOMMEES[h] ?? h}${a ?? ''}"`;
  });

function copier(rel) {
  const de = path.join(src, rel);
  for (const e of fs.readdirSync(de, { withFileTypes: true })) {
    const r = path.join(rel, e.name);
    if (e.isDirectory()) {
      fs.mkdirSync(path.join(dst, r.toLowerCase() === r ? r : r), { recursive: true });
      copier(r);
    } else if (/\.htm$/i.test(e.name)) {
      let t = fs.readFileSync(path.join(src, r), 'utf8');
      t = lien(t).replace('<script type="text/javascript" src="js/chmRelative.js"></script>', '');
      fs.writeFileSync(path.join(dst, rel, e.name.toLowerCase()), t);
    } else if (!/\.(hhc|hhk|js)$/i.test(e.name)) {
      fs.copyFileSync(path.join(src, r), path.join(dst, r));
    }
  }
}
copier('');

// Sommaire : listes imbriquées de toc.hhc
const toc = fs.readFileSync(path.join(src, 'toc.hhc'), 'utf8');
let html = '';
const re = /<ul>|<\/ul>|<object type="text\/sitemap">([\s\S]*?)<\/object>/gi;
let m;
while ((m = re.exec(toc))) {
  if (m[0].toLowerCase() === '<ul>') html += '<ul>';
  else if (m[0].toLowerCase() === '</ul>') html += '</ul>';
  else {
    const nom = /name="Name" value="([^"]*)"/i.exec(m[1])?.[1] ?? '';
    const local = /name="Local" value="([^"]*)"/i.exec(m[1])?.[1];
    html += local ? `<li><a href="${local.toLowerCase()}" target="page">${nom}</a></li>` : `<li><b>${nom}</b></li>`;
  }
}
const premier = /name="Local" value="([^"]*)"/i.exec(toc)?.[1]?.toLowerCase() ?? 'general.htm';
fs.writeFileSync(
  path.join(dst, 'index.html'),
  `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<title>Aide de Regressi</title>
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  body { margin: 0; display: flex; height: 100vh; font: 14px system-ui, sans-serif; }
  nav { width: 290px; overflow: auto; background: #f4f4f4; border-right: 1px solid #ccc; padding: 8px 4px; }
  nav h1 { font-size: 16px; margin: 4px 8px 10px; }
  nav ul { list-style: none; margin: 0; padding-left: 14px; }
  nav > ul { padding-left: 4px; }
  nav li { margin: 2px 0; }
  nav a { color: #1d4f91; text-decoration: none; }
  nav a:hover, nav a.actif { text-decoration: underline; font-weight: 600; }
  iframe { flex: 1; border: 0; }
  @media (max-width: 700px) { body { flex-direction: column; } nav { width: auto; height: 35vh; } }
</style>
</head>
<body>
<nav><h1>Aide de Regressi</h1>${html}</nav>
<iframe name="page" src="${premier}"></iframe>
<script>
  const f = document.querySelector('iframe');
  const p = location.hash.slice(1);
  if (/^[a-z0-9_]+\\.htm$/.test(p)) f.src = p;
  document.querySelector('nav').addEventListener('click', (e) => {
    if (e.target.tagName !== 'A') return;
    document.querySelectorAll('nav a.actif').forEach((a) => a.classList.remove('actif'));
    e.target.classList.add('actif');
    history.replaceState(null, '', '#' + e.target.getAttribute('href'));
  });
</script>
</body>
</html>
`,
);
console.log('aide copiée dans', dst);
