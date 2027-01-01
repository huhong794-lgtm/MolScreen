"""Cross-platform process and HPC scheduler controls scoped to one MolScreen calculation."""
import os, re, signal, subprocess, sys, time

class Cancelled(Exception): pass

def _win_run_tool(stop, cmd, *, timeout, input=None, **options):
    import ctypes
    launcher = ("import subprocess,sys;d=sys.stdin.buffer.read()\nif not d:sys.exit(1)\n"
                "s=subprocess.STARTUPINFO();s.dwFlags|=subprocess.STARTF_USESHOWWINDOW;s.wShowWindow=subprocess.SW_HIDE\n"
                "sys.exit(subprocess.run(sys.argv[1:],input=d[1:],startupinfo=s,creationflags=subprocess.CREATE_NO_WINDOW).returncode)\n")
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.restype = ctypes.c_void_p
    job = ctypes.c_void_p(kernel.CreateJobObjectW(None, None))
    if not job: raise ctypes.WinError(ctypes.get_last_error())
    options["creationflags"] = options.get("creationflags", 0) | subprocess.CREATE_NO_WINDOW
    try:
        with subprocess.Popen([sys.executable, "-B", "-c", launcher, *cmd], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **options) as child:
            if not kernel.AssignProcessToJobObject(job, ctypes.c_void_p(int(child._handle))):
                err = ctypes.get_last_error(); child.kill(); raise ctypes.WinError(err)
            deadline, payload = time.monotonic() + timeout, "!" + (input or "")
            while True:
                remaining = deadline - time.monotonic()
                if stop.is_set() or remaining <= 0:
                    kernel.TerminateJobObject(job, 1); child.wait()
                    if stop.is_set(): raise Cancelled()
                    raise subprocess.TimeoutExpired(cmd, timeout)
                try: return subprocess.CompletedProcess(cmd, child.returncode, *child.communicate(payload, timeout=min(0.25, remaining)))
                except subprocess.TimeoutExpired: payload = None
    finally: kernel.CloseHandle(job)

def run_tool(stop, cmd, *, timeout, input=None, capture_output=True, **options):
    if stop.is_set(): raise Cancelled()
    if os.name == "nt":
        return _win_run_tool(stop, cmd, timeout=timeout, input=input, **options)
    options.pop("creationflags", None)
    with subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True, **options) as child:
        deadline, payload = time.monotonic() + timeout, input
        while True:
            remaining = deadline - time.monotonic()
            if stop.is_set() or remaining <= 0:
                try: os.killpg(os.getpgid(child.pid), signal.SIGTERM)
                except ProcessLookupError: pass
                try: child.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    try: os.killpg(os.getpgid(child.pid), signal.SIGKILL)
                    except ProcessLookupError: pass
                    child.wait()
                if stop.is_set(): raise Cancelled()
                raise subprocess.TimeoutExpired(cmd, timeout)
            try: return subprocess.CompletedProcess(cmd, child.returncode, *child.communicate(payload, timeout=min(0.25, remaining)))
            except subprocess.TimeoutExpired: payload = None

def valid_id(mode, reply):
    jobid = reply.split(";")[0] if mode == "slurm" else reply
    if not re.fullmatch(r"[1-9][0-9]*(?:\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)?" if mode == "pbs" else r"[1-9][0-9]*", jobid):
        raise ValueError("无法确认超算作业编号")
    return jobid

def _wait_script(body, tries=8):
    return f"set -eu\n{body}\nfor n in {' '.join(map(str, range(1, tries + 1)))}; do if ! present; then echo STOPPED; exit 0; fi; sleep 1; done\nexit 2"

def cancel_command(mode, tag, jobid, directory):
    if not re.fullmatch(r"ms-[a-f0-9]{20}", tag): raise ValueError("任务标识无效")
    jid = valid_id(mode, jobid)
    if mode == "slurm":
        return _wait_script(f"present() {{ rows=$(squeue --noheader --name={tag} --format='%A %j') || exit 2; case \"$rows\" in \"\") return 1;; \"{jid} {tag}\") return 0;; *) exit 2;; esac; }}\n"
                            f"if present; then scancel --name={tag} {jid} || exit 2; fi")
    if mode == "pbs":
        return _wait_script(f"export LC_ALL=C\npresent() {{ if row=$(qstat -f {jid} 2>&1); then "
                            f"printf '%s\\n' \"$row\" | grep -Eq 'Job_Name[[:space:]]*=[[:space:]]*{tag[:15]}[[:space:]]*$' || exit 2; "
                            f"! printf '%s\\n' \"$row\" | grep -Eq 'job_state[[:space:]]*=[[:space:]]*[FC][[:space:]]*$'; "
                            f'else case "$row" in *"Unknown Job Id"*|*"Unknown Job ID"*) return 1;; *) exit 2;; esac; fi; }}\nif present; then qdel {jid} || exit 2; fi')
    if mode != "direct" or int(jid) <= 1: raise ValueError("无法确认直连任务")
    return _wait_script(f"cd {directory}\ntest -d /proc/self\npresent() {{ groups=$(ps -eo pgid=,stat=) || exit 2; printf '%s\\n' \"$groups\" | awk '$1=={jid} && $2 !~ /^Z/ {{live=1}} END {{exit !live}}'; }}\n"
                        f'if present; then test "$(readlink -f /proc/{jid}/cwd)" = "$(pwd -P)" && test "$(ps -o sid= -p {jid} | tr -d \' \')" = "{jid}" && /bin/kill -TERM -- -{jid}; fi', 5)
