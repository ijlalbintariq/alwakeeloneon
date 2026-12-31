// Read-only duplicate blocker for the retained-original recovery plan.
import {pool} from './server/db.ts';
import {readJudgmentHeader,courtIdentity} from './server/archive-citation-core.ts';
import {legacyIdentityOpening,legacyDocketKey} from './server/legacy-url-identity.ts';
let cursor='00000000-0000-0000-0000-000000000000';
const keys=new Set();
for(;;){
 const result=await pool.query(`SELECT id,court_name_snapshot AS court,left(full_text,16000) AS opening
 FROM judgments WHERE is_active AND text_status='own' AND canonical_judgment_id IS NULL AND id>$1 ORDER BY id LIMIT 500`,[cursor]);
 if(!result.rows.length)break;
 for(const row of result.rows){const header=readJudgmentHeader(legacyIdentityOpening(row.opening||''));
  if(header.docket&&courtIdentity(row.court||''))keys.add(legacyDocketKey(header.docket,row.court));}
 cursor=result.rows.at(-1).id;
}
console.log(JSON.stringify({schema:1,dockets:[...keys]}));await pool.end();
