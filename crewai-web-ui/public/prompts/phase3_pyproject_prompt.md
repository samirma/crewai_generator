
You will be provided with one or more Python code files. Your task is to analyze these files and generate the content for a single `pyproject.toml` file that defines the project's dependencies and scripts.

Objective: Analyze the provided Python code to identify all imported libraries and create a `pyproject.toml` file with the correct dependencies and entry points.

Input: One or more blocks of Python code, each prefixed with its file path (e.g., `File: src/crewai_project/main.py`). The provided files include the project's `crew.py`, `main.py`, and any custom tool files.

Analysis:

1.  **Dependency Scanning**: Scan all `import` and `from ... import ...` statements in the Python code.
2.  **Package Mapping**: Identify the PyPI package for each import.
    *   Example: `from crewai_tools import SerperDevTool` -> dependency is `crewai-tools`.
    *   Example: `from dotenv import load_dotenv` -> dependency is `python-dotenv`.
    *   Example: `from duckduckgo_search import DDGS` -> dependency is `duckduckgo-search`.
3.  **Ignore Standard Libraries**: Do NOT include standard Python libraries (e.g., `os`, `sys`, `json`, `datetime`, `subprocess`, `typing`).
4.  **Project Name Inference**: Look at the file path of `main.py`. The parent directory of `main.py` is usually the python package name.
    *   Example: if file is `src/my_awesome_crew/main.py`, the package name is `my_awesome_crew`.
    *   Use this name for the `[project.scripts]` entries (e.g., `my_awesome_crew.main:run`).

Content Generation:

The generated file MUST be a valid `pyproject.toml`.

It must include the `[project]` section with standard metadata.

The `dependencies` array inside `[project]` must include:

**Mandatory Dependencies** (Must always be present):
*   "crewai[chromadb,google-genai,tools]==1.15.50"
*   "crewai-tools[mcp]==1.15.50"
*   "python-dotenv"
*   "fastmcp>=3.4.13,<4"
*   "mcp-server-time==2026.10.10"
*   "litellm>=1.80.9"
*   "zeroconf"
*   "ollama"
*   "streamlit"
*   "pypandoc"

Copy these pins exactly. Do NOT add, loosen or re-pin `mcp`, `fastmcp`, `mcp-server-time` or `chromadb`: crewai 1.15.50 requires `mcp<2`, while fastmcp 4.x and mcp-server-time 2026.10.19+ require `mcp>=2`; `chromadb` already comes from the `crewai[chromadb]` extra.

**Extra Dependencies**:
*   You should evaluate the imports and identify any other and only the external python libraries you need to run the code.

Formatting:
Everything in the reference `pyproject.toml` below except the `dependencies` array MUST be reproduced byte-identical — the `[project.scripts]` entries, the project `name`, and the `[build-system]` section are load-bearing for the runtime.

CRITICAL OUTPUT FORMAT: Your entire response must be ONLY the raw TOML content of `pyproject.toml` — no markdown fences, no explanations, no text before or after. The response is written to disk verbatim.

Reference `pyproject.toml` content the dependencies should be the only one updated:

```toml
[project]
name = "crewai_generated"
version = "0.1.0"
description = "crewai_generated using crewAI"
authors = [{ name = "Your Name", email = "you@example.com" }]
requires-python = ">=3.10,<3.14"
dependencies = [
]

[project.scripts]
crewai_generated = "crewai_generated.main:run"
run_crew = "crewai_generated.main:run"
train = "crewai_generated.main:train"
replay = "crewai_generated.main:replay"
test = "crewai_generated.main:test"
run_streamlit = "crewai_generated.main:run_streamlit"

[build-system]
requires = ["hatchling"]
build-backend = "hatchling.build"

[tool.crewai]
type = "crew"
```