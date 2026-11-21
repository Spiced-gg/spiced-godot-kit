@tool
extends EditorExportPlugin
## Godot's web export writes the custom HTML shell into the export folder but nothing
## else from the shell's folder. A shell that loads boot.js then 404s on it, and the
## browser reports a MIME type error that looks like a server problem.
##
## On a web export to an .html file this copies boot.js, and only boot.js, from the
## custom shell's folder into the export folder. Exports to .zip or .pck, and presets
## that use Godot's stock shell (no custom shell set), are left alone.
## It warns if the shell's folder has no boot.js, or if the shell sits at res://.

const BOOT_JS := "boot.js"

var _export_dir := ""
var _export_page := ""


func _get_name() -> String:
	return "SpicedWebShell"


func _export_begin(features: PackedStringArray, _is_debug: bool, path: String, _flags: int) -> void:
	_export_dir = ""
	_export_page = ""
	if not features.has("web") or not path.to_lower().ends_with(".html"):
		return
	# Command-line exports pass the path as typed, relative to the project folder.
	var target := path
	if target.is_relative_path():
		target = ProjectSettings.globalize_path("res://").path_join(target).simplify_path()
	_export_page = target
	_export_dir = target.get_base_dir()


func _export_end() -> void:
	var shell := _shell_path()
	if _export_dir.is_empty() or shell.is_empty():
		return
	# The export itself failed (a missing target folder, say). Godot reports that,
	# and a copy error on top would only point the wrong way.
	if not FileAccess.file_exists(_export_page):
		return
	var shell_dir := shell.get_base_dir()
	var at_root := shell_dir == "res://"
	var src := shell_dir.path_join(BOOT_JS)
	if not FileAccess.file_exists(src):
		var hint := " Keep the shell and boot.js in their own folder, such as res://shell/." if at_root else ""
		push_warning("Spiced Web Shell: no %s next to the custom shell (looked for %s). Nothing copied; the exported page will show a black screen until %s sits next to index.html.%s" % [BOOT_JS, src, BOOT_JS, hint])
		return
	if at_root:
		push_warning("Spiced Web Shell: the custom shell is at res://. Only %s is copied, but keep the shell in its own folder, such as res://shell/." % BOOT_JS)
	_copy_boot_js(src)


## The preset's custom shell, or "" when it uses Godot's stock shell.
func _shell_path() -> String:
	var preset := get_export_preset()
	var configured = preset.get("html/custom_html_shell") if preset else null
	return configured if configured is String else ""


func _copy_boot_js(src: String) -> void:
	var err := DirAccess.copy_absolute(ProjectSettings.globalize_path(src), _export_dir.path_join(BOOT_JS))
	if err != OK:
		push_error("Spiced Web Shell: couldn't copy %s (%s)" % [BOOT_JS, error_string(err)])
	else:
		print("Spiced Web Shell: copied %s" % BOOT_JS)
