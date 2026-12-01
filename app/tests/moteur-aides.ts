import { creerMoteur, type OptionsMoteur } from '../src/mouvement/moteur';

/** Monte un moteur entièrement instrumenté. `surcharges` est fusionné dans les options de
 *  `creerMoteur` : c'est par là que chaque suite injecte `animer`, `minuteurFn`, `nuit` ou
 *  `decoder` selon ce qu'elle teste. */
export function moteurDeTest(
  positions: () => Record<string, [number, number]>,
  surcharges: Partial<OptionsMoteur> = {},
) {
  const racine = document.createElement('div');
  document.body.appendChild(racine);
  const appels: { el: HTMLElement; trames: any; options: any }[] = [];
  const moteur = creerMoteur(racine, {
    rendre: (gabarit) => {
      // `lit` réécrit le contenu de `racine` sans emporter les calques de mouvement, rattachés une
      // fois au montage : ce double doit se comporter pareil, sinon les tests de fantômes
      // mesureraient un calque que le rendu vient d'effacer. LES DEUX calques, depuis la traversée
      // en pile de cartes — n'en préserver qu'un ferait disparaître le fond des vues au premier
      // rendu, et le test de traversée verrait un fantôme absent plutôt que non animé.
      const calques = Array.from(racine.querySelectorAll('#mvt-fantomes, #mvt-fond'));
      racine.innerHTML = String(gabarit);
      for (const c of calques) racine.appendChild(c);
    },
    positionDe: (el) => (positions()[el.dataset.mvt!] ?? [0, 0]) as any,
    animer: (el, trames, options) => {
      appels.push({ el, trames, options });
      return { finished: Promise.resolve(), cancel: () => {} } as any;
    },
    estMasquee: () => false,
    ...surcharges,
  });
  /** Le nombre de fantômes vivants, lu dans le DOM : `creerMoteur` n'expose pas son calque, et
   *  n'a aucune raison de l'exposer pour les besoins d'un test. */
  const fantomes = () => racine.querySelectorAll('#mvt-fantomes > *').length;
  /** Les fantômes du calque de FOND — la vue sortante d'une traversée, et elle seule. */
  const fantomesFond = () => racine.querySelectorAll('#mvt-fond > *').length;
  return { racine, moteur, appels, fantomes, fantomesFond };
}
