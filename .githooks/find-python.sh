# Shared by the hooks: sets $python to a working interpreter.
# Looks for .venv-local in this checkout, then in the main checkout (worktrees have none), then on PATH.
# On Windows python3 may be the Microsoft Store stub: it exists but does not run, so every candidate is tried.
common=$(cd "$(git rev-parse --git-common-dir)/.." && pwd)
python=
for dir in "$root" "$common"; do
    for candidate in "$dir/.venv-local/Scripts/python.exe" "$dir/.venv-local/bin/python"; do
        if [ -z "$python" ] && [ -x "$candidate" ]; then python=$candidate; fi
    done
done
for candidate in python3 python; do
    if [ -z "$python" ] && "$candidate" -c '' >/dev/null 2>&1; then python=$candidate; fi
done
if [ -z "$python" ]; then
    echo "git hook: no working Python found (.venv-local, python3, python)" >&2
    exit 1
fi
