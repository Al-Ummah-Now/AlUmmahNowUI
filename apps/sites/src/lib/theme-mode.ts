/**
 * Light / Dark on a scholar site: per viewer and per device (localStorage `aun_mode`), as on www
 * (no "System" option; first visit follows the device). The theme itself is the site's.
 * A channel design with one mode locks it (data-mode-lock on <html>, lib/channel-design.ts): the
 * viewer's stored choice is kept but not applied.
 * MODE_SCRIPT runs in <head> before first paint; the CSP allows it by MODE_SCRIPT_HASH (checked in
 * tests/sites.test.ts). It also marks a browser with a site session (`aun_site_si`).
 */
export const MODE_SCRIPT =
  '(function(){var d=document.documentElement;d.setAttribute("data-js","");if(!d.hasAttribute("data-mode-lock"))try{var m=localStorage.getItem("aun_mode");if(m==="light"||m==="dark")d.setAttribute("data-mode",m)}catch(e){}if(/(?:^|; )aun_site_si=1/.test(document.cookie))d.setAttribute("data-signed-in","")})();';

export const MODE_SCRIPT_HASH = "'sha256-ZsOD2iVOU9PtYyy+jssWOYAb4jUTB9tJwwaa32e/L2Q='";
