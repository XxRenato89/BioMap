// Temporal (no se versiona): corre las pruebas e2e con el Chrome instalado en vez del de Playwright.
import base from './playwright.config.js';
export default { ...base, use: { ...base.use, channel: 'chrome' } };
