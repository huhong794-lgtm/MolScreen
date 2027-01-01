"""HPC interface definitions and JSONL/Slurm/PBS export helpers."""
import json, os, shutil, tempfile
from contextlib import closing
from pathlib import Path
import agent

INTERFACES = {
    "jsonl": "通用 JSONL",
    "worker": "本机计算 · Local CPU",
    "ssh": "自有超算 · SSH 加速",
    "slurm": "Slurm（sbatch）",
    "pbs": "PBS（qsub）",
}

def configure(db, interface):
    if interface not in INTERFACES: raise ValueError("未知计算接口")
    db.execute("CREATE TABLE IF NOT EXISTS hpc (interface TEXT)")
    db.execute("DELETE FROM hpc")
    db.execute("INSERT INTO hpc VALUES (?)", (interface,))

def selected(db):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE name='hpc'").fetchone(): return "worker"
    row = db.execute("SELECT interface FROM hpc LIMIT 1").fetchone()
    return row[0] if row and row[0] in INTERFACES else "worker"

def export(project, destination_dir):
    out = Path(destination_dir) / f"{Path(project).stem}-tasks.jsonl"
    agent.tasks(project, out)
    return out
