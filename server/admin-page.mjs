// Thin re-export — the dashboard now lives in server/admin/ (styles, chart engine, client
// application, and the HTML composition split into separate files instead of one 2900-line
// file). Kept as a stable import path since scripts/test-admin-page.mjs, test-admin-deep.mjs
// and server/proxy.mjs all import from here.
export { adminPage, adminLogin } from './admin/index.mjs';
