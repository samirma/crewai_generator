FROM ubuntu:24.04

# Set working directory
WORKDIR /workspace

# Prevent interactive prompts during package installation
ENV DEBIAN_FRONTEND=noninteractive

# 1. Install system dependencies including python, pip, and the venv module
RUN apt-get update && apt-get install -y --no-install-recommends \
    telnet \
    nmap \
    libpango-1.0-0 libpangoft2-1.0-0 libpangocairo-1.0-0 libcairo2 libgdk-pixbuf2.0-0  pandoc \
    python3.12 \
    python3-pip \
    python3-dev \
    python3.12-venv \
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
    ghostscript  \
    libsqlite3-dev && \
    rm -rf /var/lib/apt/lists/*

RUN npm install @pinkpixel/web-scout-mcp@1.5.8 @wong2/mcp-cli@2.0.0 @modelcontextprotocol/server-brave-search@0.6.2

# 2. Create a virtual environment
# Using /opt/ is a standard practice for self-contained application software
ENV VENV_PATH=/opt/venv
RUN python3 -m venv $VENV_PATH

# 3. Set the PATH to use the venv's binaries first.
# This is the key step that makes the venv "active" for all subsequent commands.
ENV PATH="$VENV_PATH/bin:$PATH"

# 4. Upgrade pip and install packages into the virtual environment
# We can now use `python` and `pip` directly, and they will point to the venv's versions.
RUN python -m pip install pip==26.3 && \
    python -m pip install --no-cache-dir \
    uv==0.13.8 \
    mcp==1.30.0 \
    zeroconf==0.154.0 \
    fastmcp==3.4.11 \
    pypandoc==1.17 \
    "crewai[google-genai,tools]==1.15.41" \
    "crewai-tools[mcp]==1.15.41" \
    chromadb==1.5.9 \
    ollama==0.6.3 \
    pymupdf==2.1 \
    odfpy==1.4.1 \
    pandas==3.1.1 \
    textblob==0.20.1 \
    jupyterlab==4.6.6 \
    pypdf==7.0.1 \
    weasyprint==70.0 \
    reportlab==5.1.0 \
    streamlit==1.67.0 \
    langchain-community==0.4.2 \
    duckduckgo-search==8.1.1 \
    ddgs==9.16.1

# The container is now configured to use the venv's python by default.
# The CMD below is just an example. The command you provide in `docker run` will
# automatically use the python from the virtual environment.
# CMD ["python", "script_to_run.py"]

