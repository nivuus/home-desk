// @vitest-environment jsdom
//
// Non demandé par le brief de la tâche 6 (seul `tests/meteo.test.ts` y figure), ajouté après
// avoir prouvé par le rendu réel (lit + DOM) un défaut que la seule lecture du code verbatim du
// brief ne pouvait pas révéler : `commande.actif` posé sur `etat === 'on'` ne s'allume jamais
// pour `climate.radiateur` (VersatileThermostat, états `heat`/`off` — jamais `on`, vérifié dans
// `ha_sync/entities/climate.json`), ce qui viole la règle « une commande n'est colorée que si
// l'appareil est actif ». Garde-fou de non-régression pour ce correctif et pour la permanence
// de `ligneSynthese`.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Tâche 18 — LE CADRE DOIT AVOIR UNE HAUTEUR DANS LE MOTEUR DES TROIS TABLETTES, PAS DU SEUL
// BUREAU. Relevé en lecture seule sur l'API Fully (`?cmd=deviceInfo`, 2026-08-03) : cuisine et
// salon rendent en Chrome 100, bureau en Chrome 119. Les unités de viewport dynamique (`dvh` et
// consorts) n'existent qu'à partir de Chrome 108 : sur deux écrans sur trois, `#app
// { height: 100dvh }` déclaré SEUL était jeté au parsing, `height` retombait à `auto`, et le
// bouton `.xl { margin-top: auto }` flottait au milieu de l'écran faute d'espace à absorber.
//
// Ce test lit `base.css` (jsdom ne calcule aucune mise en page, cf. les tests de gabarit
// ci-dessus) et se contente de la question qu'un fichier texte peut trancher : après avoir écarté
// tout ce qu'un Chrome 100 jette, `#app` a-t-il ENCORE une hauteur, et cette hauteur est-elle
// réellement résoluble ? Il rougit en une seconde, sans navigateur. La preuve dans un vrai moteur
// de rendu — la mise en page réellement obtenue, dans les DEUX moteurs — est faite par
// `outils/verifier-rendu.mjs` (`autoTestCadre` et la passe « Cadre en moteur SANS `dvh` »), qui
// va jusqu'à vérifier que `.xl` retombe bien au pied de l'écran.
describe('hauteur du cadre #app (tache 18)', () => {
  // Ajoutées à Chrome 108, donc INCONNUES des WebView de la cuisine et du salon : toute
  // déclaration qui en contient une y est invalide, donc inexistante.
  const UNITES_APRES_CHROME_100 = /\d(dvh|dvw|dvmin|dvmax|svh|svw|lvh|lvw)\b/;

  const regleDe = (css: string, selecteur: string) => {
    const m = css.match(new RegExp(`(^|\\})\\s*${selecteur}\\s*\\{([^}]*)\\}`, 'm'));
    if (!m) throw new Error(`règle ${selecteur} introuvable dans base.css`);
    return m[2];
  };
  // La dernière déclaration `height` qui SURVIT au parsing d'un moteur sans `dvh` : la cascade
  // garde la dernière valide, exactement comme le ferait le moteur.
  const hauteurSurvivante = (regle: string) => [...regle.matchAll(/height:\s*([^;]+);/g)]
    .map((m) => m[1].trim())
    .filter((v) => !UNITES_APRES_CHROME_100.test(v))
    .pop();

  it('#app garde une hauteur dans un moteur qui ignore dvh', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/base.css'), 'utf8');
    const hauteur = hauteurSurvivante(regleDe(css, '#app'));
    expect(hauteur, '#app doit déclarer une hauteur sans unité de viewport dynamique, '
      + 'sinon elle retombe à `auto` sur la cuisine et le salon').toBeDefined();
  });

  it('une hauteur de #app en pourcentage est bien resoluble : html et body la portent aussi', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/base.css'), 'utf8');
    const hauteur = hauteurSurvivante(regleDe(css, '#app'));
    if (!hauteur?.endsWith('%')) return;   // un jour en unité absolue : rien à chaîner
    // Un pourcentage se résout contre le bloc conteneur ; si `html`/`body` n'ont pas de hauteur
    // définie, il retombe sur `auto` — le défaut d'origine, à l'identique et tout aussi muet.
    const chaine = hauteurSurvivante(regleDe(css, 'html, body'));
    expect(chaine, 'html, body doivent déclarer `height` pour qu\'un pourcentage sur #app '
      + 'se résolve autrement qu\'en `auto`').toBe('100%');
  });
});
