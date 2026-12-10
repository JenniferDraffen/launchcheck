"""Build the draft-upload ZIP with portable and Codex manifest metadata."""

import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parents[1]
manifest = json.loads((root / "plugin.json").read_text(encoding="utf-8"))
metadata = manifest["extensions"]["com.openai"]
compatibility = {
    **{key: value for key, value in manifest.items() if key not in {"$schema", "extensions"}},
    "skills": "./skills/",
    "mcpServers": "./mcp.json",
    "interface": metadata["interface"],
}

def compact_json(value):
    return (json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")


entries = {
    ".codex-plugin/plugin.json": compact_json(compatibility),
    "plugin.json": compact_json(manifest),
    "mcp.json": compact_json(json.loads((root / "mcp.json").read_text(encoding="utf-8"))),
    **{
        name: (root / name).read_bytes()
        for name in ("assets/launchcheck.svg", "skills/review-readiness/SKILL.md")
    },
}

destination = root / "dist" / "launchcheck-plugin.zip"
destination.parent.mkdir(exist_ok=True)
with ZipFile(destination, "w", compression=ZIP_DEFLATED) as archive:
    for name, content in sorted(entries.items()):
        info = ZipInfo(name)
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        archive.writestr(info, content, compress_type=ZIP_DEFLATED)

print(destination)
