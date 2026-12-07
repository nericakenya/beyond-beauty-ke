/**
 * Beyond Beauty — dialog behaviour shared by the Buy the Look sheet and the bag panel.
 *
 * BBDialog.open(layer, { dialog, label?, onClose, initialFocus? }) shows a fixed layer and
 *   - moves focus into the dialog and keeps Tab inside it,
 *   - closes on Esc, and on a click on the scrim (any element with data-dialog-close),
 *   - stops the page behind from scrolling,
 *   - returns focus to whatever opened it when it closes.
 * It returns { close() }. Only one dialog is open at a time; opening another closes the first.
 */
(function (root) {
  const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  let current = null;

  function visible(el) { return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length); }

  function open(layer, opts) {
    if (current) current.close();
    const dialog = opts.dialog || layer;
    const opener = opts.opener || document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    layer.hidden = false;

    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key !== 'Tab') return;
      const items = Array.from(dialog.querySelectorAll(FOCUSABLE)).filter(visible);
      if (!items.length) { e.preventDefault(); dialog.focus(); return; }
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      else if (!dialog.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    }
    function onClick(e) { if (e.target.closest('[data-dialog-close]')) close(); }

    document.addEventListener('keydown', onKey, true);
    layer.addEventListener('click', onClick);

    let closed = false;
    function close(opt) {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      layer.removeEventListener('click', onClick);
      layer.hidden = true;
      document.body.style.overflow = prevOverflow;
      if (current === handle) current = null;
      if (opts.onClose) opts.onClose();
      if (!(opt && opt.restoreFocus === false) && opener && opener.focus && document.contains(opener)) opener.focus();
    }
    const handle = { close };
    current = handle;

    dialog.setAttribute('tabindex', '-1');
    (opts.initialFocus || dialog).focus({ preventScroll: true });
    return handle;
  }

  root.BBDialog = { open, FOCUSABLE };
})(window);
