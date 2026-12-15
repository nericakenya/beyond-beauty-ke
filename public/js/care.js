/* Materials, Care & Maintenance page: open the accordion a link points to.
   /materials-and-care/#leather opens that material's first section; #leather-routine opens the routine. */
(function () {
  function openFromHash() {
    var id = decodeURIComponent(location.hash.replace(/^#/, ''));
    if (!id) return;
    var el = document.getElementById(id);
    if (!el) return;
    var d = el.tagName === 'DETAILS' ? el : el.querySelector('.care-acc details');
    if (d) d.open = true;
    // the page can grow when a section opens, so settle on the target again
    requestAnimationFrame(function () { el.scrollIntoView(); });
  }
  window.addEventListener('hashchange', openFromHash);
  document.addEventListener('DOMContentLoaded', openFromHash);
})();
