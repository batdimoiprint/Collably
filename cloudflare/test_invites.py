"""Exercise managed invites. Never run against production.

Usage: python3 test_invites.py HUB_URL [wrangler d1 options]
"""
from concurrent.futures import ThreadPoolExecutor
import base64
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

here = Path(__file__).resolve().parent
cli = here.parent / 'collab.cjs'
hub, *options = sys.argv[1:]
if 'collably.kennyreyes.dev' in hub or 'collably-sample' in hub:
    raise SystemExit('Refusing to test against production')
options = options or ['--remote', '--config', 'wrangler.test.toml']
stamp = secrets.token_hex(4)
one, two = 'one-' + stamp, 'two-' + stamp


def collab(home, *args, denied=None, data=None):
    env = dict(os.environ, COLLAB_HOME=str(root / home))
    r = subprocess.run(['node', cli, *args], env=env, input=data, text=True, capture_output=True, timeout=30)
    if denied:
        assert r.returncode and denied in r.stderr, (args[0], denied, r.returncode, r.stderr[:200])
        return r.stderr
    assert r.returncode == 0, (home, args[0], r.stderr[:200])
    return r.stdout


def rows(home, *args):
    return json.loads(collab(home, *args))


def code(output):
    return re.search(r'collab1\.[\w-]+', output)[0]


def sql(command):
    r = subprocess.run(['wrangler', 'd1', 'execute', 'DB', '--json', '--command', command, *options],
                       cwd=here, text=True, capture_output=True, timeout=60)
    assert r.returncode == 0, r.stderr[-300:]
    return json.loads(r.stdout)[0]['results']


def create(project):
    r = subprocess.run(['node', here / 'create-project.mjs', hub, project, 'lead', *options],
                       text=True, capture_output=True, timeout=60)
    return r.returncode, r.stdout


def client(home, project):
    return json.loads((root / home / 'projects' / project / 'client.json').read_text())


def raw(cfg, **body):
    request = urllib.request.Request(hub, json.dumps(body).encode(),
                                     {'Authorization': 'Bearer ' + cfg['key'], 'User-Agent': 'collably-test'})
    try:
        return urllib.request.urlopen(request, timeout=15).status
    except urllib.error.HTTPError as error:
        return error.code


with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    invites = []
    for project in (one, two):
        status, output = create(project)
        assert status == 0
        invites.append(code(output))
        collab('lead', 'join', invites[-1])
    assert create(one)[0], 'duplicate project must fail'

    # Two projects on one machine need an explicit choice.
    collab('lead', 'members', denied='Choose a project with -p')
    invite = code(collab('lead', 'invite', 'dev', '-p', one))
    invites.append(invite)
    assert [i['device'] for i in rows('lead', 'invites', '-p', one)] == ['dev']
    collab('lead', 'invite', 'dev', '-p', one, denied='409')

    # Join from a clean profile using the prompt, then exchange messages.
    url, project, device, secret = json.loads(base64.urlsafe_b64decode(invite[8:] + '=='))
    altered = base64.urlsafe_b64encode(json.dumps([url, project, device, secrets.token_hex(32)]).encode()).decode()
    collab('dev', 'join', 'collab1.' + altered.rstrip('='), denied='410')
    collab('dev', 'join', 'nonsense', denied='Invalid invite')
    collab('dev', 'join', data=invite + '\n')
    collab('dev', 'join', invite, denied='Already joined')
    collab('late', 'join', invite, denied='410')
    collab('dev', 'send', 'lead', 'Setup complete')
    collab('lead', 'send', 'dev', 'Welcome', '-p', one)
    collab('lead', 'append', 'secret of two', '-p', two)
    assert [m['text'] for m in rows('lead', 'receive', '-p', one)] == ['Setup complete']
    assert rows('lead', 'receive', '-p', two) == []
    assert [m['text'] for m in rows('dev', 'receive')] == ['Welcome']
    assert rows('dev', 'context') == []
    assert (root / 'dev/projects' / one / 'client.json').stat().st_mode & 0o077 == 0

    # Members cannot cross projects or manage devices.
    dev = client('dev', one)
    for op in ('receive', 'context', 'append', 'send', 'members', 'invite'):
        assert raw(dev, project=two, op=op, text='x', to='lead', device='x') == 403, op
    for args in (('invite', 'x'), ('invites',), ('cancel', 'x'), ('remove', 'lead')):
        collab('dev', *args, denied='403')
    assert {m['device']: m['role'] for m in rows('dev', 'members')} == {'dev': 'member', 'lead': 'owner'}
    collab('lead', 'remove', 'lead', '-p', one, denied='400')

    # Cancelled and expired invites fail.
    cancelled = code(collab('lead', 'invite', 'gone', '-p', one))
    collab('lead', 'cancel', 'gone', '-p', one)
    collab('late', 'join', cancelled, denied='410')
    expired = code(collab('lead', 'invite', 'gone', '-p', one))
    sql(f"UPDATE invites SET expires=1 WHERE project='{one}' AND device='gone'")
    collab('late', 'join', expired, denied='410')
    invites += [cancelled, expired]

    # Only one of several simultaneous joins succeeds.
    race = code(collab('lead', 'invite', 'race', '-p', one))
    invites.append(race)

    def attempt(n):
        env = dict(os.environ, COLLAB_HOME=str(root / f'race{n}'))
        return subprocess.run(['node', cli, 'join', race], env=env, capture_output=True, timeout=30).returncode
    with ThreadPoolExecutor(4) as pool:
        assert sorted(pool.map(attempt, range(4))) == [0, 1, 1, 1]

    # A lost response can be retried with the saved token.
    retry = code(collab('lead', 'invite', 'retry', '-p', one))
    invites.append(retry)
    collab('retry', 'join', retry)
    folder = root / 'retry/projects' / one
    cfg = client('retry', one)
    secret = json.loads(base64.urlsafe_b64decode(retry[8:] + '=='))[3]
    import hashlib
    (folder / 'join.json').write_text(json.dumps(dict(invite=hashlib.sha256(secret.encode()).hexdigest(), key=cfg['key'])))
    (folder / 'client.json').unlink()
    collab('retry', 'join', retry)
    assert client('retry', one)['key'] == cfg['key']

    # The worker pages through a long inbox, resumes, and rescans after a policy change.
    folder = root / 'dev/projects' / one
    policy = dict(senders=['race'], cwd=tmp, mode='headless',
                  agents=dict(echo=dict(provider='custom', executable='/bin/cat')))
    (folder / 'worker.json').write_text(json.dumps(policy))
    payload = json.dumps(dict(id='filler', project=one, text='filler', **{'from': 'lead', 'to': 'dev'}))
    sql("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<60) "
        f"INSERT INTO messages(id,project,recipient,payload) SELECT '{stamp}-'||i,'{one}','dev','{payload}' FROM n")
    task = json.loads(collab('lead', 'send', 'dev@echo', 'run me', '-p', one))
    collab('dev', 'worker', 'once')
    first = json.loads((folder / 'poll.json').read_text())
    assert not list((folder / 'jobs').iterdir()), 'untrusted sender ran'
    policy['senders'] = ['lead']
    (folder / 'worker.json').write_text(json.dumps(policy))
    for _ in range(2):
        collab('dev', 'worker', 'once')
    replies = [m for m in rows('lead', 'receive', '-p', one) if m.get('replyTo') == task['id']]
    assert [m['status'] for m in replies] == ['running', 'completed'] and replies[1]['text'].endswith('run me')
    assert json.loads((folder / 'poll.json').read_text())['after'] == first['after']
    assert not (root / 'lead/projects' / one / 'jobs').exists()

    # Removal takes effect at once and reserves the name.
    collab('lead', 'remove', 'dev', '-p', one)
    collab('dev', 'receive', denied='401')
    collab('lead', 'send', 'dev', 'hello', '-p', one, denied='400')
    collab('lead', 'invite', 'dev', '-p', one, denied='409')
    collab('late', 'join', invite, denied='410')

    # D1 holds digests only.
    stored = json.dumps([sql('SELECT * FROM devices'), sql('SELECT * FROM invites')])
    for item in invites:
        assert json.loads(base64.urlsafe_b64decode(item[8:] + '=='))[3] not in stored
    for path in root.glob('*/projects/*/client.json'):
        assert json.loads(path.read_text())['key'] not in stored

    # Rate limits are approximate and per location, so report instead of assuming an exact count.
    started = time.time()
    with ThreadPoolExecutor(16) as pool:
        codes = list(pool.map(lambda _: raw(client('lead', two), project=two, op='members'), range(200)))
    assert set(codes) <= {200, 429}, set(codes)
    print(f'rate limit: {codes.count(429)}/200 rejected in {time.time() - started:.0f}s')

print('PASS: invites, expiry, cancel, race, retry, roles, isolation, profiles, paging worker, removal, digests')
