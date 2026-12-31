"""Mirror completed local AI outputs into Postgres. No network/model/provider calls."""
import csv, io, json, sqlite3, subprocess
from pathlib import Path
ROOT=Path('/opt/alwakeelo')

def parsed(value,default):
    return json.dumps(json.loads(value) if value else default,ensure_ascii=False,separators=(',',':'))

def snapshot(db):
    return json.dumps([db.execute('select count(*),coalesce(sum(tries),0) from queue').fetchone(),
      db.execute('select state,count(*) from queue group by state order by state').fetchall(),
      db.execute('select count(*),coalesce(sum(charged),0) from attempts').fetchone()])

def sync(job,filename,table,columns,read_sql,convert):
    db=sqlite3.connect('file:'+str(filename)+'?mode=ro',uri=True)
    db.execute('BEGIN')
    marker=snapshot(db)
    old=subprocess.check_output([str(ROOT/'ps'),'-qAt','-c',f"select snapshot from research_job_status where job='{job}'"],text=True).strip()
    if old==marker:
        print(job,'unchanged',flush=True);db.close();return
    process=subprocess.Popen([str(ROOT/'ps'),'-qAt'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    stream=process.stdin
    stream.write(f'BEGIN; CREATE TEMP TABLE saved_stage (LIKE {table}) ON COMMIT DROP; COPY saved_stage ({columns}) FROM STDIN WITH (FORMAT csv);\n')
    writer=csv.writer(stream,lineterminator='\n');count=0
    try:
        for row in db.execute(read_sql):
            writer.writerow(convert(row));count+=1
        stream.write('\\.\n')
        stream.write(f'INSERT INTO {table} SELECT * FROM saved_stage ON CONFLICT ({columns.split(",")[0]}) DO UPDATE SET '+','.join(f'{c}=excluded.{c}' for c in columns.split(',')[1:])+';\n')
        states=dict(db.execute('select state,count(*) from queue group by state'))
        attempts,cost=db.execute('select count(*),coalesce(sum(charged),0) from attempts').fetchone()
        values=[job,json.dumps(states),str(attempts),str(cost/1e9),marker]
        def literal(value):return "'"+value.replace("'","''")+"'"
        stream.write('INSERT INTO research_job_status(job,states,attempts,accounted_usd,snapshot) VALUES ('+','.join(map(literal,values))+') ON CONFLICT(job) DO UPDATE SET states=excluded.states,attempts=excluded.attempts,accounted_usd=excluded.accounted_usd,snapshot=excluded.snapshot,synced_at=now(); COMMIT;\n')
        stream.close();process.stdin=None
        out,err=process.communicate()
        if process.returncode:raise RuntimeError(err[-2000:])
        print(job,'mirrored',count,'accounted_usd',cost/1e9,flush=True)
    except BaseException:
        process.kill();process.wait();raise
    finally:db.close()

if __name__=='__main__':
    assert parsed(None,[])=='[]'
    assert json.loads(parsed('{"x":"quotation"}',{}))=={'x':'quotation'}
    sync('case_notes',ROOT/'case-note-job/drafts.sqlite3','judgment_saved_notes',
      'judgment_id,source_sha256,state,note,flags,quote_matches,updated_at,error',
      'select id,coalesce(body_sha256,\'\'),state,note,flags,quote_matches,updated_at,error from queue',
      lambda r:(r[0],r[1],r[2],parsed(r[3],None),parsed(r[4],[]),parsed(r[5],[]),r[6],r[7]))
    sync('graph_audit',ROOT/'graph-audit-job/audit.sqlite3','citation_audit_proposals',
      'id,kind,state,input,proposal,evidence_checked,error',
      'select id,kind,state,input,proposal,evidence_checked,error from queue',
      lambda r:(r[0],r[1],r[2],parsed(r[3],{}),parsed(r[4],None),parsed(r[5],{}),r[6]))
