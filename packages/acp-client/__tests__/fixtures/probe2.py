import json, os, subprocess, select, time
root=os.getcwd(); cwd=root+'/workspace'
p=subprocess.Popen([root+'/agy','acp','--disable-telemetry','--cli_dir_name','probe','--sandbox','--process-per-session'],env={'HOME':root+'/home','PATH':os.environ['PATH']},cwd=cwd,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
def send(**fields):
 p.stdin.write(json.dumps({'jsonrpc':'2.0',**fields})+'\n');p.stdin.flush()
def call(i,m,params,cancel=False):
 send(id=i,method=m,params=params)
 while True:
  line=p.stdout.readline()
  if not line: raise EOFError()
  a=json.loads(line); u=a.get('params',{}).get('update',{})
  if a.get('method')=='session/request_permission':
   v=a['params']; print('permission',json.dumps(v)[:1300]); cmd=json.dumps(v['toolCall']); opt=next((x for x in v['options'] if x['kind']==('allow_once' if ('example.txt' in cmd and v['toolCall'].get('kind') in ['read','edit']) or v['toolCall'].get('rawInput',{}).get('CommandLine')=='echo sample' else 'reject_once')),None)
   send(id=a['id'],result={'outcome':{'outcome':'selected','optionId':opt['optionId']} if opt else {'outcome':'cancelled'}})
  elif a.get('method'):
   if u.get('sessionUpdate') in ['tool_call','tool_call_update','agent_message_chunk']: print(json.dumps(u)[:1100])
   if cancel and u.get('sessionUpdate') in ['agent_message_chunk','agent_thought_chunk','tool_call']:
    send(method='session/cancel',params={'sessionId':params['sessionId']});cancel=False
  elif a.get('id')==i:
   res=a.get('result',{}); print(m,a.get('error',list(res) if 'configOptions' in res or i==1 else res)); return res
try:
 call(1,'initialize',{'protocolVersion':1,'clientCapabilities':{},'clientInfo':{'name':'aiderdesk','version':'0.1.0'}})
 base={'cwd':cwd,'mcpServers':[]}; r=call(2,'session/new',base); session={'sessionId':r['sessionId']}
 call(3,'session/set_config_option',{**session,'configId':'thought_level','value':'low'})
 call(4,'session/prompt',{**session,'prompt':[{'type':'text','text':'For a tiny local integration test use only native tools in this directory. Read example.txt, edit example.txt replacing alpha with beta using replace_file_content, create example.txt.copy containing gamma using write_to_file, then run echo sample. Do not retry denied tools, use no other commands, no external resources. Reply done.'}]})
 call(5,'session/close',session); r=call(6,'session/resume',{**base,**session})
 if False: call(7,'session/prompt',{**session,'prompt':[{'type':'text','text':'No tools. Count from one to thirty in words.'}]},True)
finally:
 p.stdin.close(); p.wait(timeout=6)
