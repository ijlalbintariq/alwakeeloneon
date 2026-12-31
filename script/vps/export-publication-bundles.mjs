// Run inside the production container over stdin. Public source data only.
import {pool} from './server/db.ts';
import {getIndexableJudgmentIds} from './server/judgment-indexability.ts';
import crypto from 'node:crypto';
const hash=text=>crypto.createHash('sha256').update(text).digest('hex');
const candidates=await pool.query(`SELECT j.id,j.updated_at,coalesce(i.archive_path,'') AS archive_path
 FROM judgments j LEFT JOIN saved_report_imports i ON i.judgment_id=j.id
 WHERE j.is_active AND j.text_status='own' AND j.canonical_judgment_id IS NULL
 AND ((i.judgment_id IS NOT NULL AND i.indexed_at IS NOT NULL) OR EXISTS(SELECT 1 FROM oracle_delivery d WHERE d.judgment_id=j.id
 AND NOT EXISTS(SELECT 1 FROM oracle_source_holds h WHERE h.sha=d.sha AND h.version>=d.version))
 OR EXISTS(SELECT 1 FROM source_publication_outbox q WHERE q.judgment_id=j.id))
 ORDER BY (coalesce(i.archive_path,'') LIKE 'legacy-judgments/%') DESC,j.updated_at DESC,j.id`);
// The host supplies already exported source hashes. Never trust that list to
// bypass identity checks for a new or changed source.
const previous=JSON.parse(process.env.AW_PUBLICATION_PREVIOUS||'{}');
console.log(JSON.stringify({schema:1,currentCandidateIds:candidates.rows.map(row=>row.id)}));
let emitted=0;
for(const item of candidates.rows){
 if(emitted>=20)break;
 const r=await pool.query(`SELECT id,title,citation_string AS citation,court_name_snapshot AS court,
 decision_date::text,full_text,pdf_url FROM judgments WHERE id=$1`,[item.id]);
 const record=r.rows[0];if(!record?.full_text)continue;
 const digest=hash(record.full_text);
 const revision=hash(JSON.stringify({id:record.id,title:record.title,citation:record.citation,court:record.court,decision_date:record.decision_date,pdf_url:record.pdf_url,body:digest}));
 if(previous[item.id]===revision)continue;
 // A changed source must not leave an older not-yet-signed bundle advertised
 // while its replacement is awaiting identity checks or fresh local vectors.
 console.log(JSON.stringify({withdraw:item.id}));
 if(!(await getIndexableJudgmentIds([item.id])).has(item.id)){console.log(JSON.stringify({withdraw:item.id}));continue;}
 const result=await pool.query(`SELECT DISTINCT ON(chunk_index) chunk_index,chunk_text,embedding::text
 FROM rag_chunks WHERE user_id='global-admin-judgments' AND metadata->>'judgmentId'=$1
 AND embedding IS NOT NULL ORDER BY chunk_index,id LIMIT 2001`,[item.id]);
 if(!result.rows.length||result.rows.length>2000)continue;
 const chunks=[];let bad=false;
 for(const row of result.rows){
  const vector=JSON.parse(row.embedding);
  if(vector.length!==1024||vector.some(v=>!Number.isFinite(v))||Math.abs(Math.hypot(...vector)-1)>.02
    ||!record.full_text.replace(/\s+/g,' ').trim().includes(row.chunk_text.replace(/\s+/g,' ').trim())){bad=true;break;}
  chunks.push({index:row.chunk_index,text:row.chunk_text,embedding:vector});
 }
 if(bad)continue;
 const bundle={schema:1,judgment:record,source_text_sha256:digest,source_revision_sha256:revision,sourceUrl:`https://www.alwakeelo.com/judgment/current/${record.id}`,
  identity:'verified_public_source',embedding_model:'BAAI/bge-m3',embedding_dimension:1024,chunks};
 console.log(JSON.stringify(bundle));emitted++;
}
await pool.end();
