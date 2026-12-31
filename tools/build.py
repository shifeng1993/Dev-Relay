"""Package explicitly selected files. Never include real directory or team settings."""
from pathlib import Path
import hashlib, re, zipfile
root = Path(__file__).resolve().parents[1]
dist = root / 'dist'
dist.mkdir(exist_ok=True)
# Include only the issuer and its template, never any generated CA or server files.
shared = ['ip-https/issue-ip.sh',
          'ip-https/patrol-nginx.conf.template','ip-https/README.md','README.md','run.mjs','pilot/field/wire.mjs']
shared += ['pilot/live/'+name for name in """
common.mjs errors.mjs document.mjs knowledge.mjs prototype.mjs media.mjs
studio.mjs split.mjs replay.js annotate.js design.js visual.js studio.js
journey.js journey.css prototype.js prototype.css
""".split()]
hub = ['pilot/live/concurrency.mjs','tools/build-matrix.mjs','pilot/live/acceptance.mjs','tools/request-scan.mjs','tools/vendor/parser/index.cjs','tools/vendor/parser/vue.cjs','tools/vendor/parser/VUE-LICENSE','tools/component-evidence.mjs','tools/word-entry.mjs','tools/knowledge-files.mjs','tools/project-knowledge.mjs','tools/vendor/parser/LICENSE','pilot/live/ci.mjs','tools/ci-report.mjs','pilot/live/baseline.mjs','pilot/live/technical.mjs','tools/component-index.mjs','tools/showcase-view.mjs','tools/showcase-build.mjs','tools/service-scan.mjs','tools/workspace.mjs','tools/workspace-runner.mjs','tools/local-process.mjs','pilot/live/exchange.mjs','tools/rule-bundle.mjs','tools/sync-client.mjs','tools/stack-runner.mjs','tools/dev-work.mjs','tools/dev-test.mjs','tools/dev-runner.mjs','tools/code-resume.mjs','tools/patrol-agent.mjs','tools/enable-codex.ps1','patrol-nginx.conf','deployment.md','pilot/live/ingress.mjs','pilot/live/delivery.mjs','pilot/live/peer.mjs','pilot/live/recovery.mjs','pilot/live/planner.mjs','pilot/live/interfaces.mjs','pilot/live/integration.mjs','tools/network-check.mjs','tools/browser-test.mjs','pilot/live/browser.mjs','pilot/live/diagnostics.mjs','pilot/live/guide.mjs','agents.example.json','directory.example.json','routes.example.json','pilot/projects/runtime.mjs','pilot/team.example.json',
       'pilot/norms.example.json','pilot/implementation.example.json']
hub += ['pilot/live/'+name for name in """
background.mjs vendor/tweetnacl/nacl-fast.min.cjs vendor/tweetnacl/LICENSE
collab.mjs today.mjs incremental.mjs relay.mjs control.mjs topic-labels.mjs handbook.mjs project-documents.mjs git-context.mjs git-push.mjs retrieval.mjs knowledge-index.mjs server.mjs accounts.mjs core.mjs book.mjs impact.mjs directory.mjs
vendor/ldapts/index.mjs vendor/ldapts/LICENSE
ui/app.js ui/app.css ui/excel-worker.js ui/NOTICES.txt identity.js identity.css status.js status.html studio-server.mjs
voice-points.mjs personal.mjs coordinator.mjs points.mjs discussion.mjs
live-session.mjs auto-edit.mjs speech.mjs asr.mjs vendor/ws/index.cjs vendor/ws/LICENSE journey.mjs
""".split()]
hub += ['pilot/discovery/'+name for name in """
engine.mjs writing.mjs project/catalog.json project/team.json project/docs/api.json
project/docs/history.json project/checks.mjs project/web/index.mjs
project/service/index.mjs project/service/schema.sql
""".split()]
hub += ['patrol-hub.service','pilot/live/remote.mjs','pilot/live/routing.mjs','pilot/live/catalog.mjs',
        'pilot/flow-impact.example.json']
hub += ['pilot/live/'+n for n in ['designs.mjs','semantic.mjs','semantic-worker.mjs']]
hub += ['pilot/live/vendor/bge/'+n for n in ['runtime.mjs','model_quantized.onnx','vocab.txt','BGE-LICENSE','ORT-LICENSE','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm','NOTICE.md']]
name = 'Patrol-Hub-v5.20.0-rc.1'
# Keep ZIP names portable across extractors with different locale settings.
for path in [name, *shared, *hub]:
    if not path.isascii():
        raise ValueError(f"ZIP paths must be ASCII: {path}")
missing = [path for path in shared+hub if not (root/path).is_file()]
if missing:
    raise SystemExit(f"Missing {missing[0]}. Run npm --prefix web ci and npm --prefix web run build first.")
out = dist/(name+'.zip')
with zipfile.ZipFile(out,'w') as z:
    for path in shared+hub:
        content = (root/path).read_bytes()
        if re.search(rb'sk-[a-zA-Z0-9_-]{24,}|BEGIN (RSA )?PRIVATE KEY|/Users/|api\.deepseek\.com|DEEPSEEK_API_KEY',content):
            raise ValueError(path)
        entry = zipfile.ZipInfo(name+'/'+path)
        entry.external_attr = 0o100644<<16
        z.writestr(entry,content,compress_type=zipfile.ZIP_DEFLATED)
with zipfile.ZipFile(out) as z:
    assert z.testzip() is None
    print(name,len(z.namelist()),out.stat().st_size)
(dist/'SHA256SUMS').write_text(hashlib.sha256(out.read_bytes()).hexdigest()+'  '+out.name+'\n')
