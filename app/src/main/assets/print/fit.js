// Measures the laid-out recipe against the Letter live area, optionally tightens the type
// scale so a nearly-one-page recipe lands on a single sheet, and marks page breaks in the
// on-screen preview. The sheet is a fixed 7.4in wide, so screen and print layouts match.
(function () {
  var PAGE_H = 9.85 * 96; // live height in CSS px
  var MIN_FIT = 0.84;
  var options = window.__fit || { enabled: true };

  function inner() { return document.querySelector('.sheet-inner'); }
  function measure() { return inner().getBoundingClientRect().height; }
  function setFit(f) { document.documentElement.style.setProperty('--fit', String(f)); }

  function layout() {
    var fit = 1;
    setFit(fit);
    var height = measure();

    if (options.enabled && height > PAGE_H) {
      while (height > PAGE_H && fit > MIN_FIT) {
        fit = Math.round((fit - 0.02) * 100) / 100;
        setFit(fit);
        height = measure();
      }
      if (height > PAGE_H) { // shrinking won't save a page; keep full-size type
        fit = 1;
        setFit(fit);
        height = measure();
      }
    }

    var pages = Math.max(1, Math.ceil(height / PAGE_H - 0.005));
    var guides = document.querySelectorAll('.page-guide');
    for (var g = 0; g < guides.length; g++) guides[g].remove();
    for (var i = 1; i < pages; i++) {
      var guide = document.createElement('div');
      guide.className = 'page-guide';
      guide.style.top = (i * PAGE_H) + 'px';
      guide.setAttribute('data-label', 'Page ' + (i + 1) + ' ≈');
      inner().appendChild(guide);
    }

    document.documentElement.setAttribute('data-pages', String(pages));
    document.documentElement.setAttribute('data-fit', String(fit));
    if (window.LayoutBridge) window.LayoutBridge.onLayout(pages, fit);
  }

  function whenReady() {
    var fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    fonts.then(layout, layout);
  }

  if (document.readyState === 'complete') whenReady();
  else window.addEventListener('load', whenReady);
})();
