import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'resolve-groups.py'
spec = importlib.util.spec_from_file_location('resolve_groups', SCRIPT)
resolver = importlib.util.module_from_spec(spec)
spec.loader.exec_module(resolver)


class ResolveGroupsFailureTest(unittest.TestCase):
    def test_failure_preserves_partial_result_and_returns_error(self):
        for error in (resolver.BlockedError('HTTP 403'), RuntimeError('network error')):
            with self.subTest(error=type(error).__name__), tempfile.TemporaryDirectory() as directory:
                output = Path(directory) / 'result.json'
                checkpoint = Path(directory) / 'checkpoint.jsonl'
                argv = ['resolve-groups.py', '--checkpoint', str(checkpoint), '--out', str(output)]
                with patch('sys.argv', argv), \
                     patch.object(resolver, 'load_addresses', return_value=[('вулиця Тестова', '1')]), \
                     patch.object(resolver, 'street_queries', return_value=['Тестова']), \
                     patch.object(resolver.Api, 'streets', side_effect=error):
                    with self.assertRaises(SystemExit) as exit_error:
                        resolver.main()
                self.assertEqual(exit_error.exception.code, 1)
                result = json.loads(output.read_text(encoding='utf-8'))
                self.assertEqual(result['pending'], 1)
                self.assertEqual(result['resolved'], 0)


class NumberedStreetTest(unittest.TestCase):
    def test_ukrainian_house_letters_and_distinct_numbers(self):
        self.assertEqual(resolver.norm_house('9-Є'), resolver.norm_house('9/Є'))
        self.assertEqual(resolver.norm_house('86-І'), resolver.norm_house('86І'))
        self.assertNotEqual(resolver.norm_house('9-Є'), resolver.norm_house('9-А'))
        self.assertNotEqual(resolver.norm_house('9-10'), resolver.norm_house('910'))
        self.assertIn('9-Є', resolver.house_queries('9є'))

    def test_queries_cover_number_after_street_type_is_removed(self):
        queries = resolver.street_queries('105-та Садова вулиця')
        self.assertIn('Садова 105'.lower(), queries)
        self.assertIn('садова 105-а', queries)

    def test_matches_reordered_number_with_the_same_street_type(self):
        candidates = [
            {'id': 1, 'value': 'вул. Садова 105'},
            {'id': 2, 'value': 'вул. Садова 106'},
            {'id': 3, 'value': 'пров. Садова 105'},
        ]
        matches = resolver.pick_streets(candidates, '105-та Садова вулиця')
        self.assertEqual([item['id'] for item in matches], [1])

    def test_does_not_match_a_different_number_or_unnumbered_street(self):
        candidates = [
            {'id': 1, 'value': 'вул. Південна 10'},
            {'id': 2, 'value': 'вул. Південна'},
            {'id': 3, 'value': 'вул. Південна 1'},
        ]
        matches = resolver.pick_streets(candidates, '1-ша Південна вулиця')
        self.assertEqual([item['id'] for item in matches], [3])

    def test_unrelated_number_does_not_match_by_substring(self):
        self.assertEqual(resolver.pick_streets(
            [{'id': 1, 'value': 'вул. Садова 110'}], '10-та Садова вулиця',
        ), [])

    def test_resolves_address_when_directory_uses_reordered_number(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / 'result.json'
            argv = ['resolve-groups.py', '--checkpoint', str(Path(directory) / 'state.jsonl'),
                    '--out', str(output)]

            def streets(query):
                return [{'id': 7, 'value': 'вул. Садова 105'}] if query == 'садова 105' else []

            with patch('sys.argv', argv), \
                 patch.object(resolver, 'load_addresses', return_value=[('105-та Садова вулиця', '12')]), \
                 patch.object(resolver.Api, 'streets', side_effect=streets), \
                 patch.object(resolver.Api, 'houses', return_value=[{'id': 8, 'value': '12'}]), \
                 patch.object(resolver.Api, 'group', return_value='5.1'):
                resolver.main()
            result = json.loads(output.read_text(encoding='utf-8'))
            self.assertEqual(result['addresses'], {'105-та Садова вулиця': {'12': '5.1'}})
            self.assertEqual(result['pending'], 0)


class ExactAlternativeStreetTest(unittest.TestCase):
    def run_search(self, ambiguous):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / 'result.json'
            argv = ['resolve-groups.py', '--checkpoint', str(Path(directory) / 'state.jsonl'),
                    '--out', str(output)]

            def streets(query):
                if query == 'лесі українки':
                    return [{'id': 1, 'value': 'вул. Українки'}]
                result = [{'id': 2, 'value': 'вул. Українки Лесі'}]
                if ambiguous:
                    result.append({'id': 3, 'value': 'вул. Українки Лесі'})
                return result

            def houses(street_id, query):
                return [{'id': 8, 'value': '23'}] if street_id == 2 else []

            with patch('sys.argv', argv), \
                 patch.object(resolver, 'load_addresses', return_value=[('вулиця Лесі Українки', '23')]), \
                 patch.object(resolver.Api, 'streets', side_effect=streets), \
                 patch.object(resolver.Api, 'houses', side_effect=houses), \
                 patch.object(resolver.Api, 'group', return_value='5.1'):
                resolver.main()
            return json.loads(output.read_text(encoding='utf-8'))

    def test_finds_a_unique_full_name_after_the_first_candidate_misses(self):
        result = self.run_search(ambiguous=False)
        self.assertEqual(result['addresses'], {'вулиця Лесі Українки': {'23': '5.1'}})

    def test_skips_alternative_when_exact_names_have_multiple_ids(self):
        result = self.run_search(ambiguous=True)
        self.assertEqual(result['addresses'], {})
        self.assertEqual(result['notFound'], 1)

    def test_exact_match_requires_equal_name_and_type(self):
        items = [
            {'id': 1, 'value': 'вул. Українки'},
            {'id': 2, 'value': 'вул. Українки Лесі'},
            {'id': 3, 'value': 'пров. Українки Лесі'},
        ]
        self.assertEqual([x['id'] for x in resolver.exact_street_matches(items, 'вулиця Лесі Українки')], [2])


class ShortenedStreetTest(unittest.TestCase):
    def test_accepts_unique_name_only_with_equal_type(self):
        addresses = [('провулок Йова Борецького', '2')]
        unique = resolver.unique_city_street_cores(addresses)
        candidates = [
            {'id': 1, 'value': 'пров. Борецького'},
            {'id': 2, 'value': 'вул. Борецького'},
            {'id': 3, 'value': 'пров. Борецького Петра'},
        ]
        matches = resolver.shortened_street_matches(candidates, addresses[0][0], unique)
        self.assertEqual([x['id'] for x in matches], [1])

    def test_rejects_ambiguous_city_street_names(self):
        addresses = [('вулиця Лесі Українки', '1'), ('вулиця Івана Українки', '2')]
        unique = resolver.unique_city_street_cores(addresses)
        candidates = [{'id': 1, 'value': 'вул. Українки'}]
        self.assertEqual(resolver.shortened_street_matches(candidates, addresses[0][0], unique), [])

    def test_unrecognized_missing_name_is_not_inferred(self):
        addresses = [('вулиця Іншого Прізвища', '1')]
        unique = resolver.unique_city_street_cores(addresses)
        self.assertEqual(resolver.shortened_street_matches(
            [{'id': 1, 'value': 'вул. Прізвища'}], addresses[0][0], unique,
        ), [])

    def test_finds_house_on_unique_short_name_after_first_street_misses(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / 'result.json'
            argv = ['resolve-groups.py', '--checkpoint', str(Path(directory) / 'state.jsonl'),
                    '--out', str(output)]

            def streets(query):
                return ([{'id': 1, 'value': 'пров. Йова'}] if query == 'йова борецького'
                        else [{'id': 2, 'value': 'пров. Борецького'}])

            def houses(street_id, query):
                return [{'id': 8, 'value': '2'}] if street_id == 2 else []

            with patch('sys.argv', argv), \
                 patch.object(resolver, 'load_addresses', return_value=[('провулок Йова Борецького', '2')]), \
                 patch.object(resolver.Api, 'streets', side_effect=streets), \
                 patch.object(resolver.Api, 'houses', side_effect=houses), \
                 patch.object(resolver.Api, 'group', return_value='5.1'):
                resolver.main()
            result = json.loads(output.read_text(encoding='utf-8'))
            self.assertEqual(result['addresses'], {'провулок Йова Борецького': {'2': '5.1'}})


if __name__ == '__main__':
    unittest.main()
