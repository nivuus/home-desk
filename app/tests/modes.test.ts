import { describe, it, expect } from 'vitest';
import { modePrincipal, modulateursActifs, ordreCommandes, CONDITIONS, type ContexteModes, type ModePrincipal } from '../src/modes';
import type { Bouton } from '../src/screen-types';
import { AGENCEMENT_DEFAUT } from '../src/agencement';
import type { CardType } from '../src/stack/types';
import { CALME } from './contextes';

/** Fabrique dérivée de `CALME` : chaque test du mode minuteur ne cite que le(s) champ(s) qu'il
 *  exerce, sans reconstruire un `ContexteModes` complet à la main. Cohabite volontairement avec
 *  les `{ ...CALME, ... }` écrits en clair dans les tests préexistants du fichier (ci-dessous et
 *  dans `ordreCommandes`) : les deux motifs partent de la même base `CALME`, il n'y a donc rien à
 *  réconcilier — seuls les nouveaux tests du mode minuteur passent par `ctx()`. */
const ctx = (overrides: Partial<ContexteModes> = {}): ContexteModes => ({ ...CALME, ...overrides });

/** Quatre commandes anonymes : sert aux tests qui ne comptent QUE le nombre de places rendues
 *  par un mode, sans rien attendre des libellés (aucune n'est épinglée, aucune n'est citée par un
 *  réordonnancement). */
const QUATRE: Bouton[] = [
  { libelle: 'A', icone: 'sofa', entite: 'light.a' },
  { libelle: 'B', icone: 'sofa', entite: 'light.b' },
  { libelle: 'C', icone: 'sofa', entite: 'light.c' },
  { libelle: 'D', icone: 'sofa', entite: 'light.d' },
];

describe('modePrincipal', () => {
  it('rend defaut quand rien ne se passe', () => {
    expect(modePrincipal(CALME)).toBe('defaut');
  });

  it('une alerte prime sur tout le reste', () => {
    expect(modePrincipal({ ...CALME, alerte: true, ecranAllume: true }))
      .toBe('alerte');
  });

  // Card-stack plan, task 6 (2026-10-24): the timer, the recipe, the vacuum, the media and the
  // airing are stack cards (`stack/collect.ts`); they never take the block as a mode again.
  it('a mode that became a card never takes the block', () => {
    for (const sur of [{ minuteurEnCours: true }, { recetteEnCours: true },
      { ecranAllume: true }, { sourceJoue: true },
      { ouvrantOuvertDepuisMs: 11 * 60_000, chauffageEnMarche: true }]) {
      expect(modePrincipal(ctx(sur)), JSON.stringify(sur)).toBe('defaut');
    }
  });
});

/** The airing card (`cards/airing.ts`) reads this condition as it is. */
describe('CONDITIONS.aeration', () => {
  it('ouvrant ouvert depuis plus de 10 min ET chauffage en marche, ou pluie', () => {
    expect(CONDITIONS.aeration(ctx({ ouvrantOuvertDepuisMs: 11 * 60_000, chauffageEnMarche: true }))).toBe(true);
    expect(CONDITIONS.aeration(ctx({ ouvrantOuvertDepuisMs: 11 * 60_000, ilPleut: true }))).toBe(true);
  });

  it('pas d\'aération sous 10 minutes, même avec le chauffage', () => {
    expect(CONDITIONS.aeration(ctx({ ouvrantOuvertDepuisMs: 9 * 60_000, chauffageEnMarche: true }))).toBe(false);
  });

  it('pas d\'aération sur un ouvrant ouvert par beau temps sans chauffage', () => {
    expect(CONDITIONS.aeration(ctx({ ouvrantOuvertDepuisMs: 3 * 3_600_000 }))).toBe(false);
  });
});

describe('sous une carte', () => {
  // Card-stack plan, task 1: a card (264 px) climbs the ladder (`arrangement`,
  // `screen-budget.ts`): reduced synthèse, no Ambiance row, one row of two controls.
  it('affiche deux commandes sous n\'importe quelle carte — la carte gravit l\'échelle', () => {
    const heads: CardType[] = ['minuteur', 'recette', 'aspirateur', 'aeration', 'voiture', 'media', 'cinema'];
    for (const head of heads) expect(ordreCommandes(QUATRE, CALME, head), head).toHaveLength(2);
  });

  it('a place reserved for the timer tile is a control less, never a row more', () => {
    expect(ordreCommandes(QUATRE, CALME, 'media', 1).map((b) => b.libelle)).toEqual(['A']);
    expect(ordreCommandes(QUATRE, CALME, null, 1)).toHaveLength(3);
  });
});

describe('mode voiture', () => {
  it('occupe son propre mode quand la pièce déclare blocDefaut: voiture', () => {
    expect(modePrincipal(ctx({ blocDefaut: 'voiture' }))).toBe('voiture');
  });

  it('retombe sur defaut sans voiture déclarée', () => {
    expect(modePrincipal(ctx({ blocDefaut: undefined }))).toBe('defaut');
  });

  // The cards are above the block now: the car block is the stack's EMPTY state, and only the
  // alert takes its place as a mode.
  it('ne cède qu\'à l\'alerte', () => {
    expect(modePrincipal(ctx({ blocDefaut: 'voiture', alerte: true }))).toBe('alerte');
    expect(modePrincipal(ctx({ blocDefaut: 'voiture', minuteurEnCours: true }))).toBe('voiture');
  });

  // Tâche 10 bis, MESURÉ (tâche 10) : le bloc voiture fait 648 px, 63 px au-delà du budget — plus
  // haut que les prévisions à quatre commandes qu'il remplace. Il rejoint donc `media`/`cinema`
  // à deux commandes, comme tout bloc central plus haut que la normale.
  it('n\'en laisse que deux en mode voiture, comme les modes à bloc haut', () => {
    expect(ordreCommandes(QUATRE, ctx({ blocDefaut: 'voiture' }), null)).toHaveLength(2);
  });

  it('under an alert the car block is not drawn: the small block\'s budget', () => {
    expect(ordreCommandes(QUATRE, ctx({ blocDefaut: 'voiture', alerte: true }), null)).toHaveLength(4);
  });
});

/** 2026-08-29 : le nombre de commandes n'est plus une propriété du seul MODE — il dépend aussi de
 *  ce que la pièce dépense ailleurs. Une pièce qui a renoncé à sa rangée « Ambiance » (le salon
 *  depuis cette date) rend ~100 px au budget : 72 px de tuiles, l'étiquette et la gouttière, soit
 *  très exactement la deuxième rangée de commandes (64 + 10 px). Les modes à bloc central haut
 *  (media/cinema/voiture), seuls à descendre à deux, retrouvent donc leurs quatre places chez
 *  elle — et c'est ce qui permet d'y afficher Lumières, Porte, Rideau et Chauffage en même temps.
 *  2026-10-24: no longer media/cinema, whose redesigned card outgrows that row (see below).
 *
 *  `rangeeAmbiance` est FACULTATIF et vaut « oui » quand il est absent : toutes les suites
 *  existantes (et la cuisine, et le bureau, qui gardent leur rangée) décrivent le même
 *  comportement qu'avant sans une ligne à changer. */
describe('rangeeAmbiance — le budget rendu par la rangée « Ambiance » supprimée', () => {
  // 2026-10-24: `media` and `cinema` left this test. The redesigned media card (264 px,
  // `blocCarte`) costs more than the Ambiance row gives back: their ladder (`arrangement`,
  // `screen-budget.ts`) ends on ONE row with or without the Ambiance row.
  it('sans rangée Ambiance, le bloc haut (voiture) retrouve quatre commandes', () => {
    expect(ordreCommandes(QUATRE, { ...ctx({ blocDefaut: 'voiture' }), rangeeAmbiance: false }, null))
      .toHaveLength(4);
    for (const head of ['media', 'cinema'] as const) {
      expect(ordreCommandes(QUATRE, { ...CALME, rangeeAmbiance: false }, head)).toHaveLength(2);
    }
  });

  it('avec rangée Ambiance (défaut, et champ absent), rien ne change', () => {
    expect(ordreCommandes(QUATRE, CALME, 'media')).toHaveLength(2);
    expect(ordreCommandes(QUATRE, { ...CALME, rangeeAmbiance: true }, 'media')).toHaveLength(2);
  });

  it('ne touche pas aux pièces déjà à quatre ; une carte, elle, paie son coût', () => {
    // Le budget rendu paie une rangée, jamais deux : un bloc à quatre places n'en gagne pas une
    // cinquième.
    expect(ordreCommandes(QUATRE, { ...CALME, rangeeAmbiance: false }, null)).toHaveLength(4);
    expect(ordreCommandes(QUATRE, { ...CALME, rangeeAmbiance: false }, 'minuteur')).toHaveLength(2);
  });
});

// Ronde de correction 1 (relecture, tâche 14) : sorti de `describe('mode voiture')`, où il
// n'avait rien à faire — ce test ne porte pas sur la voiture mais sur repas/agenda.
describe('mode defaut (repas/agenda)', () => {
  // Tâche 14 (2026-08-03) : `'repas'` (cuisine) et `'agenda'` (bureau) partagent le mode
  // `defaut` — seule `'voiture'` a un gabarit assez haut pour mériter son propre mode (cf.
  // `combien`, `screen-budget.ts`). C'est `demarrage.ts`, pas `modePrincipal`, qui choisit ensuite le
  // contenu (repas/agenda/rien) affiché dans ce bloc.
  it('repas et agenda partagent le mode defaut, pas un mode dédié', () => {
    expect(modePrincipal(ctx({ blocDefaut: 'repas' }))).toBe('defaut');
    expect(modePrincipal(ctx({ blocDefaut: 'agenda' }))).toBe('defaut');
  });
});

describe('modulateursActifs', () => {
  it('n\'en rend aucun au calme', () => {
    expect(modulateursActifs(CALME)).toEqual([]);
  });

  it('chaleur au-delà de 28 degrés et soleil levé', () => {
    expect(modulateursActifs({ ...CALME, temperatureExterieure: 29 })).toEqual(['chaleur']);
  });

  it('pas de chaleur à 29 degrés si le soleil est couché', () => {
    expect(modulateursActifs({ ...CALME, temperatureExterieure: 29, soleilLeve: false })).toEqual([]);
  });

  it('pas de chaleur à exactement 28 degrés — le seuil est strict', () => {
    expect(modulateursActifs({ ...CALME, temperatureExterieure: 28 })).toEqual([]);
  });

  it('cumule invités et chaleur', () => {
    const m = modulateursActifs({ ...CALME, modeInvites: true, temperatureExterieure: 35 });
    expect(m.sort()).toEqual(['chaleur', 'invites']);
  });
});

describe('modePrincipal — la hierarchie devient une liste', () => {
  /** The block modes, each with a context that triggers it alone, from the first to the last of
   *  the default list. The other six became stack cards (task 6). */
  const DECLENCHEURS: [string, Partial<ContexteModes>][] = [
    ['alerte', { alerte: true }],
    ['voiture', { blocDefaut: 'voiture' }],
    ['defaut', {}],
  ];

  it('chaque mode se declenche seul sur son contexte', () => {
    for (const [mode, sur] of DECLENCHEURS) {
      expect(modePrincipal(ctx(sur)), mode).toBe(mode);
    }
  });

  it('la priorite est celle de la liste : un contexte qui declenche TOUT rend le premier', () => {
    const tout = ctx(Object.assign({}, ...DECLENCHEURS.map(([, s]) => s)));
    expect(modePrincipal(tout)).toBe('alerte');
  });

  it('un mode absent de la liste ne se declenche jamais, meme si sa condition est vraie', () => {
    const sansAlerte = AGENCEMENT_DEFAUT.modes.filter((m) => m !== 'alerte');
    expect(modePrincipal(ctx({ alerte: true, modes: sansAlerte }))).toBe('defaut');
  });

  it('l ordre declare prime sur l ordre par defaut', () => {
    const inverse: ModePrincipal[] = ['voiture', 'alerte', 'defaut'];
    expect(modePrincipal(ctx({ alerte: true, blocDefaut: 'voiture', modes: inverse }))).toBe('voiture');
  });

  it('CONDITIONS covers every mode but menage, which only orders the vacuum card', () => {
    expect(Object.keys(CONDITIONS).sort()).toEqual(AGENCEMENT_DEFAUT.modes.filter((m) => m !== 'menage').sort());
  });
});
