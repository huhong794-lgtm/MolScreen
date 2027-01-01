"""Run an exported MolScreen task batch inside an allocated HPC job."""
import json
import os
import subprocess
import sys
import tempfile
from itertools import zip_longest
from pathlib import Path
import dft_reference

def main():
    base=Path(__file__).resolve().parent
    with tempfile.TemporaryDirectory(dir=base) as temp:
        tmp=Path(temp)
        with (tmp/"rdkit").open("w",encoding="utf8") as rd, (tmp/"external").open("w",encoding="utf8") as ext, (tmp/"mbis").open("w",encoding="utf8") as mbis:
            streams={"rdkit":rd,"external":ext,"mbis":mbis}
            with (base/"tasks.jsonl").open(encoding="utf8") as source:
                for line in source:
                    task=json.loads(line)
                    known=dft_reference.supports(task) and task.get("reference",{}).get("subset")=="MBIS"
                    streams["mbis" if known else task["source"]].write(line)
        external=os.environ.get("MOLSCREEN_EXTERNAL_WORKER")
        if (tmp/"external").stat().st_size and not external:
            raise SystemExit("Set MOLSCREEN_EXTERNAL_WORKER to your external Python worker path before submitting this batch.")
        output=tmp/"results.jsonl"
        with output.open("wb") as receipts:
            for kind,worker in [("mbis",base/"themol_worker.py"),("rdkit",base/"rdkit_worker.py"),("external",external)]:
                tasks=tmp/kind
                if not tasks.stat().st_size: continue
                result=tmp/(kind+"-results")
                subprocess.run([sys.executable,worker,str(tasks),str(result)],check=True)
                with tasks.open(encoding="utf8") as inp, result.open(encoding="utf-8-sig") as out:
                    for a,b in zip_longest(inp,out):
                        if not a or not b or json.loads(a)["task_id"]!=json.loads(b)["task_id"]:
                            raise ValueError("Worker must return exactly one receipt per task in input order")
                        receipts.write((b.rstrip()+"\n").encode("utf8"))
        os.replace(output,base/"results.jsonl")

if __name__=="__main__":
    main()
