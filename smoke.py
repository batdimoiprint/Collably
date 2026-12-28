import http.client, secrets
import tempfile, subprocess as sp, os, json, pathlib
with tempfile.TemporaryDirectory() as root:
    def run(*args, device='admin', wait=True, data=None):
        env=dict(os.environ,COLLAB_HOME=root+'/'+device)
        cmd=['node','collab.cjs',*args]
        if wait:
            return sp.check_output(cmd,env=env,input=data,text=True)
        return sp.Popen(cmd,env=env,stdout=sp.PIPE,text=True)
    version = run('--version').strip()
    init = dict(id=1, method='initialize', params=dict(protocolVersion='2025-06-18'))
    info = json.loads(run('mcp', data=json.dumps(init)+'\n'))['result']['serverInfo']
    assert version and info['version'] == version
    run('init','127.0.0.2','partner','lead','dev',device='fresh')
    run('install','local','dev','partner',device='fresh')
    assert json.loads(pathlib.Path(root,'fresh','client.json').read_text())['project'] == 'partner'
    admin = pathlib.Path(root, 'admin')
    # Exercise redeployment from a v0.1 admin file and unchanged client tokens.
    original = dict(ip='127.0.0.2', project='demo',
                    keys={name: secrets.token_hex(32) for name in ('alpha', 'beta')})
    (admin / 'admin.json').write_text(json.dumps(original))
    run('project-add', 'partner', 'alpha', 'beta', 'gamma')
    clients = {}
    for name, project in [('alpha','demo'), ('beta','demo'), ('alpha','partner'), ('beta','partner'), ('gamma','partner')]:
        label = name if project == 'demo' else 'partner-' + name
        run('install','local',name,*([project] if project != 'demo' else []))
        target = pathlib.Path(root, label)
        target.mkdir()
        config = (admin / 'client.json').rename(target / 'client.json')
        clients[label] = json.loads(config.read_text())
        assert clients[label]['project'] == project
        if project == 'demo':
            assert clients[label]['key'] == original['keys'][name]
    assert clients['alpha']['key'] != clients['partner-alpha']['key']

    def rejected(label, project, op, **fields):
        conn = http.client.HTTPConnection(original['ip'], 4788, timeout=3)
        try:
            conn.request('POST', '/', json.dumps(dict(project=project, op=op, **fields)),
                         {'Authorization': 'Bearer ' + clients[label]['key']})
            status = conn.getresponse().status
            if project != clients[label]['project']:
                assert status == 403, (op, status)
            else:
                assert status in (400, 403), (op, status)
        finally:
            conn.close()

    for stage in range(2):
        hub=run('hub','local',wait=False)
        try:
            hub.stdout.readline()
            assert 'Listening' in hub.stdout.readline()
            for op in ('receive', 'context', 'append', 'send'):
                rejected('alpha', 'partner', op, to='gamma', text='denied')
                rejected('partner-alpha', 'demo', op, to='beta', text='denied')
            rejected('alpha', 'demo', 'send', to='gamma', text='denied')
            if stage==0:
                run('send','alpha','private',device='partner-gamma')
                run('append','partner note',device='partner-alpha')
                run('send','beta','hello',device='alpha')
                run('append','decision',device='beta')
                assert json.loads(run('receive',device='alpha'))==[]
                watcher=run('watch','cat',device='beta',wait=False)
                try:
                    assert json.loads(watcher.stdout.readline())['text']=='hello'
                finally:
                    watcher.terminate()
                    watcher.wait()
                policy=dict(senders=['alpha'],cwd=root,mode='headless',agents={
                    'echo':dict(provider='custom',executable='/bin/cat'),
                    'broken':dict(provider='custom',executable='/bin/false')})
                pathlib.Path(root,'beta','worker.json').write_text(json.dumps(policy))
                payload='literal $(whoami) & | >'
                task=json.loads(run('send','beta@echo',payload,device='alpha'))
                run('send','beta@broken','test',device='alpha')
                run('send','beta@echo','unauthorized',device='beta')
            rejected('partner-beta', 'partner', 'send', to='alpha', text='denied',
                     replyTo=task['id'], status='completed')
            assert [m['text'] for m in json.loads(run('receive',device='partner-alpha'))] == ['private']
            assert [m['text'] for m in json.loads(run('context',device='partner-gamma'))] == ['partner note']
            run('worker','once',device='beta')
            replies=json.loads(run('receive',device='alpha'))
            assert [m['status'] for m in replies]==['running','completed','running','failed']
            assert replies[1]['replyTo']==task['id'] and replies[1]['text'].endswith(payload)
            assert len(list(pathlib.Path(root,'beta','jobs').iterdir()))==2
            assert json.loads(run('context',device='alpha'))[0]['text']=='decision'
            msg=json.dumps(dict(jsonrpc='2.0',id=1,method='tools/call',params=dict(name='receive')))
            result=json.loads(run('mcp',device='beta',data=msg+'\n'))
            assert json.loads(result['result']['content'][0]['text'])[0]['text']=='hello'
        finally:
            hub.terminate()
            hub.wait()
print('PASS: project auth, legacy migration, inbox isolation, wake, MCP, shared notes, routing, permissions, reply, failure, restart')
