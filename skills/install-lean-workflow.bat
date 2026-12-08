@echo off
setlocal EnableExtensions
set "LEAN_BAT=%~f0"

rem ---- self-tee wrapper: re-enter once under PowerShell so stdout+stderr hit the log ----
if "%LEAN_WRAPPED%"=="1" goto :main
set "LEAN_WRAPPED=1"
if not defined LEAN_WORKFLOW_LOG set "LEAN_WORKFLOW_LOG=%TEMP%\opencode\install-lean-workflow.log"
for %%P in ("%LEAN_WORKFLOW_LOG%") do mkdir "%%~dpP" >nul 2>&1
powershell -NoProfile -Command "& { & $env:LEAN_BAT 2>&1 | ForEach-Object { [string]$_ } | Tee-Object -FilePath $env:LEAN_WORKFLOW_LOG -Append; exit $LASTEXITCODE }"
set "LEAN_RC=%ERRORLEVEL%"
endlocal & exit /b %LEAN_RC%

:main
set "HOME_DIR=%USERPROFILE%"
set "OC_CONFIG=%OPENCODE_CONFIG_DIR%"
if not defined OC_CONFIG set "OC_CONFIG=%HOME_DIR%\.config\opencode"
set "GSD_HOME=%GSD_CONFIG_HOME%"
if not defined GSD_CONFIG_HOME set "GSD_HOME=%HOME_DIR%\.config\opencode-gsd"
set "UNIVERSAL_SKILLS=%HOME_DIR%\.agents\skills"
set "VENV=%OC_CONFIG%\venvs\graphifyy"
set "REQS=%OC_CONFIG%\venvs\graphifyy-requirements.txt"
set "PY=%VENV%\Scripts\python.exe"
set "LOCAL_BIN=%HOME_DIR%\.local\bin"
if not defined GSD_VERSION set "GSD_VERSION=1.23.0"
if not defined SKILLS_PKG set "SKILLS_PKG=skills@latest"
if not defined LEAN_WORKFLOW_LOG set "LEAN_WORKFLOW_LOG=%TEMP%\opencode\install-lean-workflow.log"
set "LEAN_TMP=%TEMP%\opencode\lean-embedded"
set DISABLE_TELEMETRY=1
mkdir "%LEAN_TMP%" >nul 2>&1

call :section Extract embedded payload
powershell -NoProfile -Command "$t=[IO.File]::ReadAllText($env:LEAN_BAT); $r=[regex]::Matches($t,'(?ms)^@@FILE@([^@\r\n]+)@@[ \t]*\r?\n(.*?)^@@END@@'); foreach($m in $r){ $p=Join-Path $env:LEAN_TMP $m.Groups[1].Value.Trim(); [IO.File]::WriteAllText($p,$m.Groups[2].Value.TrimEnd(),[Text.UTF8Encoding]::new($false)) }; exit 0"
if errorlevel 1 call :die "embedded payload extraction failed" || exit /b 1
for %%F in (graphifyy-requirements.txt package.json patch_graphify.py patch_frontmatter.py write_lean_loop.py patch_opencode_json.py lean-loop.template.md lean-loop-command.md agents-append.md) do (
  if not exist "%LEAN_TMP%\%%F" call :die "missing embedded file: %%F" || exit /b 1
)

call :need node || exit /b 1
call :need npx || exit /b 1
call :resolve_uv || exit /b 1
call :need git || exit /b 1

call :section Backup
for /f "delims=" %%I in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmmss"') do set "STAMP=%%I"
set "BK=%LEAN_WORKFLOW_BACKUP%"
if not defined BK set "BK=%TEMP%\opencode\lean-workflow-backup-%STAMP%"
mkdir "%BK%" >nul 2>&1
if exist "%OC_CONFIG%\skills" xcopy /E /I /H /Y "%OC_CONFIG%\skills\*" "%BK%\skills\" >nul
if exist "%OC_CONFIG%\commands" xcopy /E /I /H /Y "%OC_CONFIG%\commands\*" "%BK%\commands\" >nul
if exist "%OC_CONFIG%\opencode.json" copy /Y "%OC_CONFIG%\opencode.json" "%BK%\opencode.json" >nul
if exist "%UNIVERSAL_SKILLS%" xcopy /E /I /H /Y "%UNIVERSAL_SKILLS%\*" "%BK%\universal-skills\" >nul
echo Backup: %BK%

mkdir "%OC_CONFIG%" "%GSD_HOME%" "%OC_CONFIG%\skills" "%UNIVERSAL_SKILLS%" >nul 2>&1

call :section 1/7 GSD official installer via npx
if "%LEAN_WORKFLOW_OFFLINE%"=="1" goto :gsd_offline
set "OPENCODE_CONFIG_DIR=%GSD_HOME%"
call npx -y "@opengsd/gsd-core@%GSD_VERSION%" --opencode --global
if errorlevel 1 call :die "GSD installer failed" || exit /b 1
set "OPENCODE_CONFIG_DIR=%OC_CONFIG%"
goto :gsd_done
:gsd_offline
call :warn "offline mode; reusing GSD install at %GSD_HOME%"
:gsd_done

call :section 2/7 Copy GSD payload into OpenCode config
for %%D in (skills commands agents gsd-core hooks scripts plugins) do (
  if exist "%GSD_HOME%\%%D" (
    mkdir "%OC_CONFIG%\%%D" >nul 2>&1
    xcopy /E /I /H /Y "%GSD_HOME%\%%D\*" "%OC_CONFIG%\%%D\" >nul
  )
)
if not exist "%OC_CONFIG%\plugins\gsd-core.js" call :die "GSD plugin missing after install" || exit /b 1
copy /Y "%LEAN_TMP%\package.json" "%OC_CONFIG%\plugins\package.json" >nul || call :die "plugins package.json write failed" || exit /b 1

call :section 3/7 Remove oh-my-opencode-slim workflow skills
for %%S in (clonedeps codemap deepwork reflect simplify verification-planning worktrees) do (
  if exist "%OC_CONFIG%\skills\%%S" rmdir /S /Q "%OC_CONFIG%\skills\%%S" >nul 2>&1
  if exist "%UNIVERSAL_SKILLS%\%%S" rmdir /S /Q "%UNIVERSAL_SKILLS%\%%S" >nul 2>&1
)

call :section 4/7 Install universal skills via npx
call :npx_install affaan-m/ECC --skill ecc-conventions --skill tdd-workflow --skill security-review --skill verification-loop --skill strategic-compact --skill change-impact --skill agentic-engineering --skill search-first || call :warn "ECC install miss; using local copies"
for %%S in (ecc-conventions tdd-workflow security-review verification-loop strategic-compact change-impact agentic-engineering search-first) do call :ensure_universal_skill "%%S" || exit /b 1
call :npx_install JuliusBrussee/caveman --skill caveman || call :warn "caveman install miss; using local copy"
call :ensure_universal_skill caveman || exit /b 1
call :npx_install JuliusBrussee/caveman --skill caveman-compress --rename compress || call :warn "compress install miss; using local copy"
call :ensure_universal_skill compress || exit /b 1
call :npx_install vercel-labs/skills --skill find-skills || call :warn "find-skills install miss; using local copy"
call :ensure_universal_skill find-skills || exit /b 1
call :npx_install mattpocock/skills --skill grilling || call :warn "grilling install miss; using local copy"
call :ensure_universal_skill grilling || exit /b 1
call :npx_install Graphify-Labs/graphify --skill graphify || call :warn "graphify install miss; using local copy"
call :has_universal_skill graphify
if errorlevel 1 call :restore_universal_skill graphify
if errorlevel 1 (
  call :warn "Graphify local copy unavailable; using official raw SKILL.md"
  mkdir "%UNIVERSAL_SKILLS%\graphify" >nul 2>&1
  powershell -NoProfile -Command "[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri 'https://raw.githubusercontent.com/Graphify-Labs/graphify/main/skills/graphify/skill.md' -OutFile (Join-Path $env:UNIVERSAL_SKILLS 'graphify\SKILL.md') -UseBasicParsing"
  if errorlevel 1 call :die "graphify raw download failed" || exit /b 1
)
call :ensure_universal_skill graphify || exit /b 1

for %%S in (agentic-engineering caveman change-impact compress ecc-conventions find-skills graphify grilling search-first security-review strategic-compact tdd-workflow verification-loop) do (
  call :has_universal_skill "%%S"
  if errorlevel 1 call :die "missing universal skill: %%S" || exit /b 1
  if exist "%OC_CONFIG%\skills\%%S" rmdir /S /Q "%OC_CONFIG%\skills\%%S" >nul 2>&1
)
if exist "%OC_CONFIG%\skills\lean-loop" rmdir /S /Q "%OC_CONFIG%\skills\lean-loop" >nul 2>&1

call :section 5/7 Create graphify venv
mkdir "%OC_CONFIG%\venvs" >nul 2>&1
copy /Y "%LEAN_TMP%\graphifyy-requirements.txt" "%REQS%" >nul || call :die "requirements write failed" || exit /b 1
if not exist "%PY%" (
  call "%UV%" python find 3.13 >nul 2>&1
  if errorlevel 1 (
    call :warn "Python 3.13 unavailable; asking uv to install it"
    call "%UV%" python install 3.13 || call :warn "uv Python 3.13 install failed"
  )
  call "%UV%" venv --python 3.13 "%VENV%"
  if errorlevel 1 (
    call :warn "Python 3.13 venv failed; creating venv with uv default"
    call "%UV%" venv "%VENV%" || call :die "uv venv failed" || exit /b 1
  )
)
call "%UV%" pip install --python "%PY%" -r "%REQS%" || call :die "uv pip install failed" || exit /b 1
set "IMPORT_MODS=import graphify, networkx, numpy, yaml, rapidfuzz, tree_sitter, tree_sitter_python"
"%PY%" -c "%IMPORT_MODS%" || call :die "graphify imports failed" || exit /b 1
mkdir "%LOCAL_BIN%" >nul 2>&1
> "%LOCAL_BIN%\graphify.cmd" echo @echo off
>> "%LOCAL_BIN%\graphify.cmd" echo "%VENV%\Scripts\graphify.exe" %%*
powershell -NoProfile -Command "if (($env:PATH -split ';') -notcontains $env:LOCAL_BIN) { exit 1 }"
if errorlevel 1 call :warn "add %LOCAL_BIN% to PATH to run the graphify command directly"

call :section 6/7 Write lean-loop, hide heavy skills, enable config
"%PY%" "%LEAN_TMP%\patch_graphify.py" "%UNIVERSAL_SKILLS%\graphify\SKILL.md" "%PY%" "%VENV%" "%REQS%" "%LOCAL_BIN%" || call :die "graphify skill patch failed" || exit /b 1
"%PY%" "%LEAN_TMP%\patch_frontmatter.py" "%UNIVERSAL_SKILLS%" "%OC_CONFIG%\skills" || call :die "frontmatter patch failed" || exit /b 1
mkdir "%UNIVERSAL_SKILLS%\lean-loop" "%OC_CONFIG%\commands" >nul 2>&1
"%PY%" "%LEAN_TMP%\write_lean_loop.py" "%LEAN_TMP%\lean-loop.template.md" "%OC_CONFIG%" "%UNIVERSAL_SKILLS%" "%UNIVERSAL_SKILLS%\lean-loop\SKILL.md" || call :die "lean-loop write failed" || exit /b 1
copy /Y "%LEAN_TMP%\lean-loop-command.md" "%OC_CONFIG%\commands\lean-loop.md" >nul || call :die "lean-loop command write failed" || exit /b 1
"%PY%" "%LEAN_TMP%\patch_opencode_json.py" "%OC_CONFIG%\opencode.json" || call :die "opencode.json patch failed" || exit /b 1
if not exist "%OC_CONFIG%\AGENTS.md" type NUL > "%OC_CONFIG%\AGENTS.md"
findstr /C:"Caveman active every response" "%OC_CONFIG%\AGENTS.md" >nul 2>&1
if errorlevel 1 type "%LEAN_TMP%\agents-append.md" >> "%OC_CONFIG%\AGENTS.md"

call :section 7/7 Verify
for %%S in (lean-loop graphify grilling caveman compress find-skills agentic-engineering change-impact search-first ecc-conventions tdd-workflow verification-loop security-review strategic-compact) do (
  call :has_universal_skill "%%S"
  if errorlevel 1 call :die "missing universal skill: %%S" || exit /b 1
)
for %%S in (gsd-fast gsd-plan-phase gsd-verify-work) do (
  if not exist "%OC_CONFIG%\skills\%%S\SKILL.md" call :die "missing GSD skill: %%S" || exit /b 1
)
for %%S in (lean-loop graphify grilling caveman compress find-skills agentic-engineering change-impact search-first ecc-conventions tdd-workflow verification-loop security-review strategic-compact) do (
  if exist "%OC_CONFIG%\skills\%%S" call :die "custom skill leaked into OpenCode config: %%S" || exit /b 1
)
for %%S in (clonedeps codemap deepwork reflect simplify verification-planning worktrees) do (
  if exist "%OC_CONFIG%\skills\%%S" call :die "oh-my-opencode-slim skill remains in config: %%S" || exit /b 1
  if exist "%UNIVERSAL_SKILLS%\%%S" call :die "oh-my-opencode-slim skill remains in universal path: %%S" || exit /b 1
)
if not exist "%OC_CONFIG%\gsd-core\bin\gsd-tools.cjs" call :die "GSD runtime missing" || exit /b 1
node "%OC_CONFIG%\gsd-core\bin\gsd-tools.cjs" runtime-identity --raw > "%LEAN_TMP%\runtime-identity.json" || call :die "GSD runtime identity check failed" || exit /b 1
powershell -NoProfile -Command "$p=Join-Path $env:LEAN_TMP 'runtime-identity.json'; $q=[char]34; $pat=$q+'version'+$q+'\s*:\s*'+$q+[regex]::Escape($env:GSD_VERSION)+$q; if (-not (Select-String -Path $p -Pattern $pat -Quiet)) { exit 1 }"
if errorlevel 1 call :die "GSD runtime version mismatch" || exit /b 1
node --check "%OC_CONFIG%\plugins\gsd-core.js" || call :die "GSD plugin syntax error" || exit /b 1
"%PY%" -c "%IMPORT_MODS%" || call :die "graphify imports failed" || exit /b 1
"%VENV%\Scripts\graphify.exe" --help >nul 2>&1 || call :die "graphify CLI failed" || exit /b 1
powershell -NoProfile -Command "if (-not (Select-String -Path (Join-Path $env:UNIVERSAL_SKILLS 'lean-loop\SKILL.md') -SimpleMatch -Pattern '## Stage 0.5' -Quiet)) { exit 1 }"
if errorlevel 1 call :die "lean-loop grill stage missing" || exit /b 1
powershell -NoProfile -Command "if (-not (Select-String -Path (Join-Path $env:UNIVERSAL_SKILLS 'lean-loop\SKILL.md') -SimpleMatch -Pattern (Join-Path $env:UNIVERSAL_SKILLS 'graphify\SKILL.md') -Quiet)) { exit 1 }"
if errorlevel 1 call :die "lean-loop graphify path stale" || exit /b 1
powershell -NoProfile -Command "$p=Join-Path $env:UNIVERSAL_SKILLS 'lean-loop\SKILL.md'; if (Select-String -Path $p -Pattern '__UNIVERSAL_SKILLS__|__OC_CONFIG__' -Quiet) { exit 1 }"
if errorlevel 1 call :die "lean-loop placeholders remain" || exit /b 1
powershell -NoProfile -Command "$p=Join-Path $env:UNIVERSAL_SKILLS 'graphify\SKILL.md'; if (Select-String -Path $p -Pattern 'python3|pip install' -Quiet) { exit 1 }"
if errorlevel 1 call :die "graphify skill still references python3 or pip" || exit /b 1

echo DONE. Restart OpenCode.
echo Log: %LEAN_WORKFLOW_LOG%
exit /b 0

rem ---------------- subroutines ----------------
:resolve_uv
set "UV="
for /f "delims=" %%I in ('where uv 2^>nul') do if not defined UV set "UV=%%I"
if defined UV exit /b 0
for %%R in ("%APPDATA%\Python" "%LOCALAPPDATA%\Programs\Python") do (
  if exist "%%~R" for /d %%V in ("%%~R\Python*") do (
    if not defined UV if exist "%%~V\Scripts\uv.exe" set "UV=%%~V\Scripts\uv.exe"
  )
)
for %%P in (
  "%LOCALAPPDATA%\Programs\uv\uv.exe"
  "%USERPROFILE%\.local\bin\uv.exe"
  "%USERPROFILE%\.cargo\bin\uv.exe"
  "%USERPROFILE%\scoop\shims\uv.exe"
  "%LOCALAPPDATA%\Microsoft\WinGet\Links\uv.exe"
) do (
  if not defined UV if exist "%%~P" set "UV=%%~P"
)
if defined UV exit /b 0
call :warn "uv not found; install uv from https://docs.astral.sh/uv/getting-started/installation/"
exit /b 1

:need
where "%~1" >nul 2>&1
if errorlevel 1 (
  if /I "%~1"=="uv" call :warn "install uv first: https://docs.astral.sh/uv/getting-started/installation/"
  call :die "%~1 required" || exit /b 1
)
exit /b 0

:section
echo(
echo ===== %* =====
exit /b 0

:warn
echo WARN: %~1
exit /b 0

:die
echo ERROR: %~1 1>&2
exit /b 1

:has_universal_skill
if exist "%UNIVERSAL_SKILLS%\%~1\SKILL.md" exit /b 0
exit /b 1

:npx_install
if "%LEAN_WORKFLOW_OFFLINE%"=="1" (
  call :warn "offline mode; skipping npx install: %*"
  exit /b 1
)
call npx -y "%SKILLS_PKG%" add %* -g -a opencode --copy -y
exit /b %ERRORLEVEL%

:restore_universal_skill
set "LEAN_SKILL=%~1"
mkdir "%UNIVERSAL_SKILLS%\%LEAN_SKILL%" >nul 2>&1
if exist "%BK%\universal-skills\%LEAN_SKILL%\SKILL.md" (
  xcopy /E /I /H /Y "%BK%\universal-skills\%LEAN_SKILL%\*" "%UNIVERSAL_SKILLS%\%LEAN_SKILL%\" >nul
  exit /b 0
)
if exist "%BK%\skills\%LEAN_SKILL%\SKILL.md" (
  xcopy /E /I /H /Y "%BK%\skills\%LEAN_SKILL%\*" "%UNIVERSAL_SKILLS%\%LEAN_SKILL%\" >nul
  exit /b 0
)
if exist "%OC_CONFIG%\skills\%LEAN_SKILL%\SKILL.md" (
  xcopy /E /I /H /Y "%OC_CONFIG%\skills\%LEAN_SKILL%\*" "%UNIVERSAL_SKILLS%\%LEAN_SKILL%\" >nul
  exit /b 0
)
rmdir "%UNIVERSAL_SKILLS%\%LEAN_SKILL%" >nul 2>&1
exit /b 1

:ensure_universal_skill
call :has_universal_skill "%~1"
if not errorlevel 1 exit /b 0
call :warn "install miss for %~1; using local copy"
call :restore_universal_skill "%~1"
if errorlevel 1 (
  call :die "missing skill: %~1" || exit /b 1
)
exit /b 0

rem ===== embedded payload: extracted by the PowerShell line near the top =====
@@FILE@graphifyy-requirements.txt@@
graphifyy==0.9.120
networkx==3.7
numpy==2.5.5
pyyaml==6.0.4
rapidfuzz==3.14.6
tree-sitter==0.25.2
tree-sitter-bash==0.25.1
tree-sitter-c==0.24.2
tree-sitter-c-sharp==0.24.0
tree-sitter-cpp==0.23.4
tree-sitter-elixir==0.3.5
tree-sitter-fortran==0.6.0
tree-sitter-go==0.25.0
tree-sitter-groovy==0.1.2
tree-sitter-java==0.23.5
tree-sitter-javascript==0.25.0
tree-sitter-json==0.24.8
tree-sitter-julia==0.23.1
tree-sitter-kotlin==1.1.0
tree-sitter-lua==0.5.0
tree-sitter-objc==3.0.2
tree-sitter-php==0.24.1
tree-sitter-powershell==0.26.4
tree-sitter-python==0.25.0
tree-sitter-ruby==0.23.1
tree-sitter-rust==0.24.2
tree-sitter-scala==0.26.14
tree-sitter-swift==0.7.4
tree-sitter-typescript==0.23.2
tree-sitter-verilog==1.0.3
tree-sitter-zig==1.1.2
@@END@@

@@FILE@package.json@@
{"type":"commonjs"}
@@END@@

@@FILE@patch_graphify.py@@
import json
import re
import sys
from pathlib import Path

path = Path(sys.argv[1])
py = sys.argv[2]
venv = sys.argv[3]
reqs = sys.argv[4]
local = sys.argv[5]

text = path.read_text(encoding="utf-8-sig")
text = re.sub(r"^Runtime: `[^\n]*`\n\n?", "", text, count=1, flags=re.M)
runtime_note = f"Runtime: `{py}` (venv created by uv). CLI: `{local}\\graphify.cmd`.\n"
text = text.replace("# /graphify\n", "# /graphify\n\n" + runtime_note, 1)

old_step = (
    "### Step 1 - Ensure graphify is installed\n\n"
    "```bash\n"
    'python3 -c "import graphify" 2>/dev/null || '
    "pip install graphifyy -q --break-system-packages 2>&1 | tail -3\n"
    "```"
)
new_step = f"""### Step 1 - Verify graphify runtime

Runtime venv: `{venv}`. CLI: `{local}\\graphify.cmd`.

```cmd
mkdir graphify-out 2>NUL
> graphify-out\\.graphify_python echo {py}
"{py}" -c "import graphify" || echo ERROR: graphify venv broken; recreate from {reqs}
```"""
step1 = re.compile(r"(?sm)### Step 1 - Ensure graphify is installed.*?(?=^### Step 2\b)")
text, replaced = step1.subn(lambda m: new_step + "\n\n", text, count=1)
if replaced == 0:
    text = text.replace(old_step, new_step, 1)
text = re.sub(r"(?m)^.*pip install graphifyy.*(?:\n|$)", "", text)
text = re.sub(r'("command"\s*:\s*)"python3"', lambda m: m.group(1) + json.dumps(py), text)
text = text.replace("python3", py)
text = text.replace("pip install", "install")
path.write_text(text, encoding="utf-8")
@@END@@

@@FILE@patch_frontmatter.py@@
import re
import sys
from pathlib import Path

for raw_root in sys.argv[1:]:
    root = Path(raw_root)
    if not root.is_dir():
        continue
    for p in sorted(root.glob("*/SKILL.md")):
        if p.parent.name == "lean-loop":
            continue
        text = p.read_text(encoding="utf-8-sig")
        m = re.match(r"(?s)^---\n(.*?)\n---\n?(.*)$", text)
        if not m:
            continue
        fm, body = m.group(1), m.group(2)
        fm = re.sub(r"^\s*opencode/autoinvoke:\s*\S+\s*\n?", "", fm, flags=re.M)
        fm = fm.rstrip("\n")
        if re.search(r"^metadata:\s*$", fm, re.M):
            fm = re.sub(
                r"^metadata:\s*$",
                "metadata:\n  opencode/autoinvoke: false",
                fm,
                count=1,
                flags=re.M,
            )
        else:
            fm = ((fm + "\n") if fm else "") + "metadata:\n  opencode/autoinvoke: false"
        p.write_text("---\n" + fm + "\n---\n" + body, encoding="utf-8")
@@END@@

@@FILE@write_lean_loop.py@@
import sys
from pathlib import Path

template = Path(sys.argv[1])
oc_config = sys.argv[2]
universal = sys.argv[3]
target = Path(sys.argv[4])

text = template.read_text(encoding="utf-8-sig")
text = text.replace("__OC_CONFIG__", oc_config)
text = text.replace("__UNIVERSAL_SKILLS__", universal)
target.parent.mkdir(parents=True, exist_ok=True)
target.write_text(text, encoding="utf-8")
@@END@@

@@FILE@patch_opencode_json.py@@
import json
import sys
from pathlib import Path

p = Path(sys.argv[1])
try:
    cfg = json.loads(p.read_text(encoding="utf-8-sig")) if p.exists() else {}
except Exception:
    cfg = {}
cfg["$schema"] = "https://opencode.ai/config.json"
cfg.setdefault("plugins", [])
cfg.setdefault("agents", {})
for name in ("explore", "general"):
    cfg["agents"].setdefault(name, {})["disabled"] = False
cfg.setdefault("lsp", True)
p.write_text(json.dumps(cfg, indent=2) + "\n", encoding="utf-8")
@@END@@

@@FILE@lean-loop-command.md@@
---
description: Token-lean workflow — requirements grilling, graphify context, bounded sub-agents, GSD plan/verify, ECC execution, caveman report
---

Load the `lean-loop` skill and follow it exactly. Task: $ARGUMENTS
@@END@@

@@FILE@agents-append.md@@

## Global communication mode

Caveman active every response, every project, all agents. Voice is caveman; no intensity tiers.

- Answer first, then reason, then next step. Kill ceremony. Drop articles only when sentence still reads in one pass. Fragments OK. Never drop not/never/no/only/except or alter numbers/units.
- Payload exact: code, commands, paths, API names, errors. One idea per sentence.
- `/caveman status` reports mode. `ultra` → `ultracave`, `wenyan` → `megacave` when installed.
- `stop caveman` / `normal mode` disables until re-enabled.
- Use `/lean-loop` for non-trivial code or research. Heavy skills hidden from auto-invoke.
@@END@@

@@FILE@lean-loop.template.md@@
---
name: lean-loop
description: Token-lean orchestrator for non-trivial code or research work — graphify context, bounded sub-agent fan-out, GSD plan/verify, ECC conventions/TDD/security, then caveman report. Use when a task needs planning, codebase understanding, implementation, or verification. Skip for greetings, simple Q&A, and one-line edits.
---

# lean-loop

Load only the stage's skill. Heavy skills hidden from model list; load by reading exact `SKILL.md` path. Never call `skill` tool for hidden IDs.

## Gate 0

Greeting, simple Q&A, one-line edit, status request → respond terse. Stop. Load nothing.

## Paths

- graphify: `__UNIVERSAL_SKILLS__\graphify\SKILL.md`
- agentic-engineering: `__UNIVERSAL_SKILLS__\agentic-engineering\SKILL.md`
- change-impact: `__UNIVERSAL_SKILLS__\change-impact\SKILL.md`
- search-first: `__UNIVERSAL_SKILLS__\search-first\SKILL.md`
- ecc-conventions: `__UNIVERSAL_SKILLS__\ecc-conventions\SKILL.md`
- tdd-workflow: `__UNIVERSAL_SKILLS__\tdd-workflow\SKILL.md`
- verification-loop: `__UNIVERSAL_SKILLS__\verification-loop\SKILL.md`
- security-review: `__UNIVERSAL_SKILLS__\security-review\SKILL.md`
- strategic-compact: `__UNIVERSAL_SKILLS__\strategic-compact\SKILL.md`
- grilling: `__UNIVERSAL_SKILLS__\grilling\SKILL.md`
- gsd-fast: `__OC_CONFIG__\skills\gsd-fast\SKILL.md`
- gsd-plan-phase: `__OC_CONFIG__\skills\gsd-plan-phase\SKILL.md`
- gsd-verify-work: `__OC_CONFIG__\skills\gsd-verify-work\SKILL.md`
- GSD runtime / dispatch: `__OC_CONFIG__\gsd-core\bin\gsd-tools.cjs`

## Dispatch — Auto-Spawn

After Gate 0 only. Classify before spawning.

- `single`: one file, pure Q&A, clarification, irreversible action, plugin/config edit, or GSD state transition → no spawn.
- `fanout-read`: two or more independent subsystems or questions → `explore`. Read-only.
- `fanout-edit`: two or more disjoint file sets with one worktree per child → `general`. No worktree → inline.
- `fanout-verify`: after non-trivial edits → `gsd-code-reviewer` + `gsd-verifier`; add `gsd-nyquist-auditor` for test gaps; add `gsd-security-auditor` only for auth, schema, network, crypto, or public-API changes.
- Grilling fact lookup uses `fanout-read` rules. Never spawn for decisions or user questions.

Limits:

- Capacity: 3 children default; 4 only for four or more independent checks. Mutating children stay isolated. Query with `cmd /c "set GSD_DISPATCH_MAX_CONCURRENCY=3 && node __OC_CONFIG__\gsd-core\bin\gsd-tools.cjs query dispatch-capacity --raw"`; on failure use 1.
- Role: `node __OC_CONFIG__\gsd-core\bin\gsd-tools.cjs query resolve-dispatch-type --requested <role> --raw`; on failure use `<role>`.
- One `subagent` call per child. Wait for each batch before next wave. No nested dispatch.
- Child summary cap: 1500 tokens. Parent reads summaries only.

Isolation:

- Read-only reviewers and auditors do not need worktrees. `gsd-nyquist-auditor` writes tests only in its assigned path.
- Edit fan-out requires parent-created worktrees. Create via `worktree_create` or `git -C <repo> worktree add <path> -b <branch>`; pass the absolute path plus allowed files to each child. No worktree → sequential inline edits.
- No same-file edits by multiple children. Overlapping paths serialize or go inline.
- GSD reports `orchestrator-worktree`; host `subagent` cannot express that flag. Do not claim harness worktree isolation.
- Children never commit, merge, edit global config, touch sibling paths, or run GSD init/ship/complete.

Handoff template for every child:

```text
Task: <one sentence>
Read: <exact SKILL.md paths>
Scope: <absolute paths>
Do not: commit, edit global config, touch sibling paths
Return <=1500 tokens:
PASS|FAIL
CHANGED: <paths|none>
EVIDENCE: <commands/results>
RISKS: <open items>
```

GSD agents keep native completion: Nyquist `## GAPS FILLED` / `## PARTIAL` / `## ESCALATE`; security `## SECURED` / `## OPEN_THREATS` / `## ESCALATE`; reviewer `REVIEW.md`; verifier artifact + `verification.status`.

Fallback: child FAIL or timeout → parent records FAIL, continues; one retry max, then finish inline.

## Stage 0.5 — Grill

Skip for Gate 0, direct clarifications, fully specified tasks, or exact file/repro fixes.

Vague request, new feature, design decision, or missing acceptance criteria → read grilling skill.

- Map decisions as a design tree.
- Ask the whole ready frontier in one numbered round. Give recommended answer per question.
- Word questions so "yes" accepts recommendation.
- Use `explore` only for environment facts. Decisions stay with user.
- Recompute frontier after each answer. Stop when empty.
- Do not act until user confirms shared understanding.
- Carry brief forward: objective, scope, non-goals, constraints, acceptance criteria, locked decisions.

## Stage 1 — Context

Need codebase or research context?

- `graphify-out/graph.json` exists → read graphify skill, query with `--budget 1500`.
- No graph → read graphify skill, build once on smallest relevant path with `--no-viz`.
- `fanout-read` → dispatch `explore` per subsystem. Children query the one graph; they never rebuild it. Parent merges findings.
- No context need → skip.

## Stage 2 — Plan

- GSD runtime missing → skip GSD; write a 3-line inline plan.
- Grill brief, if present, overrides loose task wording.
- Trivial implementation → read gsd-fast.
- Multi-step or multi-file → read agentic-engineering, then gsd-plan-phase.
- Q&A / research → skip GSD.

## Stage 3 — Scope

- Risky, cross-module, auth, schema, or public API change → read change-impact before edits.
- New dependency or utility → read search-first before writing code.

## Stage 4 — Execute

- Writing code → read ecc-conventions + tdd-workflow.
- `fanout-edit` → dispatch `general` per disjoint worktree. Otherwise edit inline.
- Minimal patches. No full-file dumps. No repeated reads.

## Stage 5 — Verify

- Before claiming done → read verification-loop.
- Non-trivial edits → dispatch `gsd-code-reviewer` + `gsd-verifier`; add `gsd-nyquist-auditor` for test gaps.
- Security-sensitive → read security-review and dispatch `gsd-security-auditor`.
- Implementation phase with UAT → read gsd-verify-work.

## Stage 6 — Compact

Long session near context limit → read strategic-compact at phase boundary.

## Stage 7 — Report

Caveman `full`. Result + artifact pointers. Never paste whole files.

## Rules

- Parent: one skill read per stage. No reloads. Children read only paths in prompt.
- Graph queries capped at 1500 tokens.
- Dispatch only via approved agents: `explore`, `general`, `gsd-code-reviewer`, `gsd-verifier`, `gsd-security-auditor`, `gsd-nyquist-auditor`. Everything else stays on-demand.
- Grilling rounds stay in parent. Children never ask user questions.
- Missing runtime or support file → state briefly, continue manually. ECC harness scripts absent in this install; ignore paths that do not exist.
@@END@@
