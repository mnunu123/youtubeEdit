import { html } from './h.js';

const PATHS = {
  play: 'M7 4.5v15l12-7.5z', pause: 'M8 5v14M16 5v14', first: 'M6 5v14M19 5.5v13L9 12z', last: 'M18 5v14M5 5.5v13L15 12z',
  undo: 'M4 9h10a6 6 0 0 1 0 12h-3M4 9l5-5M4 9l5 5', redo: 'M20 9H10a6 6 0 0 0 0 12h3M20 9l-5-5M20 9l-5 5',
  knife: 'M12 3v18M7 8l5-5 5 5', cut: 'M6 6l12 12M18 6L6 18', link: 'M9 15l6-6M10 6l1.5-1.5a4 4 0 0 1 6 6L16 12M14 18l-1.5 1.5a4 4 0 0 1-6-6L8 12',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  gear: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM19 12l2-1-1.5-3.5-2.2.6-1.4-1.4.6-2.2L13 3l-1 2-1-2-3.5 1.5.6 2.2-1.4 1.4-2.2-.6L3 11l2 1-2 1 1.5 3.5 2.2-.6 1.4 1.4-.6 2.2L11 21l1-2 1 2 3.5-1.5-.6-2.2 1.4-1.4 2.2.6L21 13z',
  close: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', send: 'M4 12h15M13 5.5l6.5 6.5-6.5 6.5', stop: 'M7 7h10v10H7z', bolt: 'M13 3L5 14h6l-1 7 8-11h-6z',
  folder: 'M3 6.5h6l2 2.5h10v10H3z', down: 'M6 9.5l6 6 6-6', trash: 'M5 7h14M9.5 7V4.5h5V7M7 7l1 13h8l1-13', big: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7', back: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-4',
};
export const icon = (name) => html`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d=${PATHS[name]} /></svg>`;
