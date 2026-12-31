BEGIN;
ALTER TABLE statutes ADD CONSTRAINT statutes_ppc_no_civil_orders
 CHECK (NOT (short_title='Pakistan Penal Code, 1860' AND section ILIKE 'Order%Rule%'));
ALTER TABLE statutes ADD CONSTRAINT statutes_crpc_no_unsupported_497a
 CHECK (NOT (short_title='Code of Criminal Procedure, 1898' AND regexp_replace(lower(section),'[^a-z0-9]','','g')='section497a'));
COMMIT;
