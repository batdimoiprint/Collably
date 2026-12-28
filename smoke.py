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
    run('init','127.0.0.2','demo','alpha','beta')
    for name in ['alpha','beta']:
        run('install','local',name)
        target=pathlib.Path(root,name)
        target.mkdir()
        pathlib.Path(root,'admin','client.json').rename(target/'client.json')
    for stage in range(2):
        hub=run('hub','local',wait=False)
        try:
            hub.stdout.readline()
            assert 'Listening' in hub.stdout.readline()
            if stage==0:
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
print('PASS: inbox isolation, wake, MCP, shared notes, routing, permissions, reply, failure, restart')
