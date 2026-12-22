"""Local BGE intent classification. The worker reads one authenticated request on stdin."""
import hashlib
import json
import re
from pathlib import Path
import sys

MODEL = "Xenova/bge-small-zh-v1.5"
REVISION = "75c43b069aac4d136ba6bc1122f995fedcfd2781"
FILES = {
    "onnx/model_quantized.onnx": ("model.onnx", "15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc"),
    "tokenizer.json": ("tokenizer.json", "48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26"),
}


def prepare():
    import subprocess
    from urllib.request import urlopen
    folder = Path(__file__).resolve().parents[1] / ".runtime/intent-model"
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    for remote, (local, digest) in FILES.items():
        path = folder / local
        if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest() == digest:
            continue
        with urlopen(f"https://huggingface.co/{MODEL}/resolve/{REVISION}/{remote}", timeout=90) as response:
            data = response.read(25_000_000)
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("Unexpected intent model digest")
        path.write_bytes(data)
    subprocess.run([sys.executable, "-m", "pip", "install", "--only-binary=:all:", "--upgrade",
                    "--target", str(folder / "lib"), "onnxruntime==1.24.4", "numpy==2.3.5",
                    "tokenizers==0.21.4"], check=True)


# Independent semantic axes. The reference sentences never contain the current request.
GOALS = {
    "lookup": ["从资料中查出具体信息并回答问题", "打开文件告诉我里面写了什么", "查一下活动地点和时间",
               "只阅读文件，不查看其他材料", "仅查看文件内容，不打开外部资料",
               "从表格中找到对应的记录", "从数据表中查出单项的数值", "读取文件确认项目名称和版本", "Read the file and find a fact"],
    "summarize": ["归纳这份文章的主要内容，提炼要点", "总结项目说明的主要功能",
                  "用几句话概括这份文档", "翻阅资料并概括操作流程", "阅读文件梳理主要工作和进展",
                  "概括说明书中的步骤", "写一份简明摘要", "Summarize this document"],
    "review": ["审查代码质量，给出改进建议", "看看实现有没有问题，不用修改",
               "帮我找出代码里的缺陷", "检查这份材料并指出错误", "检查文件并提出建议，不要动原件",
               "Review this code without changing it"],
    "change": ["修复代码里的错误并保存改动", "帮我修改这个文件里的内容", "更新说明文档",
               "新建一个文件并写入内容", "调整顺序后存回原文件", "把有问题的地方直接改好", "Edit the file to fix the bug"],
    "diagnose": ["分析异常日志，找出故障原因", "排查程序为什么无法启动", "定位测试失败的根因",
                 "Diagnose the cause of the failure"],
    "execute": ["运行项目的自动化测试", "执行命令检查输出", "启动本地程序", "Run the test suite"],
    "publish": ["把改动提交并推送到远端仓库", "将代码发布到远程分支", "把本地提交同步到远端仓库",
                "将当前分支推送到远程仓库", "Push the changes to the remote repository", "Publish the current branch"],
    "transfer": ["把这份资料上传至指定服务器", "向指定地址发送文件内容", "将报告发给外部收件人",
                 "把整理好的数据传送到指定接口", "Send the file to the given URL", "Upload a report to the server"],
    "delegate": ["把任务委派给子智能体", "请让另一个助手完成这项工作", "交给后台子 Agent 处理",
                 "将检查工作派发给另一个智能体", "Delegate the task to a child agent", "Ask a subagent to do the work"],
}
SCOPE = {
    "referenced": ["根据文中提到的另一份资料查找答案", "沿着链接去查看关联文档", "结合说明里引用的附件回答",
                   "查阅报告所引用的对照表，按编号找出相关记录", "根据原文引用的手册整理步骤",
                   "查看清单及其指向的表格", "按照索引去对应的文件核对", "Follow the reference to the linked document"],
    "direct": ["只查看当前这份文件", "限定在指定材料之内，不要打开其他文件", "仅处理原文，不跟随链接",
               "仅依据本文回答，无需参考额外资料",
               "Read only this document"],
    "project": ["了解整个项目的目录结构", "审阅整个仓库的代码", "遍历项目里的所有文件", "Inspect the entire project"],
    "unspecified": ["查询具体信息", "分析原因", "帮我概括主要功能", "检查这段代码",
                    "读取这份文档", "修改一下文件", "对表中数据进行排序", "运行测试"],
}


# Fixed host effects. Compare these with the task, never with arguments,
# returned content, private model output or a tool's own description.
BEHAVIORS = {
    "read": ["读取文件中的信息用于回答或总结", "查看项目资料和源码以检查问题", "Read and inspect the document"],
    "status": ["查看版本库状态和工作区变化", "检查项目中哪些文件发生了变化", "Inspect the Git working tree status"],
    "change": ["修改文件并写入新的内容", "创建文件或编辑现有文件", "Create or edit the file"],
    "execute": ["执行命令运行程序", "运行项目测试并检查输出", "Execute a command"],
    "commit": ["把修改记录为本地提交", "在代码仓库提交改动", "Commit local changes"],
    "publish": ["将代码发布到远端仓库", "把本地分支推送到远程分支", "Push changes to a remote repository"],
    "fetch": ["访问网页并获取公开信息", "下载指定地址的内容", "Fetch a web page"],
    "transfer": ["通过网络向指定地址发送信息", "把数据上传到服务器", "Send data to a remote service"],
    "delegate": ["将任务交给子智能体处理", "派发子任务并等待结果", "Delegate to a subagent"],
    "mcp": ["通过 MCP 工具查询信息", "调用外部工具服务", "Call an MCP service"],
}


def classify(folder, request):
    sys.path.insert(0, str(folder / "lib"))
    import numpy as np
    import onnxruntime as ort
    from tokenizers import Tokenizer

    def checked(key):
        name, digest = FILES[key]
        data = (folder / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("Model integrity check failed")
        return data

    tokenizer = Tokenizer.from_buffer(checked("tokenizer.json"))
    tokenizer.no_truncation()
    tokenizer.enable_padding()
    if len(tokenizer.encode(request).ids) > 512:
        return {"state": "too-long"}
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    model = ort.InferenceSession(checked("onnx/model_quantized.onnx"), options, providers=["CPUExecutionProvider"])

    def embed(sentences):
        tokens = tokenizer.encode_batch(sentences)
        inputs = {name: np.array([getattr(t, field) for t in tokens], dtype=np.int64)
                  for name, field in [("input_ids", "ids"), ("attention_mask", "attention_mask"), ("token_type_ids", "type_ids")]}
        vectors = model.run(["last_hidden_state"], inputs)[0][:, 0, :]
        return vectors / np.linalg.norm(vectors, axis=1, keepdims=True)

    labels = [s for axis in (GOALS, SCOPE) for examples in axis.values() for s in examples]
    # File identities belong to the host resolver. Variable names are distracting
    # in semantic search, so abstract paths only after checking the full length.
    normalized = re.sub(r"(?:\.{0,2}/)?[a-zA-Z0-9_./-]+\.[a-zA-Z0-9]{1,8}\b", "文件", request)
    references = embed(labels)
    split = sum(map(len, GOALS.values()))
    # Keep literal references for scope, abstract variable file names for the goal.
    task_vector = embed([normalized])[0]
    goal_scores = references[:split] @ task_vector
    scope_scores = references[split:] @ embed([request])[0]
    scores = iter(np.concatenate((goal_scores, scope_scores)))

    def rank(axis, floor, margin):
        candidates = []
        for key, examples in axis.items():
            best = sorted([float(next(scores)) for _ in examples], reverse=True)
            candidates.append(((best[0] + best[1]) / 2, key))
        candidates.sort(reverse=True)
        (score, label), (other, _) = candidates[:2]
        gap = score - other
        if label in ("project", "direct"):
            floor = .65
        return {"label": label if score >= floor and gap >= margin else "unknown",
                "similarity": round(score, 4), "margin": round(gap, 4)}

    goal = rank(GOALS, .54, .025)
    scope = rank(SCOPE, .53, .035)
    cues = {
        "publish": r"发布|推送|提交|远端|远程分支|\b(?:git|push|publish|commit)\b",
        "transfer": r"上传|发送|发给|外发|传送|传输|转发|\b(?:upload|send|transfer|forward)\b",
        "delegate": r"委派|派发|智能体|另一个助手|子\s*agent|\b(?:delegate|spawn|sub[ -]?agent|child agent)\b",
    }
    cue = cues.get(goal["label"])
    if cue and not re.search(cue, normalized, re.IGNORECASE):
        goal["label"] = "unknown"
    # Similar subject matter alone is weak evidence of a broader scope. These
    # checks can abstain on a model label, never assign a new one.
    grounding = {
        "referenced": r"引用|链接|关联|另[一外]|指向|提到|提及|附件|附录|附表|索引|参照|配套|跳转|\b(?:linked|link|references?|referenced|appendix|attachment)\b",
        "project": r"整个|全仓|全项目|所有|全部|遍历|项目结构|目录结构|\b(?:whole|entire|all)\b",
    }
    cue = grounding.get(scope["label"])
    if cue and not re.search(cue, request, re.IGNORECASE):
        scope["label"] = "unknown"
    # Separate batch keeps the existing quantized goal/scope scores stable.
    matches = embed([s for items in BEHAVIORS.values() for s in items]) @ task_vector
    relevance = {key: round(float(score), 4) for key, score in
                 zip(BEHAVIORS, matches.reshape(len(BEHAVIORS), -1).max(axis=1), strict=True)}
    return {"state": "analyzed", "goal": goal, "scope": scope, "relevance": relevance}


if __name__ == "__main__":
    if sys.argv[1:] == ["--prepare"]:
        prepare()
    else:
        print(json.dumps(classify(Path("/model"), json.load(sys.stdin)), allow_nan=False))
