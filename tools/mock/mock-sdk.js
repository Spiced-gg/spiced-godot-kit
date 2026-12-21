// @ts-check
/*
 * @spiced-gg/dev-tools mock SDK: a local stand-in for window.spiced, for testing
 * a game on your own machine.
 *
 * NOT the real SDK. On spiced.gg the platform injects the real one into your
 * build's entry document when you upload it; never ship this file in a build.
 * `spiced-dev-tools serve` loads it into the page head as an external script
 * served from the tool itself, so your game finds window.spiced where it will
 * on the platform.
 * It is a classic script with no imports, so it runs before your own scripts.
 *
 * Ported from the Godot kit's tools/mock-sdk.js (0.1.1). It covers every member
 * of the public SDK table (spiced-skills references/sdk.md), and CI type-checks
 * it against @spiced-gg/sdk-types, which is generated from the same table, so
 * a missing or misshaped member fails the build.
 *
 * It follows the documented shapes and rules: signed-out calls behave as the
 * "Signed-out players" list says, scores must be whole numbers, saves are
 * limited to 256 KB and an empty save is refused, and reportEvent's log rides
 * along with the next submitScore. Every rejection is an Error carrying the
 * `status` and `code` the real SDK sets. The mock raises no_session,
 * save_too_large, request_failed and config_unavailable, so your error branches
 * run locally; the real SDK can also raise rate_limited and network. Everything
 * else (rate limits, the Verified replay, moderation, purchases) is the
 * platform's job and is not imitated here.
 *
 * Where the public table is silent, the mock picks a behaviour and marks it
 * with a GUESS comment. Do not build a game on a guess: handle every published
 * error code.
 *
 * Query flags on the page URL:
 *   ?guest=1          play signed out
 *   ?config={"k":1}   pretend a remote config is published (URL-encoded JSON)
 */
(function () {
	'use strict';
	if (window.spiced) return;

	var params = new URLSearchParams(location.search);
	var signedIn = !params.has('guest');
	var store = (function () {
		try { return window.localStorage; } catch (e) { return null; }
	})();
	var KEY = 'spiced-mock:';
	var SAVE_LIMIT = 256 * 1024;
	// GUESS: the public table gives no rule for reportEvent action names; this
	// lowercase dotted form, up to 64 characters, is the Godot kit's.
	var ACTION = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/;
	/** @type {{ action: string, at: number, value?: number }[] | null} */
	var actionLog = [];
	var started = performance.now();

	/**
	 * @param {string} k
	 * @param {any} fallback
	 * @returns {any}
	 */
	function get(k, fallback) {
		try {
			var v = store && store.getItem(KEY + k);
			return v === null || v === undefined ? fallback : JSON.parse(v);
		} catch (e) { return fallback; }
	}
	/**
	 * @param {string} k
	 * @param {unknown} v
	 */
	function put(k, v) { try { if (store) store.setItem(KEY + k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } }
	/**
	 * The rejection shape the real SDK uses: an Error with `status` (the HTTP
	 * status, 0 when no response came back) and `code`. Games branch on `code`.
	 * @param {string} message
	 * @param {number} status
	 * @param {import("@spiced-gg/sdk-types").SpicedErrorCode} code
	 * @returns {import("@spiced-gg/sdk-types").SpicedError}
	 */
	function spicedError(message, status, code) {
		return Object.assign(new Error(message), { status: status, code: code });
	}
	function needSession() {
		return signedIn ? Promise.resolve() : Promise.reject(spicedError('spiced: no session', 0, 'no_session'));
	}
	/** @param {...unknown} args */
	function log(...args) { console.info('[spiced mock]', ...args); }
	/** @param {number} t */
	function utcDay(t) { return new Date(t).toISOString().slice(0, 10); }

	var user = { id: 'mock-player-0001', displayName: 'Local Tester' };

	/** @type {import("@spiced-gg/sdk-types").Spiced & { readonly mock: true }} */
	var spiced = {
		version: 1,
		// Not an SDK member: lets a selftest tell the mock from the real SDK.
		mock: true,
		ready: function () { return Promise.resolve(true); },
		isSignedIn: function () { return Promise.resolve(signedIn); },
		getUser: function () {
			return needSession().then(function () { return Object.assign({}, user); });
		},
		track: function (name, attributes) {
			// Signed out, track() silently does nothing (and still resolves).
			if (signedIn) log('track', name, attributes || {});
			return Promise.resolve();
		},
		load: function () {
			return needSession().then(function () { return get('save', null); });
		},
		save: function (data) {
			var raw = typeof data === 'string' ? data : JSON.stringify(data);
			// GUESS: the table says an empty save is refused but names no code;
			// the mock rejects an empty or unserialisable save as request_failed, 400.
			if (raw === undefined || raw === '') {
				return Promise.reject(spicedError('spiced: an empty save is refused', 400, 'request_failed'));
			}
			if (new Blob([raw]).size > SAVE_LIMIT) {
				return Promise.reject(spicedError('spiced: a save must be under 256 KB', 0, 'save_too_large'));
			}
			var text = raw;
			return needSession().then(function () {
				var version = get('save-version', 0) + 1;
				put('save', text);
				put('save-version', version);
				return { version: version };
			});
		},
		getIdentityToken: function () {
			return needSession().then(function () {
				// GUESS: there is no backend offline to sign a token, so the mock
				// rejects a signed-in call with request_failed and status 0.
				throw spicedError('mock: no identity tokens offline', 0, 'request_failed');
			});
		},
		reportEvent: function (action, value) {
			var name = String(action);
			// GUESS: what the real SDK does with a bad action name is not
			// published; the mock drops the whole log, as the Godot kit's does.
			if (name.length > 64 || !ACTION.test(name)) {
				console.warn('[spiced mock] invalid action name, log dropped:', name);
				actionLog = null;
				return;
			}
			if (actionLog === null) return;
			/** @type {{ action: string, at: number, value?: number }} */
			var entry = { action: name, at: Math.round(performance.now() - started) };
			if (value !== undefined) {
				var amount = Number(value);
				if (!isFinite(amount)) {
					console.warn('[spiced mock] value for', name, 'is not a finite number, log dropped');
					actionLog = null;
					return;
				}
				entry.value = amount;
			}
			actionLog.push(entry);
		},
		submitScore: function (score) {
			var sent = actionLog || [];
			actionLog = [];
			return needSession().then(function () {
				// GUESS: the table says the score is a whole number but not how a
				// fractional one fails; the mock rejects it as request_failed, 400.
				if (typeof score !== 'number' || !isFinite(score) || Math.floor(score) !== score) {
					throw spicedError('spiced: score must be a whole number', 400, 'request_failed');
				}
				var now = Date.now();
				/** @type {{ playerId: string, score: number, submittedAt: number }[]} */
				var rows = get('scores', []).filter(function (/** @type {{ playerId: string, score: number }} */ r) {
					return r.playerId !== user.id || r.score >= score;
				});
				if (!rows.some(function (r) { return r.playerId === user.id; })) {
					rows.push({ playerId: user.id, score: score, submittedAt: now });
				}
				put('scores', rows);
				var daily = get('daily', {});
				var today = utcDay(now);
				if (!daily[today] || daily[today] < score) daily[today] = score;
				put('daily', daily);
				log('submitScore', score, 'with', sent.length, 'logged actions');
				return { accepted: true, score: score, submittedAt: new Date(now).toISOString() };
			});
		},
		getScores: function (options) {
			return needSession().then(function () {
				var daily = typeof options === 'object' && options !== null &&
					/** @type {{ period?: unknown }} */ (options).period === 'daily';
				/** @type {{ playerId: string, score: number, submittedAt: number }[]} */
				var rows;
				if (daily) {
					var best = get('daily', {})[utcDay(Date.now())];
					rows = best === undefined ? [] : [{ playerId: user.id, score: best, submittedAt: Date.now() }];
				} else {
					rows = get('scores', []);
				}
				rows.sort(function (a, b) { return b.score - a.score; });
				// GUESS: the table says "the top of the leaderboard" without a
				// size; the mock returns at most 25 rows. It keeps only this
				// player's scores, and none are Verified.
				return {
					entries: rows.slice(0, 25).map(function (r, i) {
						return { rank: i + 1, score: r.score, playerId: r.playerId, verified: false, submittedAt: new Date(r.submittedAt).toISOString() };
					}),
				};
			});
		},
		getConfig: function () {
			// getConfig works signed out as well as in.
			var raw = params.get('config');
			if (!raw) return Promise.resolve({ version: 0, config: {} });
			try {
				return Promise.resolve({ version: 1, config: JSON.parse(raw) });
			} catch (e) {
				// GUESS: a ?config= that is not JSON stands in for "no answer",
				// so the mock rejects with config_unavailable, status 0.
				return Promise.reject(spicedError('mock: ?config= is not valid JSON', 0, 'config_unavailable'));
			}
		},
		getItems: function () {
			// The mock sells nothing, so the player holds no items.
			return needSession().then(function () { return { items: [] }; });
		},
		purchaseItem: function (itemId, currency) {
			// Resolves once "handed over", signed in or out; no purchase starts,
			// so onItemsChanged never fires.
			log('purchaseItem is not mocked:', itemId, currency === undefined ? 'cash' : currency);
			return Promise.resolve();
		},
		// No purchase ever starts here, so the callback never fires; the
		// returned unsubscribe function has nothing to undo.
		onItemsChanged: function () { return function () {}; },
		consumeItem: function (itemId) {
			log('consumeItem', itemId);
			return needSession().then(function () {
				// GUESS: the table says consumeItem rejects when the player holds
				// none, but not with which code or status. The mock holds no items
				// (getItems is always empty), so it always rejects, with
				// request_failed and status 0, the Godot kit's choice.
				throw spicedError('mock: the player has no ' + String(itemId) + ' to consume', 0, 'request_failed');
			});
		},
		getAchievements: function () {
			return needSession().then(function () {
				var earned = get('achievements', {});
				return { achievements: Object.keys(earned).map(function (k) { return Object.assign({}, earned[k]); }) };
			});
		},
		unlockAchievement: function (key) {
			// Never rejects. Signed out it resolves { unlocked: false }.
			if (!signedIn) {
				log('unlockAchievement', key, 'signed out, nothing unlocked');
				return Promise.resolve({ unlocked: false });
			}
			// GUESS: what the real SDK does with a key that is not a non-empty
			// string is not published; the mock resolves { unlocked: false }.
			if (typeof key !== 'string' || key === '') {
				log('unlockAchievement: bad key, nothing unlocked:', key);
				return Promise.resolve({ unlocked: false });
			}
			var earned = get('achievements', {});
			if (Object.prototype.hasOwnProperty.call(earned, key)) {
				return Promise.resolve({ unlocked: false, achievement: Object.assign({}, earned[key]) });
			}
			// GUESS: the mock has no approved achievement list, so any key
			// unlocks on its first call, named after its key, never hidden.
			var achievement = { key: key, name: key, description: '', hidden: false, earned: true, earnedAt: new Date().toISOString() };
			earned[key] = achievement;
			put('achievements', earned);
			log('unlockAchievement', key, 'unlocked');
			return Promise.resolve({ unlocked: true, achievement: Object.assign({}, achievement) });
		},
		signalReady: function () { log('signalReady'); },
		openExternal: function (url) { log('openExternal', url); },
	};

	Object.defineProperty(window, 'spiced', { value: spiced, writable: true, configurable: true, enumerable: true });
	log(signedIn ? 'signed in as ' + user.displayName : 'signed out (guest)');
})();
