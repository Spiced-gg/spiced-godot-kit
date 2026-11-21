/*
 * Spiced Godot web shell: boot code (spiced-godot-kit).
 * Copyright (c) 2026 Kinetic Flux, LLC. MIT License.
 * Derived from Godot Engine's web shell (MIT, Copyright (c) 2014-present Godot Engine contributors).
 *
 * Godot's stock shell runs this logic from an inline <script>. Here it lives in a
 * file, so a strict Content Security Policy (script-src 'self', no 'unsafe-inline')
 * runs it. Differences from the stock shell:
 *
 * - The engine configuration is read from the JSON data block in index.html instead
 *   of a const the exporter writes into script. Same values, same source.
 * - No service worker for cross-origin isolation. spiced.gg sends COOP and COEP on
 *   every game response, and the kit's default preset is single-threaded anyway.
 *   Safari and every iPhone/iPad browser still won't isolate the play page, so a
 *   threaded build doesn't run there. Threaded builds on other hosts need those
 *   headers from the host.
 * - No platform bridge. spiced.gg injects its SDK (window.spiced) into your build
 *   when you upload it; GDScript reaches it through JavaScriptBridge.
 *
 * Godot's export does not copy this file next to index.html. The kit's
 * addons/spiced_shell export plugin does that for you; without it, copy boot.js
 * into the export folder yourself.
 *
 * Full licence and third-party notices: LICENSE and NOTICE.md in spiced-godot-kit.
 */

(function () {
	'use strict';

	var status = document.getElementById('status');
	var statusNotice = document.getElementById('status-notice');

	function fail(message) {
		if (statusNotice) statusNotice.textContent = message;
		console.error('godot boot:', message);
	}

	if (typeof Engine === 'undefined') {
		fail('The engine script did not load. Open the exported index.html, with the export\'s .js, .wasm and .pck files next to it.');
		return;
	}
	var config, threads, engine;
	try {
		config = JSON.parse(document.getElementById('godot-config').textContent);
		// The exporter writes the threads flag separately from the engine config.
		threads = JSON.parse(document.getElementById('godot-threads').textContent) === true;
		engine = new Engine(config);
	} catch (error) {
		fail('Could not read the engine configuration (' + (error && error.message ? error.message : String(error)) + '). Open the exported index.html, not the shell itself.');
		return;
	}

	var missing = Engine.getMissingFeatures({ threads: threads });
	if (missing.length !== 0) {
		fail('This browser is missing: ' + missing.join(', '));
		return;
	}

	engine
		.startGame({
			onProgress: function (current, total) {
				if (total > 0) statusNotice.textContent = Math.round((current / total) * 100) + '%';
			},
		})
		.then(function () {
			status.remove();
			// Safe everywhere: only spiced.gg defines window.spiced.
			if (window.spiced && typeof window.spiced.signalReady === 'function') window.spiced.signalReady();
		})
		.catch(function (error) {
			fail(error && error.message ? error.message : String(error));
		});
})();
