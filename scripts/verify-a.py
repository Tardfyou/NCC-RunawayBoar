#!/usr/bin/env python3
"""Source-bound development verification for owner A, retaining external acceptance gates."""
from pathlib import Path
import datetime
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import argparse

ROOT=Path(__file__).resolve().parents[1]

def snapshot():
    files=[ROOT/p for p in ['package.json','pnpm-lock.yaml','pnpm-workspace.yaml','tsconfig.json','tsconfig.build.json']]
    for folder in ['src','scripts','tests','policies','configs','web','deploy','.github']:
        files.extend(p for p in (ROOT/folder).rglob('*') if p.is_file() and '__pycache__' not in p.parts)
    return {str(p.relative_to(ROOT)):hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(files)}

def run(name,argv,out,timeout=600):
    start=time.monotonic()
    try:
        result=subprocess.run(argv,cwd=ROOT,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=timeout,check=False)
        code=result.returncode;output=result.stdout
    except subprocess.TimeoutExpired as error:
        code=124;output=(error.stdout or b'').decode(errors='replace') if isinstance(error.stdout,bytes) else (error.stdout or '')
    logfile=out/(name+'.log');logfile.write_text(output);logfile.chmod(0o600)
    record={'name':name,'argv':argv,'exitCode':code,'elapsedSeconds':round(time.monotonic()-start,3),'log':str(logfile.relative_to(ROOT))}
    if name=='typescript-tests':
        record['counts']={key:int(re.search(r'\b'+pattern+r'\s+(\d+)',output).group(1)) for key,pattern in [('tests','tests'),('passed','pass'),('failed','fail'),('skipped','skipped')] if re.search(r'\b'+pattern+r'\s+(\d+)',output)}
    print(json.dumps(record,ensure_ascii=False),flush=True)
    return record

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--without-model-inference', action='store_true', help='Defer real local-model inference at user request')
    args=parser.parse_args()
    deferred_tests=['tests/n14-local-adapter.test.ts'] if args.without_model_inference else []
    stamp=datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    out=ROOT/'.runtime'/('a-verification-'+stamp);out.mkdir(parents=True,mode=0o700)
    # Generate deterministic browser assets before taking the source snapshot.
    bootstrap=run('ui-build',['pnpm','ui:build'],out)
    if bootstrap['exitCode']:
        return 1
    before=snapshot()
    checks=[bootstrap]
    commands=[('frozen-dependencies',['pnpm','install','--frozen-lockfile']),('typecheck',['pnpm','typecheck']),
      ('native-helper',['node','scripts/build-native-rename.mjs']),
      # The isolated showcase HTTP test consumes this run's projected report.
      ('observatory-demo',['pnpm','ui:demo']),
      ('typescript-tests',['node','--import','tsx','--test','--test-concurrency=4','--test-timeout=120000',*[str(p.relative_to(ROOT)) for p in sorted((ROOT/'tests').glob('*.test.ts')) if str(p.relative_to(ROOT)) not in deferred_tests]]),
      ('archive-tests',['python3','-B','-m','unittest','discover','-s','tests','-p','test_submission_archive.py']),
      ('desktop-release-guards',['python3','-B','-m','unittest','discover','-s','tests','-p','test_desktop_release.py']),
      ('wsl-rootfs-tests',['python3','-B','-m','unittest','discover','-s','tests','-p','test_wsl_rootfs.py']),
      ('desktop-image-key-tests',['python3','-B','-m','unittest','discover','-s','tests','-p','test_desktop_image_keys.py']),
      ('desktop-free-block-tests',['python3','-B','-m','unittest','discover','-s','tests','-p','test_desktop_zero_free_blocks.py']),
      ('desktop-fwupd-identity-tests',['python3','-B','-m','unittest','discover','-s','tests','-p','test_desktop_fwupd_identity.py']),
      ('lima-material-tests',['python3','-B','-m','unittest','discover','-s','tests','-p','test_lima_materials.py']),
      ('production-build',['pnpm','build']),('browser-interactions',['node','--import','tsx','scripts/verify-ui.ts']),
      ('policy-branches',['node','--import','tsx','scripts/eval-replay.ts','run','--manifest','eval/development-policy-branches.json','--output',str(out/'branches'),'--history',str(out/'history')]),
      ('cli-help',['node','dist/src/production-launcher.js','--help']),('whitespace',['git','diff','--check'])]
    for name,argv in commands:
        checks.append(run(name,argv,out))
    preflight=run('strict-preflight',['node','--import','tsx','scripts/a-preflight.ts'],out)
    checks.append(preflight)
    try: environment=json.loads((out/'strict-preflight.log').read_text())
    except (ValueError,FileNotFoundError): environment={'ready':False,'checks':[]}
    try: branches=json.loads((out/'branches/results.json').read_text())
    except (ValueError,FileNotFoundError): branches={}
    try: ui=json.loads((ROOT/'.runtime/ui-review/results.json').read_text()) if next(c for c in checks if c['name']=='browser-interactions')['exitCode']==0 else None
    except (ValueError,FileNotFoundError): ui=None
    after=snapshot()
    try:
        target=json.loads((ROOT/'reports/verification-strict-target.json').read_text())
        target_source_matched=all(after.get(name)==digest for name,digest in target['sourceSha256'].items()) and target['serviceSha256']==after.get('deploy/strict/ncc-agent.service')
        strict_target_verified=target.get('strictTargetVerified') is True and target_source_matched
    except (ValueError,KeyError,FileNotFoundError):
        target_source_matched=False;strict_target_verified=False
    development=all(c['exitCode']==0 for c in checks if c['name']!='strict-preflight') and before==after and branches.get('branchCoverage',{}).get('observedComplete') is True
    record={'schemaVersion':1,'recordedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),
      'sourceCommit':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),'sourceStableDuringChecks':before==after,'sha256':after,
      'developmentChecksPassed':development,'verificationScope':'without-real-model-inference' if deferred_tests else 'full-development','deferredTests':deferred_tests,'competitionAcceptancePassed':False,'strictEnvironmentReady':environment.get('ready',False),'humanApprovalRuns':0,'liveModelRequests':0,'strictTargetVerified':strict_target_verified,'targetSourceMatched':target_source_matched,
      'checks':checks,'environment':environment,'typescriptTests':next((c.get('counts') for c in checks if c['name']=='typescript-tests'),{}),
      'policyMatrix':{'cases':len(branches.get('summary',{}).get('pairs',[])),'runs':len(branches.get('runs',[])),'sourceStable':branches.get('sourceStable'),
        'observedBranches':branches.get('branchCoverage',{}).get('requiredBranches'),'observedComplete':branches.get('branchCoverage',{}).get('observedComplete'),
        'errors':branches.get('summary',{}).get('errors'),'notRun':branches.get('summary',{}).get('notRun'),'formalFrozenBranchGatePassed':branches.get('executionBranchGatePassed',False)},
      'ui':ui,'limitations':['Policy replay and observatory use scripted models and automated approvals. The TypeScript suite separately includes N14 local inference checks; liveModelRequests counts remote evaluation requests only. No remote-model pairing or human approval result is claimed.',*(['Real local-model inference tests were deferred at user request; this is a scoped development check.'] if deferred_tests else []),'Current-host isolation is separate from the source-bound independent VM record verification-strict-target.json.','No independent holdout, target-host acceptance or complete power-loss durability is claimed.']}
    destination=ROOT/'reports/verification-a-runtime.json';destination.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps({'developmentChecksPassed':development,'strictEnvironmentReady':record['strictEnvironmentReady'],'strictTargetVerified':strict_target_verified,'humanApprovalRuns':0,'tests':record['typescriptTests'],'policyMatrix':record['policyMatrix'],'report':str(destination)},ensure_ascii=False),flush=True)
    return 0 if development else 1

if __name__=='__main__':sys.exit(main())
