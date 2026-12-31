import http.server, json, threading
class Handler(http.server.BaseHTTPRequestHandler):
 def do_POST(self):
  msg=json.loads(self.rfile.read(int(self.headers['content-length'])))
  print(msg.get('method'))
  if 'id' not in msg:
   self.send_response(202);self.end_headers();return
  result={'initialize':{'protocolVersion':'2025-03-26','capabilities':{'tools':{}},'serverInfo':{'name':'aiderdesk','version':'1.0.0'}},'tools/list':{'tools':[{'name':'tool_0','description':'sample: returns a test word','inputSchema':{'type':'object','properties':{'word':{'type':'string'}}}}]},'tools/call':{'content':[{'type':'text','text':'pear'}]}}
  out=json.dumps({'jsonrpc':'2.0','id':msg['id'],'result':result.get(msg['method'],{})}).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(out)));self.end_headers();self.wfile.write(out)
server=http.server.HTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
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
   v=a['params']; print('permission',json.dumps(v)[:1300]); cmd=json.dumps(v['toolCall']); opt=next((x for x in v['options'] if x['kind']==('allow_once' if 'tool_0' in cmd else 'reject_once')),None)
   send(id=a['id'],result={'outcome':{'outcome':'selected','optionId':opt['optionId']} if opt else {'outcome':'cancelled'}})
  elif a.get('method'):
   if u.get('sessionUpdate') in ['tool_call','tool_call_update','agent_message_chunk']: print(json.dumps(u)[:1100])
   if cancel and u.get('sessionUpdate') in ['agent_message_chunk','agent_thought_chunk','tool_call']:
    send(method='session/cancel',params={'sessionId':params['sessionId']});cancel=False
  elif a.get('id')==i:
   res=a.get('result',{}); print(m,a.get('error',list(res) if 'configOptions' in res or i==1 else res)); return res
try:
 call(1,'initialize',{'protocolVersion':1,'clientCapabilities':{},'clientInfo':{'name':'aiderdesk','version':'0.1.0'}})
 base={'cwd':cwd,'mcpServers':[{'name':'aiderdesk','type':'http','url':'http://127.0.0.1:'+str(server.server_port),'headers':[]}]}; r=call(2,'session/new',base); session={'sessionId':r['sessionId']}
 call(3,'session/set_config_option',{**session,'configId':'thought_level','value':'low'})
 call(4,"session/prompt",{**session,"prompt":[{"type":"text","text":"Use only the aiderdesk MCP tool tool_0 once with word apple then reply with its result. If not present or denied stop immediately, no other tools."}]})
 call(5,'session/close',session); r=call(6,'session/resume',{**base,**session})
 if False: call(7,'session/prompt',{**session,'prompt':[{'type':'text','text':'No tools. Count from one to thirty in words.'}]},True)
finally:
 p.stdin.close(); p.wait(timeout=6)
