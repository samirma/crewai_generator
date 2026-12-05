FROM ubuntu:26.04

# Set working directory
WORKDIR /workspace

# Prevent interactive prompts during package installation
ENV DEBIAN_FRONTEND=noninteractive

# 1. Install system dependencies.
# Ubuntu 26.04 only ships Python 3.14, which crewai (<3.14) does not support yet,
# so Python itself comes from uv in step 2 instead of apt.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    telnet \
    nmap \
    libpango-1.0-0 libpangoft2-1.0-0 libpangocairo-1.0-0 libcairo2 libgdk-pixbuf-2.0-0 \
    git \
    build-essential \
    npm \
    vim \
    wget \
    curl \
    sqlite3 \
    pandoc texlive-xetex \
    avahi-daemon \
    avahi-utils \
    ghostscript \
    libsqlite3-dev && \
    rm -rf /var/lib/apt/lists/*

RUN npm install @pinkpixel/web-scout-mcp@1.5.8 @wong2/mcp-cli@2.0.0 @modelcontextprotocol/server-brave-search@0.6.2

# 2. Install uv and a uv-managed CPython 3.13.
# UV_PYTHON_INSTALL_DIR stays set at runtime, so `uv run` in the generated project
# (requires-python <3.14) finds this interpreter instead of downloading one per run.
COPY --from=ghcr.io/astral-sh/uv:0.13.13 /uv /uvx /usr/local/bin/
ENV UV_PYTHON_INSTALL_DIR=/opt/uv-python
RUN uv python install 3.13.18

# 3. Create a virtual environment
# Using /opt/ is a standard practice for self-contained application software
ENV VENV_PATH=/opt/venv
RUN uv venv --python 3.13.18 --seed $VENV_PATH

# 4. Set the PATH to use the venv's binaries first.
# This is the key step that makes the venv "active" for all subsequent commands.
ENV PATH="$VENV_PATH/bin:$PATH"

# 5. Upgrade pip and install packages into the virtual environment
# We can now use `python` and `pip` directly, and they will point to the venv's versions.
# mcp stays on 1.x and fastmcp on 3.x: crewai 1.15.50 requires mcp<2 (fastmcp 4 needs mcp>=2).
# crewai >= 1.15.42 made chromadb optional; the [chromadb] extra keeps the ONNX embedder working.
RUN python -m pip install pip==26.3 && \
    python -m pip install --no-cache-dir \
    uv==0.13.13 \
    mcp==1.30.0 \
    zeroconf==0.154.0 \
    fastmcp==3.4.13 \
    pypandoc==1.17 \
    "crewai[chromadb,google-genai,tools]==1.15.50" \
    "crewai-tools[mcp]==1.15.50" \
    chromadb==1.5.9 \
    ollama==0.6.5 \
    pymupdf==2.2 \
    odfpy==1.4.1 \
    pandas==3.1.2 \
    textblob==0.20.1 \
    jupyterlab==4.6.7 \
    pypdf==7.2.0 \
    weasyprint==70.0 \
    reportlab==5.1.3 \
    streamlit==1.68.0 \
    langchain-community==0.4.2 \
    duckduckgo-search==8.1.1 \
    ddgs==9.16.1

# The container is now configured to use the venv's python by default.
# The CMD below is just an example. The command you provide in `docker run` will
# automatically use the python from the virtual environment.
# CMD ["python", "script_to_run.py"]
