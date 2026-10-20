/** Header crossfade: fetch one slide ahead and pause outside the viewport. */
(function () {
	'use strict';
	var INTERVAL_MS = 5600;
	document.querySelectorAll('.arena-header-slides').forEach(function(root){
	if (!root) return;
	var slides = root.querySelectorAll('.arena-header-slide');
	if (slides.length < 2) return;
	var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
	var idx = 0, timer = 0, ready = false;
	var rect = root.getBoundingClientRect();
	var inView = rect.bottom > 0 && rect.top < window.innerHeight;

	function prepareSlide(i) {
		var el = slides[i];
		if (el.__azurePrepared) return;
		el.__azurePrepared = true;
		function decoded() {
			if (typeof el.decode === 'function') {
				el.decode().then(function () { el.__azureReady = true; }, function () { el.__azureReady = el.naturalWidth > 0; });
			} else el.__azureReady = el.naturalWidth > 0;
		}
		el.addEventListener('load', decoded, { once: true });
		el.addEventListener('error', function () { el.__azureFailed = true; }, { once: true });
		var src = el.getAttribute('data-src');
		if (src && !el.getAttribute('src')) {
			el.setAttribute('fetchpriority', 'low');
			['sizes', 'srcset'].forEach(function (name) {
				var value = el.getAttribute('data-' + name);
				if (value) { el.setAttribute(name, value); el.removeAttribute('data-' + name); }
			});
			el.setAttribute('src', src);
			el.removeAttribute('data-src');
		}
		if (el.complete && el.naturalWidth > 0) decoded();
	}
	function applyActive(i) {
		for (var j = 0; j < slides.length; j++) {
			var el = slides[j];
			if (j === i) { el.classList.remove('is-leaving'); el.classList.add('is-active'); }
			else if (el.classList.contains('is-active')) {
				el.classList.add('is-leaving');
				el.classList.remove('is-active');
				(function (old) { window.setTimeout(function () { old.classList.remove('is-leaving'); }, 1100); })(el);
			}
		}
	}
	function next() {
		for (var offset = 1; offset < slides.length; offset++) {
			var nextIdx = (idx + offset) % slides.length;
			var el = slides[nextIdx];
			prepareSlide(nextIdx);
			if (el.__azureFailed) continue;
			if (!el.__azureReady) return;
			idx = nextIdx;
			applyActive(idx);
			prepareSlide((idx + 1) % slides.length);
			return;
		}
	}
	function stop() { if (timer) { window.clearInterval(timer); timer = 0; } }
	function start() {
		if (!ready || !inView || reduced.matches || document.visibilityState === 'hidden') { stop(); return; }
		if (timer) return;
		prepareSlide((idx + 1) % slides.length);
		timer = window.setInterval(next, INTERVAL_MS);
	}
	if (typeof IntersectionObserver !== 'undefined') {
		var observer = new IntersectionObserver(function (entries) {
			inView = entries[0].isIntersecting;
			if (inView) start(); else stop();
		});
		observer.observe(root);
	}
	document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') stop(); else start(); });
	if (typeof reduced.addEventListener === 'function') reduced.addEventListener('change', function () { if (reduced.matches) stop(); else start(); });
	function afterLoad() {
		var run = function () { ready = true; start(); };
		if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 1800 });
		else window.setTimeout(run, 650);
	}
	if (document.readyState === 'complete') afterLoad(); else window.addEventListener('load', afterLoad, { once: true });
});
})();
