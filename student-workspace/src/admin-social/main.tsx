import { FIRE_COUNSEL_URL } from '../lib/fireCounselSite.ts';

// Unified into Fire Counsel's single Admin Studio (/admin.html) — no separate admin login wall.
window.location.replace(`${FIRE_COUNSEL_URL || ''}/admin.html`);
