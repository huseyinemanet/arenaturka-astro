/**
 * Header hero: WebGL liquid gradient overlay (vanilla; no twgl).
 * WebGL2 tercih; yoksa WebGL1 — sessizce çıkmaz.
 * prefers-reduced-motion ve gizli sekmede durur.
 * Düzensiz glitch: shader + tüm `.arena-header-slide` görselleri ve footer art görseli.
 */
(function () {
	'use strict';

	var CONFIG = {
		/* Geniş, viskoz “sıvı / ısı” — az oktav, düşük frekans (kar tanesi hissi azalır) */
		uvScale: 0.34,
		timeScale: 0.44,
		loopEnd: 4,
		amplitude: 0.56,
		frequency: 0.17,
		wavePhase: 2.35,
		/* SRC_ALPHA: alttaki hero ~ (1 - overlayAlpha); çok yüksek değer fotoğrafı neredeyse silikler. */
		overlayAlpha: 0.90,
		/* Düzensiz glitch: üstel aralık ortalaması (sn), sönüm, ara sıra mikro-spike */
		glitchMeanGap: 2.45,
		glitchDecay: 0.86,
		glitchMicroChance: 0.0009,
		colors255: [
			[22, 55, 105],
			[48, 128, 198],
			[88, 188, 205],
			[255, 168, 58],
			[36, 108, 158]
		]
	};

	var vertSrc300 = '#version 300 es\nin vec2 a_position;\nout vec2 v_uv;\nvoid main() {\n  v_uv = a_position * 0.5 + 0.5;\n  gl_Position = vec4(a_position, 0.0, 1.0);\n}\n';

	var vertSrc100 = 'attribute vec2 a_position;\nvarying vec2 v_uv;\nvoid main() {\n  v_uv = a_position * 0.5 + 0.5;\n  gl_Position = vec4(a_position, 0.0, 1.0);\n}\n';

	var fragSrc300 = '#version 300 es\nprecision highp float;\nin vec2 v_uv;\nuniform float u_time;\nuniform vec3 u_color0;\nuniform vec3 u_color1;\nuniform vec3 u_color2;\nuniform vec3 u_color3;\nuniform vec3 u_color4;\nuniform float u_alpha;\nuniform float u_glitch;\nuniform float u_glitchSeed;\nout vec4 fragColor;\nvoid main() {\n  vec2 gUv = v_uv;\n  {\n    float G = u_glitch;\n    if (G > 1e-4) {\n      float seed = u_glitchSeed;\n      float bands = 14.0 + fract(seed * 0.0173) * 22.0;\n      float yb = floor(gUv.y * bands);\n      float bandNoise = fract(sin(yb * 97.131 + seed * 0.413) * 43758.5453);\n      float slice = step(1.0 - G * 0.58, bandNoise);\n      float shift = (fract(sin((yb + 3.7) * 56.42 + seed * 0.37) * 9912.1) - 0.5) * 2.0;\n      gUv.x += G * shift * 0.075 * slice;\n      gUv.y += (fract(sin(gUv.x * 120.0 + seed * 2.1) * 552.7) - 0.5) * G * 0.009 * slice;\n      float snap = step(0.9, fract(sin(dot(gUv * vec2(50.0, 3.0), vec2(12.9898, 78.233)) + seed) * 43758.5453));\n      gUv += vec2(snap * G * 0.028 * (fract(seed * 3.7) - 0.5), snap * G * 0.012);\n    }\n  }\n  vec2 q = gUv * 0.42;\n  float t = u_time * 0.3;\n  vec2 p = gUv;\n  q.x += 0.2 * sin(p.y * 3.45 + t * 0.95);\n  q.y += 0.16 * cos(p.x * 2.95 - t * 0.78);\n  for (int j = 1; j < 7; j++) {\n    float fj = float(j);\n    q += 0.6 * sin(q.yx / 0.1 * fj + t * 0.52 + vec2(0.72, 2.2)) / fj;\n  }\n  float v = 0.5 + 0.5 * sin(length(q) * 3.8 + t * 0.58);\n  vec3 c = u_color0;\n  c = mix(c, u_color1, smoothstep(0.1, 0.44, v));\n  c = mix(c, u_color2, smoothstep(0.26, 0.56, v));\n  c = mix(c, u_color3, smoothstep(0.46, 0.8, v));\n  c = mix(c, u_color4, smoothstep(0.7, 1.0, v));\n  {\n    float G2 = u_glitch;\n    if (G2 > 1e-4) {\n      float h = fract(sin(dot(floor(v_uv * vec2(90.0, 1.0)), vec2(12.9, 79.8)) + u_glitchSeed) * 43758.5453);\n      c = mix(c, c.brg, G2 * step(0.86, h) * 0.38);\n      c += (fract(sin(v_uv.x * 200.0 + u_glitchSeed * 0.51) * 999.0) - 0.5) * G2 * 0.11;\n    }\n  }\n  fragColor = vec4(c, u_alpha);\n}\n';

	var fragSrc100 = 'precision highp float;\nvarying vec2 v_uv;\nuniform float u_time;\nuniform vec3 u_color0;\nuniform vec3 u_color1;\nuniform vec3 u_color2;\nuniform vec3 u_color3;\nuniform vec3 u_color4;\nuniform float u_alpha;\nuniform float u_glitch;\nuniform float u_glitchSeed;\nvoid main() {\n  vec2 gUv = v_uv;\n  {\n    float G = u_glitch;\n    if (G > 1e-4) {\n      float seed = u_glitchSeed;\n      float bands = 14.0 + fract(seed * 0.0173) * 22.0;\n      float yb = floor(gUv.y * bands);\n      float bandNoise = fract(sin(yb * 97.131 + seed * 0.413) * 43758.5453);\n      float slice = step(1.0 - G * 0.58, bandNoise);\n      float shift = (fract(sin((yb + 3.7) * 56.42 + seed * 0.37) * 9912.1) - 0.5) * 2.0;\n      gUv.x += G * shift * 0.075 * slice;\n      gUv.y += (fract(sin(gUv.x * 120.0 + seed * 2.1) * 552.7) - 0.5) * G * 0.009 * slice;\n      float snap = step(0.9, fract(sin(dot(gUv * vec2(50.0, 3.0), vec2(12.9898, 78.233)) + seed) * 43758.5453));\n      gUv += vec2(snap * G * 0.028 * (fract(seed * 3.7) - 0.5), snap * G * 0.012);\n    }\n  }\n  vec2 q = gUv * 0.42;\n  float t = u_time * 0.3;\n  vec2 p = gUv;\n  q.x += 0.2 * sin(p.y * 3.45 + t * 0.95);\n  q.y += 0.16 * cos(p.x * 2.95 - t * 0.78);\n  for (int j = 1; j < 7; j++) {\n    float fj = float(j);\n    q += 0.6 * sin(q.yx / 0.1 * fj + t * 0.52 + vec2(0.72, 2.2)) / fj;\n  }\n  float v = 0.5 + 0.5 * sin(length(q) * 3.8 + t * 0.58);\n  vec3 c = u_color0;\n  c = mix(c, u_color1, smoothstep(0.1, 0.44, v));\n  c = mix(c, u_color2, smoothstep(0.26, 0.56, v));\n  c = mix(c, u_color3, smoothstep(0.46, 0.8, v));\n  c = mix(c, u_color4, smoothstep(0.7, 1.0, v));\n  {\n    float G2 = u_glitch;\n    if (G2 > 1e-4) {\n      float h = fract(sin(dot(floor(v_uv * vec2(90.0, 1.0)), vec2(12.9, 79.8)) + u_glitchSeed) * 43758.5453);\n      c = mix(c, c.brg, G2 * step(0.86, h) * 0.38);\n      c += (fract(sin(v_uv.x * 200.0 + u_glitchSeed * 0.51) * 999.0) - 0.5) * G2 * 0.11;\n    }\n  }\n  gl_FragColor = vec4(c, u_alpha);\n}\n';

	function compile(gl, type, src) {
		var sh = gl.createShader(type);
		gl.shaderSource(sh, src);
		gl.compileShader(sh);
		if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
			gl.deleteShader(sh);
			return null;
		}
		return sh;
	}

	function link(gl, vs, fs) {
		var p = gl.createProgram();
		gl.attachShader(p, vs);
		gl.attachShader(p, fs);
		gl.bindAttribLocation(p, 0, 'a_position');
		gl.linkProgram(p);
		gl.deleteShader(vs);
		gl.deleteShader(fs);
		if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
			gl.deleteProgram(p);
			return null;
		}
		return p;
	}

	function rgb01(arr) {
		return [arr[0] / 255, arr[1] / 255, arr[2] / 255];
	}

	function injectFragNumbers(src, uvScale, timeScale, loopEnd, amp, freq, wavePhase) {
		return src
			.replace('gUv * 0.42', 'gUv * ' + String(uvScale))
			.replace('u_time * 0.3', 'u_time * ' + String(timeScale))
			.replace('for (int j = 1; j < 7; j++)', 'for (int j = 1; j < ' + String(loopEnd) + '; j++)')
			.replace('0.6 * sin', String(amp) + ' * sin')
			.replace('/ 0.1 * fj', '/ ' + String(freq) + ' * fj')
			.replace('length(q) * 3.8', 'length(q) * ' + String(wavePhase));
	}

	function createGlitchState() {
		return { mag: 0, seed: 1, nextWall: 0 };
	}

	function advanceGlitchState(state, wall, config) {
		if (state.nextWall === 0)
			state.nextWall = wall + 1.2 + Math.random() * 2.8;
		if (wall >= state.nextWall) {
			state.mag = Math.max(state.mag, 0.4 + Math.random() * 0.58);
			state.seed = 1 + Math.random() * 1800;
			var mean = config.glitchMeanGap * (0.75 + Math.random() * 1.45);
			state.nextWall = wall + (-Math.log(Math.random() + 1e-9)) * mean;
		}
		state.mag *= config.glitchDecay + (Math.random() - 0.5) * 0.024;
		if (state.mag < 0.014)
			state.mag = 0;
		if (Math.random() < config.glitchMicroChance)
			state.mag = Math.max(state.mag, 0.11 + Math.random() * 0.32);
	}

	function clearHeroImgGlitch(heroImg) {
		if (!heroImg)
			return;
		heroImg.style.transform = '';
		heroImg.style.filter = '';
		heroImg.style.clipPath = '';
		heroImg.style.willChange = '';
	}

	/** WebGL ile aynı düzensiz glitch zamanlaması: hero fotoğrafına CSS bozulması */
	function applyHeroImgGlitch(heroImg, t, mag, seed) {
		if (!heroImg)
			return;
		if (mag < 0.02) {
			clearHeroImgGlitch(heroImg);
			return;
		}
		var s = seed;
		var n1 = Math.sin(t * 83 + s * 0.01);
		var n2 = Math.cos(t * 71 - s * 0.02);
		var n3 = Math.sin(t * 137 + s * 0.03);
		var tx = (n1 * 8 + n3 * 3) * mag;
		var ty = (n2 * 5 + Math.sin(t * 96 + s * 0.04) * 3) * mag;
		var sk = n2 * 2.8 * mag;
		heroImg.style.willChange = 'transform, filter';
		heroImg.style.transform =
			'translate3d(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px,0) skewX(' + sk.toFixed(2) + 'deg)';
		var hue = n3 * 48 * mag;
		heroImg.style.filter =
			'hue-rotate(' + hue.toFixed(1) + 'deg) saturate(' + (1 + mag * 0.6).toFixed(2) + ') contrast(' + (1 + mag * 0.2).toFixed(2) + ')';
		var sliceWobble = Math.sin(t * 190 + s * 0.05);
		if (mag > 0.32 && sliceWobble > 0.88) {
			var top = (5 + Math.abs(n1) * 10 * mag).toFixed(1);
			var bot = (4 + Math.abs(n2) * 9 * mag).toFixed(1);
			heroImg.style.clipPath = 'inset(' + top + '% 0 ' + bot + '% 0)';
		} else if (mag > 0.4 && sliceWobble < -0.85) {
			heroImg.style.clipPath =
				'polygon(0 0, 100% 0, 100% ' + (88 + n2 * 8 * mag).toFixed(0) + '%, 0 ' + (100 + n1 * 6 * mag).toFixed(0) + '%)';
		} else {
			heroImg.style.clipPath = '';
		}
	}

	/** Slider’daki tüm hero img’leri; yoksa tek `.arena-header-hero-img` yedeği */
	function heroGlitchBackdropEls(hero) {
		if (!hero || typeof hero.querySelectorAll !== 'function')
			return [];
		var slides = hero.querySelectorAll('.arena-header-slide');
		if (slides && slides.length)
			return Array.prototype.slice.call(slides);
		var one = hero.querySelector('.arena-header-hero-img');
		return one ? [one] : [];
	}

	function clearHeroBackdropGlitch(hero) {
		var els = heroGlitchBackdropEls(hero);
		for (var i = 0; i < els.length; i++)
			clearHeroImgGlitch(els[i]);
	}

	function applyHeroBackdropGlitch(hero, t, mag, seed) {
		var els = heroGlitchBackdropEls(hero);
		for (var i = 0; i < els.length; i++) {
			var el = els[i];
			if (!el.classList.contains('arena-header-slide') || el.classList.contains('is-active') || el.classList.contains('is-leaving'))
				applyHeroImgGlitch(el, t, mag, seed);
			else if (el.style.transform || el.style.filter || el.style.clipPath)
				clearHeroImgGlitch(el);
		}
	}

	function footerGlitchArtEls() {
		var els = document.querySelectorAll('.azure-sitefoot__shell-art-img');
		return els && els.length ? Array.prototype.slice.call(els) : [];
	}

	function clearFooterArtGlitch() {
		var els = footerGlitchArtEls();
		for (var i = 0; i < els.length; i++)
			clearHeroImgGlitch(els[i]);
	}

	function applyFooterArtGlitch(t, mag, seed) {
		var els = footerGlitchArtEls();
		for (var i = 0; i < els.length; i++) {
			var el = els[i];
			if (!el.classList.contains('arena-header-slide') || el.classList.contains('is-active') || el.classList.contains('is-leaving'))
				applyHeroImgGlitch(el, t, mag, seed);
			else if (el.style.transform || el.style.filter || el.style.clipPath)
				clearHeroImgGlitch(el);
		}
	}

	function acquireGl(canvas) {
		function glOpts(premul) {
			return {
				alpha: true,
				premultipliedAlpha: premul,
				antialias: false,
				stencil: false,
				depth: false
			};
		}
		var gl2 = canvas.getContext('webgl2', glOpts(false));
		if (!gl2)
			gl2 = canvas.getContext('webgl2', glOpts(true));
		if (gl2)
			return { gl: gl2, webgl2: true };
		var gl1 = canvas.getContext('webgl', glOpts(false))
			|| canvas.getContext('experimental-webgl', glOpts(false));
		if (!gl1)
			gl1 = canvas.getContext('webgl', glOpts(true))
				|| canvas.getContext('experimental-webgl', glOpts(true));
		if (gl1)
			return { gl: gl1, webgl2: false };
		return null;
	}

	// Track header/footer independently; neither needs animation while off screen.
	function trackEffectVisibility(hero, onChange) {
		var targets = [hero].concat(footerGlitchArtEls());
		var flags = targets.map(function (el) { var r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; });
		var state = { hero: flags[0], footer: flags.slice(1).some(Boolean) };
		if (typeof IntersectionObserver === 'undefined') { state.hero = true; state.footer = targets.length > 1; return state; }
		var observer = new IntersectionObserver(function (entries) {
			entries.forEach(function (entry) { flags[targets.indexOf(entry.target)] = entry.isIntersecting; });
			var heroVisible = flags[0], footerVisible = flags.slice(1).some(Boolean);
			if (state.hero === heroVisible && state.footer === footerVisible) return;
			state.hero = heroVisible; state.footer = footerVisible;
			onChange();
		});
		targets.forEach(function (el) { observer.observe(el); });
		return state;
	}

	function runLiquid(gl, webgl2, canvas, hero) {
		canvas.style.display = '';
		canvas.removeAttribute('aria-hidden');

		var vertSrc = webgl2 ? vertSrc300 : vertSrc100;
		var fragBase = webgl2 ? fragSrc300 : fragSrc100;

		var fragCompiled = injectFragNumbers(
			fragBase,
			CONFIG.uvScale,
			CONFIG.timeScale,
			CONFIG.loopEnd,
			CONFIG.amplitude,
			CONFIG.frequency,
			CONFIG.wavePhase
		);

		var vs = compile(gl, gl.VERTEX_SHADER, vertSrc);
		var fs = compile(gl, gl.FRAGMENT_SHADER, fragCompiled);
		if (!vs || !fs)
			return false;

		var prog = link(gl, vs, fs);
		if (!prog)
			return false;

		var buf = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, buf);
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

		gl.useProgram(prog);
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

		var locTime = gl.getUniformLocation(prog, 'u_time');
		var locAlpha = gl.getUniformLocation(prog, 'u_alpha');
		var locGlitch = gl.getUniformLocation(prog, 'u_glitch');
		var locGlitchSeed = gl.getUniformLocation(prog, 'u_glitchSeed');
		var locC = [];
		for (var i = 0; i < 5; i++) locC.push(gl.getUniformLocation(prog, 'u_color' + i));

		var cols = CONFIG.colors255.map(function (c) {
			var v = rgb01(c);
			return new Float32Array(v);
		});
		for (var j = 0; j < 5; j++) gl.uniform3fv(locC[j], cols[j]);
		gl.uniform1f(locAlpha, CONFIG.overlayAlpha);

		var t0Shader = performance.now() / 1000;
		var rafId = 0;
		var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
		var gState = createGlitchState();
		var lastDraw = 0;
		var visibility = trackEffectVisibility(hero, function () {
			if (!visibility.hero) clearHeroBackdropGlitch(hero);
			if (!visibility.footer) clearFooterArtGlitch();
			start();
		});

		function resize() {
			var dpr = 1; // Smooth overlay: one shader pixel per CSS pixel avoids 4x Retina work.
			var r = hero.getBoundingClientRect();
			var w = Math.max(1, Math.floor(r.width * dpr));
			var h = Math.max(1, Math.floor(r.height * dpr));
			if (canvas.width !== w || canvas.height !== h) {
				canvas.width = w;
				canvas.height = h;
			}
			gl.viewport(0, 0, canvas.width, canvas.height);
		}

		function drawFrame() {
			if (reduced.matches || document.visibilityState === 'hidden' || (!visibility.hero && !visibility.footer)) return;
			var wall = performance.now() / 1000;
			advanceGlitchState(gState, wall, CONFIG);
			var tShader = wall - t0Shader;
			if (visibility.hero) {
				applyHeroBackdropGlitch(hero, tShader, gState.mag, gState.seed);
				gl.useProgram(prog);
				gl.bindBuffer(gl.ARRAY_BUFFER, buf);
				gl.enableVertexAttribArray(0);
				gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
				gl.uniform1f(locTime, tShader);
				gl.uniform1f(locGlitch, gState.mag);
				gl.uniform1f(locGlitchSeed, gState.seed);
				gl.clearColor(0, 0, 0, 0);
				gl.clear(gl.COLOR_BUFFER_BIT);
				gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
			}
			if (visibility.footer) applyFooterArtGlitch(tShader, gState.mag, gState.seed);
		}

		function tick(timestamp) {
			rafId = 0;
			if (reduced.matches || document.visibilityState === 'hidden' || (!visibility.hero && !visibility.footer)) return;
			var now = typeof timestamp === 'number' ? timestamp : performance.now();
			if (now - lastDraw >= 1000 / 30 - 0.5) { lastDraw = now; drawFrame(); }
			rafId = window.requestAnimationFrame(tick);
		}

		function start() {
			hero.classList.toggle('arena-header-hero--paused', reduced.matches || document.visibilityState === 'hidden' || !visibility.hero);
			if (reduced.matches) {
				clearHeroBackdropGlitch(hero);
				clearFooterArtGlitch();
				gl.clearColor(0, 0, 0, 0);
				gl.clear(gl.COLOR_BUFFER_BIT);
				return;
			}
			if (rafId) window.cancelAnimationFrame(rafId);
			rafId = 0;
			if (document.visibilityState === 'hidden' || (!visibility.hero && !visibility.footer)) return;
			lastDraw = 0;
			resize();
			tick();
		}

		function onVis() {
			hero.classList.toggle('arena-header-hero--paused', reduced.matches || document.visibilityState === 'hidden' || !visibility.hero);
			if (document.visibilityState === 'hidden') {
				if (rafId) window.cancelAnimationFrame(rafId);
				rafId = 0;
				clearHeroBackdropGlitch(hero);
				clearFooterArtGlitch();
			} else if (!reduced.matches) start();
		}

		var ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(function () {
			resize();
			if (!reduced.matches && document.visibilityState !== 'hidden') drawFrame();
		}) : null;
		if (ro) {
			ro.observe(hero);
			var inner = document.querySelector('.azure-header-cap__inner');
			if (inner)
				ro.observe(inner);
		}

		window.addEventListener('resize', function () {
			resize();
			if (!reduced.matches && document.visibilityState !== 'hidden') drawFrame();
		});

		if (typeof reduced.addEventListener === 'function') {
			reduced.addEventListener('change', function () {
				if (reduced.matches) {
					hero.classList.add('arena-header-hero--paused');
					if (rafId) window.cancelAnimationFrame(rafId);
					rafId = 0;
					clearHeroBackdropGlitch(hero);
					clearFooterArtGlitch();
					gl.clearColor(0, 0, 0, 0);
					gl.clear(gl.COLOR_BUFFER_BIT);
				} else start();
			});
		}

		document.addEventListener('visibilitychange', onVis);

		/* İlk kare: layout henüz bitmeden getBoundingClientRect(0) olmasın */
		requestAnimationFrame(function () {
			requestAnimationFrame(start);
		});

		return true;
	}

	/** WebGL yok / derleme hatası: tüm hero slaytları düzensiz glitch (ayrı rAF) */
	function runHeroBackdropGlitchRaf(hero) {
		if (!heroGlitchBackdropEls(hero).length && !footerGlitchArtEls().length)
			return;
		var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
		var gState = createGlitchState();
		var t0Img = performance.now() / 1000;
		var rafId = 0;
		var lastDraw = 0;
		var visibility = trackEffectVisibility(hero, function () {
			if (!visibility.hero) clearHeroBackdropGlitch(hero);
			if (!visibility.footer) clearFooterArtGlitch();
			start();
		});
		function frame(timestamp) {
			rafId = 0;
			if (reduced.matches || document.visibilityState === 'hidden' || (!visibility.hero && !visibility.footer)) return;
			var now = typeof timestamp === 'number' ? timestamp : performance.now();
			if (now - lastDraw >= 1000 / 30 - 0.5) {
				lastDraw = now;
				var wall = now / 1000;
				advanceGlitchState(gState, wall, CONFIG);
				if (visibility.hero) applyHeroBackdropGlitch(hero, wall - t0Img, gState.mag, gState.seed);
				if (visibility.footer) applyFooterArtGlitch(wall - t0Img, gState.mag, gState.seed);
			}
			rafId = window.requestAnimationFrame(frame);
		}
		function start() {
			hero.classList.toggle('arena-header-hero--paused', reduced.matches || document.visibilityState === 'hidden' || !visibility.hero);
			if (reduced.matches) {
				clearHeroBackdropGlitch(hero);
				clearFooterArtGlitch();
				return;
			}
			if (rafId)
				window.cancelAnimationFrame(rafId);
			rafId = 0;
			if (document.visibilityState === 'hidden' || (!visibility.hero && !visibility.footer)) return;
			lastDraw = 0;
			rafId = window.requestAnimationFrame(frame);
		}
		function onVis() {
			hero.classList.toggle('arena-header-hero--paused', reduced.matches || document.visibilityState === 'hidden' || !visibility.hero);
			if (document.visibilityState === 'hidden') {
				if (rafId)
					window.cancelAnimationFrame(rafId);
				rafId = 0;
				clearHeroBackdropGlitch(hero);
				clearFooterArtGlitch();
			} else if (!reduced.matches) start();
		}
		document.addEventListener('visibilitychange', onVis);
		if (typeof reduced.addEventListener === 'function') {
			reduced.addEventListener('change', function () {
				if (reduced.matches) {
					hero.classList.add('arena-header-hero--paused');
					if (rafId)
						window.cancelAnimationFrame(rafId);
					rafId = 0;
					clearHeroBackdropGlitch(hero);
					clearFooterArtGlitch();
				} else if (document.visibilityState !== 'hidden') start();
			});
		}
		window.requestAnimationFrame(function () {
			window.requestAnimationFrame(start);
		});
	}

	function enableCssFallback(canvas, fx) {
		if (fx)
			fx.classList.add('arena-header-fx--css-fallback');
		if (canvas) {
			canvas.style.display = 'none';
			canvas.setAttribute('aria-hidden', 'true');
		}
	}

	function main() {
		var hero = Array.from(document.querySelectorAll('.arena-header-hero')).find(function(el){return el.getBoundingClientRect().width>0;});
		if(!hero || hero.dataset.effectReady)return;
		hero.dataset.effectReady='true';
		var canvas = hero.querySelector('.arena-header-canvas');
		var fx = hero.querySelector('.arena-header-fx');
		if (!canvas || !hero)
			return;

		var pack = acquireGl(canvas);
		if (!pack) {
			enableCssFallback(canvas, fx);
			runHeroBackdropGlitchRaf(hero);
			return;
		}

		if (!runLiquid(pack.gl, pack.webgl2, canvas, hero)) {
			enableCssFallback(canvas, fx);
			runHeroBackdropGlitchRaf(hero);
		}
	}

	function scheduleMain() {
		var run = function () {
			if (typeof window.requestIdleCallback === 'function')
				window.requestIdleCallback(main, { timeout: 2200 });
			else
				window.setTimeout(main, 900);
		};
		if (document.readyState === 'complete')
			run();
		else
			window.addEventListener('load', run, { once: true });
	}

	var resizeTimer;window.addEventListener('resize',function(){clearTimeout(resizeTimer);resizeTimer=setTimeout(main,180);});
	scheduleMain();
})();
