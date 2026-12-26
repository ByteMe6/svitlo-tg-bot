import importlib.util
import unittest
from pathlib import Path


SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'audit_kyiv.py'
spec = importlib.util.spec_from_file_location('audit_kyiv', SCRIPT)
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class FakeApi:
    def __init__(self, street=True, house=True, group=True):
        self.has_street, self.has_house, self.has_group = street, house, group

    def streets(self, query):
        return [{'id': 7, 'value': 'вул. Тестова'}] if self.has_street else []

    def houses(self, street_id, query):
        return [{'id': 8, 'value': '12'}] if self.has_house else []

    def group(self, street_id, house_id):
        return '5.1' if self.has_group else None


class AuditKyivTest(unittest.TestCase):
    def test_reports_the_missing_step(self):
        self.assertEqual(audit.diagnose(FakeApi(street=False), 'Тестова вулиця', '12')[0], 'street')
        self.assertEqual(audit.diagnose(FakeApi(house=False), 'Тестова вулиця', '12')[0], 'house')
        self.assertEqual(audit.diagnose(FakeApi(group=False), 'Тестова вулиця', '12')[0], 'group')
        self.assertEqual(audit.diagnose(FakeApi(), 'Тестова вулиця', '12')[0], 'resolved')

    def test_samples_are_deterministic_disjoint_and_skip_known_addresses(self):
        addresses = [('вулиця', str(n)) for n in range(60)]
        known = {addresses[0]: '5.1'}
        samples = [audit.sample_missing(addresses, known, i, 4, 15) for i in range(4)]
        flattened = [item for sample in samples for item in sample]
        self.assertEqual(len(flattened), len(set(flattened)))
        self.assertEqual(set(flattened), set(addresses) - known.keys())
        self.assertEqual(samples[0], audit.sample_missing(addresses, known, 0, 4, 15))

    def test_broad_house_query_still_requires_an_exact_normalized_match(self):
        class BroadApi(FakeApi):
            def houses(self, street_id, query):
                return [{'id': 8, 'value': '12/А'}] if query == '12' else []

        category, example = audit.diagnose(BroadApi(), 'Тестова вулиця', '12-А')
        self.assertEqual(category, 'house_alias')
        self.assertEqual(example['directory_house'], '12/А')

        class WrongNumber(BroadApi):
            def houses(self, street_id, query):
                return [{'id': 8, 'value': '120/А'}] if query == '12' else []

        self.assertEqual(audit.diagnose(WrongNumber(), 'Тестова вулиця', '12-А')[0], 'house')

    def test_checks_other_valid_streets_from_later_queries(self):
        class AlternativeStreet(FakeApi):
            def streets(self, query):
                sid = 7 if query == 'тестова' else 9
                return [{'id': sid, 'value': 'вул. Тестова'}]

            def houses(self, street_id, query):
                return [{'id': 8, 'value': '12'}] if street_id == 9 else []

        self.assertEqual(audit.diagnose(AlternativeStreet(), 'Тестова вулиця', '12')[0], 'street_alias')


if __name__ == '__main__':
    unittest.main()
