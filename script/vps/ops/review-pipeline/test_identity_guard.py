import unittest
from identity_guard import identity_publishable

class IdentityGuard(unittest.TestCase):
    def test_document_heading_and_verified_court_identifier_are_distinct_proofs(self):
        self.assertTrue(identity_publishable({'referenceCheck':'document_heading','identity':{'textIntegrity':'own'}}))
        self.assertTrue(identity_publishable({'referenceCheck':'court_document_identifier','documentIdentity':{'textIntegrity':'own','courtVerified':True},'sourceIdentifiers':[{'value':'2024IHC12'}]}))

    def test_approval_labels_or_a_printed_citation_without_source_proof_do_not_publish(self):
        for value in [{},{'referenceCheck':'unverified','identity':{'textIntegrity':'own'}},
                      {'referenceCheck':'document_heading','identity':{'textIntegrity':'unknown'}},
                      {'referenceCheck':'court_document_identifier','documentIdentity':{'textIntegrity':'own','courtVerified':True}}]:
            self.assertFalse(identity_publishable(value))

if __name__=='__main__':unittest.main()
