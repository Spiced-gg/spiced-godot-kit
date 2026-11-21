class_name JsAwait
extends RefCounted
## Await a JavaScript Promise from GDScript.
##
##     var r: Array = await JsAwait.new().run(spiced.load())
##     if r[0]: print("save: ", r[1])     # [true, value]
##     else: print(r[1]["code"])           # [false, {message, code, status}]
##
## Why a class: JavaScriptBridge.create_callback() returns a JavaScriptObject that
## must stay referenced until JavaScript calls it, or it is freed and silently never
## fires. This object holds both callbacks for as long as the Promise is pending.
##
## Values come back as Godot types for strings, numbers, bools and null. Objects and
## arrays come back as JavaScriptObject; pass them to JsAwait.to_variant() for plain
## Dictionaries and Arrays.
##
## A failure is always a Dictionary {"message": String, "code": String, "status": int}.
## The SDK's errors fill in all three (status is 0 when no request was made). Any
## other rejection, such as a plain string, gives its text as message, "" and 0.

signal done(result: Array)

var _ok_cb: JavaScriptObject
var _err_cb: JavaScriptObject
var _settled := false
# Keeps pending instances alive, so a one-liner like `await JsAwait.new().run(p)`
# works. A Signal alone does not keep its object alive.
static var _pending: Array[JsAwait] = []


## Starts waiting on `promise` and returns the `done` signal, so you can
## `await JsAwait.new().run(p)` in one line. The result is [ok: bool, value], and
## value is the failure Dictionary described above when ok is false.
func run(promise: JavaScriptObject) -> Signal:
	if promise == null:
		_pending.append(self)
		_settle.call_deferred(false, _failure("not a Promise (are you running on the web?)"))
		return done
	_pending.append(self)
	_ok_cb = JavaScriptBridge.create_callback(_on_ok)
	_err_cb = JavaScriptBridge.create_callback(_on_err)
	promise.then(_ok_cb, _err_cb)
	return done


func _on_ok(args: Array) -> void:
	_settle(true, args[0] if args.size() > 0 else null)


func _on_err(args: Array) -> void:
	_settle(false, _failure(args[0] if args.size() > 0 else null))


# Turns a rejection reason into {message, code, status}. Missing fields become "", "" and 0.
static func _failure(reason) -> Dictionary:
	if reason == null:
		return {"message": "", "code": "", "status": 0}
	if not (reason is JavaScriptObject):
		return {"message": str(reason), "code": "", "status": 0}
	var message = reason.message
	var code = reason.code
	var status = reason.status  # a JS number arrives as a float
	return {
		"message": str(message) if message != null else "",
		"code": str(code) if code != null else "",
		"status": int(status) if (status is float or status is int) else 0,
	}


func _settle(ok: bool, value) -> void:
	if _settled:
		return
	_settled = true
	done.emit([ok, value])
	# Let the callbacks go now that JavaScript is finished with them.
	_ok_cb = null
	_err_cb = null
	# Deferred, so this object is never released while one of its own methods runs.
	_pending.erase.call_deferred(self)


## Converts a JavaScriptObject (object or array) into Dictionary/Array via JSON.
## Anything JSON can't carry (functions, undefined) is dropped, as in JSON.stringify.
static func to_variant(value) -> Variant:
	if not (value is JavaScriptObject):
		return value
	var json_api := JavaScriptBridge.get_interface("JSON")
	var text = json_api.stringify(value)
	if text == null:
		return null
	return JSON.parse_string(text)


## Builds a plain JavaScript object from a Dictionary, for SDK calls that take
## options or attributes, e.g. spiced.getScores(JsAwait.js_object({"period": "daily"})).
static func js_object(data: Dictionary) -> JavaScriptObject:
	var json_api := JavaScriptBridge.get_interface("JSON")
	return json_api.parse(JSON.stringify(data))
