"""Create two local demo profiles and register only their token digests."""
import hashlib
import json
from pathlib import Path
import secrets
import subprocess
import sys
from urllib.parse import urlsplit

url = sys.argv[1].rstrip('/')
target = urlsplit(url)
if target.scheme != 'https' or not target.hostname or target.path or target.query or target.fragment or target.username:
    raise SystemExit('Expected HTTPS origin')
root = Path.home() / '.collably-cloudflare-sample'
root.mkdir(mode=0o700, exist_ok=True)
rows = []
for device in ('alpha', 'beta'):
    folder = root / device
    folder.mkdir(mode=0o700, exist_ok=True)
    path = folder / 'client.json'
    if not path.exists():
        path.touch(mode=0o600, exist_ok=False)
        path.write_text(json.dumps(dict(url=url, project='demo', key=secrets.token_hex(32))))
    client = json.loads(path.read_text())
    if client['url'] != url or client['project'] != 'demo':
        raise SystemExit('Existing sample profile uses a different hub or project')
    digest = hashlib.sha256(client['key'].encode()).hexdigest()
    rows.append(f"('{digest}', 'demo', '{device}')")
sql = 'INSERT INTO devices(digest,project,device) VALUES ' + ','.join(rows) + ' ON CONFLICT(digest) DO NOTHING'
subprocess.run(['wrangler','d1','execute','collably-sample-1228','--remote','--command',sql],
               cwd=Path(__file__).resolve().parent, check=True, stdout=subprocess.DEVNULL)
print('Registered local demo profiles in', root)
