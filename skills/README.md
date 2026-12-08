# Installing `install-lean-workflow.bat`

This guide explains how to run [install-lean-workflow.bat](install-lean-workflow.bat) on Windows to set up OpenCode with GSD, universal skills (`lean-loop`, `graphify`, `grilling`, `caveman`, ECC skills), and the `graphify` Python virtual environment.

---

## Prerequisites

Make sure the following tools are installed on Windows before running the script:

- **PowerShell** (built into Windows; used automatically by the script for logging and payload extraction)
- **Node.js & `npx`**
- **Git**
- **`uv`** — Python package/venv manager ([installation docs](https://docs.astral.sh/uv/getting-started/installation/)).  
  The script checks `PATH` and common install locations (`%LOCALAPPDATA%\Programs\uv\uv.exe`, `%USERPROFILE%\.local\bin\uv.exe`, `%USERPROFILE%\.cargo\bin\uv.exe`, `%USERPROFILE%\scoop\shims\uv.exe`, WinGet links, and Python `Scripts\uv.exe`).

---

## How to Install

1. Open **Command Prompt (`cmd`)** or **PowerShell** in the repository root (`paylink/`).
2. Run the batch file:

   **Command Prompt:**
   ```cmd
   skills\install-lean-workflow.bat
   ```

   **PowerShell:**
   ```powershell
   .\skills\install-lean-workflow.bat
   ```

   *(You can also double-click `skills\install-lean-workflow.bat` in File Explorer.)*

3. Wait for all 7 stages and the final verification checks to complete. When finished, the script prints:
   ```text
   DONE. Restart OpenCode.
   Log: %TEMP%\opencode\install-lean-workflow.log
   ```
4. **Restart OpenCode** so the updated configuration, skills, and `/lean-loop` command take effect.
5. *(Optional)* If the script warns `add %USERPROFILE%\.local\bin to PATH to run the graphify command directly`, add `%USERPROFILE%\.local\bin` to your User `PATH` environment variable.

---

## What the Script Does

1. **Extracts embedded files** (`graphifyy-requirements.txt`, Python patchers, `lean-loop` templates, and `AGENTS.md` snippet) into `%TEMP%\opencode\lean-embedded`.
2. **Creates a backup** of your existing OpenCode `skills`, `commands`, `opencode.json`, and `%USERPROFILE%\.agents\skills` in `%TEMP%\opencode\lean-workflow-backup-<timestamp>`.
3. **Installs GSD (`@opengsd/gsd-core@1.23.0`)** via `npx` and copies its payload into `%USERPROFILE%\.config\opencode`.
4. **Removes conflicting `oh-my-opencode-slim` workflow skills** (`clonedeps`, `codemap`, `deepwork`, `reflect`, `simplify`, `verification-planning`, `worktrees`).
5. **Installs universal skills** into `%USERPROFILE%\.agents\skills` (`agentic-engineering`, `caveman`, `change-impact`, `compress`, `ecc-conventions`, `find-skills`, `graphify`, `grilling`, `search-first`, `security-review`, `strategic-compact`, `tdd-workflow`, `verification-loop`).
6. **Creates a Python 3.13 venv** via `uv` at `%USERPROFILE%\.config\opencode\venvs\graphifyy`, installs `graphifyy==0.9.120` and its dependencies, and creates `%USERPROFILE%\.local\bin\graphify.cmd`.
7. **Configures `lean-loop` & OpenCode**: patches `graphify` to use the venv Python, sets `opencode/autoinvoke: false` on heavy skills, writes `lean-loop` and `/lean-loop`, updates `opencode.json`, appends the global communication mode to `%USERPROFILE%\.config\opencode\AGENTS.md`, and runs verification checks.

---

## Optional Environment Variables

Set any of these before running the script to customize paths or behavior:

| Variable | Default | Purpose |
|---|---|---|
| `OPENCODE_CONFIG_DIR` | `%USERPROFILE%\.config\opencode` | Target OpenCode config directory |
| `GSD_CONFIG_HOME` | `%USERPROFILE%\.config\opencode-gsd` | Staging directory for GSD install |
| `GSD_VERSION` | `1.23.0` | `@opengsd/gsd-core` version to install |
| `SKILLS_PKG` | `skills@latest` | Skills CLI package used with `npx` |
| `LEAN_WORKFLOW_OFFLINE` | *(unset)* | Set to `1` to skip `npx` network installs and reuse existing/backup copies |
| `LEAN_WORKFLOW_LOG` | `%TEMP%\opencode\install-lean-workflow.log` | Output log file path |
| `LEAN_WORKFLOW_BACKUP` | `%TEMP%\opencode\lean-workflow-backup-<timestamp>` | Backup directory path |

---

## Troubleshooting

- **Check the log:** `%TEMP%\opencode\install-lean-workflow.log` contains full `stdout` and `stderr` from the run.
- **Missing `uv`, `node`, `npx`, or `git`:** Install the missing tool, open a new terminal so `PATH` refreshes, and re-run `skills\install-lean-workflow.bat`.
- **Restore previous config:** Copy files back from the `Backup:` folder printed at the start of the run.
