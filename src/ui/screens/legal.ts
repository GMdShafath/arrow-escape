import { actions } from '../dom.ts';
import { back, type Screen } from '../router.ts';
import { page } from '../common.ts';
import privacy from '../../../docs/privacy.html?raw';
import terms from '../../../docs/terms.html?raw';

const HELP = `
<h2>Goal</h2><p>Clear every arrow from the board.</p>
<h2>Moving</h2><p>Tap an arrow. It slithers out if the straight line in front of its head is empty all the way to the edge. If something is in the way, you lose a heart.</p>
<h2>Stars</h2><p>Three stars: no mistakes and no hints. Two: at most one mistake. One: you made it!</p>
<h2>Special arrows</h2><ul>
<li>🔒 Locked: free the 🔑 arrow first.</li><li>❄️ Frozen: thaws after more escapes.</li><li>🔢 Numbered: leave in order.</li>
<li>❓ Hidden: the head shows once a neighbour leaves.</li><li>🔄 Spinner: tap to turn.</li><li>⛩️ Gate: passable one way only.</li>
<li>🧱 Sliding block: wait for it to move.</li><li>📚 Layers: clear the top first.</li></ul>
<h2>Zoom</h2><p>Pinch with two fingers, then drag to look around.</p>`;

const PAGES = { help: ['How to play', HELP], privacy: ['Privacy policy', privacy], terms: ['Terms of use', terms] } as const;

export function legalScreen(which: keyof typeof PAGES): Screen {
  const [title, html] = PAGES[which];
  const { root } = page(title, `<div class="card prose">${html}</div>`);
  actions(root, { back: () => back() });
  return { root };
}
