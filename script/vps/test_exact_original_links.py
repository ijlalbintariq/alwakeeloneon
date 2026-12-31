import importlib.util
from pathlib import Path
import unittest

spec=importlib.util.spec_from_file_location('exact_source_links',Path(__file__).with_name('recover-exact-original-links.py'))
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
fingerprints=module.fingerprints

NATIVE='IN THE HIGH COURT OF SINDH\nConstitution Petition No. D-7714 of 2019\nAhmad vs State\nJUDGMENT\n'+'Unchanged judicial reasoning. '*60
ENVELOPE='COURT: Sindh High Court\nCASE NO: provisional\nCITATION: synthetic\nPARTIES: old caption\nORDER DATE: old\nBENCH: old\n'+'-'*60+'\n'
class OriginalFingerprints(unittest.TestCase):
    def test_complete_native_text_survives_known_envelope_and_whitespace_only(self):
        self.assertTrue(set(fingerprints(ENVELOPE+NATIVE))&set(fingerprints(NATIVE.replace(' ','  '))))
    def test_different_case_numbers_or_judicial_words_do_not_match(self):
        for changed in [NATIVE.replace('7714','7715'),NATIVE.replace('Unchanged','Different')]:
            self.assertFalse(set(fingerprints(ENVELOPE+NATIVE))&set(fingerprints(changed)))
    def test_arbitrary_prefix_or_missing_identity_is_never_removed(self):
        self.assertFalse(set(fingerprints('ARBITRARY PREFIX\n'+NATIVE))&set(fingerprints(NATIVE)))
        body='Judicial reasoning without a native court docket. '*60
        publisher='CASE: example\nTITLE: One vs State\nCOURT: Sindh High Court\n'+'='*60+'\n'
        self.assertFalse(set(fingerprints(publisher+body))&set(fingerprints(body)))

if __name__=='__main__':unittest.main()
