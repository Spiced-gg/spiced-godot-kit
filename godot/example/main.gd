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
## "SELFTEST PASS ..." lines to the browser console. It only runs against the mock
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

func _selftest() -> void:
	var check := func(label: String, ok: bool, detail := "") -> void:
		print("SELFTEST %s %s %s" % ["PASS" if ok else "FAIL", label, detail])

	var r: Array = await JsAwait.new().run(spiced.ready())
	check.call("ready", r[0] and _truthy(r[1]))
	check.call("signed_in", signed_in, str(signed_in))
	check.call("config_merged", int(config["points_per_heat"]) != 0, JSON.stringify(config))

	r = await JsAwait.new().run(spiced.save(JSON.stringify({"v": 1, "best": 42, "saved_at": 1})))
	check.call("save", r[0], str(JsAwait.to_variant(r[1])) if r[0] else r[1]["message"])
	r = await JsAwait.new().run(spiced.load())
	check.call("load_roundtrip", r[0] and str(r[1]).contains("42"), str(r[1]) if r[0] else r[1]["message"])

	for i in 3:
		_on_grab()
	var expected := 0
	for h in [2, 3, 4]:
		expected += int(config["points_per_heat"]) * h
	check.call("score_math", points == expected, "%d == %d" % [points, expected])
	await _on_end()
	r = await JsAwait.new().run(spiced.getScores(JsAwait.js_object({"period": "daily"})))
	var board = JsAwait.to_variant(r[1]) if r[0] else null
	if not (board is Dictionary):
		board = {}
	# The daily board keeps only the player's best of the day, which can beat this run.
	var found := last_submit_accepted
	for e in board.get("entries", []):
		if int(e["score"]) >= expected:
			found = true
	check.call("submit_and_board", found, JSON.stringify(board))

	r = await JsAwait.new().run(spiced.submitScore(1.5))
	var err: Dictionary = {} if r[0] else r[1]
	var rejected: bool = err.get("code") == "request_failed" and err.get("status") == 400
	check.call("fractional_rejected", rejected, "%s %s %s" % [err.get("code"), err.get("status"), err.get("message")])
	r = await JsAwait.new().run(spiced.getUser())
	check.call("get_user", r[0], JSON.stringify(JsAwait.to_variant(r[1])) if r[0] else r[1]["message"])
	print("SELFTEST DONE")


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
