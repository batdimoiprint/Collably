"""End-to-end check of the device-only relay preview on loopback. Calls no model."""
import base64, json, os, pathlib, socket, stat, subprocess as sp, sys, tempfile, time

HERE = pathlib.Path(__file__).resolve().parent


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def wait_for(predicate, timeout=20, message='condition'):
    deadline = time.time() + timeout
    while time.time() < deadline:
        value = predicate()
        if value:
            return value
        time.sleep(0.25)
    raise AssertionError('Timed out waiting for ' + message)


with tempfile.TemporaryDirectory() as root:
    root = pathlib.Path(root)
    port = free_port()
    url = f'ws://127.0.0.1:{port}'
    relay_dir = root / 'relay-cwd'
    relay_dir.mkdir()
    processes = []

    def env(device):
        return dict(os.environ, COLLAB_HOME=str(root / device), HOME=str(root / ('home-' + device)))

    def run(*args, device, ok=True):
        r = sp.run(['node', str(HERE / 'collab.cjs'), *args], env=env(device), text=True, capture_output=True, timeout=60)
        if ok and r.returncode:
            raise AssertionError(f'{device}: collab {" ".join(args)} failed: {r.stderr}')
        if not ok and not r.returncode:
            raise AssertionError(f'{device}: collab {" ".join(args)} should have failed')
        return r

    def data(*args, device):
        return json.loads(run(*args, '-p', 'demo', device=device).stdout)

    def start_relay():
        p = sp.Popen(['node', str(HERE / 'collab.cjs'), 'relay', str(port)], cwd=relay_dir,
                     env=dict(os.environ, HOME=str(relay_dir), COLLAB_HOME=str(relay_dir / '.collably')),
                     stdout=sp.PIPE, text=True)
        processes.append(p)
        assert 'Relay listening' in p.stdout.readline()
        return p

    def connect(device):
        p = sp.Popen(['node', str(HERE / 'collab.cjs'), 'connect', '-p', 'demo'], env=env(device),
                     stdout=sp.PIPE, stderr=sp.DEVNULL, text=True)
        processes.append(p)
        assert 'Connected' in p.stdout.readline(), device + ' did not connect'
        return p

    def stop(p):
        p.terminate()
        p.wait(10)

    def invite(device, *extra):
        out = run('invite', device, '-p', 'demo', *extra, device='lead').stdout
        return out.strip().splitlines()[-1].split()[-1]

    try:
        relay = start_relay()
        run('create', 'demo', 'lead', url, device='lead')
        owner = connect('lead')

        # The owner enforces expiry even when the invite code claims a later time.
        stale = invite('dev', '--ttl', '1')
        time.sleep(1.5)
        assert 'Invite expired' in run('join', stale, device='dev', ok=False).stderr
        fields = json.loads(base64.urlsafe_b64decode(stale[len('collab1r.'):] + '=='))
        fields[7] = int(time.time() * 1000) + 3600000
        forged = 'collab1r.' + base64.urlsafe_b64encode(json.dumps(fields).encode()).decode().rstrip('=')
        assert 'Invite expired' in run('join', forged, device='dev', ok=False).stderr

        code = invite('dev')
        assert 'Joined demo as dev' in run('join', code, device='dev').stdout
        assert 'Invite already used' in run('join', code, device='eve', ok=False).stderr
        assert not (root / 'eve' / 'projects' / 'demo').exists()
        dev = connect('dev')

        sent = data('send', 'dev', 'hello', device='lead')
        assert sent['delivered'] is True, sent
        assert [m['text'] for m in data('receive', device='dev')] == ['hello']
        data('append', 'Use Node.js 20', device='dev')
        wait_for(lambda: [n['text'] for n in data('context', device='lead')] == ['Use Node.js 20'], message='shared note')

        # Profile state is readable only by its owner.
        for device in ('lead', 'dev'):
            for path in [root / device, *(root / device).rglob('*')]:
                mode = stat.S_IMODE(path.stat().st_mode)
                assert mode == (0o700 if path.is_dir() else 0o600), (path, oct(mode))

        # A message for an offline device waits in the sender's outbox across a relay restart.
        stop(dev)
        queued = data('send', 'dev', 'while you were away', device='lead')
        assert queued['delivered'] is False and 'queued' in queued, queued
        stop(relay)
        relay = start_relay()
        dev = connect('dev')
        wait_for(lambda: 'while you were away' in [m['text'] for m in data('receive', device='dev')], message='queued message')
        assert not any(relay_dir.iterdir()), 'relay wrote files: ' + str(list(relay_dir.iterdir()))

        # A delegated task does nothing until the receiver approves it.
        marker = root / 'task-ran'
        policy = dict(agents={'echo': dict(provider='custom', executable='/bin/sh', args=['-c', 'tee ' + str(marker)])}, cwd=str(root))
        (root / 'dev' / 'projects' / 'demo' / 'worker.json').write_text(json.dumps(policy))
        task = data('send', 'dev@echo', 'review the commit', device='lead')
        row = wait_for(lambda: next((m for m in data('receive', device='dev') if m['id'] == task['id']), None), message='task')
        assert row['status'] == 'proposed' and row['agent'] == 'echo'
        time.sleep(3)
        assert not marker.exists() and data('receive', device='lead') == []
        assert 'never run tasks automatically' in run('worker', 'once', '-p', 'demo', device='dev', ok=False).stderr
        done = data('approve', task['id'], device='dev')
        assert done['status'] == 'completed' and marker.read_text().strip() == 'review the commit', done
        replies = wait_for(lambda: [m for m in data('receive', device='lead') if m.get('replyTo') == task['id']]
                           if len(data('receive', device='lead')) >= 2 else None, message='task replies')
        assert [m['status'] for m in replies] == ['running', 'completed']
        declined = data('send', 'dev@echo', 'second task', device='lead')
        wait_for(lambda: any(m['id'] == declined['id'] for m in data('receive', device='dev')), message='second task')
        assert data('reject', declined['id'], device='dev')['status'] == 'rejected'
        wait_for(lambda: any(m.get('status') == 'rejected' for m in data('receive', device='lead')), message='rejection')

        # A removed device gets no new content through the normal client flow.
        assert 'Joined' in run('join', invite('ops'), device='ops').stdout
        ops = connect('ops')
        run('remove', 'dev', '-p', 'demo', device='lead')
        wait_for(lambda: [m['device'] for m in data('members', device='ops')] == ['lead', 'ops'], message='roster on ops')
        assert 'Unknown device: dev' in run('send', 'dev', 'secret', '-p', 'demo', device='lead', ok=False).stderr
        assert 'Unknown device: dev' in run('send', 'dev', 'secret', '-p', 'demo', device='ops', ok=False).stderr
        data('append', 'after removal', device='lead')
        wait_for(lambda: 'after removal' in [n['text'] for n in data('context', device='ops')], message='note on ops')
        data('send', 'ops', 'from removed device', device='dev')
        time.sleep(3)
        assert 'after removal' not in [n['text'] for n in data('context', device='dev')]
        assert 'from removed device' not in [m['text'] for m in data('receive', device='ops')]
        assert not any(relay_dir.iterdir())
    finally:
        for p in processes:
            if p.poll() is None:
                p.terminate()
                p.wait(10)

print('PASS: invite join, expiry, single use, message, shared note, private profiles, offline queue across relay restart, '
      'no relay storage, task approval and rejection, removal')
