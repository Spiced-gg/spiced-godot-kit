#!/usr/bin/env python3
"""CI evidence, route B (SQ-085; stamped on SQ-084 #1472): every CI job posts its
gate output as ONE comment on a Forgejo issue, using the job's automatic token.
The knight reads those comments through the MCP issue tools.

One evidence issue per CI run (SQ-188, liege stamp 2026-10-25, HOMELAB-410):
Forgejo re-indexes a whole issue on every new comment, so one issue that takes
every run's evidence grows until a burst of posts OOM-kills the forge. Each run
gets its own issue, created CLOSED with the `ci-evidence` label, by exactly one
creator: a setup job (`open`) whose number the gate jobs read from
`needs.<setup>.outputs.issue`, or, in a single-job workflow, the job itself
(`post --own-issue`). There is no default issue: an empty or non-numeric ISSUE
fails closed. The label is how readers find a run's issue; the comment header
(sha, run, attempt, job, workflow, then the runner's host and boot id, SQ-273)
is the truth, and the issue's author must be the Actions bot (id -2).

The workflow file is the single list of canonical gates: a gate is any step whose
`run:` line is `python3 scripts/ci_evidence.py run <gate> -- <command>`, or whose
`run: |` block scalar's first line is that command (for a command that holds
`: `, which a plain YAML scalar can't; SQ-148).

  ci_evidence.py run GATE -- CMD...   run CMD, stream and tee its output to
                                      $CI_EVIDENCE_DIR/GATE.log, record its exit
                                      code; exit with CMD's exit code. For a
                                      Python gate the gate's head line also
                                      carries `python3 --version` and the
                                      versions of the packages it imports
                                      (SQ-266)
  ci_evidence.py open                create this run's evidence issue (closed,
                                      labelled) with $TOKEN and write `issue=N`
                                      to $GITHUB_OUTPUT. Fails closed if the
                                      label can't be found, made or applied
  ci_evidence.py post --workflow W    build the comment for $GITHUB_JOB from W's
         [--own-issue] [--dry-run]    gates and post it to issue $ISSUE (or to a
                                      new issue of its own) with $TOKEN. Over
                                      64 KiB it posts parts (` · part i/N` on the
                                      same header; a long gate carries on under
                                      `gate G · continued`), each under the cap
                                      (SQ-158). A line no part can hold fails
                                      closed (exit 3): nothing posted, nothing
                                      truncated
  ci_evidence.py check W...           every job's gates use the wrapper, every
                                      job ends with an `if: always()` post step,
                                      and every post names a per-run issue
  ci_evidence.py step-failed STEP WHAT CODE
                                      a pre-gate step (a toolchain download)
                                      failed: record `step STEP · WHAT exit
                                      CODE` for this job's post, which prints
                                      it under the header, and exit CODE (never
                                      0), so the step still fails (SQ-280).
                                      Without it a failed install left only
                                      `gate … · NOT RUN` lines, naming nothing
  ci_evidence.py downloads W...       every curl line in each workflow is a
                                      toolchain download in the one shape:
                                      `curl -sS --fail --retry 3
                                      --retry-all-errors -Lo OUT URL || python3
                                      scripts/ci_evidence.py step-failed "<its
                                      step's name>" curl $?` (SQ-280)
  ci_evidence.py local [--workflow W] `just ci-local`: a pre-push diagnostic that
                                      runs every gate locally. NOT Law 22 evidence.
                                      Each gate's full output goes to
                                      .ci-local/<UTC stamp>-<sha12>/<job>.<gate>.log
                                      (self-ignoring); a FAIL line names its log
                                      and the first `--- FAIL:` test (SQ-238)

Standard library only. This file (scripts/ci_evidence.py, the source) is copied
byte-for-byte into templates/ledger/scripts/ (the ledger template's copy) and
templates/scripts/ (the copy the project CI template, ci.template.yml, ships;
SQ-097). A test enforces both copies; edit the source here.
"""
import argparse
import hashlib
import json
import os
import re
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

MAX_BYTES = 65536  # 64 KiB per comment: Brandon at the terminal, SQ-085 #1480 (squire #1479)
HEADER = "ci-evidence · sha {sha} · run {run} (#{number}) · attempt {attempt} · job {job} · workflow {workflow}"
HOST = " · host {host} · boot {boot}"  # SQ-273: after the existing fields, before any PART; `?` when unreadable
BOOT_ID = "/proc/sys/kernel/random/boot_id"
PART = " · part {i}/{n}"  # SQ-158: appended to HEADER only when a job's evidence needs more than one comment
LABEL = "ci-evidence"  # SQ-188: readers find a run's evidence issue by this label
LABEL_COLOR = "#6e7781"
TITLE = "ci-evidence · {sha12} · {workflow} · run {run} · attempt {attempt}"
ISSUE_NUM = re.compile(r"^[1-9][0-9]*$")
OPEN_RE = re.compile(r"^\s*run:\s*python3 scripts/ci_evidence\.py open\s*$")
LITERAL_ISSUE_RE = re.compile(r"""^\s*ISSUE:\s*["']?\d+["']?\s*$""")
NEEDS_ISSUE_RE = re.compile(r"^\s*ISSUE:\s*\$\{\{\s*needs\.([A-Za-z0-9_-]+)\.outputs\.issue\s*\}\}\s*$")
OUTPUTS_ISSUE_RE = re.compile(r"^\s+issue:\s*\$\{\{\s*steps\.[A-Za-z0-9_-]+\.outputs\.issue\s*\}\}\s*$")
RUN_RE = re.compile(r"^\s*run:\s*python3 scripts/ci_evidence\.py run (\S+) -- (.+?)\s*$")
BLOCK_RUN_RE = re.compile(r"^\s*run:\s*[|>][-+]?\s*$")
BLOCK_GATE_RE = re.compile(r"^\s*python3 scripts/ci_evidence\.py run (\S+) -- (.+?)\s*$")
UNWRAPPED_RE = re.compile(r"^\s*(run:\s*)?python3 scripts/(test_\w+|lint|validate_profile|ledger_check)\.py")
POST_RE = re.compile(r"^\s*run:\s*python3 scripts/ci_evidence\.py post\b")
JOB_RE = re.compile(r"^  ([A-Za-z0-9_-]+):\s*$")
STEP_RE = re.compile(r"^      - ")
GATE_NAME = re.compile(r"^[a-z0-9][a-z0-9-]*$")
STEPS_FILE = "steps.jsonl"  # SQ-280: pre-gate step failures, one JSON object a line
STEP_LINE = "step {step} · {what} exit {code}"  # never starts `gate `, so no gate reader counts it
STEP_NAME_RE = re.compile(r"^      (?:- )?name:\s*(.+?)\s*$")
CURL_RE = re.compile(r"(?<![\w-])curl\s")
DOWNLOAD_RE = re.compile(r'^\s*curl -sS --fail --retry 3 --retry-all-errors -Lo "[^"]+" "[^"]+" '
                         r'\|\| python3 scripts/ci_evidence\.py step-failed "(?P<step>[^"]+)" curl \$\?\s*$')


def evidence_dir():
    return Path(os.environ.get("CI_EVIDENCE_DIR") or ".ci-evidence")


# ── workflow parsing (line-based; the workflows are ours and kept simple) ────

def parse_workflow(path):
    """{job: {"gates": [(gate, cmd)], "steps": [[lines of each step]], "head": [job-level
    lines before the first step], "setup": True when a step runs `ci_evidence.py open`}}
    in file order."""
    jobs, job, in_jobs, block = {}, None, False, False
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        if line.startswith("jobs:"):
            in_jobs = True
            continue
        if in_jobs and line and not line.startswith(" ") and not line.startswith("#"):
            in_jobs = False
        if not in_jobs:
            continue
        m = JOB_RE.match(line)
        if m:
            job = jobs.setdefault(m.group(1), {"gates": [], "steps": [], "head": [], "setup": False})
            continue
        if job is None:
            continue
        if STEP_RE.match(line):
            job["steps"].append([line])
        elif job["steps"]:
            job["steps"][-1].append(line)
        else:
            job["head"].append(line)
        if OPEN_RE.match(line):
            job["setup"] = True
        r = RUN_RE.match(line) or (block and BLOCK_GATE_RE.match(line))
        if r:
            job["gates"].append((r.group(1), r.group(2)))
        block = bool(BLOCK_RUN_RE.match(line))
    return jobs


def evidence_jobs(jobs):
    """The jobs that post evidence: every job but the setup job (SQ-188)."""
    return {n: j for n, j in jobs.items() if not j["setup"]}


def needs_of(head):
    """Job names in a job's `needs:` (inline, flow list or block list)."""
    out, block = [], False
    for l in head:
        m = re.match(r"^    needs:\s*(.*?)\s*$", l)
        if m:
            v = m.group(1)
            if v:
                out += [x.strip() for x in v.strip("[]").split(",") if x.strip()]
                block = False
            else:
                block = True
            continue
        if block:
            b = re.match(r"^      - ([A-Za-z0-9_-]+)\s*$", l)
            if b:
                out.append(b.group(1))
            else:
                block = False
    return out


def check_issue_route(p, jobs, errs):
    """SQ-188: every post names a per-run issue; nothing names a fixed one."""
    for n, l in enumerate(Path(p).read_text(encoding="utf-8").splitlines(), 1):
        if LITERAL_ISSUE_RE.match(l):
            errs.append("%s:%d: hard-coded evidence issue (%s); use the setup job's output or --own-issue (SQ-188)"
                        % (p, n, l.strip()))
    setups = [n for n, j in jobs.items() if j["setup"]]
    if len(setups) > 1:
        errs.append("%s: %d setup jobs (%s); exactly one may create the run's issue" % (p, len(setups), ", ".join(setups)))
    for name in setups:
        j = jobs[name]
        if j["gates"]:
            errs.append("%s: setup job %s runs gates; it only opens the issue" % (p, name))
        if any(POST_RE.match(l) for s in j["steps"] for l in s):
            errs.append("%s: setup job %s posts evidence; it only opens the issue" % (p, name))
        if not any(OUTPUTS_ISSUE_RE.match(l) for l in j["head"]):
            errs.append("%s: setup job %s does not export `outputs: issue: ${{ steps.<id>.outputs.issue }}`" % (p, name))
    for name, j in evidence_jobs(jobs).items():
        posts = [s for s in j["steps"] if any(POST_RE.match(l) for l in s)]
        if not posts:
            continue
        step = posts[-1]
        if any(POST_RE.match(l) and "--own-issue" in l for l in step):
            continue
        src = [m.group(1) for m in (NEEDS_ISSUE_RE.match(l) for l in step) if m]
        if not src:
            errs.append("%s: job %s: post names no per-run issue (ISSUE from needs.<setup>.outputs.issue, "
                        "or --own-issue) (SQ-188)" % (p, name))
        elif src[0] not in setups:
            errs.append("%s: job %s: ISSUE comes from %s, which is not the setup job" % (p, name, src[0]))
        elif src[0] not in needs_of(j["head"]):
            errs.append("%s: job %s: reads needs.%s but does not list it in needs:" % (p, name, src[0]))


def check(paths):
    errs = []
    for p in paths:
        jobs = parse_workflow(p)
        if not jobs:
            errs.append("%s: no jobs found" % p)
        check_issue_route(p, jobs, errs)
        for name, j in evidence_jobs(jobs).items():
            if not j["gates"]:
                errs.append("%s: job %s has no ci_evidence gate" % (p, name))
            seen = set()
            for g, _ in j["gates"]:
                if not GATE_NAME.match(g):
                    errs.append("%s: job %s: gate name %r is not lower-kebab" % (p, name, g))
                if g in seen:
                    errs.append("%s: job %s: gate %s declared twice" % (p, name, g))
                seen.add(g)
            last = j["steps"][-1] if j["steps"] else []
            if not any(POST_RE.match(l) for l in last):
                errs.append("%s: job %s does not end with the ci_evidence post step" % (p, name))
            elif not any(re.match(r"^\s*if:\s*always\(\)\s*$", l) for l in last):
                errs.append("%s: job %s: post step lacks `if: always()`" % (p, name))
            for step in j["steps"][:-1]:
                if any(POST_RE.match(l) for l in step):
                    errs.append("%s: job %s: post step is not the last step" % (p, name))
            for step in j["steps"]:
                for i, l in enumerate(step):
                    first_of_block = i > 0 and BLOCK_RUN_RE.match(step[i - 1])
                    if re.match(r"^\s*run:", l) or first_of_block:
                        if UNWRAPPED_RE.match(l):
                            errs.append("%s: job %s: gate runs outside the wrapper: %s" % (p, name, l.strip()))
    for e in errs:
        print("ERROR " + e)
    print("ci_evidence check: %d workflow(s), %d error(s)" % (len(paths), len(errs)))
    return 1 if errs else 0


def downloads(paths):
    """SQ-280: every curl line in a workflow's steps retries, prints curl's own
    error, and on a final failure records its step by that step's own name."""
    errs, n = [], 0
    for p in paths:
        for name, j in parse_workflow(p).items():
            for step in j["steps"]:
                title = next((m.group(1) for m in map(STEP_NAME_RE.match, step) if m), None)
                for l in step:
                    if l.lstrip().startswith("#") or STEP_NAME_RE.match(l) or not CURL_RE.search(l):
                        continue
                    n += 1
                    m = DOWNLOAD_RE.match(l)
                    if not m:
                        errs.append("%s: job %s: download not in the retry + step-failed shape: %s" % (p, name, l.strip()))
                    elif m.group("step") != title:
                        errs.append("%s: job %s: step-failed names %r, the step is %r" % (p, name, m.group("step"), title))
    for e in errs:
        print("ERROR " + e)
    print("ci_evidence downloads: %d workflow(s), %d download(s), %d error(s)" % (len(paths), n, len(errs)))
    return 1 if errs else 0


# ── run: one gate, tee'd ─────────────────────────────────────────────────────

PYTHON_RE = re.compile(r"^python3?(\.\d+)?$")
REQ_NAME_RE = re.compile(r"^\s*([A-Za-z0-9][A-Za-z0-9._-]*)")


def script_imports(script):
    """Top-level names a script imports, following local modules beside it."""
    import ast
    seen, names, todo = set(), set(), [Path(script)]
    while todo:
        f = todo.pop()
        if f in seen or not f.is_file():
            continue
        seen.add(f)
        for node in ast.walk(ast.parse(f.read_text(encoding="utf-8"), str(f))):
            if isinstance(node, ast.Import):
                tops = [a.name.split(".")[0] for a in node.names]
            elif isinstance(node, ast.ImportFrom) and not node.level and node.module:
                tops = [node.module.split(".")[0]]
            else:
                continue
            for top in tops:
                local = [f.parent / (top + ".py"), f.parent / top / "__init__.py"]
                hit = [p for p in local if p.is_file()]
                if hit:
                    todo += hit
                else:
                    names.add(top)
    return names


def module_owners(metadata):
    """{top-level module: [distribution names]}, from top_level.txt or, when a
    wheel ships none (hatchling: jsonschema), from its file list. Built here
    because Python 3.10's packages_distributions() reads top_level.txt only."""
    owners = {}
    for dist in metadata.distributions():
        tops = (dist.read_text("top_level.txt") or "").split()
        if not tops:
            for f in dist.files or []:
                first = f.parts[0] if f.parts else ""
                if first.endswith((".dist-info", ".egg-info", ".pth")) or first in ("..", "__pycache__") or not first:
                    continue
                tops.append(first[:-3] if first.endswith(".py") else first.split(".")[0])
        for t in dict.fromkeys(tops):
            owners.setdefault(t, []).append(dist.metadata["Name"])
    return owners


def installed_versions(names):
    """`dist version` for each installed distribution the names come from, plus
    everything those distributions require, transitively; stdlib names drop out."""
    from importlib import metadata
    stdlib = getattr(sys, "stdlib_module_names", frozenset())
    owners = module_owners(metadata)
    out, todo, missing = {}, [], []
    for n in sorted(names - set(stdlib) - set(sys.builtin_module_names)):
        dists = owners.get(n)
        if dists:
            todo += dists
        else:
            missing.append(n)
    while todo:
        name = todo.pop()
        key = name.lower().replace("_", "-")
        if key in out:
            continue
        try:
            dist = metadata.distribution(name)
        except metadata.PackageNotFoundError:
            continue  # a requirement whose marker excludes this runner
        out[key] = "%s %s" % (dist.metadata["Name"], dist.version)
        for req in dist.requires or []:
            m = REQ_NAME_RE.match(req)
            if m and "extra ==" not in req:
                todo.append(m.group(1))
    return sorted(out.values(), key=str.lower) + ["%s (no distribution)" % n for n in missing]


def runtime(cmd):
    """SQ-266: for a Python gate, the runner's `python3 --version` and the versions
    of the packages the gate imports, so a native crash can be pinned to a build.
    Never fails the gate: a probe error is recorded as such."""
    if not PYTHON_RE.match(Path(cmd[0]).name):
        return None
    try:
        v = subprocess.run([cmd[0], "--version"], capture_output=True, text=True, timeout=30)
        ver = (v.stdout or v.stderr).strip() or "python3 --version exit %d" % v.returncode
    except (OSError, subprocess.SubprocessError) as e:
        ver = "python3 --version failed (%s)" % e
    fh = os.environ.get("PYTHONFAULTHANDLER")
    ver += " · PYTHONFAULTHANDLER=%s" % fh if fh else " · PYTHONFAULTHANDLER unset"
    script = next((a for a in cmd[1:] if a.endswith(".py")), None)
    if script is None:
        return "%s · imports not read (no script file)" % ver
    try:
        found = installed_versions(script_imports(script))
    except (OSError, SyntaxError, ValueError) as e:
        return "%s · imports not read (%s)" % (ver, e)
    return "%s · imports %s" % (ver, ", ".join(found) if found else "stdlib only")


def run(gate, cmd):
    if not GATE_NAME.match(gate):
        print("ci_evidence: gate name %r is not lower-kebab" % gate, file=sys.stderr)
        return 2
    d = evidence_dir()
    d.mkdir(parents=True, exist_ok=True)
    rt = runtime(cmd)
    t = time.monotonic()
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    buf = bytearray()
    for chunk in iter(lambda: p.stdout.read1(65536), b""):
        sys.stdout.buffer.write(chunk)
        sys.stdout.flush()
        buf += chunk
    code = p.wait()
    (d / (gate + ".log")).write_bytes(bytes(buf))
    meta = {"gate": gate, "exit": code, "seconds": round(time.monotonic() - t, 2),
            "bytes": len(buf), "sha256": hashlib.sha256(bytes(buf)).hexdigest()}
    if rt:
        meta["runtime"] = rt
    (d / (gate + ".json")).write_text(json.dumps(meta) + "\n")
    return code


def step_failed(step, what, code):
    """SQ-280: record a failed pre-gate step for this job's post and fail with
    the tool's own exit code; a code that isn't a nonzero number fails as 1."""
    try:
        rc = int(code)
    except ValueError:
        rc = 0
    d = evidence_dir()
    d.mkdir(parents=True, exist_ok=True)
    with open(d / STEPS_FILE, "a", encoding="utf-8") as f:
        f.write(json.dumps({"step": step, "what": what, "code": code}) + "\n")
    print("ci_evidence: step %r failed: %s exit %s (recorded for this job's evidence)" % (step, what, code), file=sys.stderr)
    return min(rc, 255) if rc > 0 else 1


def step_lines():
    """The `step … exit N` lines step_failed recorded in this job, in order."""
    f = evidence_dir() / STEPS_FILE
    if not f.exists():
        return []
    rows = [json.loads(l) for l in f.read_text(encoding="utf-8").splitlines() if l.strip()]
    return [STEP_LINE.format(**r) for r in rows]


# ── post: one comment per job ────────────────────────────────────────────────

def fence(text):
    n = 3
    while "`" * n in text:
        n += 1
    return "`" * n


class TooBig(Exception):
    """One line of a gate's output can't fit in a comment even alone."""


def runner_host():
    """SQ-273: the job's hostname, which is the runner pod's name (the runner
    uses `network: host`, run 7912), and the first 8 characters of the node's
    boot id, so a toolchain fault names its machine. `?` for either when it
    can't be read; the post never fails on it."""
    try:
        host = re.sub(r"\s+", "_", socket.gethostname().strip()) or "?"
    except OSError:
        host = "?"
    try:
        boot = Path(BOOT_ID).read_text(encoding="ascii").strip()[:8].lower()
    except (OSError, ValueError):
        boot = ""
    return host, boot if re.fullmatch(r"[0-9a-f]{8}", boot) else "?"


def header(env):
    host, boot = runner_host()
    return HEADER.format(sha=env.get("GITHUB_SHA", "?"), run=env.get("GITHUB_RUN_ID", "?"),
                         number=env.get("GITHUB_RUN_NUMBER", "?"), attempt=env.get("GITHUB_RUN_ATTEMPT", "?"),
                         job=env.get("GITHUB_JOB", "?"), workflow=env.get("GITHUB_WORKFLOW", "?")) + HOST.format(host=host, boot=boot)


def gate_blocks(gates):
    """Each gate as (gate, head line, its log text or None for NOT RUN)."""
    out, d = [], evidence_dir()
    for g in gates:
        meta, log = d / (g + ".json"), d / (g + ".log")
        if not meta.exists():
            out.append((g, "gate %s · NOT RUN" % g, None))
            continue
        m = json.loads(meta.read_text())
        rt = " · " + m["runtime"] if m.get("runtime") else ""
        out.append((g, "gate %s · exit %d · sha256 %s · %d bytes%s" % (g, m["exit"], m["sha256"], m["bytes"], rt),
                    log.read_bytes().decode("utf-8", "replace").rstrip("\n")))
    return out


def block(head, text, f):
    return head + "\n" if text is None else "\n".join([head, f, text, f, ""])


def build_body(gates, env):
    """The whole job's comment, as one body (the shape before SQ-158)."""
    blocks = [block(h, t, fence(t) if t is not None else "") for _, h, t in gate_blocks(gates)]
    steps = step_lines()
    return "\n".join([header(env), ""] + (["\n".join(steps) + "\n"] if steps else []) + blocks)


def build_parts(gates, env):
    """The job's comment bodies (SQ-158). One body when it fits the cap, with
    the header unchanged. Otherwise parts, each under the cap, each with the
    same header plus ` · part i/N`; every gate's head line (exit, sha256,
    bytes of the whole log) appears exactly once, and a gate too long for one
    part carries on, at line boundaries, under `gate <g> · continued` lines
    (never a `gate … · exit` line, so it can't count twice). Joined with "\n",
    a gate's pieces are its whole log. Raises TooBig when one line can't fit."""
    whole = build_body(gates, env)
    if len(whole.encode()) <= MAX_BYTES:
        return [whole]
    head = header(env)
    budget = MAX_BYTES - len((head + PART.format(i=999, n=999) + "\n\n").encode())
    parts, cur, used = [], [], 0

    def add(b):
        nonlocal cur, used
        size = len(b.encode()) + (1 if cur else 0)
        if cur and used + size > budget:
            parts.append(cur)
            cur, used, size = [], 0, len(b.encode())
        cur.append(b)
        used += size

    def room():
        return budget - used - (1 if cur else 0)

    steps = step_lines()
    if steps:  # SQ-280: in part 1, before any gate
        add("\n".join(steps) + "\n")
    for g, h, t in gate_blocks(gates):
        f = fence(t) if t is not None else ""
        b = block(h, t, f)
        if len(b.encode()) <= budget:
            add(b)
            continue
        # Too big for any one part: cut at line boundaries.
        lines, first = t.split("\n"), True
        while lines:
            lead = h if first else "gate %s · continued" % g
            frame = len(block(lead, "", f).encode())
            if room() - frame < len(lines[0].encode()):
                if not cur:
                    raise TooBig("gate %s has a %d-byte line; one part holds %d" % (g, len(lines[0].encode()), budget - frame))
                parts.append(cur)
                cur, used = [], 0
                continue
            take, size = [], frame
            while lines and size + len(lines[0].encode()) + (1 if take else 0) <= room():
                size += len(lines[0].encode()) + (1 if take else 0)
                take.append(lines.pop(0))
            add(block(lead, "\n".join(take), f))
            first = False
    if cur:
        parts.append(cur)
    n = len(parts)
    return ["\n".join([head + PART.format(i=i, n=n), ""] + p) for i, p in enumerate(parts, 1)]


def api_base():
    url = subprocess.run(["git", "remote", "get-url", "origin"], capture_output=True, text=True).stdout.strip()
    host = url.split("/")[0] + "//" + url.split("/")[2].split("@")[-1]
    return host + "/api/v1"


class ApiError(Exception):
    pass


def api(method, path, body=None):
    """One call to the forge API with the job's token; the parsed JSON reply."""
    req = urllib.request.Request(api_base() + path, method=method,
                                 data=None if body is None else json.dumps(body).encode())
    req.add_header("Authorization", "token " + os.environ["TOKEN"])
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read() or b"null")
    except (urllib.error.URLError, OSError, ValueError, KeyError) as e:
        raise ApiError("%s %s: %s" % (method, path, e))


def label_id(repo):
    """The `ci-evidence` label's id, creating the label when the repo has none."""
    page = 1
    while True:
        got = api("GET", "/repos/%s/labels?page=%d&limit=50" % (repo, page))
        for lab in got or []:
            if lab.get("name") == LABEL:
                return lab["id"]
        if not got or len(got) < 50:
            break
        page += 1
    lab = api("POST", "/repos/%s/labels" % repo, {"name": LABEL, "color": LABEL_COLOR,
              "description": "Squire CI evidence: one closed issue per CI run (SQ-188)"})
    return lab["id"]


def open_issue(env):
    """Create this run's evidence issue, closed and labelled; its number. Raises ApiError."""
    repo = env["GITHUB_REPOSITORY"]
    sha, run, attempt = env.get("GITHUB_SHA", "?"), env.get("GITHUB_RUN_ID", "?"), env.get("GITHUB_RUN_ATTEMPT", "?")
    workflow = env.get("GITHUB_WORKFLOW", "?")
    lid = label_id(repo)
    title = TITLE.format(sha12=sha[:12], workflow=workflow, run=run, attempt=attempt)
    body = ("CI evidence for workflow %s, run %s (#%s), attempt %s, on %s: one comment per job, posted by the "
            "Actions bot (SQ-085 route B). Created closed on purpose: one issue per run keeps each re-index "
            "small (SQ-188, HOMELAB-410). The comment headers are the record; this title is a search hint."
            % (workflow, run, env.get("GITHUB_RUN_NUMBER", "?"), attempt, sha))
    iss = api("POST", "/repos/%s/issues" % repo, {"title": title, "body": body, "labels": [lid], "closed": True})
    if LABEL not in [lab.get("name") for lab in iss.get("labels") or []]:
        raise ApiError("issue #%s was created without the %s label; readers could never find it" % (iss.get("number"), LABEL))
    if iss.get("state") != "closed":
        api("PATCH", "/repos/%s/issues/%s" % (repo, iss["number"]), {"state": "closed"})
    return int(iss["number"])


def cmd_open():
    out = os.environ.get("GITHUB_OUTPUT")
    if not out:
        print("ci_evidence: no $GITHUB_OUTPUT to hand the issue number to the gate jobs — FAIL CLOSED", file=sys.stderr)
        return 2
    try:
        n = open_issue(os.environ)
    except (ApiError, KeyError) as e:
        print("ci_evidence: could not open this run's evidence issue (%s) — FAIL CLOSED" % e, file=sys.stderr)
        return 2
    with open(out, "a", encoding="utf-8") as f:
        f.write("issue=%d\n" % n)
    print("ci_evidence: opened evidence issue #%d (closed, label %s) for run %s attempt %s"
          % (n, LABEL, os.environ.get("GITHUB_RUN_ID", "?"), os.environ.get("GITHUB_RUN_ATTEMPT", "?")))
    return 0


def post(workflow, dry_run, own_issue=False):
    job = os.environ.get("GITHUB_JOB", "")
    jobs = parse_workflow(workflow)
    if job not in jobs:
        print("ci_evidence: job %r not in %s — FAIL CLOSED" % (job, workflow), file=sys.stderr)
        return 2
    try:
        bodies = build_parts([g for g, _ in jobs[job]["gates"]], os.environ)
    except TooBig as e:
        print("ci_evidence: %s — FAIL CLOSED, nothing posted. "
              "Trim the gate's output; never raise the cap or truncate." % e, file=sys.stderr)
        return 3
    for b in bodies:
        size = len(b.encode("utf-8"))
        if size > MAX_BYTES:  # build_parts packs under the cap; never post past it
            print("ci_evidence: comment is %d bytes > cap %d (64 KiB) — FAIL CLOSED, nothing posted. "
                  "Trim the gate's output; never raise the cap or truncate." % (size, MAX_BYTES), file=sys.stderr)
            return 3
    if dry_run:
        sys.stdout.write("\n".join(bodies))
        return 0
    if own_issue:
        try:
            issue = str(open_issue(os.environ))
        except (ApiError, KeyError) as e:
            print("ci_evidence: could not open this run's evidence issue (%s) — FAIL CLOSED" % e, file=sys.stderr)
            return 2
    else:
        issue = os.environ.get("ISSUE", "").strip()
        if not ISSUE_NUM.match(issue):
            print("ci_evidence: ISSUE is %r, not an issue number (did the setup job fail?) — FAIL CLOSED. "
                  "There is no default issue (SQ-188)." % issue, file=sys.stderr)
            return 2
    for i, body in enumerate(bodies, 1):
        try:
            c = api("POST", "/repos/%s/issues/%s/comments" % (os.environ["GITHUB_REPOSITORY"], issue), {"body": body})
        except (ApiError, KeyError) as e:
            # The parts already posted stay, so a reader sees a part missing.
            print("ci_evidence: post of part %d/%d failed (%s) — FAIL CLOSED" % (i, len(bodies), e), file=sys.stderr)
            return 2
        print("ci_evidence: posted comment %s on issue #%s as %s (id %s)%s, %d bytes, sha256 %s"
              % (c["id"], issue, c["user"]["login"], c["user"]["id"],
                 " part %d/%d" % (i, len(bodies)) if len(bodies) > 1 else "", len(body.encode("utf-8")),
                 hashlib.sha256(body.encode()).hexdigest()))
    return 0


# ── local: `just ci-local` ───────────────────────────────────────────────────

LOCAL_LOGS = Path(".ci-local")  # SQ-238: one folder per run under here; it ignores itself
FIRST_FAIL_RE = re.compile(r"^\s*--- FAIL: (\S+)")


def first_failing_test(text):
    """The first `--- FAIL: Name` in go test output, or None (SQ-238)."""
    for line in text.splitlines():
        m = FIRST_FAIL_RE.match(line)
        if m:
            return m.group(1)
    return None


def local_run_dir(head):
    """This run's log folder, `.ci-local/<UTC stamp>-<HEAD sha12>/` (SQ-238). The
    `.ci-local/` root holds a `*` .gitignore, so no log is ever committed, in this
    repo or in a project girded from the template."""
    LOCAL_LOGS.mkdir(exist_ok=True)
    ignore = LOCAL_LOGS / ".gitignore"
    if not ignore.exists():
        ignore.write_text("# ci-local logs (SQ-238): never committed\n*\n", encoding="utf-8")
    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
    d = LOCAL_LOGS / ("%s-%s" % (stamp, head[:12] or "nohead"))
    n = 1
    while d.exists():  # two runs in one second
        n += 1
        d = LOCAL_LOGS / ("%s-%s-%d" % (stamp, head[:12] or "nohead", n))
    d.mkdir()
    return d


def local(workflow):
    label = "ci-local · pre-push diagnostic · NOT Law 22 evidence (the evidence is the CI comment, SQ-085)"
    print(label)
    head = subprocess.run(["git", "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    print("HEAD " + head)
    st = subprocess.run(["git", "status", "--porcelain"], capture_output=True, text=True).stdout
    print("git status --porcelain:" + ("\n" + st.rstrip("\n") if st.strip() else " (clean)"))
    logs = local_run_dir(head)
    print("logs " + str(logs))
    bad = 0
    for job, j in parse_workflow(workflow).items():
        for g, cmd in j["gates"]:
            p = subprocess.run(cmd, shell=True, capture_output=True, text=True)
            log = logs / ("%s.%s.log" % (job, g))
            log.write_text("$ %s\nexit %d\n── stdout ──\n%s── stderr ──\n%s"
                           % (cmd, p.returncode, p.stdout, p.stderr), encoding="utf-8")
            last = (p.stdout + p.stderr).rstrip("\n").splitlines()[-1:] or [""]
            line = "%-4s %s/%s · exit %d · %s" % ("ok" if p.returncode == 0 else "FAIL", job, g, p.returncode, last[0])
            if p.returncode != 0:
                test = first_failing_test(p.stdout + "\n" + p.stderr)
                line += (" · --- FAIL: %s" % test if test else "") + " · log " + str(log)
            print(line)
            bad += p.returncode != 0
    print(label)
    return 1 if bad else 0


def main(argv):
    if len(argv) >= 2 and argv[0] == "run":
        if "--" not in argv or argv.index("--") != 2 or len(argv) < 4:
            print("usage: ci_evidence.py run GATE -- CMD...", file=sys.stderr)
            return 2
        return run(argv[1], argv[3:])
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="mode", required=True)
    p = sub.add_parser("post")
    p.add_argument("--workflow", required=True)
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--own-issue", action="store_true")
    sub.add_parser("open")
    sf = sub.add_parser("step-failed")
    sf.add_argument("step")
    sf.add_argument("what")
    sf.add_argument("code")
    dl = sub.add_parser("downloads")
    dl.add_argument("workflows", nargs="+")
    c = sub.add_parser("check")
    c.add_argument("workflows", nargs="+")
    lo = sub.add_parser("local")
    lo.add_argument("--workflow", default=".forgejo/workflows/ci.yml")
    a = ap.parse_args(argv)
    if a.mode == "post":
        return post(a.workflow, a.dry_run, a.own_issue)
    if a.mode == "open":
        return cmd_open()
    if a.mode == "step-failed":
        return step_failed(a.step, a.what, a.code)
    if a.mode == "downloads":
        return downloads(a.workflows)
    if a.mode == "check":
        return check(a.workflows)
    return local(a.workflow)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
