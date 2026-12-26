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


if __name__ == '__main__':
    unittest.main()
