import type { Express } from 'express';
import { pool } from './db';
import { getIndexableJudgmentIds } from './judgment-indexability';
import { judgmentSourceUrl } from './citation-verify';
import { judgmentContainsExcerpt } from './rag/text-cleaner';
import { embedRepairedTexts } from './rag/embedding-local';
import { createRateLimiter } from './middleware/rate-limiter';

let activeSourceEmbedding=false;

/** Public legal-delivery receipts contain no account, case-file or secret data. */
export function registerPublicationReceipts(app: Express) {
  // This is not a general embedding proxy: every passage must belong to the
  // exact approved public source revision. The provider is the local BGE only.
  app.post('/api/public/judgment-publication/embeddings', createRateLimiter({windowMs:60000,max:12,keyPrefix:'public-source-embeddings'}), async (req,res) => {
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Robots-Tag','noindex');
    const {sha,revision,texts}=req.body || {};
    if (!/^[a-f0-9]{64}$/.test(sha||'') || !Number.isSafeInteger(revision) || revision<1 ||
      !Array.isArray(texts) || texts.length<1 || texts.length>16 || texts.some(t=>typeof t!=='string'||!t.trim()||t.length>8000)) {
      return void res.status(400).json({error:'Invalid source-bound embedding request'});
    }
    if (activeSourceEmbedding || (process.env.RAG_EMBEDDING_PROVIDER||'').toLowerCase()!=='bge-m3') {
      res.setHeader('Retry-After','15');return void res.status(503).json({error:'Local source encoder temporarily unavailable'});
    }
    activeSourceEmbedding=true;
    try {
      const source=await pool.query(`SELECT d.version,j.id,j.full_text FROM oracle_delivery d
        JOIN judgments j ON j.id=d.judgment_id WHERE d.sha=$1 AND d.version=$2 AND NOT EXISTS (SELECT 1 FROM oracle_source_holds h WHERE h.sha=d.sha AND h.version>=d.version) LIMIT 1`,[sha,revision]);
      const row=source.rows[0];
      if (!row || !(await getIndexableJudgmentIds([row.id])).has(row.id) || texts.some(text=>!judgmentContainsExcerpt(row.full_text,text))) {
        return void res.status(409).json({error:'Passages do not match this verified public source revision'});
      }
      const embeddings=await embedRepairedTexts(texts);
      res.json({model:'BAAI/bge-m3',dimensions:1024,pooling:'normalized_cls',provider:'local_vps',embeddings});
    } catch {
      res.setHeader('Retry-After','30');res.status(503).json({error:'Local source encoding failed'});
    } finally {activeSourceEmbedding=false;}
  });
  app.get('/api/public/judgment-publication/:sha/:revision', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    const sha = String(req.params.sha), revision = Number(req.params.revision);
    if (!/^[a-f0-9]{64}$/.test(sha) || !Number.isSafeInteger(revision) || revision < 1) {
      return void res.status(400).json({ready:false,state:'invalid_reference'});
    }
    try {
      const hold = await pool.query('SELECT version FROM oracle_source_holds WHERE sha=$1 LIMIT 1',[sha]);
      if (hold.rows[0]?.version >= revision) return void res.json({ready:false,state:'source_identity_held',sha,revision});
      const result = await pool.query(`SELECT d.version,j.id,j.citation_string,j.court_name_snapshot,
        j.is_active,j.text_status,j.canonical_judgment_id,
        EXISTS(SELECT 1 FROM rag_chunks c WHERE c.user_id='global-admin-judgments'
          AND c.metadata @> jsonb_build_object('judgmentId',j.id::text)
          AND c.embedding IS NOT NULL) AS embedded
        FROM oracle_delivery d JOIN judgments j ON j.id=d.judgment_id WHERE d.sha=$1 LIMIT 1`, [sha]);
      const row = result.rows[0];
      if (!row || row.version !== revision) return void res.json({ready:false,state:'awaiting_vps_import',sha,revision});
      const identity = (await getIndexableJudgmentIds([row.id])).has(row.id);
      const localModel = (process.env.RAG_EMBEDDING_PROVIDER || '').toLowerCase() === 'bge-m3';
      const ready = identity && row.embedded && localModel;
      res.json({ready,state:ready?'verified_public_delivery':!identity?'source_identity_held':'awaiting_local_embeddings',
        sha,revision:row.version,judgment_id:row.id,sourceUrl:identity?judgmentSourceUrl(row.id):null,
        citation:identity?row.citation_string:null,court:identity?row.court_name_snapshot:null,
        web:identity,hostedMcp:identity,localEmbeddings:row.embedded&&localModel,
        google:identity?'sitemap_eligible':'not_indexable',sourceVerified:false});
    } catch {
      res.setHeader('Retry-After', '30');
      res.status(503).json({ready:false,state:'receipt_temporarily_unavailable'});
    }
  });
}
