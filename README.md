# MolScreen

[![License](https://img.shields.io/badge/License-AGPL--3.0-teal.svg)](LICENSE)
[![Python](https://img.shields.io/badge/Python-3.10+-blue.svg)](pyproject.toml)
[![MCP](https://img.shields.io/badge/MCP-Streamable_HTTP-0d9488.svg)](#mcp-integration-for-ai-agents)

**English** | [简体中文](README_ZH.md)

**MolScreen** is an open-source, standalone local molecular discovery workbench combining **multi-stage forward screening**, **interactive inverse molecular design**, **direct property computation**, an **ACS-style 2D structure editor**, **publication-ready plotting**, and a **native Model Context Protocol (MCP) server** so AI coding agents can drive screening and design workflows directly on your machine.

No accounts, no cloud lock-in, no login wall — clone, install, and run locally on **Windows, macOS, Linux, or Docker**.

![MolScreen Mode Selector and Local MCP Endpoint](docs/screenshots/modes.png)

---

## Interface Showcase

### Multi-Stage Forward Screening Funnel
Stream across online or local libraries (e.g., 50,000 QM9 molecules across precomputed DFT and RDKit criteria) with live stage pass/reject counts and instant threshold tuning.

![Multi-Stage Forward Screening Funnel](docs/screenshots/forward-screening.png)

### Interactive Inverse Design & Evolution Tree
Import a parent molecule, pick editable atomic sites, apply programmable A–F modifications, and track scored derivatives and branch decks across generations.

![Interactive Inverse Design Evolution Tree](docs/screenshots/inverse-design.png)

### Publication Figure Studio (Nature Style)
Generate publication-ready 2D Pareto scatter plots, funnel summaries, and KDE distributions with draggable RDKit 2D vector structure callouts — exportable as vector SVG, 600 DPI PNG, raw CSV, and reproducible Python scripts.

![Publication Figure Studio](docs/screenshots/figure-studio.png)

---

## Key Capabilities

- **Multi-Stage Forward Screening Funnel**
  - Stream and filter across **10 online & local libraries** (`PubChem`, `QM9`, `PCQM4Mv2`, `COCONUT`, `MOSES`, `SolQuest EGP/GDB17/QM9 IP-EA`, `tmQM`, `ZINC-20`, plus custom CSV uploads and multi-library merging).
  - **140+ built-in descriptors**: RDKit 2D/3D structure & steric descriptors, SMARTS & Tanimoto similarity, phase & solubility lookup tables, GFN2-xTB semi-empirical pre-screening, and Gaussian DFT / surface ESP / ion-binding metrics.
  - Inline stage distribution histograms, one-click threshold tuning & fast re-screening with round-over-round comparison, and multi-objective Pareto / diversity selection.
- **Interactive Inverse Molecular Design**
  - Import any parent structure via **SMILES, CAS number, EC number, or common name** (auto-resolved via local lookup & PubChem), or sketch from scratch in the built-in **ACS 2D structure editor**.
  - Select modifiable atoms directly on the 2D structure and apply **A–F programmable molecular edits** (functional group swap, chain length tuning, heteroatom swap, substitution site shift, scaffold-preserving sidechain optimization, fragment recombination).
  - Explore derivatives on a live **evolution tree** with fast RDKit / GFN2-xTB pre-screening, active learning, and gated DFT final verification.
- **Standalone Direct Molecule Compute**
  - Submit 1–200 molecules directly (SMILES / CAS / EC / name or CSV/TXT) for RDKit, GFN2-xTB, or Gaussian DFT evaluation with automatic local SQLite quantum cache reuse (`QC-Vault`).
- **Native Local MCP Server (`/mcp`)**
  - Bring your own AI harness — no duplicate API key configuration inside MolScreen. Exposes **18 MCP tools** + live server guide (`molscreen://guide/live`) over Streamable HTTP at `http://127.0.0.1:8768/mcp` with zero OAuth setup required locally.
  - Compatible with **Claude Code**, **Codex**, **OpenCode**, **Antigravity**, and any MCP-capable client.
- **Publication Figure Studio**
  - Generate Nature-styled multi-panel screening & evolution charts and export SVG/PNG figures alongside raw plotting CSV data.

---

## Quickstart (3 Steps)

### Option 1: Local Python (Windows / macOS / Linux)

```bash
git clone https://github.com/huhong794-lgtm/MolScreen.git
cd MolScreen

python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS / Linux: source .venv/bin/activate

pip install -r requirements.txt
python run.py --open
```

Open **`http://127.0.0.1:8768/modes/`** in your browser. All projects, caches, and settings are stored locally under `./data/` (customizable via `--data-dir` or `MOLSCREEN_DATA_DIR`).

### Option 2: Docker

```bash
docker compose up --build
```

Then open **`http://127.0.0.1:8768/modes/`**. Persistent data is mounted to `./data`.

### CLI Options

```bash
python run.py --host 127.0.0.1 --port 8768 --data-dir ./data --open
```

---

## MCP Integration for AI Agents

When MolScreen is running locally, its Streamable HTTP MCP server is automatically available at:

```text
http://127.0.0.1:8768/mcp
```

Add the following to your MCP client configuration (see [mcp_config.example.json](mcp_config.example.json)):

```json
{
  "mcpServers": {
    "molscreen": {
      "type": "http",
      "url": "http://127.0.0.1:8768/mcp"
    }
  }
}
```

Included MCP tools cover:
- **Forward Screening**: `list_libraries`, `list_descriptors`, `validate_workflow`, `create_draft`, `list_projects`, `get_progress`
- **Inverse Design**: `list_design_options`, `inspect_parent`, `validate_design`, `create_design_project`, `advance_design`, `list_designs`, `get_design_results`
- **Direct Compute**: `submit_direct_compute`, `list_direct_compute_jobs`, `get_direct_compute_results`
- **Interactive UI & Live Docs**: `open_molscreen`, resource `molscreen://guide/live`

> **Safety by design**: Fast RDKit / GFN2-xTB and cached DFT lookups run immediately; uncached heavy Gaussian DFT jobs are staged and require explicit manual confirmation in the web UI.

---

## Optional Quantum Chemistry & HPC Backends

MolScreen runs out of the box with pure Python + RDKit. To unlock semi-empirical and DFT calculations:

| Backend | Purpose | Setup |
| --- | --- | --- |
| **GFN2-xTB** | Fast (~0.1 s/mol) orbital, dipole & charge pre-screening | Install `xtb` on `PATH` (e.g. `conda install -c conda-forge xtb`) or set `MOLSCREEN_XTB_BIN=/path/to/xtb` |
| **Gaussian 16 / 09** | Full DFT optimization, orbitals, ESP, ion binding energy | Ensure `g16` / `g09` is on `PATH` (or configure `GAUSS_EXEDIR`) |
| **Multiwfn** | Quantitative surface ESP metrics (MPI, negative area fraction) | Place `Multiwfn` / `Multiwfn_noGUI` on `PATH` or set `MOLSCREEN_MULTIWFN_EXE` |
| **Personal SSH / Slurm / PBS Cluster** | Offload Gaussian DFT batches to your lab cluster or HPC | Open **Compute → Connect Cluster (Personal SSH)** in the web UI, generate an Ed25519 key, and add it to your cluster's `~/.ssh/authorized_keys` |
| **External Precomputed DFT Vault** | Plug in an external read-only SQLite DFT dataset | Set `MOLSCREEN_FARADAY_DB=/path/to/dataset.sqlite3` |

---

## Environment Variables (Optional)

| Variable | Description |
| --- | --- |
| `MOLSCREEN_DATA_DIR` | Directory for SQLite projects, downloaded library caches, quantum caches, and logs (default: `./data`) |
| `MOLSCREEN_PUBLIC_URL` | External URL used for clickable web & MCP links (default: `http://127.0.0.1:8768`) |
| `MOLSCREEN_ALLOWED_HOSTS` | Optional comma-separated extra hostnames allowed by Django `ALLOWED_HOSTS` |
| `MOLSCREEN_CPU_LIMIT` | Maximum local CPU threads used for compute workers |
| `MOLSCREEN_XTB_BIN` | Explicit path to the `xtb` executable |
| `MOLSCREEN_FARADAY_DB` | Optional path to a read-only external precomputed DFT SQLite database |

---

## License & Commercial Licensing

MolScreen source code is licensed under the **[GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)**.

- **Free for academic, personal, and open-source use**: Anyone may run, study, and modify MolScreen locally or in open-source projects under AGPL-3.0.
- **Copyleft & Network Interaction**: If you distribute modified versions or deploy MolScreen (or a modified/rebranded derivative) as a hosted web/SaaS service to third parties, you must make the complete corresponding source code available under AGPL-3.0.
- **Commercial License (Dual Licensing)**: If your organization wishes to embed, white-label, or deploy MolScreen in a closed-source commercial product or SaaS platform without AGPL-3.0 source-disclosure obligations, please open an issue or contact the maintainer for a separate commercial license.

Bundled compact reference tables, example datasets (`examples/`, `libraries/`), and pretrained numerical weights (`ani2x0.npz`, `qmnet.npz`) remain under their respective permissive open licenses — see [NOTICE](NOTICE) for full third-party attributions and licenses. Optional external databases streamed on demand (PubChem, ZINC-20, SolQuest, QM9, tmQM, COCONUT, MOSES, PCQM4Mv2, ANI-2x, and THEMol [`CC BY-NC 4.0` non-commercial]) remain subject to their respective upstream licenses.
