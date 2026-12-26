import { FIRE_COUNSEL_URL } from '../lib/fireCounselSite.ts';

// Legacy entry point for the dedicated Social Media Administration Suite.
// It uses the same Firebase administrator claim as Admin Studio.
window.location.replace(`${FIRE_COUNSEL_URL || ''}/smas.html`);
