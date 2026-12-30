"""Use the shared citation engine's evidence, never dashboard approval alone."""
def identity_publishable(evidence):
    identity=evidence.get('identity') or {}
    if evidence.get('referenceCheck')=='document_heading':
        return identity.get('textIntegrity')=='own'
    document=evidence.get('documentIdentity') or {}
    return (evidence.get('referenceCheck')=='court_document_identifier'
            and document.get('textIntegrity')=='own' and document.get('courtVerified') is True
            and bool(evidence.get('sourceIdentifiers')))
