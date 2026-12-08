#!/bin/bash
# Pre-fetch the large downloads of one candidate into a cache folder that run.py mounts at ~/.cache.
# Used for the 2026-12-03 Claude reruns: Hugging Face and PyPI ran at ~0.4-0.7 MB/s from this machine, so the
# 20-minute setup limit measured the network, not the agent. Nothing is installed into the image: the agent still
# installs the tool itself; only the download caches (pip, uv, model folders) are warm.
#   docker run --rm -v CACHE:/home/runner/.cache -v ops/pdf-runs/prefetch.sh:/prefetch.sh:ro \
#     --entrypoint bash pdfrun:claude /prefetch.sh OWNER/REPO
set -euxo pipefail
repo=$1
git clone -q --depth 1 "https://github.com/$repo.git" /tmp/src
case "$repo" in
  SylphxAI/anymd)
    npm config set prefix ~/.local
    npm install -g @sylphx/anymd@8.5.19
    ~/.local/bin/anymd setup ocr </dev/null
    ;;
  NameetP/pdfmux)
    # both install routes the agents used: uv (Codex) and pipx/pip (Claude)
    uv tool install --python /usr/bin/python3.11 '/tmp/src[serve,ocr,tables,marker]' --torch-backend cpu
    uv tool uninstall pdfmux
    pipx install --python python3.11 '/tmp/src[serve,ocr,tables,opendataloader,watch]'
    ~/.local/share/pipx/venvs/pdfmux/bin/docling-tools models download layout tableformer code_formula rapidocr \
      || ~/.local/pipx/venvs/pdfmux/bin/docling-tools models download layout tableformer code_formula rapidocr
    pipx uninstall pdfmux
    ;;
  xberg-io/xberg)
    d=$(mktemp -d)
    curl -fsSL -o "$d/cli.tar.gz" https://github.com/xberg-io/xberg/releases/download/v1.5.5/xberg-cli-aarch64-unknown-linux-musl.tar.gz
    tar -xzf "$d/cli.tar.gz" -C "$d"
    x=$(find "$d" -type f -name xberg -perm -u+x | head -1)
    "$x" cache warm --help || true
    XBERG_MODEL_DOWNLOAD_TIMEOUT_SECS=3600 "$x" cache warm --all-table-models --layout-model pp_doc_layout_v3 \
      --tessdata-languages eng,osd,deu,fra,spa --tessdata-model fast,best
    ;;
esac
du -sh ~/.cache/* || true
echo PREFETCH DONE "$repo"
