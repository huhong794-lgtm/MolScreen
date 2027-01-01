"""Bounded, per-project RDKit workers for the shared PubChem controller."""
import json, os, queue, subprocess, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
_empty = lambda n: [[], *[[0] * n for _ in range(3)]]
def _merge(acc, part):
    acc[0].extend(part[0])
    for k in range(1, 4):
        for i, v in enumerate(part[k]): acc[k][i] += v
def serve():
    import rdkit_worker as rd; from rdkit import RDLogger; RDLogger.DisableLog("rdApp.*")
    out = sys.stdout.buffer; out.write(b"ready\n"); out.flush()
    for line in sys.stdin.buffer:
        chunk, rules, verbose = json.loads(line); step, result = (1 if verbose else 64), _empty(len(rules))
        for start in range(0, len(chunk), step):
            out.write(b"@%d\n" % start); out.flush(); _merge(result, rd._eval_leading_stages_chunk((chunk[start:start + step], rules)))
        out.write(json.dumps(result, separators=(",", ":"), allow_nan=False).encode() + b"\n"); out.flush()
class Worker:
    def __init__(self, event): self.p, self.event = None, event
    def close(self):
        if (p := self.p) is not None:
            self.p = None
            if p.poll() is None: p.kill()
            p.wait(timeout=6); p.stdin.close(); p.stdout.close()
    def launch(self):
        exe = Path(sys.executable); exe = exe.with_name("python.exe") if exe.name.lower() == "pythonw.exe" else exe
        env = dict(os.environ, OMP_NUM_THREADS="1", OPENBLAS_NUM_THREADS="1", MKL_NUM_THREADS="1")
        self.p = subprocess.Popen([str(exe), "-B", "-u", str(Path(__file__).resolve())], cwd=Path(__file__).resolve().parent, env=env,
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        stream, self.lines = self.p.stdout, queue.Queue()
        def pump():
            try:
                for line in stream: self.lines.put(line)
            finally: self.lines.put(b"")
        threading.Thread(target=pump, daemon=True).start()
        if self.receive(40) != b"ready\n": raise RuntimeError("RDKit 子进程初始化失败")
    def receive(self, seconds):
        deadline = time.monotonic() + seconds
        while not self.event.is_set():
            try: return self.lines.get(timeout=min(1, max(.01, deadline - time.monotonic())))
            except queue.Empty:
                if time.monotonic() >= deadline: return b""
        raise RuntimeError("已停止本轮筛选")
    def request(self, chunk, rules, verbose):
        if not self.p: self.launch()
        self.p.stdin.write(json.dumps([chunk, rules, verbose], separators=(",", ":")).encode() + b"\n"); self.p.stdin.flush(); last = None
        while True:
            if not (line := self.receive(20)):
                stopped = self.p.poll() is not None; self.close()
                if last is None: raise RuntimeError("RDKit 计算进程未响应")
                return None, last, ("计算进程退出" if stopped else "结构计算超时")
            if line.startswith(b"@"): last = int(line[1:])
            else: return json.loads(line), None, None
    def evaluate(self, args):
        chunk, rules = args
        if (res := self.request(chunk, rules, False))[0] is not None: return res[0], []
        result, issues = _empty(len(rules)), []
        while chunk:
            partial, idx, why = self.request(chunk, rules, True)
            if partial is not None: return partial, issues
            if not 0 <= idx < len(chunk) or len(issues) >= 3: raise RuntimeError("本批连续异常，已保留上一个检查点")
            issues.append((*chunk[idx], why)); chunk = chunk[:idx] + chunk[idx + 1:]
        return result, issues
class Guard:
    def __init__(self, event): self.pool, self.event, self.local, self.workers = ThreadPoolExecutor(max_workers=3), event, threading.local(), []
    def run(self, args):
        if not hasattr(self.local, "worker"): self.local.worker = Worker(self.event); self.workers.append(self.local.worker)
        return self.local.worker.evaluate(args)
    def filter(self, batch, rules):
        result, issues = _empty(len(rules)), []
        for partial, fail in self.pool.map(self.run, [(batch[i:i + 400], rules) for i in range(0, len(batch), 400)]): _merge(result, partial); issues.extend(fail)
        assert len(batch) == len(result[0]) + sum(result[2]) + sum(result[3]) + len(issues); return (*result, issues)
    def shutdown(self, wait=False):
        self.pool.shutdown(wait=True, cancel_futures=True)
        for w in self.workers: w.close()
if __name__ == "__main__": serve()
