// @vitest-environment jsdom
//
// Seul fichier de test qui a besoin d'un vrai DOM : `startScreen()` appelle `render()` (lit) sur
// un élément et bascule des classes CSS dessus. Le reste de la suite tourne en environnement
// `node` (par défaut), plus rapide — ce docblock ne change l'environnement que pour ce fichier.
import { describe, it, expect, vi } from 'vitest';
import { startScreen } from '../src/demarrage';
// Tâche 12 : le double de connexion, les stockages et la pièce vide vivent désormais dans
// `tests/aides.ts`, partagés avec `tests/orchestration.test.ts` — déplacés sans une ligne de
// changement, cette suite doit rester verte à l'identique.
import { ecranVide as piece, stockageAvecSession, stockageSansSession, vider } from './aides';


describe('startScreen — la coquille résout l écran avant de déléguer', () => {
  // ⚠️ `ecranVide` est une CONSTANTE (`app/tests/aides.ts:14`), importée ici sous le nom
  // `piece`, pas une fabrique. On en dérive un écran nommé plutôt que de l'appeler.
  const ecranDeNom = (nom: string) => ({ ...piece, nom });

  function deps(sur: Record<string, unknown> = {}) {
    return {
      stockage: stockageAvecSession,
      createConnection: () => ({
        connecter: () => Promise.resolve(),
        prete: () => Promise.resolve(),
        followEntities: () => {}, surChangement: () => {}, surSilence: () => {},
        appelerService: vi.fn(), listerTaches: vi.fn(), envoyerCommande: vi.fn(),
        abonner: () => {},
      }),
      intervalFn: vi.fn() as any,
      minuteurFn: vi.fn() as any,
      maintenant: () => new Date(2026, 7, 1, 14, 0),
      // The bare `envoyerCommande` double answers nothing: without this, the house list would come
      // back corrupt and the body would never mount behind the screen these tests resolve.
      loadHouse: async () => ({ ok: true as const, value: { sources: [], appareils: [] } }),
      loadLanguage: async () => ({ ok: true as const, value: { language: 'fr' } }),
      ...sur,
    };
  }

  it('affiche l écran d attente AVANT que la configuration arrive', async () => {
    // Décision 10 : écran d'attente franc, pas de cache local. Il faut donc qu'il soit peint
    // avant l'aller-retour, pas après.
    const racine = document.createElement('div');
    let vuPendantLeChargement = '';
    await startScreen(racine, 'Cuisine', deps({
      chargerEcran: async () => {
        vuPendantLeChargement = racine.textContent!.replace(/\s+/g, ' ').trim();
        return { ok: true as const, value: ecranDeNom('Cuisine') };
      },
    }));
    expect(vuPendantLeChargement).toBe(
      'Cuisine Chargement de la configuration depuis Home Assistant…');
  });

  it('demande l écran par SON NOM, tel quel', async () => {
    const chargerEcran = vi.fn(async () => ({ ok: true as const, value: ecranDeNom('Salon') }));
    await startScreen(document.createElement('div'), 'Salon', deps({ chargerEcran }));
    expect(chargerEcran).toHaveBeenCalledWith(expect.anything(), 'Salon');
  });

  it('ne demande RIEN et propose la liste quand le nom est vide', async () => {
    // Première dégradation : `?ecran=` absent. Demander un écran nommé « » serait un
    // aller-retour dont on connaît déjà la réponse.
    const chargerEcran = vi.fn();
    const racine = document.createElement('div');
    await startScreen(racine, '', deps({
      chargerEcran,
      listerEcrans: async () => ({ ok: true as const, value: [{ nom: 'Salon', titre: 'Salon' }] }),
    }));
    expect(chargerEcran).not.toHaveBeenCalled();
    expect(racine.querySelector('a')!.getAttribute('href')).toBe('?ecran=Salon');
  });

  it('propose la liste quand l écran demandé est introuvable', async () => {
    const racine = document.createElement('div');
    await startScreen(racine, 'Grenier', deps({
      chargerEcran: async () => ({ ok: false as const, panne: 'introuvable' as const }),
      listerEcrans: async () => ({
        ok: true as const,
        value: [{ nom: 'Salon', titre: 'Salon' }, { nom: 'Cuisine', titre: 'Cuisine' }],
      }),
    }));
    // Décor à DEUX écrans (leçon 3) : avec un seul, une implémentation qui n'en rendrait
    // qu'un passerait.
    expect(Array.from(racine.querySelectorAll('a')).map((a) => a.getAttribute('href')))
      .toEqual(['?ecran=Salon', '?ecran=Cuisine']);
  });

  it('dit « aucun écran configuré » quand HA répond une liste vide', async () => {
    const racine = document.createElement('div');
    await startScreen(racine, '', deps({
      listerEcrans: async () => ({ ok: true as const, value: [] }),
    }));
    expect(racine.textContent).toMatch(/Aucun écran configuré/);
    expect(racine.textContent).not.toMatch(/réseau/);
  });

  it('affiche l écran de CHAQUE panne, et ne retente pas celles qui exigent un humain', async () => {
    for (const [panne, motif] of [
      // `\s+` et non un simple espace : `versionRefusee()` (rendu/repli.ts) coupe sa phrase entre
      // « autre » et « version » sur deux lignes du template littéral ; `textContent` en jsdom
      // garde le saut de ligne et l'indentation tels quels, sans les collapser comme un navigateur
      // le ferait visuellement.
      ['version', /autre\s+version de l'intégration/],
      ['corrompu', /ne respecte plus le contrat/],
      ['integrationAbsente', /n'est pas installée/],
    ] as const) {
      const racine = document.createElement('div');
      const minuteurFn = vi.fn();
      await startScreen(racine, 'Salon', deps({
        chargerEcran: async () => ({ ok: false as const, panne }),
        minuteurFn: minuteurFn as any,
      }));
      expect(racine.textContent).toMatch(motif);
      // Retenter une configuration illisible en boucle n'a jamais rien réparé : ces trois
      // pannes attendent un geste humain, et l'écran le nomme.
      expect(minuteurFn).not.toHaveBeenCalled();
    }
  });

  it('retente en repli exponentiel sur une panne réseau, et finit par afficher l écran', async () => {
    let appels = 0;
    const rappels: (() => void)[] = [];
    const minuteurFn = vi.fn((fn: () => void, _ms: number) => { rappels.push(fn); return 1 as any; });
    const racine = document.createElement('div');
    await startScreen(racine, 'Salon', deps({
      minuteurFn: minuteurFn as any,
      chargerEcran: async () => (++appels < 3
        ? { ok: false as const, panne: 'reseau' as const }
        : { ok: true as const, value: ecranDeNom('Salon') }),
    }));
    expect(racine.textContent).toMatch(/Connexion impossible/);
    expect(minuteurFn.mock.calls[0][1]).toBe(1000);

    await rappels[0]!();
    expect(minuteurFn.mock.calls[1][1]).toBe(2000);
    await rappels[1]!();
    expect(racine.textContent).not.toMatch(/Connexion impossible/);
  });

  it('affiche l écran de session AVANT tout aller-retour réseau', async () => {
    const chargerEcran = vi.fn();
    const racine = document.createElement('div');
    await startScreen(racine, 'Salon', deps({ stockage: stockageSansSession, chargerEcran }));
    expect(racine.textContent).toMatch(/Ouvre Home Assistant/);
    expect(chargerEcran).not.toHaveBeenCalled();
  });

  it('ne crée qu UNE SEULE connexion pour la résolution ET pour le corps', async () => {
    // Une seconde instance de `Connexion` poserait un second `setInterval` de surveillance du
    // silence, fermé sur une instance abandonnée — la fuite que la ronde de correction 2 a
    // fermée, rouverte par la coquille.
    const createConnection = vi.fn(() => ({
      connecter: () => Promise.resolve(), prete: () => Promise.resolve(),
      followEntities: () => {}, surChangement: () => {}, surSilence: () => {},
      appelerService: vi.fn(), listerTaches: vi.fn(), envoyerCommande: vi.fn(),
      abonner: () => {},
    }));
    await startScreen(document.createElement('div'), 'Salon', deps({
      createConnection,
      chargerEcran: async () => ({ ok: true as const, value: ecranDeNom('Salon') }),
    }));
    expect(createConnection).toHaveBeenCalledTimes(1);
  });

  // Relecture finale (défaut Important, trouvé par mutation) : retirer `await cx.prete();` en
  // tête de `tenterChargement()` fait passer la suite complète sans un souffle. C'est exactement
  // la propriété pour laquelle `prete()` existe (tâche 1) : sans elle, la toute première commande
  // websocket de l'application (`chargerEcran`) partirait sur une socket encore en CONNECTING.
  // Le double ci-dessous rend une promesse de `prete()` CONTRÔLÉE par le test, pour observer
  // l'ordre plutôt que de le supposer.
  it('attend prete() avant tout échange avec Home Assistant', async () => {
    let resoudrePrete: () => void = () => {};
    const pretePromesse = new Promise<void>((r) => { resoudrePrete = r; });
    const chargerEcran = vi.fn(async () => ({ ok: true as const, value: ecranDeNom('Salon') }));

    const enCours = startScreen(document.createElement('div'), 'Salon', deps({
      createConnection: () => ({
        connecter: () => Promise.resolve(),
        prete: () => pretePromesse,
        followEntities: () => {}, surChangement: () => {}, surSilence: () => {},
        appelerService: vi.fn(), listerTaches: vi.fn(), envoyerCommande: vi.fn(),
        abonner: () => {},
      }),
      chargerEcran,
    }));

    // Laisse `connecter()` se résoudre et `tenterChargement()` atteindre `await cx.prete()` —
    // qui, lui, reste en attente tant que `resoudrePrete()` n'a pas été appelé.
    await vider();
    expect(chargerEcran).not.toHaveBeenCalled();

    resoudrePrete();
    await enCours;
    expect(chargerEcran).toHaveBeenCalledTimes(1);
  });

  // Défaut Important trouvé en relecture : `tests/rechargement.test.ts` garde solidement le
  // MODULE `armerRechargement` en isolation, mais rien ne prouvait que la coquille l'appelle
  // réellement — retirer l'appel de câblage dans `startScreen()` laissait toute la suite verte.
  // Capture le rappel passé à `abonner` (même patron que `followEntities: () => {}, surChangement: (cb) => { emettre
  // = cb; }` ci-dessus) et injecte un `recharger` espion par `deps.recharger`, pour qu'aucun
  // `location.reload()` réel ne parte pendant le test. Décor à DEUX noms d'écran, même raison
  // que dans `tests/rechargement.test.ts` : avec un seul, un branchement qui rechargerait sur
  // TOUT événement passerait ce test sans qu'on s'en aperçoive.
  it('propage l abonnement home_desk/abonner jusqu au recharger injecté, filtré par nom (branchement réel)', async () => {
    let evenementCb: ((donnees: Record<string, unknown>) => void) | undefined;
    const recharger = vi.fn();

    await startScreen(document.createElement('div'), 'Salon', deps({
      recharger,
      chargerEcran: async () => ({ ok: true as const, value: ecranDeNom('Salon') }),
      createConnection: () => ({
        connecter: () => Promise.resolve(),
        prete: () => Promise.resolve(),
        followEntities: () => {}, surChangement: () => {}, surSilence: () => {},
        appelerService: vi.fn(), listerTaches: vi.fn(), envoyerCommande: vi.fn(),
        abonner: (commande: Record<string, unknown>, cb: (donnees: Record<string, unknown>) => void) => {
          if (commande.type === 'home_desk/abonner' && commande.nom === 'Salon') evenementCb = cb;
        },
      }),
    }));

    // Le nom de CET écran ('Salon') recharge.
    evenementCb!({ nom: 'Salon' });
    expect(recharger).toHaveBeenCalledTimes(1);

    // Le nom d'un AUTRE écran ('Cuisine') ne recharge pas une seconde fois — le filtre marche
    // tel que branché, pas seulement dans le module isolé.
    evenementCb!({ nom: 'Cuisine' });
    expect(recharger).toHaveBeenCalledTimes(1);
  });
});
