extends Control
## Spiced kit example: every SDK pattern spiced.gg's Godot web tutorial series
## teaches, in one small scene.
##
## Tap "Grab pepper" to raise the heat (1 to 5); each grab scores 10 x heat.
## "End run" submits the score. Works three ways:
##   - in the editor or a desktop build: offline, local save only
##   - in a browser with no SDK (itch.io, your own server): local save only
##   - on spiced.gg, or the kit's serve mock: cloud save, leaderboard, config, events
##
## Open the page with ?selftest=1 and it runs every call once and prints
## "SELFTEST PASS ..." lines to the browser console, then puts the same results on
## the page as JSON in <pre id="selftest-report" data-done>. It only runs against the mock
## SDK from the kit's serve (tools/), because it writes a test save and submits scores.

const SAVE_PATH := "user://save.json"
const SAVE_VERSION := 1
## Remote config defaults. Declare the same keys in platform.json; getConfig()
## returns { version: 0, config: {} } until you publish a config, so the game always
## keeps its own defaults.
const CONFIG_DEFAULTS := {"points_per_heat": 10, "max_heat": 5}

var spiced: JavaScriptObject  # window.spiced, or null when the page has no SDK
var signed_in := false
var config := CONFIG_DEFAULTS.duplicate()
var save_data := {"v": SAVE_VERSION, "best": 0, "saved_at": 0}

var heat := 1
var points := 0
var playing := true
var last_submit_accepted := false  # the self-test reads this

var _status: Label
var _score: Label
var _board: Label
var _grab: Button
var _end: Button


func _ready() -> void:
	_build_ui()
	_load_local()
	if not OS.has_feature("web"):
		_set_status("Offline (not a web build). Local save only.")
		_refresh()
		return
	# Check before get_interface: asking for a missing interface logs an engine error.
	if _truthy(JavaScriptBridge.eval("typeof window.spiced === 'object' && window.spiced !== null", true)):
		spiced = JavaScriptBridge.get_interface("spiced")
	if spiced == null:
		_set_status("No Spiced SDK on this page. Local save only.")
		_refresh()
		return
	await _connect_spiced()
	if _query_flag("selftest"):
		if _truthy(spiced.mock):
			await _selftest()
		else:
			print("[kit] ?selftest=1 ignored: the self-test only runs against the kit's serve mock SDK")
			_write_report({"error": "selftest runs against the dev-tools mock only, and the real spiced.gg SDK is present"})


func _connect_spiced() -> void:
	await JsAwait.new().run(spiced.ready())
	var r: Array = await JsAwait.new().run(spiced.isSignedIn())
	signed_in = r[0] and _truthy(r[1])
	if signed_in:
		var u: Array = await JsAwait.new().run(spiced.getUser())
		var user = JsAwait.to_variant(u[1]) if u[0] else null
		_set_status("Hi, %s" % (user.get("displayName", "player") if user is Dictionary else "player"))
		await _load_cloud()
	else:
		_set_status("Playing as a guest. Sign in to save to the cloud.")
	await _load_config()
	spiced.track("run.start")
	await _show_board("all")
	_refresh()


# --- Gameplay -------------------------------------------------------------

func _on_grab() -> void:
	if not playing:
		_restart()
		return
	heat = mini(heat + 1, int(config["max_heat"]))
	points += int(config["points_per_heat"]) * heat
	if spiced:
		spiced.reportEvent("pepper.collect")  # local only; rides along with submitScore
	_refresh()


func _on_end() -> void:
	# Submit on the transition, once. Never from _process.
	if not playing:
		return
	playing = false
	var score := points
	if score > int(save_data["best"]):
		save_data["best"] = score
		_save_local()
		if spiced:
			_save_cloud()
	if spiced:
		var attrs := JsAwait.js_object({"heat": heat, "score": score})
		spiced.track("run.end", attrs)
		var r: Array = await JsAwait.new().run(spiced.submitScore(score))
		last_submit_accepted = r[0] and r[1] is JavaScriptObject and _truthy(r[1].accepted)
		_set_status("Score submitted." if r[0] else "Score not submitted: %s" % r[1]["message"])
		await _show_board("all")
	_refresh()


func _restart() -> void:
	heat = 1
	points = 0
	playing = true
	if spiced:
		spiced.track("run.start")
	_refresh()


# --- Saves ----------------------------------------------------------------

func _load_local() -> void:
	if not FileAccess.file_exists(SAVE_PATH):
		return
	var parsed = JSON.parse_string(FileAccess.get_file_as_string(SAVE_PATH))
	if parsed is Dictionary and int(parsed.get("v", 0)) == SAVE_VERSION:
		save_data = parsed


func _save_local() -> void:
	save_data["saved_at"] = int(Time.get_unix_time_from_system())
	var f := FileAccess.open(SAVE_PATH, FileAccess.WRITE)
	if f == null:
		_set_status("Local save failed: %s" % error_string(FileAccess.get_open_error()))
		return
	f.store_string(JSON.stringify(save_data))
	f.close()
	if OS.has_feature("web"):
		JavaScriptBridge.force_fs_sync()


func _load_cloud() -> void:
	var r: Array = await JsAwait.new().run(spiced.load())
	if not r[0]:
		_cloud_failed("load", r[1])
		return
	if r[1] == null:
		return  # no cloud save yet
	var cloud = JSON.parse_string(str(r[1]))
	if not (cloud is Dictionary):
		return
	# Newest wins, but a best score only ever goes up.
	var best := maxi(int(save_data["best"]), int(cloud.get("best", 0)))
	if int(cloud.get("saved_at", 0)) > int(save_data["saved_at"]):
		save_data = cloud
	save_data["best"] = best
	_save_local()


func _save_cloud() -> void:
	var r: Array = await JsAwait.new().run(spiced.save(JSON.stringify(save_data)))
	if not r[0]:
		_cloud_failed("save", r[1])


# Branch on the code, not the message. Signed out: the local save already has it.
func _cloud_failed(action: String, err: Dictionary) -> void:
	if err["code"] == "no_session":
		print("[kit] Cloud %s skipped (no_session). Kept the local save." % action)
	else:
		_set_status("Cloud %s failed: %s" % [action, err["message"]])


# --- Remote config and leaderboard -----------------------------------------

func _load_config() -> void:
	var r: Array = await JsAwait.new().run(spiced.getConfig())
	if not r[0]:
		return
	var live = JsAwait.to_variant(r[1])
	if live is Dictionary and live.get("config") is Dictionary:
		for key in live["config"]:
			if CONFIG_DEFAULTS.has(key):
				config[key] = live["config"][key]


func _show_board(period: String) -> void:
	var opts := JsAwait.js_object({"period": period})
	var r: Array = await JsAwait.new().run(spiced.getScores(opts))
	var data = JsAwait.to_variant(r[1]) if r[0] else null
	if not (data is Dictionary):
		_board.text = "Leaderboard unavailable."
		return
	var lines := PackedStringArray(["%s board" % ("Today's" if period == "daily" else "All-time")])
	for e in data.get("entries", []).slice(0, 5):
		lines.append("%d. %s  %d" % [int(e["rank"]), str(e["playerId"]).left(6), int(e["score"])])
	if lines.size() == 1:
		lines.append("No scores yet.")
	_board.text = "\n".join(lines)


# --- Self test --------------------------------------------------------------

# One check per public SDK member, in the docs' order: 20 members, the count
# @spiced-gg/sdk-types declares. Add &guest=1 to run it signed out: each check
# then expects what the docs' "Signed-out players" list says (no_session
# rejections, track() doing nothing, unlockAchievement resolving unlocked: false).

## The published error codes (the docs' Errors table).
const PUBLISHED_CODES := ["rate_limited", "request_failed", "network", "no_session", "save_too_large", "config_unavailable"]

var _st_passed := 0
var _st_total := 0
var _st_members: Array[Dictionary] = []  # one {member, ok, note} per check, for the report
var _st_items_cb: JavaScriptObject  # onItemsChanged's callback must outlive the call


func _check(member: String, ok: bool, detail := "") -> void:
	_st_total += 1
	if ok:
		_st_passed += 1
	_st_members.append({"member": member, "ok": ok, "note": detail})
	print("SELFTEST %s %s %s" % ["PASS" if ok else "FAIL", member, detail])


## Puts the report on the page as <pre id="selftest-report" data-done hidden>,
## the same JSON the JS kits' selftest writes, so a browser runner (the Safari
## gate) reads one format for every kit. Built with DOM calls, not eval, so a
## note with quotes in it can't break the page.
static func _write_report(report: Dictionary) -> void:
	var document := JavaScriptBridge.get_interface("document")
	var pre: JavaScriptObject = document.createElement("pre")
	pre.id = "selftest-report"
	pre.hidden = true
	pre.textContent = JSON.stringify(report)
	pre.setAttribute("data-done", "")
	document.body.appendChild(pre)


## True when a JsAwait result rejected with `code`.
static func _rejected_with(r: Array, code: String) -> bool:
	return not r[0] and r[1]["code"] == code


## A JsAwait result as one line for the report.
static func _why(r: Array) -> String:
	if r[0]:
		return "resolved %s" % JSON.stringify(JsAwait.to_variant(r[1]))
	return "rejected %s (status %d) %s" % [r[1]["code"], r[1]["status"], r[1]["message"]]


func _selftest() -> void:
	var guest := _query_flag("guest")
	var stamp := int(Time.get_unix_time_from_system())
	var r: Array

	var v = spiced.version
	_check("version", (v is int or v is float) and int(v) == 1, str(v))

	r = await JsAwait.new().run(spiced.ready())
	_check("ready", r[0] and _truthy(r[1]), _why(r))

	r = await JsAwait.new().run(spiced.isSignedIn())
	_check("isSignedIn", r[0] and _truthy(r[1]) == (not guest), "%s, page is %s" % [_why(r), "a guest" if guest else "signed in"])

	r = await JsAwait.new().run(spiced.getUser())
	if guest:
		_check("getUser", _rejected_with(r, "no_session"), _why(r))
	else:
		var u = JsAwait.to_variant(r[1]) if r[0] else null
		_check("getUser", u is Dictionary and u.get("id") is String and u.get("displayName") is String, _why(r))

	r = await JsAwait.new().run(spiced.track("selftest.run", JsAwait.js_object({"signed_in": not guest})))
	_check("track", r[0], _why(r) + (" (does nothing signed out)" if guest else ""))

	var body := JSON.stringify({"v": SAVE_VERSION, "best": 42, "saved_at": stamp})
	r = await JsAwait.new().run(spiced.save(body))
	if guest:
		_check("save", _rejected_with(r, "no_session"), _why(r))
	else:
		var again: Array = await JsAwait.new().run(spiced.save(body))
		var empty: Array = await JsAwait.new().run(spiced.save(""))
		var a = JsAwait.to_variant(r[1]) if r[0] else null
		var b = JsAwait.to_variant(again[1]) if again[0] else null
		var grew: bool = a is Dictionary and b is Dictionary and float(b.get("version", 0)) > float(a.get("version", 0))
		_check("save", grew and _rejected_with(empty, "request_failed"),
			"%s then %s; empty save %s" % [_why(r), _why(again), _why(empty)])

	r = await JsAwait.new().run(spiced.load())
	if guest:
		_check("load", _rejected_with(r, "no_session"), _why(r))
	else:
		_check("load", r[0] and str(r[1]) == body, _why(r))

	r = await JsAwait.new().run(spiced.getIdentityToken())
	if guest:
		_check("getIdentityToken", _rejected_with(r, "no_session"), _why(r))
	else:
		var jwt: bool = r[0] and r[1] is String and r[1].split(".").size() == 3
		_check("getIdentityToken", jwt or (not r[0] and r[1]["code"] in PUBLISHED_CODES), _why(r))

	spiced.reportEvent("example.event", 10)
	spiced.reportEvent("example.event")
	_check("reportEvent", true, "logged 2 actions for the next submitScore")

	# Signed in, play one run through the game's own code: three grabs, then End
	# run, which submits the score. Then a fractional score must be refused.
	var expected := 0
	if guest:
		r = await JsAwait.new().run(spiced.submitScore(120))
		_check("submitScore", _rejected_with(r, "no_session"), _why(r))
	else:
		if not playing:
			_restart()
		var h := heat
		expected = points
		for i in 3:
			h = mini(h + 1, int(config["max_heat"]))
			expected += int(config["points_per_heat"]) * h
		for i in 3:
			_on_grab()
		var scored := points
		await _on_end()
		var frac: Array = await JsAwait.new().run(spiced.submitScore(1.5))
		var frac_ok: bool = _rejected_with(frac, "request_failed") and frac[1]["status"] == 400
		_check("submitScore", last_submit_accepted and scored == expected and frac_ok,
			"run scored %d (expected %d), accepted=%s; fractional %s" % [scored, expected, last_submit_accepted, _why(frac)])

	r = await JsAwait.new().run(spiced.getScores())
	if guest:
		_check("getScores", _rejected_with(r, "no_session"), _why(r))
	else:
		var d: Array = await JsAwait.new().run(spiced.getScores(JsAwait.js_object({"period": "daily"})))
		var all = JsAwait.to_variant(r[1]) if r[0] else null
		var day = JsAwait.to_variant(d[1]) if d[0] else null
		var shaped: bool = all is Dictionary and all.get("entries") is Array and day is Dictionary and day.get("entries") is Array
		# The daily board keeps the player's best of the day, at least this run.
		var best_today := 0
		if shaped:
			for e in day["entries"]:
				best_today = maxi(best_today, int(e["score"]))
		_check("getScores", shaped and best_today >= expected,
			"all-time %s; daily best %d (run %d)" % [_why(r), best_today, expected])

	r = await JsAwait.new().run(spiced.getConfig())
	var c = JsAwait.to_variant(r[1]) if r[0] else null
	var c_ok: bool = c is Dictionary and (c.get("version") is float or c.get("version") is int) and c.get("config") is Dictionary
	_check("getConfig", c_ok and int(config["points_per_heat"]) != 0, "%s; merged %s" % [_why(r), JSON.stringify(config)])

	r = await JsAwait.new().run(spiced.getItems())
	if guest:
		_check("getItems", _rejected_with(r, "no_session"), _why(r))
	else:
		var items = JsAwait.to_variant(r[1]) if r[0] else null
		_check("getItems", items is Dictionary and items.get("items") is Array, _why(r))

	r = await JsAwait.new().run(spiced.purchaseItem("example_item", "spice"))
	_check("purchaseItem", r[0], _why(r) + " once handed over (the mock starts no purchase)")

	_st_items_cb = JavaScriptBridge.create_callback(func(_args: Array) -> void: pass)
	var off = spiced.onItemsChanged(_st_items_cb)
	if off is JavaScriptObject:
		JavaScriptBridge.get_interface("Reflect").apply(off, null, JavaScriptBridge.create_object("Array"))
	_check("onItemsChanged", off is JavaScriptObject, "returned an unsubscribe function, called it")

	r = await JsAwait.new().run(spiced.consumeItem("example_item"))
	if guest:
		_check("consumeItem", _rejected_with(r, "no_session"), _why(r))
	else:
		var left = JsAwait.to_variant(r[1]) if r[0] else null
		var consumed: bool = left is Dictionary and (left.get("quantity") is float or left.get("quantity") is int)
		_check("consumeItem", consumed or (not r[0] and r[1]["code"] in PUBLISHED_CODES), _why(r))

	r = await JsAwait.new().run(spiced.getAchievements())
	if guest:
		_check("getAchievements", _rejected_with(r, "no_session"), _why(r))
	else:
		var earned = JsAwait.to_variant(r[1]) if r[0] else null
		_check("getAchievements", earned is Dictionary and earned.get("achievements") is Array, _why(r))

	var key := "selftest_%d" % stamp
	var first: Array = await JsAwait.new().run(spiced.unlockAchievement(key))
	var second: Array = await JsAwait.new().run(spiced.unlockAchievement(key))
	var f = JsAwait.to_variant(first[1]) if first[0] else null
	var g = JsAwait.to_variant(second[1]) if second[0] else null
	var f_unlocked: bool = f is Dictionary and f.get("unlocked") is bool and f["unlocked"]
	var g_unlocked: bool = g is Dictionary and g.get("unlocked") is bool and g["unlocked"]
	if guest:
		_check("unlockAchievement", f is Dictionary and not f_unlocked, _why(first))
	else:
		_check("unlockAchievement", f_unlocked and g is Dictionary and not g_unlocked, "%s then %s" % [_why(first), _why(second)])

	spiced.signalReady()
	_check("signalReady", true, "called")

	spiced.openExternal("https://spiced.gg")
	_check("openExternal", true, "called")

	print("SELFTEST %d of %d passing (%s)" % [_st_passed, _st_total, "guest" if guest else "signed in"])
	print("SELFTEST DONE")
	_write_report({"mock": true, "signedIn": signed_in, "sdkVersion": spiced.version, "passed": _st_passed, "total": _st_total, "members": _st_members})


# --- UI -------------------------------------------------------------------

func _build_ui() -> void:
	var box := VBoxContainer.new()
	box.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT, Control.PRESET_MODE_MINSIZE, 24)
	box.add_theme_constant_override("separation", 14)
	add_child(box)
	_status = Label.new()
	_status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_score = Label.new()
	_score.add_theme_font_size_override("font_size", 28)
	_grab = Button.new()
	_grab.custom_minimum_size = Vector2(0, 56)  # big enough for a thumb
	_grab.pressed.connect(_on_grab)
	_end = Button.new()
	_end.text = "End run"
	_end.custom_minimum_size = Vector2(0, 56)
	_end.pressed.connect(_on_end)
	_board = Label.new()
	for c in [_status, _score, _grab, _end, _board]:
		box.add_child(c)


func _refresh() -> void:
	_score.text = "Heat %d/%d   Score %d   Best %d" % [heat, int(config["max_heat"]), points, int(save_data["best"])]
	_grab.text = "Grab pepper" if playing else "Play again"
	_end.disabled = not playing


func _set_status(text: String) -> void:
	_status.text = text
	print("[kit] ", text)


func _query_flag(flag: String) -> bool:
	var v = JavaScriptBridge.eval("new URLSearchParams(location.search).has(%s)" % JSON.stringify(flag), true)
	return _truthy(v)


## JavaScriptBridge can hand a JS boolean back as a bool or as an int (eval can do
## the latter), so compare loosely.
static func _truthy(v) -> bool:
	if v is bool:
		return v
	if v is int or v is float:
		return v != 0
	return false
