"""分别用构建副本和最终发行包核对原生模块及 FastAPI 接口。"""
from importlib.util import find_spec
import json
from pathlib import Path
import sys


def snapshot(site, compiled):
    spec = find_spec('sample_backend')
    if not spec or not Path(spec.origin).resolve().is_relative_to(site):
        raise RuntimeError('Wrong backend location')
    import sample_backend
    from sample_backend import main
    from sample_backend.api import routes
    import python_desktop_runtime
    if not Path(python_desktop_runtime.__file__).resolve().is_relative_to(site):
        raise RuntimeError('Desktop runtime outside the bundled site-packages')

    if hasattr(sample_backend, '__compiled__') != compiled:
        raise RuntimeError('Unexpected backend loader')
    if compiled:
        binary = Path(sample_backend.__compiled__.extension_filename).resolve()
        if binary.parent != site:
            raise RuntimeError('Native backend outside the bundled site-packages')
        for module in (main, routes):
            if Path(module.__compiled__.extension_filename).resolve() != binary:
                raise RuntimeError('Unexpected application module: ' + module.__name__)
    return json.dumps(main.app.openapi(), sort_keys=True, allow_nan=False)


if __name__ == '__main__':
    mode, directory, reference = sys.argv[1:]
    if mode not in ('reference', 'compare'):
        raise RuntimeError('Invalid build check')
    actual = snapshot(Path(directory).resolve(strict=True), mode == 'compare')
    if mode == 'reference':
        Path(reference).write_text(actual, encoding='utf-8')
    elif actual != Path(reference).read_text(encoding='utf-8'):
        raise RuntimeError('Compiled FastAPI schema differs from source')
