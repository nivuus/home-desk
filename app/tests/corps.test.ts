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
import { render } from 'lit';
import { Etat } from '../src/etat';
import { ECRANS } from '../src/ecran';
import type { EntreeSynthese } from '../src/screen-types';
import { rendreCorps, ligneSynthese } from '../src/rendu/corps';
import { ev } from './corps-aides';

/** Construit un état qui satisfait la condition d'une entrée déclarée, sans rien savoir de son
 *  domaine ni de son sens — seulement de `operateur`/`valeur`. Prend l'entrée entière (pas
 *  `operateur`/`valeur` séparés) pour que la corrélation imposée par l'union discriminée de
 *  `EntreeSynthese` (voir `ecran.ts`, ronde de correction 2) reste visible ici aussi : dans la
 *  branche `<`/`>`, TypeScript garantit que `entree.valeur` est un `number`, sans `typeof`.
 *
 *  Ronde de correction 2, angle mort n°1 : l'ancienne version calculait toujours `valeur + 1`
 *  pour tout ce qui n'était pas `<`, y compris `==` — une égalité numérique future
 *  (`{ operateur: '==', valeur: 1 }`) aurait donc reçu un déclencheur qui ne l'égale jamais,
 *  faisant rougir le test à tort sur du code par ailleurs correct. `==` numérique rend
 *  maintenant très exactement `valeur`. */
function declencheur(entree: EntreeSynthese): string {
  if (entree.operateur === '<') return String(entree.valeur - 1);
  if (entree.operateur === '>') return String(entree.valeur + 1);
  if (typeof entree.valeur === 'number') {
    return entree.operateur === '!=' ? String(entree.valeur + 1) : String(entree.valeur);
  }
  return entree.operateur === '!=' ? `${entree.valeur}-autre-etat` : String(entree.valeur);
}

// Ronde de correction 2, angle mort n°2 : `<`/`>` sur une `valeur` textuelle (le seuil entre
// guillemets) ne provoquait auparavant aucune erreur — `estEcart` retombait silencieusement sur
// une égalité stricte, et `declencheur` empruntait la même bifurcation, donc le test s'auto-
// satisfaisait sans jamais rien détecter. Fermé par le typage plutôt que par un test (demande
// explicite du coordinateur : « le typage est préférable s'il peut le faire, parce qu'il agit
// avant même l'exécution ») : l'union discriminée de `EntreeSynthese` n'accepte `valeur: number`
// que pour `<`/`>`. `@ts-expect-error` transforme ça en garde-fou vérifié par `npx tsc --noEmit`
// (donc par `npm run build`, qui type-vérifie aussi les tests) : si ce littéral redevenait valide
// un jour — type relâché par erreur — la directive elle-même deviendrait « inutilisée » et ferait
// échouer la compilation.
// @ts-expect-error : `<` exige `valeur: number` ; une chaîne n'est pas assignable ici.
const _operateurIncoherent: EntreeSynthese = { entite: 'sensor.x', operateur: '<', valeur: '35', texte: 't' };
void _operateurIncoherent;


describe('smoke rendreCorps', () => {
  it('colore la commande chauffage quand climate.radiateur est en chauffe (heat), pas seulement on', () => {
    const etat = new Etat();
    etat.appliquer(ev('climate.radiateur', 'heat'));
    etat.appliquer(ev('light.lumiere_salon', 'off'));
    const div = document.createElement('div');
    render(rendreCorps(etat, ECRANS.salon), div);
    const commandes = Array.from(div.querySelectorAll('.commande'));
    expect(commandes).toHaveLength(2);
    const chauffage = commandes.find((c) => c.textContent?.includes('Chauffage'))!;
    expect(chauffage.className).toContain('actif');
    expect(chauffage.textContent).toContain('Chauffe');
    const lumieres = commandes.find((c) => c.textContent?.includes('Lumières'))!;
    expect(lumieres.className).not.toContain('actif');
  });

  it('ne colore pas le chauffage quand climate.radiateur est off', () => {
    const etat = new Etat();
    etat.appliquer(ev('climate.radiateur', 'off'));
    etat.appliquer(ev('light.lumiere_salon', 'on'));
    const div = document.createElement('div');
    render(rendreCorps(etat, ECRANS.salon), div);
    const commandes = Array.from(div.querySelectorAll('.commande'));
    const chauffage = commandes.find((c) => c.textContent?.includes('Chauffage'))!;
    expect(chauffage.className).not.toContain('actif');
    expect(chauffage.textContent).toContain('Éteint');
  });

  it('masque une commande dont l entité est unavailable, sans lever', () => {
    const etat = new Etat();
    etat.appliquer(ev('climate.radiateur', 'unavailable'));
    etat.appliquer(ev('light.lumiere_salon', 'on'));
    const div = document.createElement('div');
    expect(() => render(
      rendreCorps(etat, ECRANS.salon), div,
    )).not.toThrow();
    const commandes = Array.from(div.querySelectorAll('.commande'));
    expect(commandes).toHaveLength(1);   // seule light.lumiere_salon reste
  });

  // 2026-11-06 — the tile carries again a motion state, for another reader: the engine swaps the
  // whole tile when what it SHOWS of its state changes (colour, label, gauge, height), so these
  // never change one after the other. `.commande[data-mvt^="tuile:"]`: the first `tuile:` in
  // document order is an ambience tile, which carries no state.
  it('une tuile de commande porte tout ce qu\'elle montre de son état, et en change avec lui', () => {
    const lire = (etatLampe: string) => {
      const etat = new Etat();
      etat.appliquer(ev('light.lumiere_salon', etatLampe));
      const div = document.createElement('div');
      render(rendreCorps(etat, ECRANS.salon), div);
      const tuile = div.querySelector(
        '.commande[data-mvt="tuile:light.lumiere_salon"]') as HTMLElement;
      return { etat: tuile.dataset.mvtEtat, libelle: tuile.querySelector('.s')!.textContent! };
    };
    const allumee = lire('on');
    const eteinte = lire('off');
    expect(allumee.etat).toContain(allumee.libelle);
    expect(eteinte.etat).toContain(eteinte.libelle);
    expect(allumee.etat).not.toBe(eteinte.etat);
  });

  it('ligneSynthese reste permanente (texte non vide) même sans aucune entité', () => {
    const etat = new Etat();
    const s = ligneSynthese(etat, ECRANS.salon.synthese);
    expect(s.texte.length).toBeGreaterThan(0);
    expect(s.ecarts).toEqual([]);
  });

  it('ligneSynthese detecte les ecarts, y compris le rideau (ronde 1 : etait silencieux)', () => {
    const etat = new Etat();
    etat.appliquer(ev('lock.aqara_smart_lock_u200_lite', 'unlocked'));
    etat.appliquer(ev('cover.rideau_salon', 'open'));
    etat.appliquer(ev('sensor.peugeot_e208_batterie_niveau', '12'));
    etat.appliquer(ev('todo.maintenance', '2'));
    const s = ligneSynthese(etat, ECRANS.salon.synthese);
    expect(s.ecarts).toContain('porte déverrouillée');
    expect(s.ecarts).toContain('rideau ouvert');
    expect(s.ecarts).toContain('voiture à brancher');
    expect(s.ecarts).toContain('2 tâches d\'entretien');
    expect(s.texte).toBe('Tout est fermé —');
  });

  it('bureau : l air pollue produit son propre ecart (ronde 1 : etait silencieux)', () => {
    const etat = new Etat();
    etat.appliquer(ev('sensor.purificateur_air_pm2_5', '42'));
    const s = ligneSynthese(etat, ECRANS.bureau.synthese);
    expect(s.ecarts).toContain('air à surveiller au-delà de 35 µg/m³ de particules fines');
  });

  // Défaut vu à l'écran (tâche 12) : `todo.travail` et `todo.maintenance` partageaient le même
  // texte « {etat} tâches » — indiscernables l'un de l'autre sur le bureau, seul écran qui
  // affiche les deux à la fois — et l'accord ne suivait jamais le nombre (« 1 tâches »). Les deux
  // angles morts, prouvés séparément : le sujet distingue les deux compteurs, l'accord suit `n`.
  it('bureau : todo.travail et todo.maintenance restent distinguables l un de l autre', () => {
    const etat = new Etat();
    etat.appliquer(ev('todo.travail', '4'));
    etat.appliquer(ev('todo.maintenance', '3'));
    const s = ligneSynthese(etat, ECRANS.bureau.synthese);
    expect(s.ecarts).toContain('4 tâches de travail');
    expect(s.ecarts).toContain('3 tâches d\'entretien');
  });

  it('le marqueur {s} accorde correctement le singulier et le pluriel', () => {
    const singulier = new Etat();
    singulier.appliquer(ev('todo.maintenance', '1'));
    expect(ligneSynthese(singulier, ECRANS.salon.synthese).ecarts).toContain('1 tâche d\'entretien');
    expect(ligneSynthese(singulier, ECRANS.salon.synthese).ecarts).not.toContain('1 tâches d\'entretien');

    const pluriel = new Etat();
    pluriel.appliquer(ev('todo.maintenance', '4'));
    expect(ligneSynthese(pluriel, ECRANS.salon.synthese).ecarts).toContain('4 tâches d\'entretien');
  });

  // Tâche 17 : quand le bloc central affiche le DÉTAIL des tâches d'entretien (`rendreEntretien`,
  // `rendu/defaut.ts`, le repli du repas/du rendez-vous), la ligne de synthèse ne doit plus
  // annoncer « 3 tâches d'entretien » — la même donnée deux fois sur la même tablette est
  // interdite par le projet. Même patron exactement que `masquerRdv` (`pastilleBandeau`,
  // `agenda.ts`, tâche 14) : c'est le petit emplacement qui cède, jamais le bloc central.
  it('masquerEntretien retire le seul ecart d entretien de la synthese', () => {
    const etat = new Etat();
    etat.appliquer(ev('todo.travail', '4'));
    etat.appliquer(ev('todo.maintenance', '3'));
    const div = document.createElement('div');
    render(rendreCorps(etat, ECRANS.bureau, undefined, undefined, undefined, true), div);
    const ecart = div.querySelector('.synthese .ecart')!.textContent!;
    expect(ecart).not.toContain('entretien');
    // Contre-épreuve dans le même rendu : le masquage ne coupe pas plus large que sa donnée —
    // `todo.travail` est un AUTRE compteur de tâches, sur la même tablette, et il reste.
    expect(ecart).toContain('4 tâches de travail');
  });

  it('sans masquerEntretien, la synthese garde sa mention d entretien (defaut inchange)', () => {
    const etat = new Etat();
    etat.appliquer(ev('todo.maintenance', '3'));
    const div = document.createElement('div');
    render(rendreCorps(etat, ECRANS.bureau), div);
    expect(div.querySelector('.synthese .ecart')!.textContent).toContain('3 tâches d\'entretien');
  });

  it('cuisine : distributeur et fontaine ont leur propre libelle, pas le "ouvert" generique', () => {
    const etat = new Etat();
    etat.appliquer(ev('binary_sensor.distributeur_de_croquettes_alimentation', 'on'));
    etat.appliquer(ev('binary_sensor.eversweet_3_pro_uvc_niveau_d_eau', 'on'));
    const s = ligneSynthese(etat, ECRANS.cuisine.synthese);
    expect(s.ecarts).toContain('distributeur en défaut');
    expect(s.ecarts).toContain('fontaine à remplir');
    expect(s.ecarts).not.toContain('ouvert');
  });

  // Tâche 18 : un appui sur la ligne de synthèse ouvre la vue « Tâches » — demande explicite du
  // propriétaire (« appuyer dessus pour voir la liste »). Toujours actif, même quand l'écart
  // affiché au moment du contact n'est pas une tâche (ex. « porte déverrouillée » ici) : ce que ce
  // tap ouvre, ce sont les listes todo.* de la pièce, jamais l'écart précis affiché à l'écran.
  it('un appui sur la ligne de synthese ouvre la vue Taches (hash #taches)', () => {
    location.hash = '';
    const etat = new Etat();
    etat.appliquer(ev('lock.aqara_smart_lock_u200_lite', 'unlocked'));   // écart affiché n'est pas une tâche
    const div = document.createElement('div');
    render(rendreCorps(etat, ECRANS.salon), div);

    div.querySelector('.synthese')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    expect(location.hash).toBe('#taches');
  });

  // Ronde de correction 1 (le point le plus important, dixit le coordinateur) : rend
  // structurellement impossible qu'une entrée déclarée dans `ecran.ts` ne soit reconnue par
  // personne. Parcourt les 3 pièces, et pour CHAQUE entrée déclarée, construit un état qui
  // satisfait sa propre condition (`operateur`/`valeur`) — sans connaître ni son domaine ni sa
  // signification — puis vérifie qu'un écart en sort. Une entrée mal câblée (condition
  // inatteignable, faute de frappe sur l'entité) ferait rougir ce test ; une entrée simplement
  // *oubliée* dans `ligneSynthese` ne peut plus exister, puisque la fonction n'a plus de liste
  // de domaines à jour à oublier.
  it('aucune entree declaree dans synthese, sur aucune piece, ne reste muette', () => {
    for (const piece of Object.values(ECRANS)) {
      for (const entree of piece.synthese) {
        const etat = new Etat();
        const etatDeclencheur = declencheur(entree);
        etat.appliquer(ev(entree.entite, etatDeclencheur));
        const s = ligneSynthese(etat, piece.synthese);
        expect(
          s.ecarts.length,
          `${piece.nom} / ${entree.entite} (état déclencheur '${etatDeclencheur}') n'a produit aucun écart`,
        ).toBeGreaterThan(0);
      }
    }
  });

  // Ronde de correction 2, angle mort n°1 (preuve directe, indépendante des 12 entrées réelles
  // de `ecran.ts` — celles-ci n'emploient encore aucune égalité numérique, la tâche suivante en
  // ajoutera). Les 6 combinaisons `operateur` × type de `valeur` structurellement possibles
  // (`<`/`>` sont forcément numériques désormais, `==`/`!=` peuvent être numériques ou textuels).
  it('declencheur() couvre les 6 combinaisons operateur x type de valeur, egalite numerique comprise', () => {
    const echantillon: EntreeSynthese[] = [
      { entite: 'sensor.echantillon_lt', operateur: '<', valeur: 10, texte: 'lt' },
      { entite: 'sensor.echantillon_gt', operateur: '>', valeur: 10, texte: 'gt' },
      { entite: 'sensor.echantillon_eq_num', operateur: '==', valeur: 10, texte: 'eq-num' },
      { entite: 'sensor.echantillon_ne_num', operateur: '!=', valeur: 10, texte: 'ne-num' },
      { entite: 'sensor.echantillon_eq_str', operateur: '==', valeur: 'ouvert', texte: 'eq-str' },
      { entite: 'sensor.echantillon_ne_str', operateur: '!=', valeur: 'ouvert', texte: 'ne-str' },
    ];
    for (const entree of echantillon) {
      const etat = new Etat();
      const etatDeclencheur = declencheur(entree);
      etat.appliquer(ev(entree.entite, etatDeclencheur));
      const s = ligneSynthese(etat, [entree]);
      expect(
        s.ecarts,
        `${entree.entite} (${entree.operateur} ${entree.valeur}, déclencheur '${etatDeclencheur}') n'a pas produit '${entree.texte}'`,
      ).toContain(entree.texte);
    }
  });

  // Tâche 9, correction 1 (coordinateur, 2026-08-02) : s'appelait « ... avec previsions et
  // demain » — `demain` a disparu de la signature de `rendreCorps` (« Demain » est désormais
  // rendu exclusivement par la pastille du bandeau, `agenda.ts` → `pastilleBandeau`, pour ne
  // jamais dupliquer la même donnée sur la même tablette, cf. `rendu/corps.ts`). L'intention
  // originale du test — le corps se rend complètement, sans exception, pour les 3 pièces — reste
  // utile et est conservée.
  // Tâche 14 (2026-08-03) : `prev`/`.heure-prev` ont disparu avec le mode `previsions` —
  // `rendreCorps` ne calcule plus aucun bloc central par défaut lui-même (cf. son docstring), donc
  // ce test n'a plus de prévisions à fournir ni à compter ; l'absence de `.demain` reste vérifiée.
  it('rend le corps complet des 3 pieces sans exception, sans blocCentral', () => {
    for (const piece of Object.values(ECRANS)) {
      const etat = new Etat();
      const div = document.createElement('div');
      expect(() => render(rendreCorps(etat, piece), div)).not.toThrow();
      expect(div.querySelector('.demain')).toBeNull();
    }
  });
});
