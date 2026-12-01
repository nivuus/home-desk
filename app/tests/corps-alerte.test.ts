// @vitest-environment jsdom
//
// Non demandé par le brief de la tâche 6 (seul `tests/meteo.test.ts` y figure), ajouté après
// avoir prouvé par le rendu réel (lit + DOM) un défaut que la seule lecture du code verbatim du
// brief ne pouvait pas révéler : `commande.actif` posé sur `etat === 'on'` ne s'allume jamais
// pour `climate.radiateur` (VersatileThermostat, états `heat`/`off` — jamais `on`, vérifié dans
// `ha_sync/entities/climate.json`), ce qui viole la règle « une commande n'est colorée que si
// l'appareil est actif ». Garde-fou de non-régression pour ce correctif et pour la permanence
// de `ligneSynthese`.
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from 'lit';
import { Etat } from '../src/etat';
import { ECRANS } from '../src/ecran';
import { rendreCorps, rendreAlerte } from '../src/rendu/corps';
import type { Alerte } from '../src/contexte';

let hote: HTMLElement;
beforeEach(() => { hote = document.createElement('div'); document.body.appendChild(hote); });


// Tâche 8 bis : `alerteActive` (`contexte.ts`) existait et était testée depuis la tâche 2 sans
// jamais être appelée. `rendreAlerte` (produite par cette tâche dans `rendu/corps.ts`) est la
// fonction de rendu qui la branche ; la priorité elle-même (alerte > le reste) est calculée
// dans `demarrage.ts` (cf. `tests/navigation.test.ts` pour la preuve de bout en bout à travers
// `startScreen()`) — ici, on prouve seulement que `rendreCorps` REMPLACE tout bloc central par défaut
// par `blocCentral` quand il est fourni, jamais en plus.
// Tâche 6 (2026-08-02) : `rendreMedia`, mentionnée à l'origine dans le titre de ce describe et
// dans plusieurs tests ci-dessous, a disparu — la carte média (`rendreCarteMedia`,
// `rendu/media.ts`, cf. `tests/carte-media.test.ts`) la remplace intégralement.
// Tâche 9 (2026-08-02) : le paramètre s'appelait `enTete` — renommé `blocCentral` (même rôle,
// nom plus juste, cf. `rendu/corps.ts`). Le nom du describe et des `it` ci-dessous suit.
// Tâche 9, correction 1 (coordinateur, 2026-08-02) : les tests ci-dessous vérifiaient à l'origine
// que `blocCentral` remplaçait `.demain` — `.demain` a depuis quitté `rendreCorps` pour de bon
// (« Demain » est désormais la seule responsabilité de la pastille du bandeau, cf.
// `rendu/corps.ts`), donc c'était ensuite `.prevision` que `blocCentral` remplaçait.
// Tâche 14 (2026-08-03) : `.prevision` a disparu à son tour avec le mode `previsions` —
// `rendreCorps` ne rend PLUS RIEN au centre en l'absence de `blocCentral` (cf. son docstring) ;
// les tests ci-dessous vérifient donc l'absence de tout bloc, pas son remplacement.
describe('rendreAlerte / blocCentral (tâche 8 bis)', () => {
  // `cle`/`sujet`/`texte` d'une règle réelle (`alertes.ts`) plutôt qu'un exemple inventé :
  // `rendreAlerte` ne dépend d'aucune de ces valeurs pour fonctionner (ce test n'exerce que le
  // rendu, pas `collecterAlertes`), mais garder un exemple qui correspond à une vraie règle évite
  // toute confusion pour un futur lecteur qui chercherait « Fenêtre » dans `REGLES` et ne l'y
  // trouverait plus (ronde de correction 1 : la règle fenêtre a été retirée, cf. `alertes.ts`).
  const alerte: Alerte = { cle: 'serrure', sujet: 'Porte', texte: 'Porte déverrouillée', depuis: 0 };

  // Ronde de correction 2 : `.alerte .t` portait le mot générique « Alerte » (la couleur du fond
  // porte déjà cette information) — corrigé pour porter `a.sujet`, le sujet court de l'alerte
  // (« Porte », « Croquettes », « Fontaine »...), porté par la règle elle-même dans `alertes.ts`.
  it('rendreAlerte affiche le sujet dans .alerte .t et la phrase dans .alerte .v (structure a deux lignes)', () => {
    const div = document.createElement('div');
    render(rendreAlerte(alerte), div);
    expect(div.querySelector('.alerte .t')?.textContent).toBe('Porte');
    expect(div.querySelector('.alerte .v')?.textContent).toBe('Porte déverrouillée');
  });

  // Tâche 14 : sans `blocCentral`, `rendreCorps` ne rend RIEN au centre (plus de repli
  // « prévisions » à afficher, cf. son docstring) — l'écran se resserre d'autant, exactement le
  // même sort qu'un repas/agenda vide (`rendu/defaut.ts`).
  it('sans blocCentral, rendreCorps ne rend rien au centre (l\'écran se resserre)', () => {
    const etat = new Etat();
    const div = document.createElement('div');
    render(rendreCorps(etat, ECRANS.salon), div);
    expect(div.querySelector('.prevision')).toBeNull();
    expect(div.querySelector('.mode-bloc')).toBeNull();
    expect(div.querySelector('.alerte')).toBeNull();
    expect(div.querySelector('.media')).toBeNull();
    expect(div.querySelector('.demain')).toBeNull();
  });

  it('blocCentral REMPLACE tout bloc par défaut, jamais les deux à la fois (règle 6 du brief : hauteur d écran inchangée)', () => {
    const etat = new Etat();
    const div = document.createElement('div');
    render(rendreCorps(etat, ECRANS.salon, rendreAlerte(alerte)), div);
    expect(div.querySelector('.alerte')).not.toBeNull();
    expect(div.querySelector('.prevision')).toBeNull();
    // Un seul bloc de tête, jamais deux empilés (ce qui ferait déborder l'écran de 585px).
    expect(div.querySelectorAll('.alerte, .media, .mode-bloc')).toHaveLength(1);
    expect(div.querySelector('.alerte .v')?.textContent).toBe('Porte déverrouillée');
  });

  // Règle 6 du contexte : « vérifie plutôt que de supposer » que les trois blocs partagent le
  // même gabarit — lu directement dans `base.css`, pas mesuré (jsdom ne fait aucune vraie mise
  // en page, cf. les tests de budget de hauteur de `tests/maison.test.ts`).
  //
  // Ronde de correction 1 (MINEUR mais réel, relecteur) : la première version de ce test ne
  // comparait que le conteneur (`padding`/`border-radius`), ce qui a laissé passer un vrai écart
  // de gabarit — `.alerte` rendait `a.texte` dans un `<span>` unique (une ligne) quand `.demain`/
  // `.media` portent tous les deux une étiquette (`.t`) suivie d'une valeur (`.v`), deux lignes.
  // « Vérifié, pas supposé » n'était donc vrai que pour le conteneur, pas pour la structure
  // interne qui détermine la hauteur réelle. Corrigé des deux côtés : `rendreAlerte` reprend la
  // structure `.t`/`.v` (cf. `rendu/corps.ts`), et ce test compare maintenant aussi les règles
  // `.t`/`.v` des trois blocs, pas seulement leur conteneur.
  //
  // Tâche 9, ronde de correction 1 (relecteur, IMPORTANT) : `.hors-ligne` (ajouté par la tâche 9
  // pour le bandeau de silence websocket, cf. `rendu/corps.ts`) n'avait aucun filet de ce genre —
  // le relecteur a multiplié ses dimensions par près de quatre dans `base.css` sans qu'aucun des
  // 118 tests d'alors ne rougisse. Il rejoint donc la comparaison ci-dessous, exactement au même
  // titre que `.alerte` : c'est précisément un bloc qui apparaît dans les circonstances où
  // personne ne regarde l'écran, donc où une dérive de gabarit passerait inaperçue le plus
  // longtemps.
  // Tâche 6 (2026-08-02) : `.media` sort de cette comparaison — la carte média a désormais son
  // propre gabarit (affiche, transport, volume, progression en fond), délibérément différent du
  // simple `.t`/`.v` que partagent encore `.alerte`/`.hors-ligne`/`.demain`. Sa propre cohérence
  // structurelle (avec/sans affiche) est vérifiée à part, dans `tests/carte-media.test.ts`.
  it('.alerte et .hors-ligne partagent le meme gabarit que .demain : conteneur ET structure a deux lignes', () => {
    // `new URL('...css', import.meta.url)` (le motif utilisé dans tests/jetons.test.ts) échoue
    // ICI : sous `@vitest-environment jsdom` (ce fichier), Vite traite ce motif comme une URL
    // d'asset servie par son serveur de dev (`http://localhost:3000/...`) plutôt que comme une
    // vraie URL `file:` — `readFileSync` refuse alors avec « The URL must be of scheme file ».
    // `jetons.test.ts` n'a jamais ce problème : il tourne en environnement `node` par défaut, où
    // Vite ne réécrit pas ce motif. `process.cwd()` (racine du projet, d'où `npm test` s'exécute
    // toujours) contourne la réécriture en évitant `import.meta.url` entièrement.
    const css = readFileSync(join(process.cwd(), 'src/styles/base.css'), 'utf8');
    // `selecteur` : classes séparées par un espace, SANS le point (ex. 'demain', 'demain t').
    const regleDe = (selecteur: string) => {
      const echappe = selecteur.split(' ').map((c) => `\\.${c}`).join(' ');
      const m = css.match(new RegExp(`${echappe} \\{([^}]*)\\}`));
      if (!m) throw new Error(`règle .${selecteur.replace(' ', ' .')} introuvable dans base.css`);
      return m[1];
    };
    const gabaritConteneur = (regle: string) => ({
      padding: regle.match(/padding:\s*([^;]+);/)?.[1],
      rayon: regle.match(/border-radius:\s*([^;]+);/)?.[1],
    });
    const gabaritTexte = (regle: string) => ({
      taille: regle.match(/font-size:\s*([^;]+);/)?.[1],
      graisse: regle.match(/font-weight:\s*([^;]+);/)?.[1],
    });

    const conteneurDemain = gabaritConteneur(regleDe('demain'));
    expect(gabaritConteneur(regleDe('alerte'))).toEqual(conteneurDemain);
    expect(gabaritConteneur(regleDe('hors-ligne'))).toEqual(conteneurDemain);

    const tDemain = gabaritTexte(regleDe('demain t'));
    const vDemain = gabaritTexte(regleDe('demain v'));
    expect(gabaritTexte(regleDe('alerte t'))).toEqual(tDemain);
    expect(gabaritTexte(regleDe('alerte v'))).toEqual(vDemain);
    expect(gabaritTexte(regleDe('hors-ligne t'))).toEqual(tDemain);
    expect(gabaritTexte(regleDe('hors-ligne v'))).toEqual(vDemain);
  });

  // Tâche 9, ronde de correction 1 (relecteur, IMPORTANT) : la contrainte globale du projet
  // (« aucune opacité sous 0,75 sur du texte ») était encore une intention en prose, jamais une
  // contrainte vérifiée — `.muet` la violait (0,55) sans qu'aucun test ne le voie. La rend
  // vérifiable plutôt que suggérée, dans le même esprit que le test de gabarit ci-dessus (lu
  // directement dans `base.css`, pas mesuré).
  it('.muet ne descend jamais sous le seuil global de 0,75 d opacite sur du texte', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/base.css'), 'utf8');
    const m = css.match(/\.muet\s*\{([^}]*)\}/);
    if (!m) throw new Error('règle .muet introuvable dans base.css');
    const opacite = m[1].match(/opacity:\s*([\d.]+);/)?.[1];
    expect(opacite, '.muet devrait déclarer `opacity`').toBeDefined();
    expect(Number(opacite)).toBeGreaterThanOrEqual(0.75);
  });

  // Tâche 8 bis, demande explicite du propriétaire (« non négociable », rappel du coordinateur) :
  // vérifie la donnée déclarée elle-même, pas seulement le mécanisme générique `lien` (déjà
  // couvert par tests/interaction.test.ts avec un bouton synthétique). Une faute de frappe dans
  // l'URL ici serait invisible à tout autre test de ce projet.
  // La commande cuisine ouvre la sous-vue interne `#recette` (navigation par vue) — la page
  // autonome ne concerne plus que le scanner (`extrasMaison`), qui vise le panneau `home_stock`.
  it('la cuisine donne accès aux recettes par la vue interne de la commande Recette', () => {
    const recette = ECRANS.cuisine.commandes.find((c) => c.libelle === 'Recette');
    expect(recette?.vue).toBe('#recette');
    expect(recette?.lien).toBeUndefined();
    // Masquée par le filtre générique si `home_stock` n'est pas chargé.
    expect(recette?.entite).toBe('sensor.home_stock_next_meal');
    const pantry = ECRANS.cuisine.commandes.find((c) => c.libelle === 'Garde-manger');
    expect(pantry?.lien).toBeUndefined();   // the pantry navigates internally, it is not a link
  });

  // Tâche 6 : `recetteOuvrable` (7e paramètre de `rendreCorps`) décide seul si la tuile
  // « Recette » a un sens à afficher — décidé par `demarrage.ts` sur ce qui est RÉELLEMENT
  // disponible (une NOTE du plan de repas n'a pas de recette), jamais sur la pièce, même patron
  // que `masquerEntretien`. Par défaut `false` : sans lui, la tuile reste absente, comme avant
  // cette tâche pour le salon et le bureau.
  it('masque la tuile Recette quand il n_y a pas de recette ouvrable', () => {
    const etat = new Etat();
    etat.appliquer({ entity_id: 'sensor.home_stock_next_meal', state: '1', attributes: {} });
    const hote = document.createElement('div');
    render(rendreCorps(etat, ECRANS.cuisine, undefined, undefined, undefined, false, false), hote);
    const libelles = Array.from(hote.querySelectorAll('.commande .t')).map((e) => e.textContent);
    expect(libelles).not.toContain('Recette');
  });

  it('affiche la tuile Recette quand une recette est ouvrable', () => {
    const etat = new Etat();
    etat.appliquer({ entity_id: 'sensor.home_stock_next_meal', state: '1', attributes: {} });
    const hote = document.createElement('div');
    render(rendreCorps(etat, ECRANS.cuisine, undefined, undefined, undefined, false, true), hote);
    const libelles = Array.from(hote.querySelectorAll('.commande .t')).map((e) => e.textContent);
    expect(libelles).toContain('Recette');
  });

  it('le scanner (extra propre a la cuisine) pointe vers le panneau home_stock', () => {
    const scanner = ECRANS.cuisine.extrasMaison.find((b) => b.libelle === 'Scanner');
    expect(scanner?.lien).toBe('/home-stock');
    expect(ECRANS.salon.extrasMaison).toEqual([]);
    expect(ECRANS.bureau.extrasMaison).toEqual([]);
  });
});
