import './styles/jetons.css';
// The base stylesheet, one file per concern, in its cascade order: rollup joins the imported
// sheets in this order, so these eight files bundle exactly as the single `base.css` they came
// from (`tests/base-css.ts` reads them back the same way). Reordering them reorders the cascade.
import './styles/base/frame.css';
import './styles/base/home.css';
import './styles/base/feedback.css';
import './styles/base/views.css';
import './styles/base/blocks.css';
import './styles/base/header-right.css';
import './styles/base/motion.css';
import './styles/base/recipe.css';
import './styles/cards.css';
import './styles/media.css';
import './styles/pantry.css';
import './styles/vacuum.css';
import './styles/wifi.css';
import './styles/cinema.css';
import './styles/printer.css';
import './styles/reminders.css';
import './styles/animation.css';
import { startPage } from './page';
import { setLanguage } from './i18n';

// Until Home Assistant reports the user's language (`boot/language.ts`, once authenticated), the
// browser's is the best guess: the one the waiting screens speak. The legacy `data-piece` pages
// never ask Home Assistant and keep it.
setLanguage(navigator.language);

const racine = document.getElementById('app')!;

void startPage(racine, location.href);
