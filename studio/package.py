"""Package an offline build after npm run build."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parents[1]
dist = root / 'dist'
assert (dist / 'vendor/bpmn/bpmn-modeler.production.min.js').is_file(), 'Run npm run build first'
out = root / 'downloads' / 'Model-Workbench-Studio.zip'
out.parent.mkdir(exist_ok=True)
with ZipFile(out, 'w', compression=ZIP_DEFLATED) as archive:
    for source in sorted(dist.rglob('*')):
        if source.is_file():
            archive.write(source, source.relative_to(dist))
print(out)
