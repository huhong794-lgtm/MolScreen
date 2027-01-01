# MolScreen

[![License](https://img.shields.io/badge/License-AGPL--3.0-teal.svg)](LICENSE)
[![Python](https://img.shields.io/badge/Python-3.10+-blue.svg)](pyproject.toml)
[![MCP](https://img.shields.io/badge/MCP-Streamable_HTTP-0d9488.svg)](#mcp-接入让-ai-agent-直接接管)

[English](README.md) | **简体中文**

**MolScreen** 是一个开源、默认单机本地运行的分子筛选与逆向设计工作台，集成了**多级光学漏斗正向筛选**、**进化树逆向分子设计**、**独立分子直接计算**、**ACS 风格 2D 结构绘制器**、**科研出图工作台**以及**原生本地 MCP 接口**。

无需注册登录、无需部署云端鉴权或反向代理——下载代码后一条命令即可在 **Windows / macOS / Linux / Docker** 本机直接运行。

![MolScreen 模式选择与本地 MCP 接口](docs/screenshots/modes.png)

---

## 界面预览

### 多级光学漏斗正向筛选
支持对在线或本地分子库（例如 QM9 50,000 分子结合预计算 DFT 与 RDKit 指标）进行多级流式筛选，实时呈现各层通过/淘汰数、分布直方图并支持一键调阈值重筛。

![多级光学漏斗正向筛选](docs/screenshots/forward-screening.png)

### 进化树逆向分子设计
导入母体并点选可改造原子位点，通过 A–F 编程操作批量生成衍生分子，在交互式进化树与下方分子面板中实时追踪评分、达标状态与各分支演化。

![进化树逆向分子设计](docs/screenshots/inverse-design.png)

### 科研出图工作台（Nature 风格）
一键生成 Nature 规范的 2D 散点 / Pareto 前沿、漏斗与核密度分布图，支持点击散点直接固定可拖拽的 RDKit 2D 矢量分子结构标注卡片，并导出矢量 SVG、600 DPI PNG、原始 CSV 与可复现 Python 脚本。

![科研出图工作台](docs/screenshots/figure-studio.png)

---

## 核心功能

- **多级光学漏斗正向筛选**
  - 支持 **10 大公开分子库**（`PubChem`、`QM9`、`PCQM4Mv2`、`COCONUT`、`MOSES`、`SolQuest EGP / GDB17 / QM9 IP-EA`、`tmQM`、`ZINC-20`），支持上传自有 CSV 与多库合并去重。
  - 内置 **140+ 项描述符与物性指标**：RDKit 二维/三维结构与空间位阻、SMARTS 子结构与 Tanimoto 相似度、相变/溶解度查表、GFN2-xTB 半经验秒算预筛、Gaussian DFT 轨道/表面静电势/离子配位结合能。
  - 支持漏斗各层展开**分布直方图**、一键**调阈值重筛**与轮次对比，以及多目标 Pareto 前沿与多样性精选。
- **进化树逆向分子设计**
  - 支持通过 **SMILES、CAS 号、EC 号或常见名称** 自动解析并导入母体分子，或使用内置 **ACS 2D 绘图器** 从空白画布直接绘制。
  - 在二维结构上直接点选可改造位点，通过 **A–F 六大编程操作**（官能团替换、碳链调节、杂原子替换、取代位点调整、保骨架优化侧链、分子片段组合）生成衍生分子并在交互式进化树上追踪演化。
  - 支持 RDKit / GFN2-xTB 快速预筛排序，以及手动确认的 Gaussian DFT 终验。
- **独立分子直算（无需建漏斗）**
  - 粘贴 SMILES、CAS 号、EC 号或名称（1–200 个分子，或导入 CSV/TXT）直接提交 RDKit / xTB / DFT 计算，自动命中本地 `QC-Vault` 量化缓存避免重复计算。
- **原生本地 MCP 服务（`/mcp`）**
  - 直接用你自己的 AI Harness（**Claude Code、Codex、OpenCode、Antigravity** 等）接管工作台，无需在网页里重复配置模型 API Key。本地启动后自动暴露 `http://127.0.0.1:8768/mcp`（Streamable HTTP，本地零 OAuth 门槛），提供 **18 个 MCP 工具**及实时文档资源 `molscreen://guide/live`。
- **科研出图工作台**
  - 一键生成 Nature 风格多面板统计与筛选漏斗图，支持导出高清 SVG/PNG 以及原始绘图 CSV 数据。

---

## 三步快速启动

### 方式一：本机 Python（Windows / macOS / Linux）

```bash
git clone https://github.com/huhong794-lgtm/MolScreen.git
cd MolScreen

python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS / Linux: source .venv/bin/activate

pip install -r requirements.txt
python run.py --open
```

浏览器打开 **`http://127.0.0.1:8768/modes/`** 即可直接使用。所有项目数据库、量化缓存和配置默认保存在当前目录的 `./data/` 下（可通过 `--data-dir` 或 `MOLSCREEN_DATA_DIR` 指定路径）。

### 方式二：Docker 一键运行

```bash
docker compose up --build
```

启动后访问 **`http://127.0.0.1:8768/modes/`**，本地数据持久化挂载在 `./data`。

### 常用启动参数

```bash
python run.py --host 127.0.0.1 --port 8768 --data-dir ./data --open
```

---

## MCP 接入（让 AI Agent 直接接管）

MolScreen 在本机运行后，会自动在以下地址提供 Streamable HTTP MCP 接口（也可在 `/modes/` 页面右上角一键复制）：

```text
http://127.0.0.1:8768/mcp
```

在 Claude Code / Codex / OpenCode / Antigravity 等客户端的 MCP 配置中添加（示例见 [mcp_config.example.json](mcp_config.example.json)）：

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

内置 18 个工具覆盖：
- **正向筛选**：`list_libraries`、`list_descriptors`、`validate_workflow`、`create_draft`、`list_projects`、`get_progress`
- **逆向设计**：`list_design_options`、`inspect_parent`、`validate_design`、`create_design_project`、`advance_design`、`list_designs`、`get_design_results`
- **独立直算**：`submit_direct_compute`、`list_direct_compute_jobs`、`get_direct_compute_results`
- **交互面板与实时文档**：`open_molscreen`、`molscreen://guide/live`

> **安全边界**：快速 RDKit、GFN2-xTB 与已有 DFT 缓存查询会即时返回结果；未命中缓存的重型 Gaussian DFT 任务会自动暂存，等待你在网页算力页手动确认后再启动。

---

## 可选量化引擎与超算接入

仅安装 `requirements.txt`（Python + RDKit）即可体验完整的筛选漏斗、逆向设计、2D 绘图与出图功能。如需启用半经验或 DFT 计算，可按需配置：

| 组件 | 用途 | 配置方式 |
| --- | --- | --- |
| **GFN2-xTB** | 约 0.1 秒/分子的轨道、偶极矩与电荷快速预筛 | 安装 `xtb` 至 `PATH`（如 `conda install -c conda-forge xtb`），或设置 `MOLSCREEN_XTB_BIN` |
| **Gaussian 16 / 09** | 完整 DFT 几何优化、前线轨道、ESP 与离子结合能 | 确保 `g16` / `g09` 在 `PATH` 中（或配置 `GAUSS_EXEDIR`） |
| **Multiwfn** | 表面静电势定量分析（MPI、负静电势面积占比等） | 将 `Multiwfn` / `Multiwfn_noGUI` 加入 `PATH` 或设置 `MOLSCREEN_MULTIWFN_EXE` |
| **个人 SSH / Slurm / PBS 超算** | 将 Gaussian DFT 批次派发至实验室服务器或超算集群 | 在网页「算力 → 接入自有超算（个人 SSH）」生成 Ed25519 公钥并添加到目标主机 `~/.ssh/authorized_keys` |
| **外部预计算 DFT 共享库** | 挂载只读外部预计算 DFT SQLite 数据集用于查表与初始几何加速 | 设置环境变量 `MOLSCREEN_FARADAY_DB=/path/to/dataset.sqlite3` |

---

## 常用环境变量（可选）

| 环境变量 | 说明 |
| --- | --- |
| `MOLSCREEN_DATA_DIR` | 本地项目、下载库缓存、量化缓存与配置目录（默认 `./data`） |
| `MOLSCREEN_PUBLIC_URL` | 对外访问 URL，用于生成网页和 MCP 返回链接（默认 `http://127.0.0.1:8768`） |
| `MOLSCREEN_ALLOWED_HOSTS` | 可选，逗号分隔的额外允许访问主机名（Django `ALLOWED_HOSTS`） |
| `MOLSCREEN_CPU_LIMIT` | 限制本机计算使用的最大 CPU 核心数 |
| `MOLSCREEN_XTB_BIN` | 手动指定 `xtb` 可执行文件路径 |
| `MOLSCREEN_FARADAY_DB` | 可选挂载只读外部预计算 DFT SQLite 数据库路径 |

---

## 开源协议与商业授权

本项目源代码基于 **[GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)** 开源：

- **学术与个人完全免费**：高校课题组、科研机构、个人学习与开源项目均可自由运行、修改与使用。
- **防闭源套壳（强传染 + 网络服务条款）**：任何组织或个人若基于 MolScreen 进行修改、二次分发，或将其部署为对外提供访问的在线 Web / SaaS 服务，均须遵守 AGPL-3.0，将对应的完整前后端修改源码以相同协议开源。
- **商业双授权**：如企业或商业机构希望将 MolScreen 集成至闭源商业软件、私有化套壳产品或商业 SaaS 平台而不受 AGPL-3.0 开源义务约束，请通过 GitHub Issue 或联系作者单独获取商业授权。

仓库内置的轻量参考表、示例库（`examples/`、`libraries/`）与预训练权重（`ani2x0.npz`、`qmnet.npz`）均保留其各自上游宽松开源许可，完整第三方归属与许可清单见 [NOTICE](NOTICE)。按需在线流式读取的外部公开数据库（PubChem、ZINC-20、SolQuest、QM9、tmQM、COCONUT、MOSES、PCQM4Mv2、ANI-2x 及 THEMol［`CC BY-NC 4.0` 仅限非商业］）均受其各自上游许可协议约束。
