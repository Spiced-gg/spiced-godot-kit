/*
 * A local stand-in for the spiced.gg SDK (window.spiced), for testing on your machine.
 *
 * NOT the real SDK. On spiced.gg the platform injects the real one into your build
 * when you upload it, and each build keeps the SDK version it was uploaded with;
 * never ship this file in a build. tools/serve.py injects
 * it into <head> the same way, so your game finds window.spiced exactly where it
 * will on the platform.
 *
 * It follows the documented shapes (spiced.gg/developers/docs, SDK section) and a
 * few documented rules: signed-out calls reject (except unlockAchievement, which
 * resolves { unlocked: false }), scores must be whole numbers,
 * saves are limited to 256 KB, reportEvent names are lowercase dotted form and its
 * log rides along with the next submitScore. Errors carry the same `status` and
 * `code` the real SDK sets. The mock raises no_session, save_too_large,
 * request_failed and config_unavailable, so your error branches run locally too;
 * the real SDK can also raise rate_limited and network. Everything else
 * (rate limits, log caps of 2,000 entries and 64 KB, the Verified replay and max
 * score, hidden short sessions, moderation) is the platform's job and is not
 * imitated here.
 *
 * Achievements and consumables (added in 0.1.1):
 *   unlockAchievement(key)  The mock has no approved achievement list, so any key
 *                           unlocks locally on its first call and is kept in
 *                           localStorage. Later calls resolve unlocked: false.
 *   getAchievements()       Lists the achievements unlocked that way.
 *   consumeItem(itemId)     Always rejects with request_failed: the mock holds no
 *                           items (getItems is always empty), so there is never a
 *                           unit to use up.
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
	var ACTION = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/;
	var actionLog = [];
	var started = performance.now();

	function get(k, fallback) {
		try { var v = store && store.getItem(KEY + k); return v === null || v === undefined ? fallback : JSON.parse(v); }
		catch (e) { return fallback; }
	}
	function put(k, v) { try { store && store.setItem(KEY + k, JSON.stringify(v)); } catch (e) {} }
	// The real SDK stamps every rejection with `status` (the HTTP status, or 0 when
	// no request was made) and `code`. Games branch on `code`, so the mock does too.
	function withCode(error, status, code) { error.status = status; error.code = code; return error; }
	function needSession() {
		return signedIn ? Promise.resolve() : Promise.reject(withCode(new Error('spiced: no session'), 0, 'no_session'));
	}
	function log() { console.info.apply(console, ['[spiced mock]'].concat([].slice.call(arguments))); }
	function utcDay(t) { return new Date(t).toISOString().slice(0, 10); }

	var user = { id: 'mock-player-0001', displayName: 'Local Tester' };

	window.spiced = {
		version: 1,
		mock: true,
		ready: function () { return Promise.resolve(true); },
		isSignedIn: function () { return Promise.resolve(signedIn); },
		getUser: function () { return needSession().then(function () { return Object.assign({}, user); }); },
		track: function (name, attributes) {
			if (signedIn) log('track', name, attributes || {});
			return Promise.resolve();
		},
		load: function () { return needSession().then(function () { return get('save', null); }); },
		save: function (data) {
			var raw = typeof data === 'string' ? data : JSON.stringify(data);
			if (new Blob([raw]).size > 256 * 1024) return Promise.reject(withCode(new Error('spiced: a save must be under 256 KB.'), 0, 'save_too_large'));
			return needSession().then(function () {
				var version = get('save-version', 0) + 1;
				put('save', raw);
				put('save-version', version);
				return { version: version };
			});
		},
		reportEvent: function (action, value) {
			var name = String(action);
			if (name.length > 64 || !ACTION.test(name)) { console.warn('[spiced mock] invalid action name, log dropped:', name); actionLog = null; return; }
			if (actionLog === null) return;
			var entry = { action: name, at: Math.round(performance.now() - started) };
			if (value !== undefined) {
				var amount = Number(value);
				if (!isFinite(amount)) { console.warn('[spiced mock] value for', name, 'is not a finite number, log dropped'); actionLog = null; return; }
				entry.value = amount;
			}
			actionLog.push(entry);
		},
		submitScore: function (score) {
			var log_ = actionLog || [];
			actionLog = [];
			return needSession().then(function () {
				// The real SDK sends a fractional score to the server, which refuses it.
				if (typeof score !== 'number' || !isFinite(score) || Math.floor(score) !== score) {
					throw withCode(new Error('spiced: score must be a whole number'), 400, 'request_failed');
				}
				var now = Date.now();
				var rows = get('scores', []).filter(function (r) { return r.playerId !== user.id || r.score >= score; });
				if (!rows.some(function (r) { return r.playerId === user.id; })) rows.push({ playerId: user.id, score: score, submittedAt: now });
				put('scores', rows);
				var daily = get('daily', {});
				var today = utcDay(now);
				if (!daily[today] || daily[today] < score) daily[today] = score;
				put('daily', daily);
				log('submitScore', score, 'with', log_.length, 'logged actions');
				return { accepted: true, score: score, submittedAt: new Date(now).toISOString() };
			});
		},
		getScores: function (options) {
			// Signed out, this rejects with no_session, as the real SDK does.
			if (!signedIn) return needSession();
			var period = options && options.period === 'daily' ? 'daily' : 'all';
			var rows;
			if (period === 'daily') {
				var best = get('daily', {})[utcDay(Date.now())];
				rows = best === undefined ? [] : [{ playerId: user.id, score: best, submittedAt: Date.now() }];
			} else {
				rows = get('scores', []);
			}
			rows.sort(function (a, b) { return b.score - a.score; });
			return Promise.resolve({
				entries: rows.slice(0, 25).map(function (r, i) {
					return { rank: i + 1, score: r.score, playerId: r.playerId, verified: false, submittedAt: new Date(r.submittedAt).toISOString() };
				}),
			});
		},
		getConfig: function () {
			var raw = params.get('config');
			if (!raw) return Promise.resolve({ version: 0, config: {} });
			try { return Promise.resolve({ version: 1, config: JSON.parse(raw) }); }
			catch (e) { return Promise.reject(withCode(new Error('mock: ?config= is not valid JSON'), 0, 'config_unavailable')); }
		},
		getIdentityToken: function () {
			return needSession().then(function () { throw withCode(new Error('mock: no identity tokens offline'), 0, 'request_failed'); });
		},
		getItems: function () { return needSession().then(function () { return { items: [] }; }); },
		purchaseItem: function () { log('purchaseItem is not mocked'); return Promise.resolve(); },
		consumeItem: function (itemId) {
			log('consumeItem', itemId);
			return needSession().then(function () {
				// getItems is always empty here, so the player never holds a unit. The docs
				// give no HTTP status for this case; 0 is the mock's guess.
				throw withCode(new Error('mock: the player has no ' + itemId + ' to consume'), 0, 'request_failed');
			});
		},
		getAchievements: function () {
			return needSession().then(function () {
				var earned = get('achievements', {});
				return { achievements: Object.keys(earned).map(function (k) { return Object.assign({}, earned[k]); }) };
			});
		},
		unlockAchievement: function (key) {
			// The real SDK never rejects this call, so neither does the mock.
			if (!signedIn) { log('unlockAchievement', key, 'signed out, nothing unlocked'); return Promise.resolve({ unlocked: false }); }
			if (typeof key !== 'string' || key === '') { log('unlockAchievement: bad key, nothing unlocked:', key); return Promise.resolve({ unlocked: false }); }
			var earned = get('achievements', {});
			if (Object.prototype.hasOwnProperty.call(earned, key)) {
				return Promise.resolve({ unlocked: false, achievement: Object.assign({}, earned[key]) });
			}
			var achievement = { key: key, name: key, description: '', hidden: false, earned: true, earnedAt: new Date().toISOString() };
			earned[key] = achievement;
			put('achievements', earned);
			log('unlockAchievement', key, 'unlocked');
			return Promise.resolve({ unlocked: true, achievement: Object.assign({}, achievement) });
		},
		onItemsChanged: function () { return function () {}; },
		signalReady: function () { log('signalReady'); },
		openExternal: function (url) { log('openExternal', url); },
	};
	log(signedIn ? 'signed in as ' + user.displayName : 'signed out (guest)');
})();
