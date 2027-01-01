(() => {
 'use strict';
 const dict={
 "✎ 调阈值重筛": "✎ Tune & re-screen", "收起分布": "Hide dist.", "收紧 / 调整本层阈值 →": "Tighten / tune threshold →",
 "解析 CAS/名称": "Resolve CAS/Name", "↶ 撤销": "↶ Undo", "✕ 删除选中": "✕ Delete", "+ 苯环": "+ Benzene", "+ 环己烷": "+ Cyclohexane", "+ 五元环": "+ 5-Ring",
 "调低相似度至 ≥ 0.25 重筛": "Re-screen at ≥ 0.25", "扩大扫描规模至 50 万条重筛": "Expand scan to 500k", "前往逆向设计衍生此参照分子 →": "Open in Inverse Design →",
 "独立分子直算 · 无需漏斗": "Direct compute · No funnel", "直接提交分子计算": "Submit molecules directly", "导入 CSV / TXT": "Import CSV / TXT",
 "提交直接计算": "Submit direct compute", "独立计算队列": "Standalone compute queue", "单次直算任务列表": "Direct compute jobs", "刷新队列": "Refresh queue",
 "查看结果": "View results", "收起结果": "Hide results", "DFT 归档 (.zip)": "DFT archive (.zip)", "提交后立即派发 DFT 计算": "Dispatch DFT immediately",
 "待提交 DFT": "Awaiting DFT", "切回上一轮": "Back to previous", "继续收紧": "Tighten again",
 "直接计算分子": "Direct molecule compute", "粘贴 SMILES、CAS 号或名称即可批量计算 · 自动复用量化缓存，无需先建漏斗": "Paste SMILES, CAS numbers, or names to compute directly with automatic quantum cache reuse",
 "电子性质": "Electronic", "离子配位": "Ion binding", "xTB 秒算": "xTB fast", "理化基础": "Physicochemical",
 "填入示例": "Fill sample", "导入文件": "Import file", "计算指标": "Metrics", "DFT 协议": "DFT protocol", "配位离子": "Central ion",
 "任务名称": "Job name", "立即派发 DFT": "Dispatch DFT immediately", "关闭则仅暂存任务，稍后手动开始": "Turn off to stage and start manually later",
 "立即提交并计算": "Submit & calculate", "立即秒算": "Compute now", "保存待算任务": "Stage DFT job", "独立计算任务": "Direct compute jobs",
 "账号管理": "Account settings", "登录": "Sign in", "AI 与额度": "AI & credits", "返回工作台": "Workspace", "退出登录": "Sign out", "从性能目标出发": "Define your goal",
 "筛选候选分子": "Find molecules",
 "选择分子库，让 AI 起草可编辑的筛选方案。逐轮核对指标，按需提交量化计算。": "Choose a molecular library and let AI suggest a screening plan. Adjust the filters and run quantum calculations only when needed.",
 "登录工作台": "Sign in to MolScreen", "账号": "Account", "输入账号": "Enter your username", "密码": "Password", "输入密码": "Enter your password",
 "八个研究方向": "Research areas", "高分子材料": "Polymers",
 "比较环张力与聚合焓，寻找开环单体和交联剂。": "Use ring strain and polymerization enthalpy to identify monomers and crosslinkers.", "绿色溶剂": "Green solvents",
 "结合溶解能力、挥发性与危害记录，评估替代溶剂。": "Compare solvency, volatility and reported hazards to find alternatives.", "有机光电": "Organic optoelectronics",
 "对照吸收、发射与激发态，筛选发光分子。": "Compare absorption, emission and excited states to find emitters.", "胶黏剂与涂层": "Adhesives & coatings",
 "匹配树脂与固化剂，比较官能度和环氧当量。": "Match resins to curing agents by functionality and epoxy equivalent weight.", "分离与吸附": "Separation & adsorption",
 "对比转移自由能与选择性，初筛萃取剂和膜材料。": "Compare transfer free energy and selectivity for extractants and membranes.", "催化与配体": "Catalysis & ligands",
 "从配位位点、空间位阻和电子效应比较配体。": "Compare binding sites, steric effects and electronic properties of ligands.", "热管理材料": "Thermal management",
 "权衡相变温度、潜热和导热率，评估储热与冷却材料。": "Assess phase transitions, latent heat and thermal conductivity for storage and cooling.",
 "有机储能": "Organic energy storage", "比较理论容量、氧化还原电位与溶解性，寻找活性材料。": "Compare theoretical capacity, redox potential and solubility of active materials.",
 "成员核时": "Member core-hours",
 "本机计算": "Local CPU", "查看本机计算或接入自有超算": "Use local CPU or connect your HPC", "本机多核 CPU 计算": "Local multi-core CPU compute",
 "默认使用本机 CPU 多核计算，也支持通过 SSH 接入自有超算或 Slurm / PBS 集群。": "Uses your local multi-core CPU by default, or connects to your own SSH / Slurm / PBS cluster.",
 "使用本机计算": "Use local CPU", "模型 API 设置": "Model API settings", "本地 MCP 接口": "Local MCP Endpoint", "复制地址": "Copy URL", "已复制": "Copied",
 "个人 API": "Personal API", "自定义 (OpenAI 兼容)": "Custom (OpenAI-Compatible)",
 "成员": "Member", "总额度": "Quota", "已用": "Used", "预留": "Reserved", "剩余": "Available", "追加核时": "Add core-hours", "已申请追加": "Increase requested",
 "未配置管理员 SSH": "Admin SSH unavailable", "· 已暂停": "· Suspended", "为": "For", "追加的核时": "extra core-hours", "追加": "Add",
 "由其他管理员管理": "Managed by another administrator", "配置管理员 SSH 后启用额度": "Assign admin SSH to enable credits", "管理成员": "Manage members",
 "请单独保存并转交给": "Save this password and send it privately to", "，密码仅显示一次。": ". It is shown only once.", "成员账号": "Member username",
 "创建账号并生成密码": "Create account and generate password", "管理员 SSH ·": "Admin SSH ·", "已保存连接": "Connection saved", "等待连接": "Awaiting connection",
 "配置我的 SSH": "Configure my SSH",
 "给成员配置后，新提交的量化任务将使用你的超算额度。": "New quantum jobs for assigned members use your HPC credits.",
 "可以先为成员预设。你的 SSH 连接成功并保存后生效。": "Assignments take effect once you connect and save your SSH settings.",
 "撤销后停止提交新批次，已提交的批次仍会回收结果。": "Revoking access stops new submissions. Results from submitted batches will still be retrieved.",
 "暂停仅限制该成员登录和访问。项目数据保留，正在运行的计算会继续。恢复后可用原密码登录。": "Suspending access blocks sign-in and site access. Data and active jobs are preserved. Members can use their existing password once restored.",
 "已启用": "Active", "已暂停": "Suspended", "已停用": "Disabled", "等待管理员连接": "Waiting for administrator", "使用管理员 SSH": "Use admin SSH",
 "管理员 SSH 可选": "Admin SSH available", "配置管理员 SSH": "Assign admin SSH", "撤销": "Undo", "的管理员 SSH": "admin SSH", "撤销 SSH": "Revoke SSH",
 "暂停使用": "Suspend", "重置密码": "Reset password", "停用并使原密码失效": "Disable and invalidate password", "停用": "Disable", "恢复使用": "Restore",
 "重新启用": "Reactivate", "· 修改密码": "· Change password", "当前密码": "Current password", "新密码（至少 12 位）": "New password (12 characters minimum)",
 "确认新密码": "Confirm new password", "保存密码": "Save password", "MolScreen · 分子筛选工作台": "MolScreen · Molecular screening workspace", "新建筛选": "New project",
 "＋ 新建分子筛选": "＋ New screening", "▶ 示例体验": "▶ Try demo", "搜索已保存项目…": "Search saved projects…", "搜索已保存项目": "Search saved projects",
 "工作台视图": "Workspace views", "漏斗": "Funnel", "分布": "Distribution", "分子": "Molecules", "算力": "Compute",
 "切换浅色 / 深色外观": "Toggle light / dark mode",
 "切换浅色或深色外观": "Toggle light or dark mode", "高通量分子光学漏斗": "Molecular screening funnel",
 "点选上方面板中的分子库源头，设定多级滤网条件，动态收敛目标分子。": "Choose a library above and set filters to narrow the candidate pool.", "新项目名称": "New project name",
 "输入筛选项目名称…": "Enter project name…", "草稿配置态 · 直接点击下方胶囊与滤网修改": "Draft · Select a library or edit a filter below", "指标库": "Metric library",
 "多目标与多样性": "Objectives & diversity", "⧉ 复制历史指标": "⧉ Copy filters", "{ } JSON 规则": "{ } JSON rules", "返回当前项目": "Back to project",
 "取消任务": "Cancel job", "＋ 新建筛选": "＋ New screening", "候选分子库源头": "Molecule libraries", "⇧ 多库合并": "⇧ Merge libraries", "恢复默认推荐": "Restore defaults",
 "默认推荐": "Recommended",
 "：兼顾溶剂化能、小分子 DFT 与 Zn 配合物。重复结构按 RDKit 规范化 SMILES 去重并保留先选库；不同电荷、同位素和立体化学不合并。仅部分库拥有的指标，其他库会记为缺失，建议先用 RDKit 结构指标筛选。广谱可采购结构可改选 PubChem + ZINC-20。": " · Covers solvation energies, small-molecule DFT and Zn complexes. RDKit canonical SMILES identify duplicates. The first selected library takes precedence. Charges, isotopes and stereoisomers remain distinct. Library-specific values may be missing elsewhere. Start with RDKit filters. For broader commercial coverage, try PubChem + ZINC-20.",
 "筛选规模": "Record limit", "筛选规模上限": "Record limit", "5 万条": "50,000", "50 万条": "500,000", "200 万条": "2 million", "全库": "Full library",
 "选择本机 CSV 分子表 (含 id, smiles)…": "Select local CSV with id and smiles…", "补充物性、安全与采购数据 · 可选": "Optional property, safety and purchasing data",
 "按 smiles 匹配，适用于全库和自有 CSV。每种结构一行，补充表非空值优先。请统一工况和单位，选定供应商、报价及日期。": "Match by smiles for any library or uploaded CSV. Use one row per structure. Nonempty supplemental values take precedence. Match conditions and units and specify vendor, price and date.",
 "下载标准列模板": "Download column template", "清除": "Clear",
 "temperature_c 为温度，pressure_kpa 为压力，source_note 记录来源。ghs_codes 用空格分隔 H 代码，明确无分类填 NONE，未知留空。CMR、现货等用 1 / 0。缺失不代表安全。价格按元/g，日期填 quote_date，链接须为 HTTPS。": "Use temperature_c, pressure_kpa and source_note for conditions and source. Separate H codes in ghs_codes with spaces. Enter NONE only for confirmed absence of classification. Leave unknowns blank. Use 1 / 0 for CMR and availability. Missing data do not imply safety. Use CNY/g, quote_date and HTTPS links.",
 "流式入库准备中": "Preparing import", "暂停": "Pause", "继续": "Resume", "刷新": "Refresh", "候选源流": "Candidates", "多级筛选滤网": "Filter stages",
 "＋ 添加一层筛选滤网": "＋ Add a filter", "终筛产出": "Final candidates", "开始筛选": "Start screening", "导出 CSV": "Export CSV", "第 1 层滤网": "Filter 1",
 "上移": "Move up", "下移": "Move down", "删除此层": "Remove filter", "删除": "Remove", "完成": "Done", "搜索指标并替换本层": "Browse metrics", "筛选指标": "Screening metric",
 "列名 / 字段": "Column / field", "如 MolWt": "e.g. MolWt", "单位": "Unit", "如 g/mol": "e.g. g/mol",
 "缺数据时用 Joback 估算": "Use Joback estimates for missing values",
 "默认关闭。查不到的分子归入「缺数据」，不进入下一轮。": "Off by default. Molecules with missing values are kept separate and do not advance.", "统计元素": "Element",
 "按原子数筛选。H 包含隐式氢。排除该元素时，清空下限并将上限设为 0。": "Filter by atom count including implicit H. To exclude an element, clear the minimum and set the maximum to 0.",
 "SMARTS 子结构表达式": "SMARTS pattern", "例如 [C;X4]-[O;X2;H0]-[C;X4]": "e.g. [C;X4]-[O;X2;H0]-[C;X4]", "配位中心离子": "Central ion",
 "ΔE = E(复合物) - E(分子) - E(离子)，负值越负代表配位结合越强": "ΔE = E(complex) − E(molecule) − E(ion). More negative values indicate stronger binding.",
 "量化计算协议（泛函 / 基组）": "Calculation protocol (functional / basis set)", "例如 B3LYP/6-31G(d) Opt": "e.g. B3LYP/6-31G(d) Opt", "下限 ≥": "Min ≥", "不限": "Any",
 "上限 ≤": "Max ≤",
 "⚡ 已接入本地量化缓存库：同分子算一次自动复用 HOMO / LUMO / 偶极矩 / ESP 与单分子能量。": "⚡ Cached results can be reused for HOMO, LUMO, dipole moment, ESP and molecular energy.",
 "漏斗产出分子": "Screening results", "经多级滤网收敛后的候选分子结构": "Structures remaining after filtering", "浏览全部候选分子 →": "Browse all candidates →",
 "数据分布": "Distribution", "选择筛选轮次查看阈值截断分布": "Select a stage to inspect its cutoffs",
 "展示候选分子在各理化维度上的分布密度与筛选窗口。": "Explore property distributions and screening windows.", "选择分布指标": "Select metric", "理化性质分布直方图": "Property histogram",
 "按状态筛选": "Filter by status", "全部": "All", "已入选": "Selected", "已淘汰": "Rejected", "待计算": "Pending", "失败": "Failed", "缺数据": "Missing data",
 "无效": "Invalid", "轮次过滤 ✕": "Stage filter ✕", "高亮子结构": "Highlight substructure", "搜索 ID、SMILES 或备注…": "Search ID, SMILES or notes…",
 "搜索分子": "Search molecules", "卡片": "Cards", "列表": "List", "加载中…": "Loading…", "上一页": "Previous", "下一页": "Next", "结构": "Structure",
 "分子 ID": "Molecule ID", "分子式与理化性质": "Formula & properties", "状态": "Status", "阶段备注": "Stage notes", "算力调度中心": "Compute resources",
 "接入自有超算": "Connect your cluster", "返回漏斗": "Back to funnel", "选择当前主力算力通道": "Select compute resource", "个人 SSH": "Personal SSH", "共享超算": "Shared HPC",
 "检测中": "Checking", "正在读取算力状态": "Checking resources",
 "切换算力只影响后续提交，已派发的任务继续运行。": "Switching affects future submissions only. Existing jobs will continue.", "正在处理计算任务…": "Processing jobs…",
 "开始计算": "Start calculation", "刷新状态": "Refresh status", "本地量化缓存库 · 一算多用": "Quantum results cache", "量化缓存引擎就绪": "Cache ready",
 "自动保存已有的量化结果。分子、指标和计算协议匹配时直接复用，缺少的指标由你确认后计算。": "Results are saved automatically. Matching molecules, metrics and protocols reuse cached values. Confirm before computing missing values.",
 "已缓存分子构象": "Cached conformers", "指标覆盖明细": "Metric coverage", "当前项目免算命中": "Cache hits in this project", "本机缓存盘剩余": "Free disk space",
 "手动文件交换与结果导出（JSONL / Slurm 离线包 / CSV 报表）": "Manual transfer and export (JSONL / Slurm / CSV)", "下载待算任务包": "Download pending jobs",
 "导入回执 (.jsonl)": "Import results (.jsonl)", "重试失败任务": "Retry failed jobs", "导出筛选明细 (.csv)": "Export details (.csv)", "当前空间": "Workspace",
 "选择计算资源": "Choose a compute resource",
 "无需配对。结构初筛与缓存匹配完成后，点击「开始计算」才会提交本轮任务。结果自动保存并缓存到本地目录。": "No pairing required. After structural screening and cache matching, click Start calculation to submit this stage. Results are saved and cached locally.",
 "切换仅影响后续提交。正在运行的任务继续使用原来的计算资源。": "Switching affects future submissions only. Running jobs stay on their original resources.",
 "用于接入你有权使用的个人服务器或实验室超算（支持内网 / 公网 / Tailscale 地址）。请将下方公钥添加到目标主机的 authorized_keys，首次连接会记住主机密钥。": "Connect to any personal server or lab HPC cluster you are authorized to use (LAN, public, or Tailscale). Add the public key below to the remote authorized_keys.",
 "生成或查看我的 SSH 公钥": "Generate or view my SSH public key", "仅此平台账号使用的公钥": "Public key for this account", "超算登录地址": "HPC login host",
 "如 login.example.edu": "e.g. login.example.edu", "用户名": "Username", "如 ubuntu": "e.g. ubuntu", "端口": "Port", "远端执行方式": "Execution mode",
 "单机后台直跑": "Run in background", "Slurm 队列 (sbatch)": "Slurm (sbatch)", "PBS 队列 (qsub)": "PBS (qsub)", "远端工作目录": "Remote working directory",
 "远端 Python 环境路径": "Remote Python executable", "如 /opt/conda/bin/python": "e.g. /opt/conda/bin/python",
 "队列附加参数（Slurm / PBS 可选）": "Extra queue options (Slurm / PBS)", "如 -p compute -c 4": "e.g. -p compute -c 4",
 "远端 Multiwfn 路径（用于表面 ESP 提取，可留空自动探测）": "Remote Multiwfn path for surface ESP (blank for auto-detection)",
 "如 /opt/Multiwfn/Multiwfn_noGUI": "e.g. /opt/Multiwfn/Multiwfn_noGUI", "远端外部量化脚本（留空默认 Gaussian）": "Remote quantum script (default Gaussian)",
 "可留空": "Optional", "超算 Gaussian 核数": "Gaussian cores", "内存 (GB)": "Memory (GB)",
 "请确保核数和内存在队列申请额度内。超算需备有 Python、RDKit 和对应计算程序。": "Keep cores and memory within scheduler limits. Install Python, RDKit and the required software on the HPC system.",
 "单批推送条数": "Batch size", "仅连续提交本轮的批次": "Auto-submit batches for this stage only", "测试连通性": "Test connection",
 "分子详情": "Molecule details", "关闭": "Close", "分子 2D 结构": "2D structure", "复制": "Copy", "RDKit · 结构描述符": "RDKit · Structural descriptors",
 "多级筛选轨迹": "Screening history", "筛选规则 JSON": "Screening rules (JSON)", "从本机导入 .json 规则文件": "Import local .json rules",
 "应用规则至漏斗": "Apply rules to funnel", "AI 助手": "AI assistant", "MolScreen 助手": "MolScreen assistant", "MolScreen AI 助手": "MolScreen AI assistant",
 "收起助手": "Hide assistant", "助手功能": "Assistant tools", "设计与问答": "Design & chat", "分析": "Analysis", "数据": "Data", "API 设置": "API settings",
 "你希望改善哪项性能？": "What would you like to improve?", "示例（点击填入）": "Choose an example", "电解液应用示例": "Electrolyte examples",
 "筛选目标与工况": "Goals and operating conditions",
 "其他情况请输入，例如希望在 60 °C 下改善循环寿命。可补充正负极材料、锂盐、溶剂和工作电压。": "Describe your goal, e.g. longer cycle life at 60 °C. Include electrode materials, lithium salts, solvents and operating voltage if relevant.",
 "选择模型": "Select model", "平台 DeepSeek": "DeepSeek (platform)", "仅提问": "Ask AI", "AI 设计方案": "Draft a screening plan",
 "只生成可编辑方案，不启动筛选或计算。": "Review and edit the plan before starting a screen or calculation.",
 "此账号已有 3 个不同 IP 登录。请在其中一个 IP 的所有设备上退出账号，或等待会话过期后再试。": "This account is signed in from three IP addresses. Sign out on all devices at one address or wait for a session to expire.",
 "登录页面已过期，已刷新验证信息。请重新输入账号和密码。": "This page expired. Please enter your username and password again.",
 "尝试过于频繁，请稍后再试。": "Too many attempts. Try again later.",
 "账号或密码有误，或账号已暂停或停用。": "Incorrect username or password, or the account is suspended or disabled.", "密码已更新": "Password updated",
 "新建筛选草稿": "New project", "当前": "Current", "暂无匹配项目": "No matching projects", "全库在线": "Full library", "天然产物": "Natural products",
 "电解液": "Electrolytes", "配合物": "Complexes", "在线": "Online", "上传自有": "Upload", "本地文件": "Local file", "退出多库合并": "Exit merge mode", "已选": "Selected",
 "个库": "libraries", "上限按每个库分别计算": "Limit per library", "重复结构保留先选库": "First library takes precedence",
 "开启多核流式边读边筛 · 仅保存通过初筛的分子": "Screen as data loads. Save only molecules that pass the first filter.",
 "QM9 已有 DFT 数据 · HOMO、LUMO、能隙等直接读取，无需提交计算": "QM9 includes DFT values for HOMO, LUMO and the energy gap. No new calculation is needed.",
 "种溶剂的溶剂化自由能": "solvents · solvation free energies", "紧凑镜像": "compact mirror", "个分子的高精度电离能": "molecules · high-precision ionization potentials",
 "与电子亲和能": "and electron affinities", "过渡金属配合物": "transition metal complexes", "前线轨道、偶极与金属电荷": "frontier orbitals, dipoles and metal charges",
 "官方": "official", "在线读取": "online", "含分子量和": "with MW and", "默认每库": "default per library", "本地项目共": "Projects", "已选文件": "Selected file",
 "原始列": "Original column", "实验汇编": "Experimental data", "实验值": "Experimental", "计算值": "Calculated", "总能": "Total energy", "溶剂化": "Solvation",
 "导入": "Import", "分子库原始列": "Library data", "模型预测": "Model prediction", "结构计算": "Structure-based", "热物性查表": "Property lookup", "查库": "Lookup",
 "按需量化计算": "Quantum calculation", "计算": "Calculate", "直接读取": "Read directly", "无需": "No", "溶剂化自由能": "Solvation free energy",
 "实验水合自由能": "Experimental hydration free energy", "计算水合自由能": "Calculated hydration free energy", "水溶解度": "Aqueous solubility", "库存可用": "In stock",
 "构象原子数": "Atoms per conformer", "总能量": "Total energy", "电离能": "Ionization energy", "电子亲和能": "Electron affinity", "能级": "Level", "能隙": "Gap",
 "偶极矩": "Dipole moment", "金属自然电荷": "Natural metal charge", "极化率": "Polarizability", "电子能": "Electronic energy", "色散能": "Dispersion energy",
 "反应性标记": "Reactivity flag", "可采购性等级": "Availability class", "氧原子": "Oxygen", "内置加速": "Built-in acceleration", "极小值": "Minimum", "极大值": "Maximum",
 "配位结合能": "Coordination binding energy", "轨道能级": "Orbital energy", "自定义": "Custom", "数值列": "Numeric column", "自定义量化指标": "Custom quantum metric",
 "水溶剂化自由能": "Hydration free energy", "筛选": "Screening", "库存示例": "Example", "源头": "Source", "层滤网收敛": "filters", "候选库": "Library",
 "预计产出": "Screening results", "动态收敛": "Ready to start", "数据源": "Source", "条候选": "candidates", "量化缓存已命中": "Cache hits", "进入漏斗": "Input",
 "条分子": "molecules", "待计算推进": "Pending calculation", "终筛入选": "Final matches", "待算": "Pending", "入选": "Selected",
 "个人": "Personal", "未选择": "Not selected", "计算进度": "Calculation progress", "等待筛选": "Awaiting screening", "正在取消": "Canceling", "待确认": "Confirm",
 "排队": "Queued", "排队中": "Queued", "计算中": "Running", "等待初筛": "Awaiting initial screen", "等待上一轮": "Awaiting previous stage", "已取消": "Canceled",
 "计算中断": "Interrupted", "额度不足": "Insufficient credits", "有失败项": "Some failed", "已完成": "Completed", "已复用": "Reused", "无待算分子": "No pending molecules",
 "查看": "View", "条免算": "reused", "条待算": "pending", "本轮使用": "Resource", "初筛结束后可开始计算": "Calculations can start after initial screening",
 "请选择下方算力，点击「开始计算」仅提交本轮。": "Choose a resource and click Start calculation to submit this stage.", "点击选择指标": "Choose a metric",
 "缺失时估算": "Estimate missing", "实测": "Measured", "自动入库免重算": "Reuse cached results", "编辑": "Edit", "含估算": "Includes estimates", "免算直通": "Cached",
 "通过": "Passed", "轮分子": "stage molecules", "淘汰": "Rejected", "等待前序轮次": "Waiting", "筛选条件": "Filter", "进入本轮": "Input", "留存率": "Retention",
 "点击查看该轮数值分布与分子明细": "View distribution and molecule details", "原子数": "Atom count", "自定义指标": "Custom metrics", "下限": "Minimum", "上限": "Maximum",
 "已复制": "Copied", "复制历史指标": "Copy filters", "暂无可复制的历史项目": "No previous projects", "搜索历史项目": "Search projects", "复制指标": "Copy filters",
 "没有匹配的历史项目": "No matching projects", "历史项目": "Previous projects", "请输入筛选项目名称": "Enter a project name", "筛选项目已创建": "Project created",
 "产出分子预览区": "Results preview", "启动筛选后，通过全部滤网的终筛分子将在此处实时呈现 2D 结构": "Once screening starts, 2D structures of final matches appear here.",
 "示例": "Example", "乙二醇二甲醚": "Glyme", "二乙醚": "Diethyl ether", "终筛入选分子": "Final matches", "已通过全部筛选滤网的目标分子结构": "Structures passing all filters",
 "漏斗前沿候选分子": "Current candidates", "计算完成后自动更新入选分子": "Results update automatically after calculation", "正在等待候选分子流进入漏斗": "Waiting for candidates",
 "示意": "Example", "准备读取": "Preparing", "流式读取中": "Streaming", "读取已暂停": "Import paused", "读取异常": "Import error", "全库入库完成": "Import complete",
 "已扫描": "Scanned", "均值": "Mean", "化学空间概览": "Chemical space", "样本": "Samples", "暂无筛选记录": "No screening history", "暂无记录": "No records",
 "筛选后可查看数值分布。": "Run screening to view distributions.", "脂水分配系数": "Partition coefficient", "拓扑极性表面积": "Topological polar surface area",
 "落入筛选窗口": "within range", "中位数": "Median", "全距": "Range", "显示": "Show", "当前过滤条件下无分子": "No molecules match these filters",
 "没有匹配的分子记录": "No matching molecules", "分子式": "Formula", "极性表面积": "Polar surface area", "重原子": "Heavy atoms", "环系": "Ring systems",
 "拓扑结构": "Topology", "当前状态": "Status", "命中": "Match", "排除": "Exclude", "未设上下限": "No limits", "计算失败": "Calculation failed", "输入无效": "Invalid input",
 "请重新登录": "Sign in again", "请求失败": "Request failed", "连接算力": "Connect", "算力未连通": "Offline", "组分子": "molecules", "项指标": "metrics", "轨道": "Orbitals",
 "偶极": "Dipole", "结合能": "Binding", "免重算": "Reused", "自动待命": "Ready", "已省去": "Saved", "次量化计算": "quantum calculations",
 "自有超算 · SSH 加速": "Personal HPC · SSH", "管理超算连接": "Manage HPC", "未配置": "Not configured", "尚未接入超算": "HPC not connected",
 "可随时切换到本机计算。": "Switch to local CPU at any time.", "离线": "Offline", "已连接": "Connected",
 "平台将代为提交并回收内置量化任务。": "The platform submits quantum jobs and retrieves results automatically.", "在线就绪": "Ready", "个逻辑核": "logical cores",
 "无限制使用，无需配对。量化任务按分子轮流计算，结果自动回收。切换算力不会迁移已提交的任务。": "Projects take turns running one molecule at a time. Results return automatically. Changing resources only affects future submissions.",
 "提交中": "Submitting", "等待停止确认": "Waiting for cancellation", "正在计算": "Running", "请先完成分子库读取": "Finish library import first",
 "保存并启用": "Save and enable", "核时": "core-hours", "筛选草稿": "Draft", "工作台": "Workspace",
 "方案沿用漏斗设置，可编辑后再筛选。": "The plan uses the libraries selected in the funnel. You can edit it before screening.",
 "平台模型尚未配置，可在 API 设置接入个人模型。": "Platform model unavailable. Connect your model in API settings.",
 "平台次数已用完，可联系管理员或切换到个人 API。": "No credits left. Contact the administrator or switch to a personal API.",
 "每次成功回答扣 1 次。": "Each successful answer costs one credit. ", "由你的 API 账户付费。": "Billed to your API account. ",
 "发送问题、库名、是否选用补充表和平台指标说明，不发送文件内容或项目记录。": "Sends your question, library names, supplemental data selection and metric definitions. Files and project records stay private.",
 "高温锂电电解液添加剂": "High-temperature additives", "高温循环与界面稳定性": "Cycle life and interfacial stability", "弱溶剂化添加剂": "Weakly solvating additives",
 "减弱 Li⁺ 配位，兼顾传输": "Weaker Li⁺ binding with good ion transport", "局部高浓度电解液稀释剂": "LHCE diluents",
 "弱配位与主溶剂相容性": "Weak binding and solvent compatibility", "参照筛选": "Reference", "自定义公式": "Custom formula", "多目标精选": "Multi-objective",
 "物性与采购": "Properties & sourcing", "自动计算": "No uploads", "ESP 表面": "ESP surface", "平台": "Platform", "我的": "My", "余": "Left", "次": "credits",
 "项可选": "available", "追加到当前草稿": "Add to draft", "分子量": "Molecular weight", "精确分子量": "Exact mass", "氢键供体": "H-bond donors", "氢键受体": "H-bond acceptors",
 "氢键供体数": "H-bond donors", "氢键受体数": "H-bond acceptors", "可旋转键数": "Rotatable bonds", "重原子数": "Heavy atoms", "芳香环数": "Aromatic rings", "环数": "Rings",
 "熔点": "Melting point", "常压沸点": "Normal boiling point", "子结构匹配": "Substructure match", "脂肪醚结构": "Aliphatic ether", "醚类结构": "Ether", "范围": "Range",
 "演示上限": "Demo maximum", "演示下限": "Demo minimum", "计算方法": "Method", "指标": "Metric", "全部分类": "All categories", "个": "items", "条": "records",
 "条/秒": "records/s", "查覆盖量": "Data coverage",
 "首次将多路缓存至本地数据目录 · 多核边读边筛只存命中分子": "PubChem is cached in your local data directory. Only matches are saved to your project.", "本地已缓存": "Cached",
 "多核边读边筛": "Screening during import", "经": "via", "四氢呋喃": "Tetrahydrofuran", "二甘醇二甲醚": "Diglyme", "按研究方向填入示例…": "More examples by research area…",
 "研究方向示例": "Research examples", "初筛最多": "screening · up to", "线程": "threads", "内置电荷库检索": "Charge lookup", "就绪": "ready", "无待算任务": "No jobs pending",
 "离线数据": "Offline data", "个物性与环境表结构": "structures with property or environmental records", "直接计算或查表": "Compute or look up",
 "仅需自备数据的指标": "Requires your data", "所有指标": "All metrics", "指标数据来源": "Metric data source",
 "搜索中文、英文、单位或字段，如 MPI、比热、Tg": "Search metrics, units or fields, e.g. heat capacity, MPI or Tg",
 "项匹配。结构与 PubChem CID 可能重叠，按全部温度统计。其他分子库仅匹配已核验的结构映射。": "matches. Structure and PubChem CID counts may overlap. Counts include all temperatures. Other libraries use verified mappings only.",
 "个结构": "structures", "已有": "Existing", "待算时须手动选择算力。": "Choose compute resources when prompted.",
 "温度以 °C 输入，无需补充表。": "Enter temperature in °C. No upload required.",
 "按温度匹配，超范围不外推。导入需 temperature_c。": "Temperature matching without extrapolation. Import temperature_c.", "需导入": "Import required",
 "同工况实验或文献数据": "Matched experimental or literature data", "结构与组成": "Structure & composition", "结构描述符": "Structural descriptors",
 "离线查表": "Offline lookup", "计算协议": "Protocol", "量化计算": "Quantum calculation", "模型与免费次数": "Models & credits", "平台已用": "Platform credits used",
 "次，剩余": "used, remaining",
 "次。额度累计，不按日重置。个人 API 单独计费，不会自动切换。": "credits. Credits do not reset daily. Personal API usage is billed separately and requires manual selection.",
 "我的 API": "My API", "已保存": "Saved", "模型名": "Model name", "模型厂商": "Provider", "留空保留同厂商密钥": "Leave blank to keep the key for this provider",
 "仅保存时提交": "Sent only when saved", "保存配置": "Save settings", "移除密钥": "Remove key",
 "不要在问答中粘贴密码、密钥或保密分子数据。": "Keep passwords, keys and confidential molecular data out of chat.", "Gaussian 原始文件": "Gaussian files",
 "保留新任务生成的 .chk 和 .fchk": "Keep .chk and .fchk files from new jobs",
 "按分子下载检查点原件，ZIP 内还包含输入和日志。文件较大，修改偏好从后续任务或批次生效。": "Download checkpoint files by molecule. ZIPs include inputs and logs. Files can be large. Changes apply to future jobs or batches.",
 "保存归档偏好": "Save archive preferences", "选择项目后可按任务下载归档。": "Select a project to download job archives.", "刷新文件": "Refresh files",
 "仅显示已返回的任务。旧任务、缓存命中或自定义脚本可能没有检查点文件。": "Only returned jobs appear. Older jobs, cache hits and custom scripts may lack checkpoints.",
 "尚无已返回的计算任务。": "No results returned yet.", "归档失败": "Archive failed", "无归档": "No archive", "回答中": "Answering", "推荐理由": "Rationale",
 "轮待确认": "stages to review", "请在漏斗草稿中选择 CSV 文件，或切换分子库。": "Choose a CSV in the funnel or switch libraries.",
 "请在漏斗页选择分子库。": "Select a library in the funnel.", "请选择已建项目": "Select an existing project", "请为": "Create a plan for ",
 "设计可编辑方案，目标是": " with this goal. ", "。请解释各项理由与数据要求。": ". Explain the reasoning and data requirements.",
 "开环单体的聚合可行性，区分聚合热力学和聚合物 Tg": "Assess ring-opening polymerization feasibility, distinguishing polymerization thermodynamics from polymer Tg",
 "兼顾低挥发与溶解性，说明如何输入目标 Hansen 参数": "Balance volatility and solvency and explain the target Hansen parameters",
 "筛选强发光且单三重态能差小的有机发光体": "Find bright organic emitters with a small singlet–triplet gap",
 "寻找多官能团环氧交联剂，比较环氧当量": "Find multifunctional epoxy crosslinkers and compare epoxy equivalent weights",
 "寻找耐湿气体分离膜，关注选择性和渗透通量": "Find humidity-resistant gas separation membranes with good selectivity and flux",
 "比较膦配体的配位位点与空间位阻": "Compare phosphine ligands by coordination sites and steric hindrance",
 "为相变蓄热筛选低挥发的储热介质": "Find low-volatility phase change materials for thermal storage",
 "比较有机正极的理论容量和氧化还原电位": "Compare organic cathodes by theoretical capacity and redox potential", "电荷": "charge", "等待模型回答…": "Waiting for a response…",
 "请先选择已建项目。": "Select an existing project first.", "预览精选设置": "Preview selection", "方案未写入，请核对参数。": "Plan not applied. Check the settings.",
 "项目分析": "Project analysis", "重新读取当前页面": "Refresh analysis",
 "选择已建项目后可分析各层结果。草稿可手动输入预计待算量。": "Select an existing project to analyze stages. For a draft, enter the expected number of calculations.",
 "缓存": "Cached", "缺失": "Missing", "准备好后在漏斗中选择计算，核对算力并手动开始。": "Choose Calculate in the funnel, check resources and start when ready.",
 "先检查失败原因和计算环境，再决定是否重试。": "Review the error and computing environment before retrying.",
 "缺失数据未用于判定，可补充数据再筛选。": "Missing data are excluded. Add values and screen again.", "分子数": "Molecules", "每分子分钟数": "Minutes per molecule",
 "每任务核数": "Cores per job", "元 / 核时（选填）": "CNY per core-hour (optional)", "核时估算": "Core-hour estimate",
 "请填写正数和有效核数": "Enter positive values and a valid core count", "单任务依次计算约": "Sequential runtime", "小时": "hours", "预计": "estimated",
 "。未计入排队、复用与重试。": ". Excludes queue time, reuse and retries.", "重试": "Retry", "未连接": "Disconnected", "已提交": "Submitted", "搜索": "Search",
 "已完成筛选": "Screening complete", "下限不能大于上限": "Minimum cannot exceed maximum", "请至少填写一个下限或上限": "Enter at least one limit",
 "请选择有效指标": "Choose a valid metric", "阈值须为有限数字": "Limits must be finite numbers", "请选择有效的元素符号": "Choose a valid element",
 "请完整填写字段名与单位": "Enter a field name and unit", "单位应为": "Expected unit", "请重新选择指标": "Select the metric again", "本轮暂停": "Stage paused",
 "等待你确认算力": "Waiting for compute confirmation", "按下方计算方案执行": "Uses the protocol below", "需要计算时": "When calculation is required",
 "常压沸点按 1 atm（760 mmHg）筛选，请勿填入减压值。": "Use boiling points at 1 atm (760 mmHg), excluding reduced-pressure values.",
 "熔点按摄氏度筛选。": "Use melting points in °C.", "不进入下一轮": "Excluded from the next stage", "估算只用于初筛": "Estimates are for preliminary screening only",
 "结果单独标记": "Estimates are labeled separately", "不适用的结构仍归入": "Unsupported structures remain under", "查不到的分子归入": "Unknown values are marked as",
 "初筛已完成": "Initial screening complete", "条样本实时速览": "samples · live preview", "多库合并": "Merge libraries",
 "多库模式目前仅支持在线分子库": "Only online libraries can be combined", "多库模式至少保留一个在线库": "Keep at least one online library",
 "多库模式请至少选择两个在线分子库": "Select at least two online libraries",
 "只复制指标、参数、阈值和多目标设置；保留当前分子库、补充表与筛选规模，原项目不变": "Copy metrics, parameters, cutoffs and objectives. Keep the current library, supplemental data and record limit. The original project stays unchanged.",
 "待筛选": "Ready to screen", "完成筛选": "Screening complete", "sp³ 碳比例": "sp³ carbon fraction", "分子复杂度 Bertz CT": "Bertz CT complexity",
 "手性中心数（含未指派）": "Stereocenters (including unassigned)", "指定元素质量分数": "Element mass fraction", "官能团数量": "Functional group count",
 "合成难度 SA Score": "Synthetic accessibility (SA score)", "摩尔折射度 MR": "Molar refractivity (MR)", "杂原子数": "Heteroatom count",
 "Labute 近似表面积": "Labute approximate surface area", "分子体积": "Molecular volume", "溶剂可及表面积 · 探针 1.4 Å": "Solvent-accessible surface area · 1.4 Å probe",
 "球形度指数": "Spherocity index", "归一化主惯性矩 NPR1": "Normalized principal moment NPR1", "归一化主惯性矩 NPR2": "Normalized principal moment NPR2",
 "回转半径": "Radius of gyration", "环张力能 (RSE 估算)": "Estimated ring strain energy (RSE)", "聚合焓 (ΔHp 估算)": "Estimated enthalpy of polymerization (ΔHp)",
 "参照分子相似度": "Reference similarity", "相对参照值": "Relative to reference", "自定义数学指标": "Custom expression", "饱和液体密度": "Saturated liquid density",
 "液体动力黏度": "Dynamic viscosity", "饱和蒸气压": "Saturation vapor pressure", "表面张力": "Surface tension", "相对介电常数": "Relative permittivity",
 "折射率 nD": "Refractive index nD", "汽化焓 · 298 K": "Enthalpy of vaporization · 298 K", "临界温度": "Critical temperature",
 "酸性 pKa · OPERA a": "Acidic pKa · OPERA a", "碱性 pKa · OPERA b": "Basic pKa · OPERA b", "Hansen 色散 δD": "Hansen dispersion δD",
 "Hansen 极性 δP": "Hansen polarity δP", "Hansen 氢键 δH": "Hansen hydrogen bonding δH", "给体数 DN": "Donor number DN", "受体数 AN": "Acceptor number AN",
 "PFAS 结构提示": "PFAS structural alert", "大鼠经口 LD₅₀ · CATMoS": "Rat oral LD₅₀ · CATMoS", "易生物降解 · OPERA": "Ready biodegradability · OPERA",
 "生物富集 log BCF": "Bioaccumulation log BCF", "全球变暖潜势 GWP₁₀₀ · AR6": "Global warming potential GWP₁₀₀ · AR6",
 "臭氧消耗潜势 ODP2 Design": "Ozone depletion potential ODP2 Design", "闪点": "Flash point", "自燃温度": "Autoignition temperature",
 "可燃下限": "Lower flammability limit", "可燃上限": "Upper flammability limit", "GHS 危险说明代码匹配": "GHS hazard code match", "致癌性分类标记": "Carcinogenicity flag",
 "致突变性分类标记": "Mutagenicity flag", "生殖毒性分类标记": "Reproductive toxicity flag", "NFPA 704 易燃性等级": "NFPA 704 flammability", "现货": "In stock",
 "纯度": "Purity", "价格": "Price", "供应商名称匹配": "Supplier match", "有采购链接": "Purchase link available", "有 CAS 号": "CAS number available",
 "ESP 极差": "ESP range", "ESP 表面均值": "Mean surface ESP", "分子极性指数 MPI": "Molecular polarity index MPI", "正静电势面积 A⁺": "Positive ESP area A⁺",
 "负静电势面积 A⁻": "Negative ESP area A⁻", "等密度面总面积": "Total isodensity surface area", "负静电势面积占比": "Negative ESP area fraction",
 "总方差 σ²tot": "Total variance σ²tot", "静电势平衡参数 ν": "ESP balance ν", "各向同性极化率": "Isotropic polarizability",
 "垂直电离能 VIP": "Vertical ionization potential VIP", "垂直电子亲和能 VEA": "Vertical electron affinity VEA", "化学硬度 η": "Chemical hardness η",
 "化学软度 S": "Chemical softness S", "电负性 χ": "Electronegativity χ", "亲电指数 ω": "Electrophilicity ω", "Hirshfeld 最小原子电荷": "Minimum Hirshfeld charge",
 "Hirshfeld 最大原子电荷": "Maximum Hirshfeld charge", "最大凝聚 Fukui f⁺": "Maximum condensed Fukui f⁺", "最大凝聚 Fukui f⁻": "Maximum condensed Fukui f⁻",
 "空穴内重组能": "Internal hole reorganization energy", "电子内重组能": "Internal electron reorganization energy",
 "SMD 水溶剂化自由能近似 · 固定几何": "Approximate SMD hydration free energy · fixed geometry", "指定键解离焓 BDE": "Bond dissociation enthalpy BDE",
 "指定分子对结合能": "Pair binding energy", "NPA 最小原子电荷": "Minimum NPA charge", "NPA 最大原子电荷": "Maximum NPA charge",
 "NPA 最小原子电荷 · 计算": "Minimum NPA charge · calculated", "NPA 最大原子电荷 · 计算": "Maximum NPA charge · calculated",
 "均裂 BDE · 298 K": "Homolytic BDE · 298 K", "分子对结合能 · 单初始构型": "Pair binding energy · single starting geometry",
 "最大共轭连通片原子数": "Largest conjugated fragment size", "等价重原子冗余比例": "Equivalent heavy atom redundancy", "芳香重原子占比": "Aromatic heavy atom fraction",
 "可旋转键 / 重原子键": "Rotatable / heavy atom bonds", "最小环大小": "Minimum ring size", "最大环大小": "Maximum ring size",
 "烯基及环氧聚合位点数": "Alkenyl and epoxy polymerization sites", "潜在配位原子数": "Potential donor atoms", "三维长宽比 · 长轴/次轴": "3D aspect ratio · major/minor axis",
 "重原子离面 RMS": "Heavy atom out-of-plane RMS", "环氧当量 EEW": "Epoxy equivalent weight EEW", "非芳香 C=C 当量": "Nonaromatic C=C equivalent weight",
 "理论交联官能度 · 烯基与环氧": "Theoretical crosslink functionality · alkenyl and epoxy", "理论比容量": "Theoretical specific capacity",
 "ML 预测 HOMO": "ML-predicted HOMO", "ML 预测 LUMO": "ML-predicted LUMO", "ML 预测 HOMO–LUMO 能隙": "ML-predicted HOMO–LUMO gap",
 "Hansen 距离 Ra": "Hansen distance Ra", "相对能量差 RED = Ra/R₀": "Relative energy difference RED = Ra/R₀", "转移自由能 ΔΔG": "Transfer free energy ΔΔG",
 "偶极矩密度": "Dipole moment density", "指定溶剂 log₁₀ S": "Solvent-specific log₁₀ S", "指定聚合物可溶性": "Polymer-specific solubility",
 "最大吸收波长": "Absorption maximum", "最大发射波长": "Emission maximum", "Stokes 位移": "Stokes shift", "光致发光量子产率 PLQY": "Photoluminescence quantum yield PLQY",
 "荧光寿命": "Fluorescence lifetime", "玻璃化转变 Tg": "Glass transition Tg", "聚合物熔点 Tm": "Polymer melting point Tm",
 "热分解温度 Td": "Decomposition temperature Td", "标准聚合熵 ΔSp": "Standard polymerization entropy ΔSp", "标准聚合焓 ΔHp": "Standard polymerization enthalpy ΔHp",
 "Flory–Huggins χ": "Flory–Huggins χ", "数均分子量 Mn": "Number-average molecular weight Mn", "重均分子量 Mw": "Weight-average molecular weight Mw",
 "共聚单元摩尔分数": "Comonomer mole fraction", "标准聚合自由能 ΔGp": "Standard polymerization free energy ΔGp", "标准态上限温度 Tc": "Standard ceiling temperature Tc",
 "分数自由体积 FFV": "Fractional free volume FFV", "氧气透过率 OTR": "Oxygen transmission rate OTR", "水蒸气透过率 WVTR": "Water vapor transmission rate WVTR",
 "气体渗透系数": "Gas permeability", "吸附容量": "Adsorption capacity", "吸附选择性": "Adsorption selectivity", "渗透选择性": "Permeation selectivity",
 "电荷转移距离": "Charge transfer distance", "激子结合能": "Exciton binding energy", "埋藏体积 %Vbur": "Buried volume %Vbur", "Tolman 锥角": "Tolman cone angle",
 "Sterimol L": "Sterimol L", "Sterimol B1": "Sterimol B1", "Sterimol B5": "Sterimol B5", "实际配位齿数": "Actual denticity", "咬合角": "Bite angle",
 "金属中心电荷": "Metal center charge", "解离自由能": "Dissociation free energy", "相变潜热": "Latent heat of transition",
 "定压比热容": "Specific heat at constant pressure", "热导率": "Thermal conductivity", "氧化还原电位 · 需注明参比": "Redox potential · specify reference",
 "实测比容量": "Measured specific capacity", "极化率各向异性": "Polarizability anisotropy", "最低单重激发态 S₁": "Lowest singlet excited state S₁",
 "最低三重激发态 T₁": "Lowest triplet excited state T₁", "单三重态能差 ΔEST": "Singlet–triplet gap ΔEST", "S₁ 振子强度": "S₁ oscillator strength",
 "S₁ 跃迁波长": "S₁ transition wavelength", "熔融潜热 ΔHfus": "Enthalpy of fusion ΔHfus", "液态定压比热容 Cp": "Liquid heat capacity Cp",
 "液态热导率": "Liquid thermal conductivity", "气态定压比热容 Cp": "Gas heat capacity Cp", "沸点汽化潜热": "Enthalpy of vaporization at boiling point",
 "临界温度估算": "Estimated critical temperature", "临界压力估算": "Estimated critical pressure", "临界摩尔体积估算": "Estimated critical molar volume",
 "Flory–Huggins χ 焓项": "Flory–Huggins χ enthalpic term", "液态分子体积占比": "Liquid packing fraction",
 "聚合物玻璃化转变 Tg · 查表与估算": "Polymer glass transition Tg · lookup and estimate", "聚合自由能 ΔGp · 情景估算": "Polymerization free energy ΔGp · scenario estimate",
 "上限温度 Tc · 情景估算": "Ceiling temperature Tc · scenario estimate", "理想数均分子量 Mn": "Ideal number-average molecular weight Mn",
 "理想重均分子量 Mw": "Ideal weight-average molecular weight Mw", "埋藏体积分数 %Vbur · 模拟配位": "Buried volume %Vbur · simulated coordination",
 "轴向包络锥角 · 近似": "Approximate axial cone angle", "Sterimol L · 近似": "Approximate Sterimol L", "Sterimol B1 · 近似": "Approximate Sterimol B1",
 "Sterimol B5 · 近似": "Approximate Sterimol B5", "配位咬合角 · 几何估算": "Bite angle · geometric estimate",
 "金属直接配位的 N/O/P/S 原子数": "Metal-bound N/O/P/S atom count", "单一配体最大显式齿数": "Maximum explicit denticity per ligand",
 "胺氢当量 AHEW": "Amine hydrogen equivalent weight AHEW", "非酰胺伯仲胺上的氢数": "Non-amide primary and secondary amine hydrogens",
 "醌类理论比容量": "Theoretical quinone specific capacity", "激子结合能 · 分子近似": "Exciton binding energy · molecular approximation",
 "单电子氧化电位估算 · vs SHE": "Estimated one-electron oxidation potential vs SHE", "单电子还原电位估算 · vs SHE": "Estimated one-electron reduction potential vs SHE",
 "氢键受体数 (HBA)": "Hydrogen bond acceptors (HBA)", "氢键供体数 (HBD)": "Hydrogen bond donors (HBD)", "分子量 (MW)": "Molecular weight (MW)",
 "拓扑极性表面积 (TPSA)": "Topological polar surface area (TPSA)", "脂水分配系数 (Crippen log P)": "Partition coefficient (Crippen log P)",
 "水溶性 log S (ESOL)": "Water solubility log S (ESOL)", "形式电荷 (净电荷)": "Formal charge (net)", "环数量": "Ring count", "芳香环数量": "Aromatic ring count",
 "指定元素数量": "Element count", "官能团 / 子结构匹配 (SMARTS)": "Functional group / substructure (SMARTS)", "HOMO 轨道能级": "HOMO energy",
 "LUMO 轨道能级": "LUMO energy", "HOMO–LUMO 能隙": "HOMO–LUMO gap", "偶极矩 (μ)": "Dipole moment (μ)", "电子空间展宽 ⟨r²⟩": "Electronic spatial extent ⟨r²⟩",
 "零点振动能": "Zero-point energy", "内能 U₀ · 0 K": "Internal energy U₀ · 0 K", "内能 U · 298 K": "Internal energy U · 298 K",
 "焓 H · 298 K": "Enthalpy H · 298 K", "吉布斯自由能 G · 298 K": "Gibbs free energy G · 298 K", "定容热容 Cᵥ · 298 K": "Heat capacity Cᵥ · 298 K",
 "转动常数 A": "Rotational constant A", "转动常数 B": "Rotational constant B", "转动常数 C": "Rotational constant C",
 "原子化能 ΔU₀ · 0 K": "Atomization energy ΔU₀ · 0 K", "原子化内能 ΔU · 298 K": "Atomization energy ΔU · 298 K",
 "原子化焓 ΔH · 298 K": "Atomization enthalpy ΔH · 298 K", "原子化自由能 ΔG · 298 K": "Atomization free energy ΔG · 298 K", "分子形状": "Molecular shape",
 "聚合物": "Polymers", "参照与公式": "References & formulas", "物性与溶解度": "Properties & solubility", "安全与环境": "Safety & environment",
 "采购与可用性": "Sourcing & availability", "静电势表面": "ESP surface", "电子结构": "Electronic structure", "模型加速": "Model acceleration",
 "RDKit · 二维": "RDKit · 2D", "RDKit · ETKDGv3 单构象 + MMFF/UFF": "RDKit · single ETKDGv3 conformer + MMFF/UFF",
 "Benson 环修正模型估算": "Benson ring correction estimate", "文献典型值 / 键能差估算": "Literature values / bond energy estimate",
 "Morgan r=2 · 2048 bit · Tanimoto": "Morgan r=2 · 2048 bit · Tanimoto", "参照计算": "Reference calculation", "本地关联式 / 导入": "Local correlation / import",
 "PubChem / 本地关联式 / 导入": "PubChem / local correlation / import", "结构查表 / 导入": "Structure lookup / import",
 "OECD 2021 · 结构提示": "OECD 2021 · structural alert", "PubChem / 结构查表 / 导入": "PubChem / structure lookup / import", "PubChem / 导入": "PubChem / import",
 "需导入 · 供应商报价": "Import supplier quote", "登记号查表 / 导入": "Registry lookup / import",
 "Gaussian · ρ=0.001 a.u. · 面积加权": "Gaussian · ρ=0.001 a.u. · area-weighted", "Gaussian · 中性闭壳层": "Gaussian · neutral closed shell",
 "需导入 · 指定计算结果": "Import specified results", "Gaussian · 指定任务": "Gaussian · specific job",
 "RDKit · 二维拓扑及对称等价类": "RDKit · 2D topology and symmetry classes", "ETKDGv3 · 单构象主轴分析": "ETKDGv3 · single-conformer principal axes",
 "结构估算 · 环氧三元环及非芳香 C=C": "Structural estimate · epoxides and nonaromatic C=C",
 "法拉第定律 · 按指定电子数和分子量": "Faraday law · electron count and molecular weight",
 "QM9 神经网络预测 · 随机留出 MAE 0.154 eV · 仅中性无形式电荷 CHONF 单分子，≤9 重原子，优先采用库内 DFT": "QM9 neural network · random holdout MAE 0.154 eV · single neutral CHONF molecules without formal charges, ≤9 heavy atoms. Library DFT takes priority.",
 "QM9 神经网络预测 · 随机留出 MAE 0.169 eV · 仅中性无形式电荷 CHONF 单分子，≤9 重原子，优先采用库内 DFT": "QM9 neural network · random holdout MAE 0.169 eV · single neutral CHONF molecules without formal charges, ≤9 heavy atoms. Library DFT takes priority.",
 "QM9 神经网络预测 · 随机留出 MAE 0.222 eV · 仅中性无形式电荷 CHONF 单分子，≤9 重原子，优先采用库内 DFT": "QM9 neural network · random holdout MAE 0.222 eV · single neutral CHONF molecules without formal charges, ≤9 heavy atoms. Library DFT takes priority.",
 "Hansen · 目标三参数请按材料修改，色散差平方系数 4": "Hansen · adjust all three parameters for the material, dispersion term weighted by 4",
 "SolQuest · COSMO-RS 300 K · 终态减始态": "SolQuest · COSMO-RS 300 K · final minus initial",
 "库内或导入 mu / RDKit 单构象体积": "Library or imported μ / RDKit single-conformer volume",
 "BigSolDB 2.0 · 同溶剂同温度中位数 / 导入": "BigSolDB 2.0 · median at matched solvent and temperature / import",
 "PolySol · 候选为溶剂，1 可溶，冲突留空": "PolySol · candidate solvent, 1 soluble, conflicts left blank",
 "Joung v3 · 同溶剂文献中位数 / 导入": "Joung v3 · literature median for same solvent / import",
 "需导入 · 同工况实验或文献数据": "Import matched experimental or literature data",
 "需导入 poly_hp 和 poly_sp · 标准态，假定焓熵恒定": "Import poly_hp and poly_sp · standard state, constant enthalpy and entropy",
 "Gaussian Polar · 静态张量": "Gaussian Polar · static tensor",
 "Gaussian TD-DFT · 基态几何垂直激发": "Gaussian TD-DFT · vertical excitation at ground state geometry",
 "CRC 查表，缺失时 Joback 基团估算 · 小分子固液相变": "CRC lookup or Joback estimate · small-molecule melting",
 "Perry / Poling，缺失时 Joback + Rowlinson–Bondi 估算 · 假设液态": "Perry / Poling or Joback + Rowlinson–Bondi · assumed liquid",
 "Perry，缺失时 Sato–Riedel 估算 · 假设液态": "Perry or Sato–Riedel · assumed liquid", "Joback 基团估算 · 理想气体": "Joback groups · ideal gas",
 "Joback 基团估算 · 常压沸点": "Joback groups · normal boiling point", "Joback 基团估算 · 中性有机物": "Joback groups · neutral organics",
 "Hildebrand 正规溶液 · χ 焓项近似 · 溶剂密度与 Hansen 总参数查表": "Hildebrand regular solution · enthalpic χ from solvent density and total Hansen parameter",
 "液态分子体积 / 摩尔体积 · 非聚合物膜 FFV": "Liquid molecular volume / molar volume · distinct from membrane FFV",
 "LaMaLab 实验汇编 → 相似重复单元估算 · 留出 MAE 22.4 °C，仅双端 * 重复单元或单末端烯基假设均聚": "LaMaLab data or similar repeat units · holdout MAE 22.4 °C, two * termini or one terminal alkene assuming homopolymerization",
 "聚合焓结构估算 · ΔSp 为用户设定的场景假设，不能当作预测熵": "Structural polymerization enthalpy estimate · ΔSp is a user assumption, not predicted",
 "理想等官能度双官能团逐步聚合 · 不计环化及端基，限输入重复单元": "Ideal bifunctional step growth · repeat unit only, no cyclization or end groups",
 "单构象自由配体 + 虚拟金属 · 近似位阻，指定唯一配位原子 SMARTS，默认三价磷": "Single ligand conformer and virtual metal · approximate sterics, one donor SMARTS match, default trivalent phosphorus",
 "自由配体几何 · 两个配位点到虚拟金属等距，非优化配合物": "Free ligand geometry · equal distances to virtual metal, unoptimized complex",
 "按显式金属连接统计 · 不推断未画出的配位键": "Explicit metal connections only", "结构计数 · N–H 活泼氢近似": "Structural count · approximate active N–H hydrogens",
 "RDKit 醌羰基计数 · 假设每对醌羰基接受 2 e⁻，非实测": "RDKit quinone carbonyl count · 2 electrons per pair, theoretical",
 "Gaussian · 气相垂直 ΔSCF 基本能隙 − TD-DFT S₁": "Gaussian · gas-phase vertical ΔSCF gap minus TD-DFT S₁",
 "Gaussian · SMD 水相优化能差，绝对 SHE 取 4.44 V，忽略热与标准态修正": "Gaussian · optimized SMD aqueous energy difference, absolute SHE 4.44 V, no thermal or standard-state corrections",
 "请设计高温锂电电解液添加剂的筛选流程，目标是改善高温循环和界面稳定性。请区分热稳定性、挥发性和成膜作用，列出需要实验验证的性能。": "Design a screening plan for lithium battery electrolyte additives to improve cycling and interface stability at high temperature. Distinguish thermal stability, volatility and film formation. List properties needing experiments.",
 "请设计弱溶剂化添加剂的筛选流程，希望减弱与 Li⁺ 的配位并兼顾离子传输。请解释筛选指标、阈值方向和配方验证方法。": "Screen weakly solvating additives for reduced Li⁺ coordination while preserving ion transport. Explain metrics, threshold directions and formulation tests.",
 "请为局部高浓度电解液设计稀释剂筛选流程，目标是保持局部溶剂化结构并降低黏度。请考虑弱配位、盐溶解性和与主溶剂的相容性。": "Screen diluents for localized high-concentration electrolytes to preserve local solvation and reduce viscosity. Consider weak coordination, salt solubility and compatibility with the primary solvent.",
 "生成参照筛选方案。参照 SMILES 为 CCO，筛选相似度 ≥ 0.4 的分子，再比较分子量差值。": "Use CCO as reference SMILES. Select molecules with similarity ≥ 0.4 and compare molecular weight differences.",
 "请用自定义公式 tpsa / labute_area 设计筛选方案，说明阈值与局限。": "Design a screen using tpsa / labute_area. Explain the cutoff and limitations.",
 "请设计低分子量、高水溶性两轮筛选，然后用 Pareto 前沿和 MaxMin 精选 20 个代表分子。": "Screen for low molecular weight and high water solubility in two stages. Select 20 representatives with Pareto and MaxMin.",
 "请设计 25 °C 动力黏度和供应商现货筛选，列出需导入的报价字段。": "Screen for dynamic viscosity at 25 °C and supplier stock. List the required quote fields.",
 "请优先设计不需要上传补充表、可从结构或现有物性自动计算的方案，解释适用域与误差。涉及 DFT 的条件放到最后。": "Prioritize structure calculations and existing property data without uploads. Explain applicability and errors. Put DFT last.",
 "请设计先结构初筛，再计算 MPI 和负静电势面积占比的方案。": "Screen by structure first, then calculate MPI and the negative ESP area fraction.",
 "ESOL 模型预测 · Delaney (2004) 系数，使用 RDKit 的 Crippen log P、分子量、可旋转键数和芳香原子占比。仅用于单组分电中性有机分子，不区分 pH。log S 越大越易溶，−3 对应 1 mmol/L。": "ESOL uses Delaney’s 2004 coefficients with RDKit descriptors for Crippen log P, molecular weight, rotatable bonds and the fraction of aromatic atoms. Use it for neutral, single-component organic molecules. It does not account for pH. Higher log S means greater solubility. A value of −3 corresponds to 1 mmol/L.",
 "，从 Hartree 换算为 eV": ", converted from Hartree to eV", "，无需提交计算。": ". No calculation required.",
 "保留原表符号（分子减去各原子之和）。": "The original sign convention is retained (molecular energy minus the sum of the atomic energies).",
 "指定数值列": "selected numeric column", "· 从 SMILES 计算，无需 DFT。": "· Calculated from SMILES without DFT.",
 "，默认仅使用已有值。": ". Uses existing values by default.", "按分子结构匹配 THEMol 已有 MBIS 电荷。": "Match molecular structures to existing MBIS charges in THEMol.",
 "水": "Water", "乙腈": "Acetonitrile", "二甲基亚砜 (DMSO)": "Dimethyl sulfoxide (DMSO)", "甲醇": "Methanol", "乙醇": "Ethanol", "乙二醇": "Ethylene glycol",
 "甘油": "Glycerol", "丙酮": "Acetone", "丁酮": "2-Butanone", "1,4-二氧六环": "1,4-Dioxane", "二乙二醇": "Diethylene glycol", "乙醚": "Diethyl ether",
 "乙酸乙酯": "Ethyl acetate", "乙酸": "Acetic acid", "硝基甲烷": "Nitromethane", "丙醇": "Propanol", "异丙醇": "Isopropanol", "1-丁醇": "1-Butanol",
 "2-丁醇": "2-Butanol", "1-辛醇": "1-Octanol", "1,2-二氯乙烷": "1,2-Dichloroethane", "二氯甲烷": "Dichloromethane", "氯仿": "Chloroform",
 "四氯化碳": "Carbon tetrachloride", "苯": "Benzene", "甲苯": "Toluene", "吡啶": "Pyridine", "三乙胺": "Triethylamine", "环己烷": "Cyclohexane", "正己烷": "n-Hexane",
 "正庚烷": "n-Heptane", "正戊烷": "n-Pentane", "邻二甲苯": "o-Xylene", "间二甲苯": "m-Xylene", "对二甲苯": "p-Xylene", "氯苯": "Chlorobenzene",
 "六甲基磷酰胺 (HMPA)": "Hexamethylphosphoramide (HMPA)", "已建立并完成库存示例筛选": "Demo screening complete.",
 "进度按本轮已收回的结果统计，包含失败回执，缓存命中单独统计。": "Progress counts all returned results for this stage, including failures. Cache hits are counted separately.",
 "其中失败": "failed", "本轮结束后，下一个待算指标需要单独确认。": "Confirm the next calculation separately when this stage finishes.", "删除第": "Remove stage",
 "优先读取 CSV 的": "First check the CSV column",
 "列（仅填 °C 数值），留空时按分子结构查实测库。": "for numeric values in °C. If the cell is empty, look up measured values by molecular structure.",
 "轮依赖前面的指标，请将引用它的公式或参照放在后面。": "depends on an earlier metric. Place formulas and comparisons after the metrics they use.",
 "草稿至少需要保留一个指标。可直接更换本层指标。": "Keep at least one metric in the draft. You can replace this one.", "请至少设置一层筛选滤网。": "Add at least one filter.",
 "QM9 已提供该指标，请改选「QM9 · 已有 DFT」。自定义计算方案和库内方法可能不同。": "QM9 already provides this property. Choose QM9 · Existing DFT. Results from a custom protocol may differ.",
 "温度不能低于 −273.15 °C。": "Temperature must be at least −273.15 °C.", "请填写 SMARTS 子结构表达式。": "Enter a SMARTS pattern.",
 "请先新建筛选草稿": "Create a screening draft first.", "项目已创建，请刷新项目列表。": "Project created. Refresh the project list.",
 "请先选择要上传的本机 CSV 分子表": "Select a CSV file to upload.",
 "初筛已完成，请在待算指标右侧点击「计算」": "Initial screening complete. Click Calculate next to the pending metric.", "构象记录": "Conformer record",
 "暂无该轮数值，可先点击上方「分子量 / 脂水分配系数 / 拓扑极性表面积」查看候选库分布": "No values for this stage. Select molecular weight, log P or TPSA above.",
 "无 SMILES 结构": "No SMILES available", "· 能量由 Hartree 换算为 eV": "· Energies converted from Hartree to eV", "等待首轮远程计算": "No calculation history yet",
 "共享超算暂不可用。": "Shared HPC is currently unavailable.",
 "追加申请待审批": "Credit request pending", "等待已提交作业结算": "Waiting for submitted jobs to settle", "额度不足，需管理员追加": "Ask an administrator for more core-hours",
 "暂未开通": "Pending activation", "SSH 服务器": "SSH host", "连接未响应，请检查设备在线状态或防火墙设置。": "No response. Check the host and firewall settings.",
 "Gaussian 未就绪": "Gaussian unavailable", "SSH 后台直跑": "SSH background job", "SSH 直连": "Direct SSH", "Multiwfn 已就绪": "Multiwfn ready",
 "请先连接算力": "Connect a compute resource first", "额度已可用，点击开始计算继续": "Credits available. Click Start calculation to resume.", "已选择": "Selected",
 "，点击「开始计算」提交本轮": ". Click Start calculation to submit this stage.", "重试取消": "Retry cancellation", "正在发送取消请求": "Sending cancellation request",
 "未确认取消结果，请刷新查看。": "Cancellation unconfirmed. Refresh to check the status.",
 "失败分子已转为待算，请重新确认算力": "Failed molecules are pending again. Confirm the compute resource to retry.",
 "计算回执已导入并推进筛选": "Results imported. Screening has advanced.", "已暂停流式读取": "Import paused.", "已继续流式读取": "Import resumed.",
 "已提交本轮计算，下一个待算指标需单独确认": "Stage submitted. Confirm the next calculation separately.", "离线表覆盖量": "Offline data coverage",
 "按当前漏斗的条件统计。范围仅限内置物性和材料表，不含 PubChem 在线数据、项目补充表和模型推断。": "Counts use your current filters and include built-in property and materials tables only. Online PubChem data, uploaded tables and model predictions are excluded.",
 "用候选值减去或除以参照值。前序量化层需要本人同方法缓存，分母为零单列缺失。": "Subtract the reference value from the candidate value or divide the candidate value by the reference. For earlier quantum results, use your own cache with the same method. Division by zero counts as missing data.",
 "只支持四则运算和括号。引用此前轮次 s1、s2 或无参数结构指标。缺数据和除零单列。": "Use arithmetic and parentheses. Reference previous stages as s1, s2, etc., or use parameter-free structural descriptors. Missing inputs and division by zero yield missing values.",
 "RSE 采用 Benson 型独立环增量的经验估算（kcal/mol），用于环开聚合单体的相对比较。稠环/桥环及大环仅近似；不是 MMFF 或 DFT 构象能量。无环分子为 0，大于 16 元环不支持。": "Compare monomers for ring-opening polymerization using empirical Benson-type ring strain increments (kcal/mol). Fused, bridged and large rings are approximate. This is not an MMFF or DFT conformer energy. Acyclic compounds have zero strain. Rings above 16 atoms are unsupported.",
 "ΔHp 单位 kJ/mol，放热为负。烯烃按文献基准与取代修正估算；常见内酯、内酰胺、环醚采用开环聚合文献典型值。不代表具体催化剂、浓度、温度或立构条件下的实测值；未识别支持位点时没有有效估算值。": "ΔHp is in kJ/mol. Negative values indicate exothermic polymerization. Estimates use literature values and substituent corrections for alkenes, and typical ring-opening values for common lactones, lactams and cyclic ethers. They do not represent measurements at specific catalyst, concentration, temperature or stereochemical conditions. Unsupported sites yield no estimate.",
 "Ertl SA 约 1 至 10，越高合成难度越大。": "The Ertl score ranges from about 1 to 10. Higher scores indicate harder synthesis.",
 "按 SMARTS 的唯一原子集合计数。": "Count distinct sets of atoms matched by SMARTS.",
 "按全氟甲基或亚甲基结构匹配，不能代替法规认定。": "Flags perfluorinated methyl or methylene groups. This is a structural alert, not a regulatory determination.",
 "仅处理唯一匹配的非环单键。需要多个优化和频率任务。": "Requires exactly one matching non-ring single bond. Several optimizations and frequency calculations are needed.",
 "指定中性配对分子，单初始构型优化，未做 BSSE 校正。": "Specify a neutral partner. Optimization starts from one geometry and omits the BSSE correction.",
 "读取 ghs_codes 或 PubChem 各来源报告的 H 代码并集。0 仅表示清单未列，未知单列。": "Reads ghs_codes or the union of H codes reported in PubChem. Zero means the code was absent from the list. Unknowns are recorded separately.",
 "按供应商名字包含关键字匹配。": "Search for a keyword within supplier names.", "仅判断有无登记号记录。": "Checks whether a registry number is recorded.",
 "GHS 汇总各来源，分类标记只提取阳性，结论可能有分歧。缺失不等于安全，请核对最新 SDS。": "GHS classifications may differ across sources. Flags show positive reports only. Missing data do not imply safety. Check the latest safety data sheet.",
 "正在统计…": "Counting records…", "。共同覆盖": ". Overlap", "个结构，尚未与所选分子库求交。": "structures before matching your libraries.",
 "当前条件未使用可统计的离线表。": "These filters do not use any offline tables with coverage counts.", "替换第": "Replace filter", "层": "stage",
 "选中指标后新建草稿，原项目保持不变": "Choose a metric to start a new draft. The original project stays unchanged.",
 "PubChem 全库提供候选结构。按 CID 查询已整理的 GHS、闭杯闪点、自燃温度、黏度、蒸气压与表面张力注释。其他库可按": "PubChem supplies candidate structures. CID lookup covers GHS codes, closed-cup flash points, autoignition temperatures, viscosity, vapor pressure and surface tension. Other libraries use",
 "个已核验的结构映射查询。各表有重叠，熔沸点表另计。": "verified structure mappings. Tables overlap. Melting and boiling points are counted separately.",
 "每项显示的是可查记录数，实际命中还要匹配温度等条件。缺失单列，可在新建时导入补充表。GHS 按多个来源的报告汇总，未列出危害不能视为安全。": "Counts show available records. Actual matches depend on temperature and other conditions. Missing values are tracked separately. Upload additional data when creating a project. GHS reports come from multiple sources. The absence of a listed hazard does not establish safety.",
 "结果单位": "Result unit", "目标聚合物 δ (MPa½)": "Target polymer δ (MPa½)", "配位原子 SMARTS": "Donor atom SMARTS", "金属–配位原子距离 (Å)": "Metal–donor distance (Å)",
 "假设 ΔSp (J/mol·K)，请核对": "Assumed ΔSp (J/mol·K) · verify before use", "假设反应转化率 p (0–1)": "Assumed conversion p (0–1)", "溶剂 SMILES": "Solvent SMILES",
 "选择目标聚合物": "Target polymer", "目标 δD (MPa½)": "Target δD (MPa½)", "目标 δP (MPa½)": "Target δP (MPa½)", "目标 δH (MPa½)": "Target δH (MPa½)",
 "溶解球 R₀ (MPa½)": "Solubility sphere radius R₀ (MPa½)", "配位元素（英文逗号）": "Donor elements (comma-separated)", "每分子电子数": "Electrons per molecule",
 "起始溶剂": "Initial solvent", "目标溶剂": "Final solvent", "温度 (°C)": "Temperature (°C)", "元素符号": "Element symbol", "GHS H 代码": "GHS hazard code",
 "供应商关键字": "Supplier keyword", "参照 SMILES": "Reference SMILES", "公式": "Expression", "断键 SMARTS": "Bond cleavage SMARTS",
 "键标识（对应 bond 列）": "Bond ID (bond column)", "比较方式": "Comparison", "比较指标": "Reference metric", "候选 − 参照": "Candidate − reference",
 "候选 ÷ 参照": "Candidate ÷ reference", "从项目选择": "Choose from project", "绘制分子": "Draw molecule", "插入指标或示例": "Insert a metric or example",
 "示例 · 极性面积比例": "Example · Polar surface area fraction", "我的公式": "My formulas", "保存公式": "Save formula",
 "输入公式名，同名将更新": "Enter a formula name. An existing formula with the same name will be updated.", "公式已保存到当前账号": "Formula saved to your account.",
 "删除所选": "Delete selected", "删除所选公式？": "Delete the selected formula?",
 "仅查询本账号的项目，显示前 25 条匹配记录。": "Search your projects. Only the first 25 matches are shown.", "分子 ID 或 SMILES": "Molecule ID or SMILES", "查询": "Search",
 "绘制参照分子": "Draw a reference molecule",
 "点空白处添加原子，自动连接上个选中原子。点已有原子连键，再点选中原子取消选择。复杂立体结构请用 SMILES。": "Click an empty area to add an atom bonded to the selected atom. Click another atom to form a bond or click the selected atom again to deselect it. Use SMILES for complex stereochemistry.",
 "单键": "Single bond", "双键": "Double bond", "三键": "Triple bond", "清空": "Clear all", "生成并填入 SMILES": "Use generated SMILES",
 "精选模式或目标无效": "Invalid selection method or objective.", "请检查精选数量与相似度": "Check the selection size and similarity cutoff.",
 "请核对目标轮次与方向": "Check the stage and optimization direction.", "权重需大于 0 且不超过 1000": "Weights must be greater than 0 and at most 1,000.",
 "加权评分": "Weighted score", "按入库顺序": "Input order", "MaxMin 多样性": "MaxMin diversity", "相似性聚类": "Similarity clustering", "骨架分组": "Scaffold grouping",
 "· 基于当前已入选分子，交互分析上限 10,000 条。不更改漏斗。": "· Analyze up to 10,000 selected molecules without changing the funnel.", "仅约束": "Filter only",
 "越小越好": "Minimize", "越大越好": "Maximize", "接近目标": "Closest to target", "目标值": "Target", "权重": "Weight", "轮权重": "stage weight",
 "相似度阈值": "Similarity cutoff",
 "选择方向后填写权重。入选分子各项按最优至最差归一到 100–0 分，常量同分，接近目标按绝对偏差。按加权平均分排序，不取 Pareto 前沿。": "Choose a direction and a weight for each objective. Scores range from 100 (best) to 0 (worst). Constant values tie. Target scores use absolute deviation. The weighted mean determines the ranking without Pareto filtering.",
 "保持入库顺序。": "Keep molecules in their original order.",
 "Morgan 指纹 + MaxMin，固定种子，优先覆盖结构差异。": "Maximize structural diversity using Morgan fingerprints and MaxMin with a fixed seed.",
 "依次与已有代表比较，达到阈值即归入最相似组，每组取首个分子。": "Compare each molecule with the current representatives. Assign it to the closest group meeting the cutoff. The first molecule represents each group.",
 "按 Murcko 骨架分组，无环分子按通用连接骨架分组，每组取首个。": "Group by Murcko scaffold. Group acyclic molecules by generic connectivity. Keep the first molecule in each group.",
 "除加权评分外，先按选中的方向取 Pareto 前沿，再精选代表。只保留已有阈值时直接精选。": "Except for weighted scoring, representatives are selected from the Pareto front. If all objectives are set to Filter only, selection uses all passing molecules.",
 "代表选择": "Selection method", "最多保留 1–500 个": "Number to keep (1–500)", "运行精选": "Select representatives", "正在分析…": "Analyzing…", "分组": "Group",
 "组内数量": "Group size", "→ 加权评分": "→ Weighted score", "→ Pareto 前沿": "→ Pareto front", "组": "groups", "→ 代表": "→ Representatives",
 "个，跳过无效结构": "selected. Invalid structures skipped", "下载代表分子 CSV": "Download representatives (CSV)", "-精选.csv": "-representatives.csv",
 "代表分子 · 横轴": "Representatives · X-axis", "纵轴": "Y-axis", "分": "points", "组内": "in group", "ANI-2x 构象复筛": "Compare conformers with ANI-2x",
 "ANI-2x 单模型 · ETKDG + MMFF · 仅比较此分子内的构象。相对能量 kcal/mol，最大力 eV/Å。": "Single ANI-2x model · ETKDG + MMFF. Compare conformers of this molecule only. Relative energy in kcal/mol and maximum force in eV/Å.",
 "按需点击 ANI-2x，在平台 CPU 上为单个分子比较最多 6 个构象。仅限中性闭壳层 H/C/N/O/F/S/Cl，最多 32 个重原子。结果不写入 DFT 缓存。": "Select ANI-2x to compare up to six conformers per molecule on the platform CPU. Supports neutral, closed-shell molecules containing only H, C, N, O, F, S and Cl, with up to 32 heavy atoms. Results stay separate from the DFT cache.",
 "供应商": "Supplier", "现货（1 有，0 无）": "In stock (1 yes, 0 no)", "价格 (元/g)": "Price (CNY/g)", "报价日期": "Quote date",
 "打开供应商链接 ↗": "Open supplier website ↗", "正在读取…": "Loading…",
 "漏斗中的项目、分子库或文件已变化，请按当前选择重新设计。": "The project, library or file has changed. Generate a new plan using the current selection.",
 "请先在漏斗草稿中选择 CSV 文件。": "Select a CSV file in the funnel first.",
 "请在漏斗页核对分子库，最多可选 8 个在线库。": "Check the funnel selection. You can select up to eight online libraries.",
 "请在漏斗页确认分子库。": "Confirm the library in the funnel.",
 "建议中有需要导入的指标，请先在漏斗页选择补充表。": "Some metrics require imported data. Select a supplemental table in the funnel first.",
 "在这里删改条件，再到漏斗核对。只有点击「开始筛选」才会创建项目。": "Edit or remove filters here, then review the draft in the funnel. Click Start screening to create the project.",
 "查方案离线覆盖量": "Check offline coverage", "放入漏斗草稿": "Add to funnel draft",
 "用调整后的方案替换当前未保存的漏斗草稿？已建项目不受影响。": "Replace the unsaved funnel draft with this plan? Existing projects will stay unchanged.",
 "已放入漏斗草稿，可继续调整。确认后点击「开始筛选」。": "Draft updated. Review your changes and click Start screening when ready.", "已撤销上次操作。": "Last change undone.",
 "已调整顺序。": "Order updated.", "已删除。": "Removed.", "同时移除了": "Also removed", "个关联的精选目标。": "linked objectives.",
 "已移除全部条件。可以撤销删除，也可以重新设计。": "All filters removed. Undo the change or generate a new plan.", "原推荐理由（阈值已修改）": "Original rationale (limits changed)",
 "模型未单独说明这项指标的理由，请核对原始建议或向助手追问。": "The model did not explain this metric. Review the original suggestion or ask a follow-up question.",
 "指标说明": "Metric details", "可选精选 ·": "Optional selection ·", "最多": "up to", "个，筛选完成后可手动运行。": "molecules. Run manually after screening.",
 "接近": "closest to", "移除精选": "Remove selection", "已移除精选设置。": "Selection settings removed.",
 "AI 原始建议 · 以你调整后的条件为准": "Original AI suggestion · Your edits take precedence",
 "请描述筛选目标，或点击上方示例。": "Describe your screening goal or choose an example above.", "AI 正在设计筛选流程…": "Designing your screening plan…",
 "正在设计": "Choosing metrics, limits and stage order for", "需要补充信息，尚未创建项目。": "More information is needed. No project has been created.",
 "本次不扣平台次数。": "No platform credit was used.", "按给定 SMARTS 表达式匹配子结构。": "Matches substructures using the given SMARTS pattern.",
 "按尺寸初筛。分子量不能替代黏度测量。": "Filters by size. Molecular weight is not a substitute for measured viscosity.",
 "供体数为零可排除常见质子性结构。": "Zero hydrogen bond donors excludes many common protic structures.",
 "受体数反映潜在受氢位点。": "Counts potential hydrogen bond acceptor sites.", "限制构象自由度。": "Limits conformational flexibility.",
 "反映极性表面积。": "Measures polar surface area.", "用于比较疏水趋势。": "Compares hydrophobicity.",
 "ESOL 结构估算，不能取代实测溶解度。": "ESOL estimates solubility from structure. Verify with measurements.",
 "只查实测或导入值，缺失单列。": "Uses measured or imported values only. Missing values are tracked separately.",
 "按常压沸点查表，缺失单列。": "Looks up normal boiling points. Missing values are tracked separately.",
 "同方法下比较前线轨道能隙。": "Compare frontier orbital gaps computed with the same method.",
 "较低 HOMO 只作抗氧化趋势线索。": "A lower HOMO is only a qualitative indicator of oxidation resistance.",
 "轨道能量不能直接换算为还原电位。": "Orbital energies cannot be directly converted to reduction potentials.",
 "同一表面定义下比较静电势极小值。": "Compare ESP minima on the same surface definition.", "比较静电势极大值。": "Compares ESP maxima.",
 "仅 Li⁺。采用负值代表结合有利的约定，越负结合越强。": "Li⁺ only. Negative values indicate favorable binding. More negative values indicate stronger binding.",
 "比较分子整体极性。": "Compares overall molecular polarity.", "建议需包含 1 至 24 层。": "Plans must contain 1 to 24 stages.",
 "此项需要导入相应数据，请先选择补充表。": "This metric needs imported data. Select a supplemental table first.",
 "当前分子库不支持建议中的指标，请调整问题。": "The selected library does not support this metric. Revise your request.",
 "参数不在允许范围": "Parameter outside the allowed range", "不支持该离子": "Unsupported ion", "请指定 SMARTS": "Specify a SMARTS pattern",
 "阈值无效，请重新输入。": "Invalid limit. Enter a new value.", "请检查阈值和区间。": "Check the limits and range.",
 "请等待工作台加载完成。": "Wait for the workspace to finish loading.", "请先填写筛选需求或问题。": "Enter a screening goal or question.", "核时与费用": "Core-hours and cost",
 "预填「": "Pending count from “", "」当前待算数。": "”.", "填写预计待算分子数和实测耗时。": "Enter the estimated molecule count and measured runtime per molecule.",
 "核时 = 分子数 × 分钟数 ÷ 60 × 核数。此处仅估算，不提交任务。": "Core-hours = molecules × minutes per molecule × cores ÷ 60. Estimate only; does not submit a job.",
 "读取归档…": "Loading archives…", "已保存归档偏好。": "Archive preferences saved.",
 "关闭贡献将移除该账号的共享索引，已记录的结果保留。": "Disabling contributions removes this account from the shared index. Stored results are retained.",
 "保存该账号设置": "Save account settings", "账号已变化，请重新读取。": "Account changed. Reload its settings.", "确认修改": "Update the shared index for", "的共享索引？": "?",
 "已保存，当前贡献": "Saved. Contributions to date", "个数值。": "values.", "此归档未保存检查点文件。": "This archive does not contain checkpoint files.",
 "管理员 · 平台模型": "Admin · Platform model", "每账号累计免费次数（0 表示不发放）": "Free credits per account (0 for none)", "请填写次数。": "Enter a credit allowance.",
 "已保存。未调用模型，请在问答中选择。": "Settings saved. Select the model in chat to use it. No model request was sent.", "确认移除此配置？": "Remove this configuration?",
 "配置已移除。": "Configuration removed.", "专属累计上限": "Individual credit limit", "管理员 · 单人免费次数": "Admin · Member credits",
 "例如已用 10 次，再发 20 次，累计上限填 30。": "If a member has used 10 credits and you want to add 20, enter 30.", "设置上限": "Set limit",
 "请填写上限。": "Enter a credit limit.", "恢复统一额度": "Restore default allowance",
 "SolQuest EGP · COSMO-RS 39 种溶剂的溶剂化自由能（kcal/mol）· 在线读取 Zenodo 官方包": "SolQuest EGP · COSMO-RS solvation free energies in 39 solvents (kcal/mol) · Zenodo release",
 "SolQuest GDB17 · COSMO-RS 39 种溶剂的溶剂化自由能（kcal/mol）· 在线读取 Zenodo 官方包": "SolQuest GDB17 · COSMO-RS solvation free energies in 39 solvents (kcal/mol) · Zenodo release",
 "SolQuest QM9 IP/EA · 7,000 个分子的高精度电离能 IP 与电子亲和能 EA": "SolQuest QM9 · High-accuracy ionization potentials and electron affinities for 7,000 molecules",
 "tmQM · 10.8 万过渡金属配合物 · TPSSh-D3BJ/def2-SVP 前线轨道、偶极与金属电荷": "tmQM · 108,000 transition metal complexes · Frontier orbitals, dipole moments and metal charges at TPSSh-D3BJ/def2-SVP",
 "ZINC-20 · 官方 2D tranche 在线读取 · 含分子量和 logP，默认每库 5 万条": "ZINC-20 · Online 2D tranches with molecular weight and log P · Default limit of 50,000 molecules per library",
 "筛选总数": "Total screened", "Crippen log P 范围": "Crippen log P", "TPSA 演示上限": "TPSA upper limit", "TPSA 演示下限": "TPSA lower limit",
 "示例 · 四氢呋喃": "Tetrahydrofuran", "示例 · 二甘醇二甲醚": "Diglyme", "示例 · 二乙醚": "Diethyl ether", "示例 · 乙二醇二甲醚": "Glyme", "未命中": "No match",
 "分子量分布": "Molecular weight", "脂水分配系数分布": "Partition coefficient", "拓扑极性表面积分布": "Polar surface area", "已有 DFT": "Precomputed DFT",
 "热物性查表 / 导入": "Property lookup or import", "实测 / 导入": "Measured or imported", "远程执行方式": "Job scheduler", "请先登录": "Sign in to continue.",
 "请求过于频繁，请稍后再试。": "Too many requests. Please try again shortly.",
 "账号已启用，请重置密码后交给成员。": "Account enabled. Reset the password before sharing it with the member.", "该账号已经存在": "This username is already taken.",
 "账号请使用 1–64 个中英文字母、数字、点、短横线或下划线": "Use 1–64 Chinese or Latin characters, digits, periods, hyphens or underscores.",
 "已申请追加核时，请等待管理员审批。": "Request submitted for administrator approval.", "当前密码错误，请重新输入。": "Check your current password and try again.",
 "你的旧密码不正确。请重新输入。": "The current password is incorrect. Please try again.", "两次输入的密码不一致。": "The passwords do not match.",
 "两次输入的密码不匹配。": "The passwords do not match.", "这个密码太常见了。": "This password is too common.", "这个密码只包含数字。": "This password contains only digits.",
 "这个密码太短。密码必须包含至少 12 个字符。": "Use at least 12 characters.", "此字段是必填项。": "This field is required.", "可用空间": "Free space", "单批推送": "Batch size",
 "核处理器": "CPU cores", "核": "cores", "检出调度器": "Schedulers", "可用": "available", "已连通": "Connected to", "未能连通": "Connection failed",
 "请确认地址、密钥及防火墙设置": "Check the host, key and firewall settings.", "执行异常": "Calculation error",
 "按下方计算方案执行。需要计算时，本轮暂停，等待你确认算力。": "This stage pauses until you select a compute resource and confirm the calculation using the protocol below.",
 "RDKit · 结构计算 · 从 SMILES 计算，无需 DFT。": "RDKit calculates this metric from SMILES. No DFT calculation is needed.",
 "估算只用于初筛，结果单独标记。不适用的结构仍归入「缺数据」。": "Estimates are labeled separately and intended for preliminary screening only. Unsupported molecules remain under Missing data.",
 "查不到的分子归入「缺数据」，不进入下一轮。": "Molecules without values appear under Missing data and do not advance.",
 "以下轮次引用了要删除的指标，也会一起删除。": "The following stages depend on this metric and will also be removed.", "确认删除？": "Remove these stages?",
 "将停止本项目的筛选和计算。已保存的结果会保留，未完成的分子可以继续计算。": "Screening and calculations for this project will stop. Saved results are kept. You can resume unfinished calculations later.",
 "超算已经使用的核时仍会结算。": "HPC core-hours already used will still be charged.", "已选补充表": "Supplemental table selected", "未选补充表": "No supplemental table",
 "多库合并 · 原始列": "Combined library data", "氧原子 MBIS 电荷（内置加速）": "Oxygen MBIS charge (precomputed)", "总计": "Total", "示例体验": "Try demo",
 "未开始": "Not started", "记录": "records", "已导入": "Imported", "覆盖量": "Coverage", "任务已取消": "Job canceled", "计算已取消": "Calculation canceled",
 "控制台": "Console", "估算": "Estimate", "已使用": "Used", "硬盘剩余": "Free disk space", "管理员 SSH": "Admin SSH", "ESP 极小值 (ESP_min)": "ESP minimum (ESP_min)",
 "ESP 极大值 (ESP_max)": "ESP maximum (ESP_max)", "ESP 极小值": "ESP minimum", "ESP 极大值": "ESP maximum", "Li⁺ 配位结合能": "Li⁺ binding energy",
 "偶极矩 (Dipole)": "Dipole moment", "自定义 CSV 数值列…": "Custom numeric CSV column…", "自定义量化指标…": "Custom quantum metric…", "未启用": "Not enabled",
 "已用完": "Exhausted", "添加": "Add", "分子极性指数": "Molecular polarity index", "自定义 CSV 数值列": "Custom numeric CSV column", "已登录": "Signed in",
 "无效分子": "Invalid molecule", "后台运行": "Running in background", "加载失败": "Could not load data", "未知": "Unknown", "重算": "Recalculate",
 "正在提交": "Submitting", "等待结果": "Awaiting results", "未提交": "Not submitted", "待提交": "Ready to submit", "阶段": "Stage",
 "电子亲和能 EA": "Electron affinity (EA)", "电离能 IP": "Ionization potential (IP)", "搜索历史项目…": "Search previous projects…", "缺失值": "Missing value",
 "无数据": "No data", "请选择": "Select", "剩余核时": "Core-hours remaining", "按输入顺序": "Input order", "只能输入数字": "Enter a number", "暂无数据": "No data yet",
 "水溶剂化自由能 (COSMO-RS)": "Hydration free energy (COSMO-RS)", "SolQuest · COSMO-RS 溶剂化": "SolQuest · COSMO-RS", "α 极化率": "Polarizability α",
 "氧原子 MBIS 电荷": "Oxygen MBIS charge", "请先生成公钥": "Generate a public key first", "尚未连接": "Not connected", "请输入": "Enter a value", "元/g": "CNY/g",
 "个 PubChem CID": "PubChem CIDs", "个 CID": "CIDs", "系统密钥存储不可用，请管理员重新配置": "Key storage unavailable. Ask an administrator to reconfigure it.",
 "额度应为 0 到 1000000 的整数": "Enter a whole number from 0 to 1,000,000.", "账号不存在": "Account not found.", "无效设置": "Invalid settings.",
 "请选择受支持的厂商并填写模型名": "Select a supported provider and enter the model name.", "请检查 API Key 格式": "Check the API key format.",
 "请填写所选厂商的 API Key": "Enter the API key for this provider.", "请选择模型来源": "Select a model provider.",
 "助手正在处理其他请求，请稍后再试": "The assistant is busy. Try again shortly.", "所选 API 尚未配置": "Configure the selected API first.",
 "平台免费次数已用完，请联系管理员或选择个人 API": "No platform credits left. Contact an administrator or select your personal API.", "没有创建项目。": "No project was created.",
 "个人接口按供应商规则计费。": "Your provider bills personal API requests.",
 "模型未返回有效回答，请检查密钥、模型和网络。本次未扣平台次数。": "No valid response received. Check the API key, model and connection. No platform credit was used.",
 "无法确认超算作业编号": "Could not verify the HPC job ID.", "任务标识无效": "Invalid job ID.",
 "无法生成此账号的 SSH 密钥，请联系管理员": "Could not generate an SSH key. Contact an administrator.",
 "仅管理员可配置共享 SSH": "Only administrators can configure shared SSH access.",
 "平台加速尚未连接或授权已撤销，请刷新算力页": "Shared HPC is disconnected or access was revoked. Refresh the Compute tab.",
 "请先在算力页选择平台加速": "Select shared HPC in the Compute tab.",
 "平台加速仅支持平台内置量化指标和常规计算协议，请调整规则或使用个人 SSH": "Shared HPC supports built-in quantum metrics and standard protocols only. Adjust the filters or use personal SSH.",
 "平台加速只支持内置协议和离子选项": "Shared HPC supports built-in protocols and ions only.", "平台加速暂未开通": "Shared HPC is not yet enabled.",
 "尚未配置平台加速": "Shared HPC has not been set up.",
 "请填写超算的 IPv4/IPv6 或域名": "Enter the IPv4/IPv6 address or hostname of the HPC login node.", "请填写超算用户名": "Enter your HPC username.",
 "无法解析超算主机名": "Could not resolve the HPC hostname.",
 "请选择本机计算或自有超算 SSH": "Select local compute or your own SSH HPC cluster.",
 "SSH 配置格式不正确": "Invalid SSH configuration.", "请先生成此账号的 SSH 公钥": "Generate the SSH public key for this account first.",
 "本机未检测到 OpenSSH 客户端 (ssh)": "OpenSSH client (ssh) not found.", "暂未派发": "Not submitted",
 "计费资源暂不可用，请联系管理员核对平台配置": "Paid compute unavailable. Contact an administrator.", "等待分子库筛选": "Waiting for initial screening",
 "SSH 配置已变更": "SSH settings changed.", "作业标识不匹配": "Job ID mismatch.", "未收到取消确认": "Cancellation unconfirmed.",
 "任务已变化，请刷新后重试": "The job changed. Refresh and try again.",
 "本机引擎不支持这个自定义指标，请在算力页接入自有超算": "Local engine does not support this custom metric. Connect your own cluster in the Compute tab.",
 "本机支持常规泛函/基组和预设协议，其他协议请使用自有超算": "Local compute supports standard functionals, basis sets and preset protocols. Use your own cluster for other protocols.",
 "请先在算力页面接入自己的超算并启用 SSH": "Connect your cluster and enable SSH in the Compute tab.",
 "已有任务正在处理，请等待本轮结束或确认取消": "Wait for the active stage to finish or confirm cancellation.", "请等待分子库读取结束": "Wait for the library import to finish.",
 "算力选择已变化，请刷新并重新确认计算资源": "The compute resource changed. Refresh and confirm it again.",
 "请先完成分子库读取，再开始计算": "Finish importing the library before starting calculations.", "请选择一个待计算的指标": "Choose a pending metric.",
 "待算轮次已变化，请刷新后从第一个待算指标开始": "The pending stage changed. Refresh and start with the first pending metric.", "本轮排队中": "Stage queued",
 "本轮本机任务已结束": "Local stage complete", "调度器附加参数包含非法字符": "The scheduler options contain invalid characters.",
 "远端 Multiwfn 路径包含非法字符": "The Multiwfn path contains invalid characters.", "原任务连接信息已变化": "The original connection settings changed.",
 "该批已收回": "Results already retrieved.", "已接续超算进度查询": "HPC monitoring resumed", "本轮超算任务已结束": "HPC stage complete",
 "平台加速已撤销，后续任务未提交": "Shared HPC access revoked. No more batches were submitted.", "超算作业已终止": "HPC job terminated.",
 "无法拉回 SSH 远端 results.jsonl": "Could not retrieve results.jsonl over SSH.",
 "SSH 回执与本批任务不匹配，请核查远端作业": "Results do not match this batch. Check the remote job.", "平台加速": "Shared HPC", "导入成功": "Import complete",
 "已收回": "Retrieved", "条回执": "results", "提交失败": "Submission failed", "初筛": "Initial screening", "已停止": "Stopped", "原子数量": "Atom count",
 "任务完成": "Job complete", "请重新选择指标。": "Select the metric again.", "MolScreen · 逆向设计": "MolScreen · Inverse Design", "逆向设计": "Inverse design",
 "正向筛选": "Forward screening", "进化树": "Tree", "迭代": "Iteration", "新建设计": "New design", "＋ 新建设计": "＋ New design", "＋ 新建逆向设计": "＋ New design",
 "分子设计台": "Design studio", "分子进化树": "Evolution tree", "分子进化树画布": "Evolution tree canvas", "分子显示与详情面板": "Molecule panel & details",
 "分子编程 · 新建设计": "Molecular edits · New design", "我的项目": "My projects", "暂无匹配的设计项目": "No matching design projects", "设计项目名": "Design project name",
 "不低于": "≥", "不高于": "≤", "进入区间": "In range", "目标 ± 容差": "Target ± tol", "较母体提高 ≥": "Increase vs parent ≥", "较母体降低 ≥": "Decrease vs parent ≥",
 "提高 ≥ %": "Increase ≥ %", "降低 ≥ %": "Decrease ≥ %", "变化幅度 ≤": "Change ≤", "越高越好": "Maximize", "越低越好": "Minimize", "待选择": "Pool", "已计算": "Evaluated",
 "结构无效": "Invalid", "超出范围": "Out of range", "已排除": "Excluded", "未入终验": "Not in final DFT", "预筛完成": "Fast-screened", "已达标": "Hit",
 "推荐计算": "Recommended", "待验": "Unverified", "有": "Cached", "官能团替换": "Functional group swap", "碳链长度调节": "Chain length tuning",
 "杂原子替换": "Heteroatom swap", "取代位点调整": "Position isomer", "保留骨架与侧链优化": "Keep scaffold & tune side chains", "保骨架优化侧链": "Keep scaffold & side chains",
 "侧链优化": "Side-chain tuning", "分子片段组合": "Fragment recombination", "组合修改": "Combined edits", "全部衍生分子": "All derivatives", "组合": "Combo", "全组": "All",
 "导入母体": "Import parent", "分子编程": "Edit rules", "性能目标": "Property goals", "性能指标": "Property goals", "可编辑": "Editable", "计算与进化": "Compute & evolution",
 "选择修改位点": "Select editable sites", "母体分子": "Parent molecule", "CAS / EC / 名称 / SMILES": "CAS / EC / Name / SMILES",
 "输入 CAS / EC / 名称或 SMILES": "Enter CAS, EC, name, or SMILES",
 "支持 CAS、EC 号、常见名称与 SMILES；联网查询 PubChem，结构式本地解析。": "Supports CAS, EC, common names & SMILES; queries PubChem online and parses structures locally.",
 "绘制结构": "Draw structure", "从项目选": "Pick from project", "试用 CAS": "Try sample CAS",
 "导入母体后，在此选择修改位点": "Import a parent molecule to select editable sites here", "正在解析…": "Resolving…", "未导入": "Not imported", "本地识别": "Parsed locally",
 "本地常用名": "Local alias", "本地登记表": "Local registry", "选择 PubChem 结构": "Choose PubChem structure",
 "此查询对应多个结构，请选择": "Multiple structures matched; please choose one", "请输入 CAS、EC、名称或 SMILES": "Enter a CAS, EC number, name, or SMILES",
 "全选": "Select all", "点击原子选中，再点一次取消": "Click atoms to mark editable; click again to lock", "选为可修改": "Mark editable", "取消选择": "Unlock atom",
 "可同时选择多种操作": "Select one or more edit operations", "智能推荐": "Auto-suggest", "组合方式": "Combination mode",
 "自由组合 · 含不同顺序": "Free combinations · all orders", "独立执行": "Run independently", "自定义顺序": "Custom order", "操作顺序": "Operation order",
 "连续修改次数": "Max sequential edits", "保护母体环系与连接骨架": "Protect core rings & linker scaffold", "组合规则与片段库": "Combination rules & fragment library",
 "按已算改善幅度调整自由组合顺序": "Adapt combination order by measured gain", "允许重复操作": "Allow repeated operations", "保留中间结构": "Keep intermediate structures",
 "单次增链上限（碳）": "Max chain extension (C)", "杂原子替换可选元素": "Heteroatom swap elements", "官能团": "Functional groups", "侧链": "Side chains",
 "组合片段": "Fragments", "用空格分隔，* 表示单键连接点。": "Separate by spaces; * marks a single-bond attachment point.", "片段来源 SMILES": "Source SMILES for fragments",
 "从项目提取": "Pick from project", "拆分片段": "Split fragments", "量化策略": "Quantum strategy", "快速预筛 · 最后 DFT 终验": "Fast pre-screen · Final DFT verification",
 "逐轮 DFT · 手动提交": "Per-round DFT · Manual submit", "每代候选上限": "Max candidates / gen", "最大代数": "Max generations", "每代父代数": "Parents / gen",
 "目标数（0 不限）": "Target hits (0 = unlimited)", "＋ 添加目标": "＋ Add goal", "＋ 手动添加指标": "＋ Add metric", "删除指标": "Remove metric", "目标指标": "Target metric",
 "目标方向": "Goal mode", "上限或容差": "Upper bound or tolerance", "结合离子": "Binding ion", "硬约束": "Hard constraint",
 "硬约束用于预筛与最终判定。权重 1–10，变化量均与初始母体比较。": "Hard constraints apply to pre-screening and final pass. Weights 1–10; deltas are vs parent.",
 "硬约束用于最终判定，数值变化以母体为基准。": "Hard constraints apply to final pass; changes are measured relative to the parent.",
 "先预览并保存候选，暂不提交量化任务": "Preview & save candidates first; no quantum job is submitted yet", "生成候选分子　→": "Generate candidates →",
 "生成全部组合 →": "Generate candidates →", "AI 解析并生成组合 →": "Parse with AI & generate →", "先导入母体": "Import a parent molecule first",
 "在结构上点选修改位置": "Click editable atoms on the structure", "将先请 AI 解析目标，再生成组合": "AI will parse your goals before generating candidates",
 "请描述性能目标或手动添加指标": "Describe goals for AI or add metrics manually", "当前目标只需 RDKit，无需量化。": "RDKit-only goals; no quantum calculation required.",
 "逐轮复用量化缓存，缺少的数值由算力页确认计算。": "Reuses cached DFT values each round; missing entries are confirmed on the Compute page.",
 "本组量化目标均留到终验。预筛只考虑结构多样性和可用的 RDKit 指标。": "All quantum goals are deferred to final verification; pre-screening uses diversity & RDKit metrics.",
 "目标数用于推荐终验数量，预筛不判定达标。可提前结束进化并选取分子终验。": "Target count guides final verification size; pre-screening does not mark hits. You can verify early at any time.",
 "优先含氧、氮片段，探索极性与配位变化。可自行调整，效果需计算确认。": "Prioritizing O/N-containing fragments to explore polarity & coordination. Adjust freely; verify by calculation.",
 "已按结构特征匹配操作。可自行调整，效果需计算确认。": "Matched operations to structure features. Adjust freely; verify by calculation.", "AI 设计助手": "AI Design Assistant",
 "想改善这个分子的哪些性能？告诉我目标、数值范围或优先级，我会把它们整理成可编辑的指标。": "Which properties would you like to improve? Share targets, ranges, or priorities and I'll turn them into editable goals.",
 "提高水溶性": "Boost solubility", "增强锌配位": "Stronger Zn²⁺ binding", "调控能隙": "Tune HOMO–LUMO gap",
 "提高水溶性，分子量不超过 200。": "Improve aqueous solubility while keeping MW ≤ 200.",
 "增强 Zn²⁺ 配位能力，兼顾水溶性。": "Strengthen Zn²⁺ coordination while maintaining aqueous solubility.",
 "增大 HOMO–LUMO 能隙，尽量降低 HOMO。": "Widen the HOMO–LUMO gap and lower HOMO energy as much as possible.",
 "例如，提高水溶性，分子量不超过 200，尽量增大能隙": "e.g., improve aqueous solubility, keep MW ≤ 200, maximize HOMO–LUMO gap", "模型来源": "Model source",
 "平台 AI": "Platform AI", "个人 API": "Personal API", "发送 ↑": "Send ↑", "分析中…": "Analyzing…",
 "仅在发送或 AI 生成时，将母体、位点及对话提交给所选模型。": "Parent structure, selected sites, and chat are sent to the chosen model only when you click Send or AI Generate.",
 "该来源未配置，可手动添加指标或切换模型来源。": "Model source not configured; add metrics manually or switch source.", "请先点选修改位置": "Please select editable atoms first",
 "请描述希望改善的性能": "Please describe the properties to improve", "请先导入母体并选择修改位置": "Please import a parent molecule and select editable sites first",
 "请检查连续修改次数或自定义顺序": "Check max sequential edits or custom order", "组合清单": "Combinations", "候选与推荐": "Candidates", "导出树图": "Export SVG",
 "设计进度": "Progress", "累计候选": "Total candidates", "已预筛": "Fast-screened", "终验达标": "Verified hits", "全部达标": "Total hits", "最高评分": "Top score",
 "已达到本次枚举上限，未穷举全部组合。": "Enumeration limit reached; not all combinations were exhausted.", "计算策略": "Strategy", "全量": "Full", "主动学习": "Active learning",
 "GFN2-xTB · 方向排序": "GFN2-xTB · Directional ranking", "结构初筛 · 数值待验": "Structural pre-screen · Pending DFT",
 "气相单构象，仅用于相对排序。预筛不判定达标。终验时才应用量化阈值。": "Gas-phase single conformer for relative ranking only. Pre-screening does not mark hits; DFT thresholds apply at final verification.",
 "预筛不判定达标。终验时才应用量化阈值。": "Pre-screening does not mark hits; DFT thresholds apply at final verification.", "提前选择终验分子": "Select for final DFT early",
 "所选目标均可本地计算，使用全部有效候选。": "All goals are computed locally using every valid candidate.", "调整名单": "Edit batch", "恢复推荐": "Restore defaults",
 "推荐父代": "Suggested parents", "调整父代": "Edit parents", "编程规则": "Edit rules", "固定顺序": "Fixed order", "单独执行": "Single step",
 "保护环系骨架": "Protect ring scaffold", "允许改造骨架": "Allow scaffold edits", "旧版设置": "Legacy config", "视图": "Color by", "计算状态": "Status", "性能评分": "Score",
 "修改策略": "Edit op", "缩小": "Zoom out", "放大": "Zoom in", "适应": "Fit", "最优": "Best", "折叠": "Collapse",
 "预览候选，确认后加入本批": "Preview candidates and confirm this batch", "进化已暂停": "Evolution paused", "进化已终止": "Evolution stopped",
 "本代评估完成，可生成下一代": "Generation evaluated; ready to evolve next generation", "恢复进化": "Resume", "继续预筛": "Continue fast-screen",
 "查看预筛结果": "View fast-screen results", "选择 DFT 终验分子 →": "Select for final DFT →", "刷新结果": "Refresh", "前往算力页 →": "Go to Compute →",
 "查看推荐 →": "View top hits →", "查看接近目标的分子 →": "View closest candidates →", "自动迭代": "Auto-evolve",
 "自动推进至停止条件或需要确认量化计算时": "Advance automatically until done or quantum confirmation is required", "全部计算": "Compute all", "终止": "Stop",
 "将本代全部有效候选加入计算，并为后续代使用全算策略。量化任务仍需在算力页确认。": "Add all valid candidates in this generation and switch subsequent generations to full evaluation. Quantum jobs still require confirmation on the Compute page.",
 "终止后本项目不再进化。已提交任务请在算力页单独取消。": "Stopping prevents further evolution in this project. Cancel any submitted jobs separately on the Compute page.",
 "母体": "Parent", "M0 母体": "M0 Parent", "初始母体": "Initial parent", "初始母体分子": "Initial parent molecule", "个分子": "molecules",
 "● 下方展示中": "● Showing below", "点击下方展开": "Click to expand", "● 母体": "● Parent", "● 推荐": "● Suggested", "● 待算": "● Pending", "● 已算": "● Evaluated",
 "★ 达标": "★ Hit", "★ 已达标": "★ Hit", "待选择池": "Pool", "评分从低到高": "Score: low to high", "灰色为未评分": "Gray = unscored", "趋势": "Trend", "评分": "Score",
 "趋势评分": "Trend score", "综合评分": "Overall score", "趋势分": "Trend", "进化树候选分子": "Evolution tree candidates", "分子分组切换": "Molecule branch filter",
 "筛选编号、操作或 SMILES…": "Filter by ID, op, or SMILES…", "筛选分组分子": "Filter branch molecules", "显示全部": "Show all", "完整列表 →": "Full table →",
 "当前条件下暂无匹配的分子。": "No molecules match the current filter.", "加入对比": "Compare", "移出对比": "Remove compare", "继续优化": "Fork & optimize",
 "以此继续优化": "Fork & optimize from here", "排除分支": "Exclude branch", "恢复分支": "Restore branch", "QET 电荷分析": "QET charges",
 "当前分子与对比栏中的分子": "Selected molecule and comparison set", "在树中定位": "Locate in tree", "xTB 单点 · 预筛": "xTB single-point · Pre-screen", "当前值": "Value",
 "Δ 父代": "Δ Parent", "Δ 母体": "Δ Root", "量化表只显示已有 DFT 缓存，空值等待终验。": "Table shows cached DFT values only; blanks await final verification.",
 "≈ 为模型预测，✓ 为单项达标。计算值不代表实验结果。": "≈ ML predicted; ✓ goal satisfied. Computed values do not replace experiments.",
 "仅显示前 32 条路径": "Showing first 32 edit paths only", "全部候选": "All candidates", "潜力候选": "Promising", "模型预测 · 待验证": "ML predicted · Unverified",
 "本代可计算": "Current pool", "本代可选父代": "Eligible parents", "编号、操作或 SMILES": "ID, op, or SMILES", "选择": "Pick", "修改": "Edit",
 "暂无符合条件的分子。": "No matching molecules found.", "选择 DFT 终验分子": "Select molecules for final DFT",
 "终验包含母体，优先复用 DFT 缓存。确认后停止本项目进化，缺少的结果仍需在算力页提交。": "Final verification includes the parent and reuses cached DFT results. Confirming stops evolution; missing jobs are submitted on the Compute page.",
 "填入全部已预筛": "Fill all fast-screened", "确认名单并结束进化": "Confirm & finish evolution", "编号": "ID", "DFT 缓存": "DFT cache",
 "QET · 原子部分电荷": "QET · Partial atomic charges",
 "MatPES-PBE · 实验性分析。按输入结构顺序列出原子，氢已补全。仅供比较，不计入评分或 DFT 数据库。": "MatPES-PBE · Experimental analysis. Atoms follow input order with explicit hydrogens. For comparison only; excluded from scores and DFT cache.",
 "分子对比": "Molecule comparison", "在分子详情中选择「加入对比」，表中只列已获得的指标值。": "Click Compare in molecule details to add entries; only available values are shown.",
 "选择的操作会按下列顺序尝试。受所选位点、价态和硬约束影响，部分顺序可能没有产物。": "Selected operations are tried in the orders below. Some orders may yield no products due to site, valence, or hard constraints.",
 "本代已达到枚举上限，数量仅包含已生成的组合。": "Enumeration cap reached for this generation; counts cover generated combinations only.", "顺序": "Order",
 "操作": "Operations", "结构数": "Structures", "无法导出结构，请稍后重试": "Could not export structures; please retry.",
 "未找到可用的单连接点 BRICS 片段": "No single-attachment BRICS fragments found", "离子结合能": "Ion binding energy", "完整迭代树": "Full Iteration Tree",
 "跨代分子演化全景": "Cross-generation molecular evolution overview", "等待生成迭代数据": "Waiting for evolution data", "导出 PNG": "Export PNG",
 "导出 SVG": "Export SVG", "返回进化树": "Back to Tree", "暂无迭代数据": "No iteration data yet",
 "当前处于新建设计台。导入母体并生成候选分子后，此处将展示从 G0 到每一代的完整迭代全景树。": "You are in the Design Studio. Import a parent and generate candidates to view the complete G0-to-Gn iteration tree here.",
 "返回分子设计台": "Back to Studio", "代际演化摘要": "Generation summary", "树图布局": "Tree layout", "径向全景": "Radial", "横向代际": "Horizontal", "纵向代际": "Vertical",
 "着色方式": "Color by", "按计算状态着色": "Color by status", "按性能评分着色": "Color by score", "按修改操作着色": "Color by edit op", "显示范围": "Scope", "全部节点": "All nodes",
 "仅已计算": "Evaluated only", "达标与最优脉络": "Hits & best lineage", "搜编号/SMILES 定位…": "Search ID / SMILES…", "搜索并定位分子": "Search and locate molecule",
 "适应全树": "Fit tree", "聚焦最优": "Focus best", "完整迭代树交互画布": "Interactive full iteration tree canvas", "缩略导航图（点击或拖拽平移）": "Minimap (click or drag to pan)",
 "选中分子血统演化条": "Selected molecule lineage strip",
 "点击节点锁定血统 · 滚轮缩放自动展开 2D 结构卡片": "Click a node to lock lineage · Scroll to zoom into 2D structure cards", "去进化树查看详情 →": "Inspect in Tree →",
 "迭代树中未找到匹配的分子": "No matching molecule found in iteration tree", "评分热力色阶：低": "Score scale: Low", "高（灰点为未评分）": "High (gray = unscored)",
 "xTB 预筛 HOMO": "xTB pre-screen HOMO", "xTB 预筛 LUMO": "xTB pre-screen LUMO", "xTB 预筛 HOMO–LUMO 能隙": "xTB pre-screen HOMO–LUMO gap",
 "xTB 预筛偶极矩": "xTB pre-screen dipole moment", "xTB 最小原子电荷": "xTB min atomic charge", "xTB 最大原子电荷": "xTB max atomic charge",
 "GFN2-xTB 6.8.0 · 气相单点预筛 · 单一闭壳层分子 ≤36 重原子（含 C/H/N/O/F/B/Si/P/S/Cl/Br/I，电荷 −2~+2），建议置于 RDKit 初筛之后，不写入 DFT 库": "GFN2-xTB 6.8.0 · Gas-phase SP pre-screen · Single closed-shell molecule ≤36 heavy atoms (C/H/N/O/F/B/Si/P/S/Cl/Br/I, charge −2 to +2). Place after RDKit filters; excluded from DFT vault.",
 "带电分子不计偶极矩": "Dipole moment skipped for charged molecules", "xTB 预筛队列繁忙，请稍后重试": "xTB pre-screen queue busy; retry shortly",
 "xTB 尚未就绪": "xTB not available", "DFT 文件": "DFT files", "Gaussian DFT 计算文件": "Gaussian DFT files",
 "保留新任务生成的 .chk 和 .fchk 检查点文件": "Keep .chk and .fchk checkpoints for new jobs", "保存偏好": "Save",
 "下载本项目已返回任务的 Gaussian 原始输入（.gjf）、输出日志（.log）及检查点文件。缓存复用的分子无新任务归档。": "Download raw Gaussian inputs (.gjf), logs (.log), and checkpoints for completed jobs in this project. Cached hits have no new task archive.",
 "打包下载全部 (.zip)": "Download all (.zip)", "本项目全部": "All in project", "仅当前分子": "Selected molecule", "正在读取归档…": "Loading archives…",
 "当前范围尚无已返回的 Gaussian DFT 计算任务归档。": "No completed Gaussian DFT archives found in this scope yet.", "归档失败": "Archive failed", "无归档": "No archive",
 "ZIP 内含 job.gjf 与 job.log；本次未保存检查点文件。": "ZIP includes job.gjf and job.log; checkpoints were not saved for this run.",
 "下载该分子的 Gaussian .gjf/.log/.chk/.fchk 归档": "Download Gaussian .gjf/.log/.chk/.fchk archives for this molecule", "UMA 构象复筛": "UMA conformers",
 "UMA · 构象能量复筛": "UMA · Conformer energy screening",
 "Meta UMA-S-1.2.1 OMol 构象相对能量与几何复筛": "Meta UMA-S-1.2.1 OMol conformer energy & geometry screening",
 "正在本机运行 Meta UMA-S-1.2.1 (OMol) 构象能量评估（首次加载模型约需 15–25 秒）…": "Running local Meta UMA-S-1.2.1 (OMol) conformer screening (~15–25 s on CPU)…",
 "仅比较此分子内不同构象的相对能量，不写入 DFT 数据库。": "Compares conformers within this molecule only; excluded from DFT cache.", "构象": "Conformer",
 "相对能量": "Relative energy", "最大残余力": "Max force", "三维坐标": "3D coords", "下载 .xyz": "Download .xyz", "绘图": "Figure",
 "科研出图工作台": "Publication Figure Studio", "导出矢量 SVG": "Export Vector SVG", "导出 600 DPI PNG": "Export 600 DPI PNG",
 "导出 300 DPI PNG": "Export 300 DPI PNG", "导出原始数据 (.csv)": "Export Raw Data (.csv)", "导出 Python 脚本 (.py)": "Export Python (.py)", "刷新数据": "Refresh",
 "点击散点可贴出/移除 2D 分子结构卡片，拖动卡片可调整位置防遮挡": "Click a scatter point to pin/unpin a vector 2D structure card; drag cards to reposition.",
 "图表类型": "Chart Type", "性质散点 / 帕累托": "2D Scatter / Pareto", "代际演化跃迁": "Generation Evolution", "母体 vs Top 对比": "Parent vs Top Compare",
 "单指标分布": "Distribution + KDE", "多级漏斗收敛": "Multi-Stage Funnel", "数据与坐标轴": "Data & Axes", "X 轴指标": "X-Axis Metric", "Y 轴指标": "Y-Axis Metric",
 "着色依据": "Color By", "按进化代数着色": "Color by generation", "按达标状态着色": "Color by hit status", "按筛选状态着色": "Color by screening status", "热力": "Heatmap",
 "数据子集": "Data Subset", "仅已达标 + 母体": "Hits + Parent (M0)", "全部含预测": "All (incl. predicted)", "仅已入选": "Accepted only",
 "全部含待算与淘汰": "All (incl. pending & rejected)", "绘制帕累托前沿": "Show Pareto frontier", "越大越好": "Higher is better", "越小越好": "Lower is better",
 "分布指标": "Metric", "分箱数": "Bins", "纵轴演化指标": "Y-Axis Metric",
 "自动对比母体 M0 与 Top-6 候选（或你加入对比栏的分子）在各目标上的相对变化 Δ。": "Compares parent M0 against the top-6 candidates (or your Compare list) across target properties.",
 "展示各筛选层级的通过数、留存率与核心阈值，导出纯白矢量图可直接用于论文方法图。": "Shows stage pass counts, retention rates, and filter bounds as a clean vector figure for manuscripts.",
 "2D 分子结构标注": "2D Structure Callouts", "标注 Top-4": "Pin Top-4", "标注前沿": "Pin Pareto", "清空标注": "Clear All",
 "点击散点添加/移除 RDKit 矢量结构式，按住结构卡片可自由拖动。": "Click any scatter point to toggle an RDKit vector 2D callout; drag cards freely to avoid overlap.",
 "Nature 期刊版式": "Nature Layout", "Nature 双栏 (183 mm)": "Nature Double (183 mm)", "Nature 单栏 (89 mm)": "Nature Single (89 mm)",
 "导出结果 (.csv)": "Export Results (.csv)", "DFT 文件 (.zip)": "DFT Files (.zip)", "下载 DFT 文件": "Download DFT Files", "请先打开一个项目再导出结果": "Open a project first to export results", "请先打开一个项目再下载 DFT 文件": "Open a project first to download DFT files",
 "进阶：多代接力进化（默认单轮改造）": "Advanced: Multi-generation evolution (1 round default)",
 "显示淡色辅助网格线": "Show light gridlines", "自定义图标题（留空自动）": "Custom Title (auto if blank)", "自动使用项目与指标名称": "Auto from project & metrics", "综合评分": "Score",
 "代数": "Generation", "母体 M0": "Parent M0", "帕累托前沿": "Pareto frontier", "其他候选": "Other candidates", "其他分子": "Other molecules", "加载结构…": "Loading…",
 "当前坐标轴下暂无可绘制的数值点，请切换指标或扩大数据子集。": "No numeric points available for the selected axes. Switch metrics or broaden the data subset.",
 "当前指标下暂无有效数值。": "No valid numeric values for this metric.", "分子数量 (Count)": "Molecule Count", "数量": "Count", "均值": "Mean",
 "多级筛选漏斗收敛": "Multi-Stage Screening Funnel", "暂无正向筛选层级数据。": "No forward screening stage data available.", "初始分子库": "Initial Library", "通过": "Passed",
 "淘汰": "Rejected", "当前指标下暂无代际数值。": "No generational data for this metric.", "进化代数 (Generation)": "Generation",
 "母体 M0 vs Top 候选指标对比": "Parent M0 vs Top Candidates", "暂无足够的已计算候选用于母体对比。": "Not enough evaluated candidates to compare with parent M0.",
 "初始母体": "Initial parent", "当前绘制": "Plotted", "条记录": "records", "条样本": "samples", "暂无可绘制的逆向设计项目": "No inverse design project to plot",
 "请先在分子设计台导入母体并生成候选分子，或打开一个已保存的逆向设计项目。": "Import a parent and generate candidates in Design Studio, or open a saved inverse design project.",
 "暂无可绘制的正向筛选项目": "No forward screening project to plot",
 "请先打开一个已保存的筛选项目，或完成一轮分子筛选后再进入科研出图。": "Open a saved screening project or complete a screening round to create publication figures.",
 "读取项目绘图数据失败": "Failed to load figure data", "分子量 (MW)": "Molecular Weight (MW)", "脂水分配系数 (LogP)": "Lipophilicity (LogP)",
 "极性表面积 (TPSA)": "Polar Surface Area (TPSA)", "重原子数": "Heavy Atoms", "环数": "Rings"
}, key='molscreen-language';
 const button=document.getElementById('languageSwitch');
 const original=new WeakMap(), attrs=['title','aria-label','placeholder','label','alt'];
 const han=/[\u3400-\u9fff]/;
 const avoid='script,style,code,pre,[contenteditable],.labText,#projects button span,#stageTitle,#modalMolId,[translate="no"],#languageSwitch';
 // Translate complete messages first. Interpolate numbers and user content
 // separately so names, scientific notation and column identifiers stay intact.
 const literals=Object.keys(dict).filter(k=>han.test(k)&&k.length>3)
   .sort((a,b)=>b.length-a.length);
 const pattern=new RegExp(literals.map(x=>x.replace(/[.*+?^{}$()|[\]\\]/g,'\\$&')).join('|'),'gu');
 const plural=(n,label)=>n+' '+label+(String(n)==='1'?'':'s');
 const stages=(n)=>plural(n,'filter');
 function translate(s) {
   if(typeof s!=='string'||!han.test(s))return s;
   const t=s.trim();
   if(t!==s)return s.replace(t,()=>translate(t));
   if(Object.hasOwn(dict,t))return dict[t];
   if(t.endsWith(' ·'))return translate(t.slice(0,-2));
   if(t.startsWith('· '))return '· '+translate(t.slice(2));
   let m;
   if(m=t.match(/^请为(.+?)设计可编辑方案，目标是(.+?)。请解释各项理由与数据要求。$/))
     return 'Design a screening plan for '+translate(m[1]).toLowerCase()+'. '+translate(m[2])+'. Explain the rationale and data requirements.';
   if(m=t.match(/^源头：(.+) · 经 (\d+) 层滤网收敛$/))
     return (m[1].startsWith('已选 ')?m[1].split(' ')[1]+' libraries':translate(m[1]))+' · '+stages(m[2]);
   if(m=t.match(/^数据源：(.+?)　·　共 ([\d,]+) 条候选(.*)$/))
     return m[1]+' · '+plural(m[2],'candidate')+(m[3]?' · '+m[3].match(/[\d,]+/)[0]+' from cache':'');
   if(m=t.match(/^本地项目共 (\d+) 个 · 剩余 (.*)$/))return plural(m[1],'project')+' · '+m[2]+' free';
   if(m=t.match(/^逆向设计 (\d+) 个 · 剩余 (.*)$/))return plural(m[1],'design')+' · '+m[2]+' free';
   if(m=t.match(/^第 (\d+) 代[\s\u3000]*·[\s\u3000]*(第 (\d+) 批|候选预览)$/))return 'Gen '+m[1]+' · '+(m[3]?'Batch '+m[3]:'Candidate preview');
   if(m=t.match(/^第 (\d+) 代 · (.+)$/))return 'Gen '+m[1]+' · '+translate(m[2]);
   if(m=t.match(/^第 (\d+) 代$/))return 'Gen '+m[1];
   if(m=t.match(/^共 (\d+) 代（G0–G(\d+)） · (\d+) 个完整节点 · 达标 (\d+) 个$/))return plural(m[1],'generation')+' (G0–G'+m[2]+') · '+plural(m[3],'node')+' · '+plural(m[4],'hit');
   if(m=t.match(/^本代生成 (\d+) 个 · 预筛排除 (\d+) 个$/))return m[1]+' generated · '+m[2]+' filtered out';
   if(m=t.match(/^(预筛预算|量化候选预算) (\d+) \/ (\d+) · 最多 (\d+) 代$/))return (m[1]==='预筛预算'?'Pre-screen budget ':'Quantum budget ')+m[2]+' / '+m[3]+' · max '+plural(m[4],'gen');
   if(m=t.match(/^本批已选 (\d+) \/ (\d+)$/))return 'Batch selected: '+m[1]+' / '+m[2];
   if(m=t.match(/^(\d+) 个可复用缓存。(?:首次推荐 (\d+)%，可改为全算。)?$/))return m[1]+' cached reusable.'+(m[2]?' Initial '+m[2]+'%; full compute available.':'');
   if(m=t.match(/^(.+?) · (\d+) 个样本$/))return m[1]+' · '+plural(m[2],'sample');
   if(m=t.match(/^袋外平均绝对误差[\s\u3000]+(.+?)。树间标准差仅用于估计不确定性。$/))return 'OOB MAE: '+m[1]+'. Tree SD estimates uncertainty only.';
   if(m=t.match(/^(\d+) 项$/))return plural(m[1],'goal');
   if(m=t.match(/^(.+?) · 权重 (\d+)( · 硬约束)?$/))return translate(m[1])+' · Weight '+m[2]+(m[3]?' · Hard':'');
   if(m=t.match(/^自由组合 × (\d+)$/))return 'Free combo × '+m[1];
   if(m=t.match(/^可修改位点[\s\u3000]+(.+)$/))return 'Editable sites: '+(m[1]==='旧版设置'?'Legacy config':m[1].replace(/、/g,', '));
   if(m=t.match(/^锁定原子[\s\u3000]+(.+)$/))return 'Locked atoms: '+m[1].replace(/、/g,', ');
   if(m=t.match(/^本批预筛剩余 (\d+) 个$/))return m[1]+' remaining in fast-screen batch';
   if(m=t.match(/^(\d+) 个分子等待量化结果$/))return plural(m[1],'molecule')+' awaiting quantum results';
   if(m=t.match(/^自动迭代中 · (.+)$/))return 'Auto-evolving · '+translate(m[1]);
   if(m=t.match(/^(预筛所选|计算所选|生成下一代) · (\d+)$/))return ({'预筛所选':'Fast-screen selected','计算所选':'Compute selected','生成下一代':'Evolve next gen'}[m[1]])+' · '+m[2];
   if(m=t.match(/^对比 (\d+)$/))return 'Compare '+m[1];
   if(m=t.match(/^★ (\d+) 达标$/))return '★ '+plural(m[1],'hit');
   if(m=t.match(/^最高 (.+)$/))return 'Top '+m[1];
   if(m=t.match(/^全部衍生 \((\d+)\)$/))return 'All derivatives ('+m[1]+')';
   if(m=t.match(/^(.+?) · 片段分组分子$/))return translate(m[1])+' · Branch molecules';
   if(m=t.match(/^来自 (.+?) · 共 (\d+) 个分子(?: · 匹配 (\d+) 个)?$/))return 'From '+m[1]+' · '+plural(m[2],'molecule')+(m[3]?' · '+m[3]+' matched':'');
   if(m=t.match(/^共 (\d+) 个衍生分子 · 点选上方树分组或下方标签筛选$/))return plural(m[1],'derivative')+' · Click a tree branch above or filter tabs below';
   if(m=t.match(/^预测 (.+)$/))return 'Pred '+m[1];
   if(m=t.match(/^· 预测 (.+)$/))return '· Pred '+m[1];
   if(m=t.match(/^组合清单 · (\d+) 种顺序$/))return 'Combinations · '+plural(m[1],'order');
   if(m=t.match(/^第 (\d+) 代生成 (\d+) 个去重结构。一个分子可能来自多条顺序。 受所选位点、价态和硬约束影响，部分顺序可能没有产物。$/))return 'Gen '+m[1]+' generated '+plural(m[2],'unique structure')+' (one molecule may come from multiple orders). Some orders may yield none due to site, valence, or hard constraints.';
   if(m=t.match(/^最多 (\d+) 种操作顺序 · 去重后最多 (\d+) 个结构$/))return 'Up to '+plural(m[1],'order')+' · up to '+m[2]+' unique structures';
   if(m=t.match(/^最多 (\d+) 个去重结构$/))return 'Up to '+m[1]+' unique structures';
   if(m=t.match(/^已选 (\d+) 个位点 · (\d+) 项指标 · 仅生成候选$/))return plural(m[1],'site')+' · '+plural(m[2],'metric')+' · Preview candidates';
   if(m=t.match(/^(\d+) 个可改$/))return m[1]+' editable';
   if(m=t.match(/^(\d+) 个保护$/))return m[1]+' locked';
   if(m=t.match(/^(\d+) 个 · 已选 (\d+)$/))return m[1]+' total · '+m[2]+' selected';
   if(m=t.match(/^(.+?) · 剩余 (\d+) 次$/))return m[1]+' · '+m[2]+' left';
   if(m=t.match(/^(.+?) · 按供应商计费$/))return m[1]+' · Billed by provider';
   if(m=t.match(/^([A-Z][a-z]?\d+) · (取消选择|选为可修改)$/))return m[1]+' · '+(m[2]==='取消选择'?'Lock atom':'Mark editable');
   if(m=t.match(/^(.+?) 母体结构$/))return m[1]+' parent structure';
   if(m=t.match(/^母体另计 · Gaussian · (.+)$/))return 'Parent counted separately · Gaussian · '+m[1];
   if(m=t.match(/^仅终验[\s\u3000]+(.+)$/))return 'Final DFT only: '+m[1].split('、').map(translate).join(', ');
   if(m=t.match(/^xTB 仅排序 (.+?) 的改善方向。(.+)$/))return 'xTB ranks direction for '+m[1].split('、').map(translate).join(', ')+' only. '+translate(m[2]);
   if(m=t.match(/^树间标准差 (.+)$/))return 'Tree SD: '+m[1];
   if(m=t.match(/^正在本机加载模型与计算 (\d+) 个分子，首次运行可能需要约一分钟。$/))return 'Loading model locally for '+plural(m[1],'molecule')+' (first run may take ~1 min).';
   if(m=t.match(/^(M\d+) · 结构不支持$/))return m[1]+' · Unsupported structure';
   if(m=t.match(/^(M\d+)[\s\u3000]+总电荷 (.+)$/))return m[1]+' · Net charge '+m[2];
   if(m=t.match(/^(已填入对比栏中的候选。|已按预筛趋势填入候选。|本组目标需 DFT，请按结构选择。) 可编辑编号，或先将分子加入对比。$/))return ({'已填入对比栏中的候选。':'Pre-filled from comparison list.','已按预筛趋势填入候选。':'Pre-filled by fast-screen ranking.','本组目标需 DFT，请按结构选择。':'Goals require DFT; pick by structure.'}[m[1]])+' Edit IDs or add molecules to Compare first.';
   if(m=t.match(/^选择 (M\d+)$/))return 'Select '+m[1];
   if(m=t.match(/^G(\d+) (母体|第 \d+ 代)$/))return 'G'+m[1]+' '+(m[2]==='母体'?'Parent':'Gen '+m[1]);
   if(m=t.match(/^(\d+) 个(?: · ★ (\d+) 达标)?(?: · 最高 (.+))?$/))return m[1]+' mols'+(m[2]?' · ★ '+plural(m[2],'hit'):'')+(m[3]?' · Top '+m[3]:'');
   if(m=t.match(/^近景结构卡片模式 · (\d+)%$/))return '2D card view · '+m[1]+'%';
   if(m=t.match(/^细节标签模式 · (\d+)%$/))return 'Label view · '+m[1]+'%';
   if(m=t.match(/^全景鸟瞰 · (\d+) 个分子 · (\d+)%（滚轮放大可看 2D 结构）$/))return 'Overview · '+plural(m[1],'molecule')+' · '+m[2]+'% (scroll to zoom for 2D cards)';
   if(m=t.match(/^血统演化条 · (.+)$/))return 'Lineage strip · '+m[1];
   if(m=t.match(/^共 (\d+) 步进化 · 当前选中 (.+)$/))return plural(m[1],'evolution step')+' · Selected: '+m[2];
   if(m=t.match(/^(.+?) · 完整迭代树（(\d+) 个分子）$/))return m[1]+' · Full Iteration Tree ('+plural(m[2],'molecule')+')';

   if(m=t.match(/^已选文件：(.+)$/))return 'Selected file: '+m[1];
   if(m=t.match(/^已选 (\d+) 个库 · 上限按每个库分别计算/))return m[1]+' libraries selected · Limit per library · First library takes precedence for duplicates';
   if(m=t.match(/^共 ([\d,]+) 条候选 · 显示 (.+)$/))return 'Showing '+m[2]+' of '+plural(m[1],'candidate');
   if(m=t.match(/^共 ([\d,]+) 条（通过 ([\d,]+) \/ 淘汰 ([\d,]+)）$/))return m[1]+' total ('+m[2]+' passed, '+m[3]+' rejected)';
   if(m=t.match(/^(.+) · 共 ([\d,]+) 条$/))return translate(m[1])+' · '+plural(m[2],'record');
   if(m=t.match(/^化学空间概览 · 样本 (.+) 条$/))return 'Chemical space · '+plural(m[1],'sample');
   if(m=t.match(/^前 (.+) 条样本实时速览$/))return 'Preview of the first '+plural(m[1],'record');
   if(m=t.match(/^([\d,]+) 条\/秒$/))return m[1]+' records/s';
   if(m=t.match(/^([\d,]+) 条(.*)$/))return plural(m[1],'record')+translate(m[2]);
   if(m=t.match(/^进入漏斗：([\d,]+) 条分子$/))return plural(m[1],'molecule')+' screened';
   if(m=t.match(/^([\d,]+) (入选|待算)$/))return m[1]+(m[2]==='入选'?' selected':' pending');
   if(m=t.match(/^([\d,]+) 组分子 · ([\d,]+) 项指标$/))return plural(m[1],'molecule')+' · '+plural(m[2],'metric');
   if(m=t.match(/^免重算 ([\d,]+) 次$/))return plural(m[1],'calculation')+' saved';
   if(m=t.match(/^已省去 ([\d,]+) 次量化计算$/))return plural(m[1],'quantum calculation')+' saved';
   if(m=t.match(/^(.+)　·　([\d,]+) 条待算　·　(?:已选|本轮使用)(.+)$/))return m[1]+' · '+m[2]+' pending · '+translate(m[3]);
   if(m=t.match(/^已选择(.+)，点击「开始计算」提交本轮/))return translate(m[1])+' selected. Click Start calculation to submit this stage.';
   if(m=t.match(/^已复制「(.+)」的 (\d+) 层指标/))return 'Copied '+stages(m[2])+' from “'+m[1]+'”. Check the library and record limit.';
   if(m=t.match(/^(.+) · (\d+) 轮待确认$/))return m[1]+' · '+plural(m[2],'stage')+' to review';
   if(m=t.match(/^平台 (.+) · 余 (\d+) 次$/))return m[1]+' · '+plural(m[2],'credit')+' left';
   if(m=t.match(/^平台已用 (\d+) 次，剩余 (\d+) 次。/))return 'Platform credits: '+m[1]+' used, '+m[2]+' remaining. Credits do not reset daily. Personal API use is billed separately. Switch manually to use it.';
   if(m=t.match(/^(.+) · 已用 (\d+) 次，剩余 (\d+) 次。$/))return m[1]+' · '+m[2]+' credits used, '+m[3]+' remaining';
   if(m=t.match(/^已判定的分子中，「(.+)」淘汰最多，共 (.+) 个。/))return 'The largest drop was at “'+translate(m[1])+'” ('+m[2]+' rejected). Check its limits and units first.';
   if(m=t.match(/^预填「(.+)」当前待算数。$/))return 'Using the pending count for “'+translate(m[1])+'”.';
   if(m=t.match(/^(.+) · 基于当前已入选分子/))return m[1]+' · Analyze up to 10,000 selected molecules without changing the funnel.';
   if(m=t.match(/^正在设计 (.+) 的筛选指标/))return 'Choosing metrics, limits and stage order for '+m[1]+'…';
   if(m=t.match(/^已暂停 (.+) 的访问/))return 'Access suspended for '+m[1]+'. Running jobs will continue.';
   if(m=t.match(/^已恢复 (.+) 的访问/))return 'Access restored for '+m[1]+'. The existing password still works.';
   if(m=t.match(/^已为 (.+) 追加 (\d+) 核时。/))return 'Added '+m[2]+' core-hours to '+m[1]+'.';
   if(m=t.match(/^已拒绝 (.+) 的追加申请/))return 'Declined the request from '+m[1]+'.';
   if(m=t.match(/^已撤销 (.+) 的管理员 SSH/))return 'Admin SSH revoked for '+m[1]+'. Submitted results will still be retrieved.';
   if(m=t.match(/^已为 (.+) (配置|预设)管理员 SSH/))return 'Admin SSH assigned to '+m[1]+'. '+(m[2]==='配置'?'New jobs will use your HPC allocation.':'Connect and save your SSH settings first.');
   if(m=t.match(/^为 (.+) 追加的核时$/))return 'Additional core-hours for '+m[1];
   if(m=t.match(/^为 (.+) 配置管理员 SSH/))return 'Assign admin SSH to '+m[1];
   if(m=t.match(/^撤销 (.+) 的管理员 SSH/))return 'Revoke admin SSH for '+m[1];
   if(m=t.match(/^确认修改 (.+) 的共享索引？$/))return 'Update the shared index for '+m[1]+'?';
   if(m=t.match(/^(取消任务|重试取消)「(.+)」？\n(.+)$/s))return (m[1]==='取消任务'?'Cancel jobs for ':'Retry cancellation for ')+'“'+m[2]+'”?\n'+translate(m[3]);
   if(m=t.match(/^第 (\d+) 层：(.+)$/))return 'Filter '+m[1]+': '+translate(m[2]);
   if(m=t.match(/^QM9 的 (\S+) 单位应为 (.+)，请重新选择指标。$/))return 'QM9 uses '+m[2]+' for '+m[1]+'. Select the metric again.';
   if(m=t.match(/^(.+)计算进度$/))return translate(m[1])+' · Calculation progress';
   if(m=t.match(/^(.+) · 直接读取 (.+?)，无需提交计算。(.*)$/))return translate(m[1])+' · '+(m[2].endsWith('，从 Hartree 换算为 eV')?'The '+m[2].split('，')[0]+' value is read from the dataset and converted from Hartree to eV.':'Read '+translate(m[2])+' directly from the dataset.')+' No calculation required.'+(m[3]?' '+translate(m[3]):'');
   if(m=t.match(/^(.+) · 从 SMILES 计算，无需 DFT。$/))return translate(m[1])+' · Calculated from SMILES without DFT.';
   if(m=t.match(/^已收回 ([\d,]+) 条回执$/))return plural(m[1],'result')+' retrieved';
   if(m=t.match(/^SSH 上传第 (\d+) 轮任务包 \((.+) 条\)/))return 'Uploading stage '+m[1]+' over SSH ('+plural(m[2],'job')+')…';
   if(m=t.match(/^SSH 投递失败：(.+)$/))return 'SSH submission failed. '+m[1];
   if(m=t.match(/^超算任务异常或连接中断，请核查远端目录 (.+)$/))return 'HPC job or connection failed. Check the remote directory '+m[1]+'.';
   if(m=t.match(/^([\d,]+) 个 PubChem CID$/))return m[1]+' PubChem CIDs';
   if(m=t.match(/^PubChem ([\d,]+) 个 CID$/))return 'PubChem · '+m[1]+' CIDs';
   if(m=t.match(/^已选 (\d+) 个库$/))return m[1]+(m[1]==='1'?' library':' libraries')+' selected';
   if(t.includes('　'))return t.split('　').map(translate).join('  ');
   if(t.includes('\n'))return t.split('\n').map(translate).join('\n');
   // Labels may contain a middle dot themselves. Match the longest
   // known label before splitting off the unit, field name or coverage count.
   if(m=t.match(/^(\d+) 项匹配。结构与 PubChem/))return m[1]+(m[1]==='1'?' match':' matches')+'. Counts include all temperatures. Structures and PubChem CIDs may overlap. Other libraries use verified mappings only.';
   if(m=t.match(/^第\s*(\d+)\s*轮权重$/))return 'Weight for stage '+m[1];
   if(m=t.match(/^第\s*(\d+)\s*轮依赖/))return 'Stage '+m[1]+' depends on a previous metric. Place formulas and comparisons after their inputs.';
   if(m=t.match(/^计算第\s*(\d+)\s*轮\s*(.*)$/))return 'Calculate stage '+m[1]+' '+translate(m[2]);
   if(m=t.match(/^删除第\s*(\d+)\s*轮\s*(.*)$/))return 'Remove stage '+m[1]+' '+translate(m[2]);
   if(m=t.match(/^第\s*(\d+)\s*轮\s*(.*)$/))return 'Stage '+m[1]+(m[2]?' '+translate(m[2]):'');
   if(m=t.match(/^(常压沸点按|熔点按).*优先读取 CSV 的 (.+) 列/))return (m[1]==='常压沸点按'?'Use boiling points at 1 atm (760 mmHg). Exclude reduced-pressure measurements. ':'Use melting points in °C. ')+'Enter numeric values in °C in the '+m[2]+' column. For blank cells, look up measured values by structure.';
   if(m=t.match(/^(.+?)，默认仅使用已有值。$/))return translate(m[1])+'. Only existing values are used by default.';
   if(m=t.match(/^(.+?) · 已有 DFT$/))return m[1]+' · Precomputed DFT';
   if(t.includes(' · ')){
     const parts=t.split(' · '), result=[];
     for(let a=0;a<parts.length;){
       let b=parts.length;
       while(b>a+1 && !Object.hasOwn(dict,parts.slice(a,b).join(' · ')))b--;
       result.push(translate(parts.slice(a,b).join(' · ')));
       a=b;
     }
     return result.join(' · ');
   }
   const out=t.replace(/(\d+(?:\.\d+)?)\s*万条?/g,(_,n)=>Math.round(+n*10000).toLocaleString('en-US'))
    .replace(/配置第\s*(\d+)\s*层滤网/g,'Edit filter $1')
    .replace(/替换第\s*(\d+)\s*层/g,'Replace filter $1')
    .replace(/第\s*(\d+)\s*轮分子/g,'Stage $1')
    .replace(/第\s*(\d+)\s*(轮|层)/g,' Stage $1 ')
    .replace(/共 ([\d,]+) 条/g,(_,n)=>plural(n,'record'))
    .replace(pattern,k=>dict[k])
    .replace(/[\u3400-\u9fff]+/gu,k=>Object.hasOwn(dict,k)?dict[k]:k)
    .replace(/（/g,' (').replace(/）/g,')').replace(/：/g,': ').replace(/。/g,'. ').replace(/，/g,', ').replace(/；/g,'. ').replace(/[「」]/g,'"')
    .replace(/ {2,}/g,' ').replace(/ +([,.])/g,'$1').trim();
   // Preserve unknown source messages verbatim instead of displaying broken fragments.
   return han.test(out)?s:out;
 }

 let en=false;
 window.screenLabel=s=>en?translate(s):s;
 const observer=new MutationObserver(changes=>{
   for(const c of changes) {
     if(c.type==='childList')c.addedNodes.forEach(apply);
     else if(c.type==='attributes')update(c.target,c.attributeName);
     else apply(c.target);
   }
 });
 function update(node,field) {
   const text=field==='data',val=text?node.data:node.getAttribute(field);
   let record=original.get(node);
   const cached=record?.[field];
   if(cached && val===cached.output) {
     if(en)return;
     if(text)node.data=cached.input;else node.setAttribute(field,cached.input);
     delete record[field];
     return;
   }
   if(record)delete record[field];
   if(!en || !val || !han.test(val))return;
   const el=text?node.parentElement:node;
   if(!el || el.closest(avoid) || (text && el.closest('textarea')))return;
   if(text && el.matches('.signin label') && val.trim()==='账号'){
     original.set(node,{data:{input:val,output:'Username'}});
     node.data='Username';return;
   }
   if(text && el.id==='navProjectName' && !['新建筛选','新建筛选草稿','新建设计'].includes(val))return;
   if(text && el.id==='labContext' && !val.startsWith('筛选草稿 · ') && val!=='工作台')return;
   if(text && el.matches('option:not([value])'))return;
   const out=translate(val);
   if(out===val)return;
   if(!record){record={};original.set(node,record)}
   record[field]={input:val,output:out};
   if(text)node.data=out;else node.setAttribute(field,out);
 }
 function apply(root) {
   if(root.nodeType===3){update(root,'data');return}
   if(root.nodeType!==1)return;
   const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT);
   do{
     const n=walker.currentNode;
     if(n.nodeType===3)update(n,'data');
     else if(n.hasAttributes())for(const a of attrs)if(n.hasAttribute(a))update(n,a);
   }while(walker.nextNode());
 }
 function setLanguage(useEnglish) {
   observer.disconnect();
   en=useEnglish;
   document.documentElement.lang=en?'en':'zh-CN';
   button.textContent=en?'中文':'English';
   button.lang=en?'zh-CN':'en';
   button.title=button.ariaLabel=en?'切换到中文':'Switch to English';
   if(document.querySelector('.signin')){
     const root=document.querySelector('.signin');
     root.querySelectorAll('input').forEach(e=>{e.lang=en?'en':'zh-CN'});
   }
   apply(document.documentElement);
   document.dispatchEvent(new Event('molscreen-language'));
   if(en)observer.observe(document.documentElement,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:attrs});
 }
 button.onclick=()=>{
   setLanguage(!en);
   try{localStorage.setItem(key,en?'en':'zh')}catch{}
 };
 const css=document.createElement('style');
 css.textContent="/* Localized layout for the sign-in header and longer scientific labels. */\n.signin header #languageSwitch {width:auto; margin:0; padding:7px 16px; min-width:74px; color:#086e69}\n.signin header:after {margin-left:auto; margin-right:12px}\nhtml:lang(en) .signin header:after {content:\"High-throughput molecular screening\"; letter-spacing:0}\nhtml:lang(en) .hero8 h1 {font-size:clamp(24px,2.55vw,36px); line-height:1.18; letter-spacing:-.035em}\nhtml:lang(en) .hero8 p {font-size:14px;line-height:1.55;max-width:min(22em,61%)}\nhtml:lang(en) .hero8 svg {width:41%;right:1%}\nhtml:lang(en) .domains8 h3 {line-height:1.22;overflow-wrap:normal;hyphens:auto}\nhtml:lang(en) .domains8 article p {line-height:1.45}\nhtml:lang(en) .signin section h2 {font-size:20px}\nhtml:lang(en) .stage-progress-head {flex-wrap:wrap;row-gap:4px}\nhtml:lang(en) .stage-progress-head strong {overflow-wrap:normal}\nhtml:lang(en) .gate-editor {width:min(420px,calc(100vw - 32px))}\nhtml:lang(en) .gate-editor-head {flex-wrap:wrap;gap:5px}\nhtml:lang(en) .gate-editor-head button {white-space:nowrap}\nhtml:lang(en) .stage-line .gate-title {white-space:normal;line-height:1.3;overflow-wrap:break-word}\nhtml:lang(en) .gate-main .method-tag {white-space:normal;line-height:1.3;overflow-wrap:break-word;max-width:100%}\nhtml:lang(en) .mol-card-top {flex-wrap:wrap}\nhtml:lang(en) #spoutMolStrip .mol-id {white-space:normal;overflow-wrap:anywhere}\nhtml:lang(en) #labText {font-family:inherit;line-height:1.45}\nhtml:lang(en) .glass-nav .nav-right {gap:5px}\nhtml:lang(en) .glass-nav .nav-status-btn {white-space:nowrap}\nhtml:lang(en) #labExamples button {text-align:left;line-height:1.28}\nhtml:lang(en) #labExamples b {white-space:normal}\nhtml:lang(en) .atlasList button {word-break:normal;overflow-wrap:break-word}\n@media(min-width:1210px) and (max-width:1490px) {\n html:lang(en) body.with-assistant .glass-nav {grid-template-columns:minmax(0,1fr) auto; border-radius:22px; gap:4px}\n html:lang(en) body.with-assistant .capsule-tabs {grid-row:2;grid-column:1/-1;justify-self:center}\n html:lang(en) body.with-assistant .gate-editor {top:124px; max-height:calc(100dvh - 150px)}\n}\n@media(min-width:741px) and (max-width:950px) {\n html:lang(en) .hero8 svg {width:36%;right:-7%;top:52%}\n html:lang(en) .hero8 p {max-width:75%}\n html:lang(en) .hero8 h1 {font-size:22px}\n}\n@media(max-width:740px) {\n html:lang(en) .hero8 h1 {font-size:clamp(17px,5.4vw,24px);margin:6px 0 0}\n html:lang(en) .hero8 small {font-size:9px;letter-spacing:.1em}\n html:lang(en) .hero8 svg {width:36%;right:1%}\n html:lang(en) .fields8 small {display:none}\n html:lang(en) .domains8 h3 {font-size:14px}\n html:lang(en) .gate-editor {max-height:65dvh}\n html:lang(en) .gate-editor-head {align-items:center}\n html:lang(en) .stage-line .gate-main {min-width:0}\n html:lang(en) #labOpen {font-size:12px;padding:8px 12px}\n}\n@media(max-width:580px) {\n html:lang(en) .stage-line .gate-title {font-size:12px}\n html:lang(en) .glass-nav .capsule-tabs {width:100%; justify-content:center}\n html:lang(en) .glass-nav .tab-item {flex:1 1 auto;min-width:0;white-space:nowrap; padding-inline:3px;font-size:clamp(10px,3.05vw,12px)}\n}\n@media(max-width:360px) {\n html:lang(en) .domains8 {grid-template-columns:1fr}\n html:lang(en) .glass-nav {width:calc(100% - 12px)}\n}\nhtml:lang(en) #lab #labExamples {margin:8px 0 10px;gap:6px}\nhtml:lang(en) #lab #labExamples button {padding:7px 10px}\nhtml:lang(en) #lab #labExamples small {font-size:11.5px;line-height:1.3}\nhtml:lang(en) #lab #labText {min-height:90px;height:96px}\nhtml:lang(en) #lab #labExamples b {font-size:13px}\nhtml:lang(en) #lab #labTools button {padding:4px 6px}\n@media(min-width:1210px) and (max-width:1490px){\n html:lang(en) body.with-assistant .glass-nav {grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); border-radius:999px;gap:7px}\n html:lang(en) body.with-assistant .capsule-tabs {grid-column:2;grid-row:1}\n html:lang(en) body.with-assistant .tab-item {font-size:13px;padding-inline:8px}\n html:lang(en) body.with-assistant .brand-name {font-size:16px}\n html:lang(en) body.with-assistant .nav-status-btn {padding-inline:7px}\n html:lang(en) body.with-assistant .gate-editor {top:74px;max-height:calc(100dvh - 92px)}\n}\n@media(min-width:1210px) and (max-width:1330px){\n html:lang(en) body.with-assistant .nav-divider, html:lang(en) body.with-assistant .cur-project-label {display:none}\n}\nhtml:lang(en) .nav-right #labOpen{position:static;flex:none;gap:0;box-shadow:none;font-size:0;padding:7px;border-radius:50%;width:32px;height:32px}\nhtml:lang(en) .nav-right #labOpen svg{width:18px;height:18px}\nhtml:lang(en) .gate-editor {scroll-margin-block:108px 12px}\nhtml:lang(en) .gate-editor-head {position:sticky;top:-12px;z-index:2;background:var(--bg-surface);padding-block:8px}\n";
 document.head.append(css);
 let pref;
 try{pref=localStorage.getItem(key)}catch{}
 setLanguage(pref==='en');
 button.hidden=false;
})();
