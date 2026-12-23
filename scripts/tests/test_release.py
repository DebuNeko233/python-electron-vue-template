"""Exercise the build-only package policy without invoking a C compiler."""
from importlib.machinery import EXTENSION_SUFFIXES
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest.mock import patch

helpers = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'lib/compile-backend.py'))


class PackageTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name).resolve()
        self.site = root / 'site-packages'
        self.site.mkdir()
        build = root / 'build'
        overrides = patch.dict(helpers['audit_package'].__globals__, {'BUILD': build})
        overrides.start()
        self.addCleanup(overrides.stop)
        self.package = self.site / 'sample_backend'
        self.package.mkdir()

    def test_reuse_dev_compiler_or_sync_dev_group_for_target_abi(self):
        select = helpers['compiler_python']
        with patch('subprocess.check_output', return_value=EXTENSION_SUFFIXES[0]) as probe, \
                patch('subprocess.run') as sync:
            compiler = select(self.site, 'uv')
            self.assertEqual(compiler, probe.call_args.args[0][0])
            self.assertTrue(compiler.is_relative_to(self.site.parent / 'backend/.venv'))
            sync.assert_not_called()

            probe.return_value = 'incompatible'
            fallback = select(self.site, 'uv')
            sync.assert_called_once()
            args = sync.call_args.args[0]
            self.assertEqual(args[:2], ['uv', 'sync'])
            self.assertEqual(args[args.index('--only-group') + 1], 'dev')
            self.assertIn('--frozen', args)
            target = sync.call_args.kwargs['env']['UV_PROJECT_ENVIRONMENT']
            self.assertEqual(Path(target), self.site / 'tools')
            self.assertTrue(fallback.is_relative_to(target))

    def test_reject_compilation_outside_staging(self):
        file = self.package / '__main__.py'
        file.write_bytes(b'original')
        with self.assertRaisesRegex(RuntimeError, 'staging'):
            helpers['compile_backend'](self.site)
        self.assertEqual(file.read_bytes(), b'original')

    def test_only_listed_package_data_with_matching_contents(self):
        root = self.site.parent
        (root / 'desktop-resources.json').write_text('{"packageFiles":["model.bin"]}')
        original = root / 'backend/src/sample_backend/model.bin'
        original.parent.mkdir(parents=True)
        original.write_bytes(b'model')
        (self.package / 'model.bin').write_bytes(b'model')
        binary = self.site / ('sample_backend' + EXTENSION_SUFFIXES[0])
        binary.write_bytes(b'fixture')
        (self.package / '__init__.py').write_bytes(helpers['bootstrap'](binary.name))
        (self.package / '__main__.py').write_bytes(helpers['LAUNCHER'])
        helpers['audit_package'](self.site)
        original.write_bytes(b'changed')
        with self.assertRaisesRegex(RuntimeError, 'mismatch'):
            helpers['audit_package'](self.site)

    def test_only_exact_launchers(self):
        binary = self.site / ('sample_backend' + EXTENSION_SUFFIXES[0])
        binary.write_bytes(b'fixture')
        (self.package / 'services').mkdir()
        (self.package / '__init__.py').write_bytes(helpers['bootstrap'](binary.name))
        (self.package / '__main__.py').write_bytes(helpers['LAUNCHER'])
        audit = helpers['audit_package']
        audit(self.site)
        audit(self.package / '..')
        for name in ['development.py', 'services/rule.pyc', 'backup.zip', 'services/other.dll']:
            with self.subTest(name=name):
                leak = self.package / name
                leak.touch()
                with self.assertRaises(RuntimeError):
                    audit(self.site)
                leak.unlink()
        (self.package / '__main__.py').write_bytes(b'pass')
        with self.assertRaisesRegex(RuntimeError, 'launcher'):
            audit(self.site)

    def test_compiler_report_must_cover_exactly_the_production_modules(self):
        for name in ['__init__.py', '__main__.py']:
            (self.package / name).touch()
        expected = helpers['expected_modules'](self.package)
        self.assertEqual(expected, {'sample_backend', 'sample_backend._entry'})
        report = self.site / 'report.xml'
        valid = ('<report completion="yes" mode="package">'
                 '<module name="sample_backend" kind="CompiledPythonPackage"/>'
                 '<module name="sample_backend._entry" kind="CompiledPythonModule"/></report>')
        report.write_text(valid)
        helpers['verify_report'](report, expected)
        for key, value in [('yes', 'no'), ('_entry', 'development'), ('CompiledPythonModule', 'Uncompiled')]:
            report.write_text(valid.replace(key, value))
            with self.assertRaises(RuntimeError):
                helpers['verify_report'](report, expected)
